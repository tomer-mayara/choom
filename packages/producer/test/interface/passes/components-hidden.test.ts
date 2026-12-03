import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentPrompt } from "../../../src/components-prompt.ts";
import type { ComponentScope, Outline, PassAttemptStart, PassSearch } from "../../../src/generated/contracts.ts";
import { ripgrepArgs, textSearchNotes } from "../../../src/stage-3-text-search.ts";
import { reviewedPacket, seededSources } from "../../fixtures/passes/component-packet.ts";
import { componentDeclarations, seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { commandOutcome, completeStageOne, copyPassRun, editManifest, newPassRun, passCommand, readWholeFiles }
  from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// An attempt of the component pass that hides the component.yaml files of the target
// (CR-006, tickets C6, C8 and C9), on copies of one pass run of the seeded repository with
// three component.yaml files: components start with CHOOM_HIDE_PATHS and its refusals,
// and the read, the search, collect and check in the attempt. call-graph start refuses
// the setting. Ticket I5: a search prints no line of a hidden file.
type Json = Record<string, unknown>;

const attemptId = "components-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const startContract = schemas.compile({ $ref: "PassAttemptStart.json" });
const searchContract = schemas.compile({ $ref: "PassSearch.json" });
const declarationPaths = Object.keys(componentDeclarations).sort();
const hideDeclarations = JSON.stringify(["**/component.yaml"]);
const settingRefusal = 'Set CHOOM_HIDE_PATHS to a JSON list of 1 to 100 patterns, each a text, such as ["**/component.yaml"].';
// The regular files of the target that the attempt does not hide.
const visibleFiles = Object.keys(seededRepository).length;
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const components = (run: StageOneRun, args: string[], settings: Record<string, string> = {}): CommandResult =>
  passCommand(run, attemptId, ["components", ...args], settings);
const start = (run: StageOneRun, value: string): CommandResult => components(run, ["start"], { CHOOM_HIDE_PATHS: value });
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const saved = <Saved>(run: StageOneRun, name: string): Saved => JSON.parse(readFileSync(attemptFile(run, name), "utf8")) as Saved;

let scratch: string;
let base: StageOneRun;
let started: StageOneRun;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  base = completeStageOne(newPassRun(scratch, { ...seededRepository, ...componentDeclarations }));
  started = copyPassRun(base, join(scratch, "started"));
  expect(outcome(start(started, hideDeclarations)).status).toBe(0);
}, 120_000);

afterAll(() => removeScratch(scratch));

// A new copy of the pass run after Stage 1, or after components start with the setting.
const passRun = (from: StageOneRun): StageOneRun => copyPassRun(from, join(scratch, `run-${++copies}`));

describe("components start with CHOOM_HIDE_PATHS", () => {
  test("saves start.json with the patterns and the hidden paths in path order, which the contract accepts", () => {
    const run = passRun(base);
    expect(outcome(start(run, hideDeclarations))).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/start.json. The attempt hides 3 files.\n` });
    const text = readFileSync(attemptFile(run, "start.json"), "utf8");
    const record = JSON.parse(text) as PassAttemptStart;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(startContract(record)).toBe(true);
    expect(Object.keys(record).slice(-2)).toEqual(["startedAt", "hidden"]);
    expect(record.hidden).toEqual({ patterns: ["**/component.yaml"], paths: declarationPaths });
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
  }, commandTimeout);

  test("saves start.json without the field hidden when the setting is not set", () => {
    const run = passRun(base);
    expect(outcome(components(run, ["start"]))).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/start.json.\n` });
    expect(Object.keys(saved<Json>(run, "start.json"))).toEqual(["formatVersion", "command", "attemptId", "runRef", "snapshotRef",
      "inventoryRef", "inventorySha256", "startedAt"]);
  }, commandTimeout);

  test.each<[string, string, string]>([
    ["a text that is not JSON", "**/component.yaml", settingRefusal],
    ["an empty value", "", settingRefusal],
    ["a value that is not a list", '{"patterns":["**/component.yaml"]}', settingRefusal],
    ["an empty list", "[]", settingRefusal],
    ["101 patterns", JSON.stringify(Array.from({ length: 101 }, () => "**/component.yaml")), settingRefusal],
    ["an entry that is not a text", JSON.stringify(["**/component.yaml", 3]), settingRefusal],
    ["a pattern that matches no file", JSON.stringify(["**/component.yaml", "lib/**"]),
      'The pattern "lib/**" of CHOOM_HIDE_PATHS matches no regular file of the inventory.'],
  ])("refuses %s with one sentence, and changes nothing", (_name, value, message) => {
    const run = passRun(base);
    expectRefusal(run, () => start(run, value), message);
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string, string]>([
    ["the form of the setting before the checks of the run", (run) => editManifest(run, (manifest) => ({ ...manifest,
      progress: {} })), "[]", settingRefusal],
    ["the patterns after the inventory and before the attempt folder", (run) => mkdirSync(attemptFile(run, "")),
      JSON.stringify(["lib/**"]), 'The pattern "lib/**" of CHOOM_HIDE_PATHS matches no regular file of the inventory.'],
  ])("checks %s", (_name, change, value, message) => {
    const run = passRun(base);
    change(run);
    expectRefusal(run, () => start(run, value), message);
  }, commandTimeout);
});

describe("the read and the search of an attempt that hides the component.yaml files", () => {
  // Ticket C8 (finding F10 of evaluation E1 on Choom): a hidden path and a path that the inventory does not have, such as
  // src/plugins/component.yaml, get one sentence, also with a range that is wrong. So a refusal does not show that a
  // hidden file exists.
  test.each([...declarationPaths.flatMap((path) => [[[path]], [[path, "1", "2"]]]), [[declarationPaths[0] ?? "", "0", "x"]],
    [["src/plugins/component.yaml"]], [["src/plugins/component.yaml", "0", "x"]]])(
    "components read refuses %p with the sentence of a path that the inventory does not have, and saves no file",
    (args: string[]) => {
      const run = passRun(started);
      expectRefusal(run, () => components(run, ["read", ...args]),
        `The path ${args[0] ?? ""} is not a regular file of the inventory, or this attempt hides it.`);
    }, commandTimeout);

  test("components read reads a file that the attempt does not hide", () => {
    const run = passRun(started);
    expect(outcome(components(run, ["read", "src/orders/orders.ts", "1", "19"])).status).toBe(0);
  }, commandTimeout);

  // Ticket C7: ripgrep still gets one exclusion for each hidden path, so the search finds no match in a hidden file. The
  // record keeps the arguments of the search without the exclusions, so that no field of it names a hidden path.
  test("components search does not search a hidden file, saves the number of hidden files and names no hidden path", () => {
    const run = passRun(started);
    expect(outcome(components(run, ["search", "component-declaration"]))).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/search-001.json. The outcome is no-match, and ripgrep searched ${visibleFiles} files.\n` +
        `The ID of the record is ${attemptId}-search-001. The record holds 0 of 0 matching lines.\n` });
    const text = readFileSync(attemptFile(run, "search-001.json"), "utf8");
    const record = JSON.parse(text) as PassSearch;
    expect(searchContract(record)).toBe(true);
    expect({ outcome: record.outcome, matchedLines: record.matchedLines, matches: record.matches, scope: record.scope })
      .toMatchObject({ outcome: "no-match", matchedLines: 0, matches: [], scope: { indexedRegularFiles: visibleFiles,
        searchedFiles: visibleFiles, symbolicLinks: 0, hiddenFiles: 3 } });
    for (const path of declarationPaths) expect(text).not.toContain(path);
    expect(record.tool.arguments).toEqual(ripgrepArgs({ text: "component-declaration", kind: "fixed-string" },
      join(run.work, "snapshot")));
    expect(record.notes.slice(0, -1)).toEqual(textSearchNotes);
    expect(record.notes.at(-1)).toContain("ripgrep did not search the files that this attempt hides (scope.hiddenFiles)");
    expect(record.notes.at(-1)).toContain("tool.arguments does not list the exclusions");
  }, commandTimeout);

  test("components search finds a text in the files that the attempt does not hide", () => {
    const run = passRun(started);
    expect(outcome(components(run, ["search", "formatLine"])).status).toBe(0);
    expect([...new Set(saved<PassSearch>(run, "search-001.json").matches.map(({ path }) => path))])
      .toEqual(["src/billing/invoice.ts", "src/legacy/exporter.ts", "src/orders/orders.ts"]);
  }, commandTimeout);

  // Ticket I5: the hidden src/reporting/component.yaml also holds the text, and the search prints only the line of README.md.
  test("components search prints no line of a hidden file", () => {
    const run = passRun(started);
    expect(componentDeclarations["src/reporting/component.yaml"]).toContain("PDF reports");
    const result = outcome(components(run, ["search", "PDF reports"]));
    expect(result).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/search-001.json. The outcome is match, ` +
      `and ripgrep searched ${visibleFiles} files.\nThe ID of the record is ${attemptId}-search-001. The record holds 1 of 1 ` +
      "matching line.\nREADME.md:7: - Reporting renders PDF reports and sends reports by email.\n" });
    for (const path of declarationPaths) expect(result.stdout).not.toContain(path);
  }, commandTimeout);
});

describe("components collect and check in an attempt that hides the component.yaml files", () => {
  test("saves an outline and a scope list of the 9 source files, and a prompt with the number of hidden files", () => {
    const run = passRun(started);
    const result = outcome(components(run, ["collect"]));
    const prompt = readFileSync(attemptFile(run, "review-prompt.md"), "utf8");
    expect(result).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/outline.json with 9 files, 16 ` +
      `declarations and 0 skipped files.\nSaved evidence/${attemptId}/scope.json with 9 files, 9 of them with a note required.\n` +
      `Saved evidence/${attemptId}/review-prompt.md with ${Buffer.byteLength(prompt)} bytes.\n` });
    const outline = saved<Outline>(run, "outline.json");
    const scope = saved<ComponentScope>(run, "scope.json");
    expect({ outline: outline.files.map(({ path }) => path), skipped: outline.skipped, scope: scope.files.map(({ path }) => path) })
      .toEqual({ outline: seededSources, skipped: [], scope: seededSources });
    // Ticket C8: the limits of the outline say that the attempt hides files.
    expect(outline.limits.at(-1)).toBe("The attempt hides files. The outline does not list a hidden file.");
    expect(prompt).toBe(new ComponentPrompt({ runRef: "run-check", snapshotRef: "snapshot-check", attemptId, files: 9, skipped: 0,
      scopeFiles: 9, noteFiles: 9, hiddenFiles: 3 }).text());
    // Ticket C9: the paragraph says that a hidden file is not in the outline and not in the scope list.
    expect(prompt).toContain("\nHidden files in this attempt: 3. They are not in the outline or\nthe scope list. " +
      "A read of a hidden file is refused, and a search does not see\none.");
    expect(scope.limits.at(-1)).toStartWith("The attempt hides files from the worker.");
  }, commandTimeout);

  test("components check names a declaration of a hidden file", () => {
    const run = passRun(started);
    expect(outcome(components(run, ["collect"])).status).toBe(0);
    const reads = readWholeFiles(run, attemptId, seededSources);
    const invoiceRead = reads["src/billing/invoice.ts"] ?? "";
    const packet = { ...reviewedPacket({ attemptId, snapshotRef: "snapshot-check" }, reads),
      declarations: [{ path: "src/billing/component.yaml", kept: true, note: "Billing owns the invoice files.", readRefs: [invoiceRead] }] };
    const path = join(scratch, `packet-${copies}.yaml`);
    writeFileSync(path, stringify(packet));
    expect(commandOutcome(run, () => components(run, ["check", path]))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: "The declaration src/billing/component.yaml names a hidden file.\n" + `The declaration src/billing/component.yaml ` +
        `cites ${invoiceRead}, which is a read record of src/billing/invoice.ts, not of src/billing/component.yaml.\n` });
  }, commandTimeout);
});

describe("an attempt without CHOOM_HIDE_PATHS in the same target", () => {
  // Ticket I5: the search prints the line of each component.yaml file.
  test("reads a component.yaml file and searches it, with the records of an attempt that hides no file", () => {
    const run = passRun(base);
    expect(outcome(components(run, ["start"])).status).toBe(0);
    expect(outcome(components(run, ["read", "src/billing/component.yaml"]))).toMatchObject({ status: 0 });
    const searched = outcome(components(run, ["search", "component-declaration"]));
    expect({ status: searched.status, matches: searched.stdout.split("\n").slice(2) }).toEqual({ status: 0,
      matches: [...declarationPaths.map((path) => `${path}:1: kind: component-declaration`), ""] });
    const record = saved<PassSearch>(run, "search-001.json");
    expect({ files: record.matches.map(({ path }) => path), notes: record.notes, scope: Object.keys(record.scope) }).toEqual({
      files: declarationPaths, notes: textSearchNotes, scope: ["root", "inventoryRef", "indexedRegularFiles", "searchedFiles",
        "symbolicLinks", "captureExclusions"] });
    expect(record.tool.arguments.some((argument) => argument.startsWith("--glob"))).toBe(false);
  }, commandTimeout);
});

describe("call-graph start with CHOOM_HIDE_PATHS", () => {
  test.each([[hideDeclarations], [""]])("refuses the setting %p with one sentence, and changes nothing", (value) => {
    const run = passRun(base);
    expectRefusal(run, () => passCommand(run, "call-graph-001", ["call-graph", "start"], { CHOOM_HIDE_PATHS: value }),
      "The call graph needs each file of the snapshot, so call-graph start refuses CHOOM_HIDE_PATHS.");
  }, commandTimeout);
});
