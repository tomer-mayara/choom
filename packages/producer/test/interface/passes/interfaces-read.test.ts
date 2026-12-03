import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { PassAttemptStart, PassRead, PassSearch } from "../../../src/generated/contracts.ts";
import { InterfacePrompt } from "../../../src/interfaces-prompt.ts";
import { reviewedInterfacePacket } from "../../fixtures/passes/interface-packet.ts";
import { componentDeclarations, seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { publishSeededComponentPass } from "../../support/component-pass-run.ts";
import { readDeclarations } from "../../support/interface-pass-run.ts";
import { commandOutcome, completeStageOne, copyPassRun, interfacesUsage, newPassRun, passCommand } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// interfaces read and interfaces search (CR-006, ticket I2) in an attempt of the interface
// pass, on copies of one pass run of the seeded repository with three component.yaml files.
// The component pass hid these files, so the attempt of the interface pass hides them too: a
// read of a hidden path is refused as in the component pass, a search does not see a hidden
// file, and the prompt of collect gives the number of hidden files. interfaces check accepts the
// reviewed interface packet in this attempt, after a read of each public declaration (ticket I4).
// Ticket I5: a search prints the ID of its record and each match of the record, and no line of
// a hidden file.
const attemptId = "interfaces-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const hiddenPaths = Object.keys(componentDeclarations).sort();
const pdf = "src/reporting/pdf.ts";
const interfaces = (run: StageOneRun, ...args: string[]): CommandResult => passCommand(run, attemptId, ["interfaces", ...args]);
const attemptFolder = (run: StageOneRun): string => join(run.work, "evidence", attemptId);
const savedRecord = <Saved>(run: StageOneRun, name: string): Saved => JSON.parse(readFileSync(join(attemptFolder(run), name), "utf8")) as Saved;

let scratch: string;
let started: StageOneRun;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  mkdirSync(join(scratch, "hidden"));
  started = completeStageOne(newPassRun(join(scratch, "hidden"), { ...seededRepository, ...componentDeclarations }));
  publishSeededComponentPass(started, "components-001", join(scratch, "review"),
    { CHOOM_HIDE_PATHS: JSON.stringify(["**/component.yaml"]) });
  expect(interfaces(started, "start").stdout).toBe(`Saved evidence/${attemptId}/start.json. The attempt hides 3 files.\n`);
}, 300_000);

afterAll(() => removeScratch(scratch));

// A new copy of the pass run after interfaces start, so that a case can change it.
const passRun = (): StageOneRun => copyPassRun(started, join(scratch, `run-${++copies}`));

describe("interfaces read in an attempt that hides files", () => {
  test("saves read-001.json in the attempt of the interface pass, and prints its ID and its numbered lines", () => {
    const run = passRun();
    const source = seededRepository[pdf] as string;
    const text = source.split("\n").slice(0, 4).map((line, index) => `${index + 1}: ${line}`).join("\n");
    expect(interfaces(run, "read", pdf)).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/read-001.json with ` +
      `lines 1 to 4 of ${pdf}.\nThe ID of the record is ${attemptId}-read-001. The file has 4 lines.\n${text}\n` });
    const record = savedRecord<PassRead>(run, "read-001.json");
    expect(schemas.compile({ $ref: "PassRead.json" })(record)).toBe(true);
    expect(record).toEqual({ formatVersion: 1, id: `${attemptId}-read-001`, attemptId, snapshotRef: "snapshot-check", path: pdf,
      sha256: createHash("sha256").update(source).digest("hex"), lines: [1, 4], totalLines: 4, text });
  }, commandTimeout);

  test.each([...hiddenPaths, "src/plugins/component.yaml"])("refuses %s with the sentence of a path that the inventory does not have",
    (path) => {
      const run = passRun();
      expectRefusal(run, () => interfaces(run, "read", path, "1", "2"),
        `The path ${path} is not a regular file of the inventory, or this attempt hides it.`);
    }, commandTimeout);

  // A case that the rules do not decide: only interfaces start refuses CHOOM_HIDE_PATHS. The read actions and check do not
  // read the setting, as in the component pass, so the attempt keeps the hidden files of its start.json.
  test("does not read CHOOM_HIDE_PATHS, which only interfaces start refuses", () => {
    const run = passRun();
    const result = passCommand(run, attemptId, ["interfaces", "read", pdf], { CHOOM_HIDE_PATHS: JSON.stringify(["src/**"]) });
    expect({ status: result.status, stderr: result.stderr, first: result.stdout.split("\n")[0] }).toEqual({ status: 0, stderr: "",
      first: `Saved evidence/${attemptId}/read-001.json with lines 1 to 4 of ${pdf}.` });
  }, commandTimeout);

  test("refuses the arguments of read without a path, or with one line number, with the usage", () => {
    const run = passRun();
    expectRefusal(run, () => interfaces(run, "read"), interfacesUsage);
    expectRefusal(run, () => interfaces(run, "read", pdf, "1"), interfacesUsage);
  }, commandTimeout);
});

describe("interfaces search in an attempt that hides files", () => {
  // Only the hidden component.yaml files hold the text component-declaration. Ticket I5: the output has the line of the ID
  // and no other line.
  test("saves search-001.json without a match in a hidden file, and with the number of hidden files", () => {
    const run = passRun();
    expect(commandOutcome(run, () => interfaces(run, "search", "component-declaration"))).toMatchObject({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/search-001.json. The outcome is no-match, and ripgrep searched ` +
        `${Object.keys(seededRepository).length} files.\nThe ID of the record is ${attemptId}-search-001. The record holds 0 of 0 ` +
        "matching lines.\n", changedRun: true });
    const record = savedRecord<PassSearch>(run, "search-001.json");
    expect(schemas.compile({ $ref: "PassSearch.json" })(record)).toBe(true);
    expect({ id: record.id, outcome: record.outcome, hiddenFiles: record.scope.hiddenFiles })
      .toEqual({ id: `${attemptId}-search-001`, outcome: "no-match", hiddenFiles: 3 });
    expect(hiddenPaths.filter((path) => JSON.stringify(record).includes(path))).toEqual([]);
  }, commandTimeout);

  // Ticket I5: the action prints the matches of the record, in the order of the record.
  test("prints the ID of the record and each match of the record", () => {
    const run = passRun();
    expect(interfaces(run, "search", "renderPdf")).toEqual({ status: 0, stderr: "", stdout: [
      "Saved evidence/interfaces-001/search-001.json. The outcome is match, and ripgrep searched 12 files.",
      "The ID of the record is interfaces-001-search-001. The record holds 3 of 3 matching lines.",
      "src/orders/orders.ts:2: import { renderPdf } from '../reporting/pdf.js';",
      "src/orders/orders.ts:13:     return renderPdf(this.receipt(id) + ' ' + label);",
      "src/reporting/pdf.ts:2: export function renderPdf(text: string): Uint8Array {",
    ].join("\n") + "\n" });
  }, commandTimeout);

  // The hidden src/reporting/component.yaml also holds the text, so a search without the exclusions would print its line.
  test("prints no line of a hidden file", () => {
    const run = passRun();
    expect(componentDeclarations["src/reporting/component.yaml"]).toContain("PDF reports");
    const result = interfaces(run, "search", "PDF reports");
    expect(result).toEqual({ status: 0, stderr: "", stdout: [
      "Saved evidence/interfaces-001/search-001.json. The outcome is match, and ripgrep searched 12 files.",
      "The ID of the record is interfaces-001-search-001. The record holds 1 of 1 matching line.",
      "README.md:7: - Reporting renders PDF reports and sends reports by email.",
    ].join("\n") + "\n" });
    expect(hiddenPaths.filter((path) => result.stdout.includes(path))).toEqual([]);
  }, commandTimeout);

  test("numbers the searches and the reads apart, before and after collect", () => {
    const run = passRun();
    expect(interfaces(run, "search", "renderPdf").status).toBe(0);
    expect(interfaces(run, "collect").status).toBe(0);
    expect(interfaces(run, "read", pdf, "2", "3").status).toBe(0);
    expect(interfaces(run, "search", "^export function", "--pattern").status).toBe(0);
    expect(readdirSync(attemptFolder(run)).sort()).toEqual(["read-001.json", "review-prompt.md", "search-001.json",
      "search-002.json", "start.json", "surface.json"]);
    expect(savedRecord<PassSearch>(run, "search-001.json").matches.map(({ path, line }) => `${path}:${line}`))
      .toEqual(["src/orders/orders.ts:2", "src/orders/orders.ts:13", `${pdf}:2`]);
  }, commandTimeout);
});

describe("interfaces collect and check in an attempt that hides files", () => {
  test("saves a prompt with the paragraph of the three hidden files", () => {
    const run = passRun();
    expect(interfaces(run, "collect").status).toBe(0);
    const { runRef } = savedRecord<PassAttemptStart>(run, "start.json");
    expect(readFileSync(join(attemptFolder(run), "review-prompt.md"), "utf8")).toBe(new InterfacePrompt({ runRef,
      snapshotRef: "snapshot-check", attemptId, components: 4, members: 24, topLevel: 13,
      modelPath: "evidence/components-001/component-model.json", hiddenFiles: 3 }).text());
  }, commandTimeout);

  // Ticket I4: the worker reads the declaration of each member that the packet marks public before the check.
  test("accepts the reviewed interface packet, whose members are in files that the attempt does not hide", () => {
    const run = passRun();
    expect(interfaces(run, "collect").status).toBe(0);
    const packet = join(scratch, `interface-packet-${++copies}.yaml`);
    writeFileSync(packet, stringify(reviewedInterfacePacket({ attemptId, snapshotRef: "snapshot-check" },
      readDeclarations(run, attemptId))));
    expect(interfaces(run, "check", packet)).toEqual({ status: 0, stderr: "", stdout: "The packet has no problem: 19 public, " +
      "5 internal and 0 unknown members, and 4 interfaces with 14 entries.\n" });
  }, 120_000);
});
