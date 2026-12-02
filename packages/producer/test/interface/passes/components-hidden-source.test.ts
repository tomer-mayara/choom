import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentModelBuilder } from "../../../src/components-model.ts";
import type { ComponentModel, ComponentPacket, ComponentScope, Outline, PassAttemptStart, PassRead }
  from "../../../src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../../fixtures/passes/component-packet.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { componentReview, writeComponentReview } from "../../support/component-review.ts";
import { commandOutcome, copyPassRun, editManifest, passCommand, readWholeFiles, seededPassRun } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// An attempt of the component pass that hides a source file (CR-006, tickets C6 and C8),
// on copies of one pass run of the seeded repository: components start hides
// src/legacy/exporter.ts with the pattern src/legacy/**. The outline and the scope list
// leave the file out, the read refuses it, the reviewed packet needs no note and no owner
// for it, and finish and verify publish a component model with the hidden paths.
const attemptId = "components-001";
const exporter = "src/legacy/exporter.ts";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const modelContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComponentModel.json" });
const visibleSources = seededSources.filter((path) => path !== exporter);
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const components = (run: StageOneRun, ...args: string[]): CommandResult => passCommand(run, attemptId, ["components", ...args]);
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const saved = <Saved>(run: StageOneRun, name: string): Saved => JSON.parse(readFileSync(attemptFile(run, name), "utf8")) as Saved;

let scratch: string;
let collected: StageOneRun;
let reads: SeededReads;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  collected = seededPassRun(scratch);
  const started = passCommand(collected, attemptId, ["components", "start"], { CHOOM_HIDE_PATHS: JSON.stringify(["src/legacy/**"]) });
  expect(outcome(started)).toEqual({ status: 0, stderr: "",
    stdout: `Saved evidence/${attemptId}/start.json. The attempt hides 1 file.\n` });
  expect(outcome(components(collected, "collect")).status).toBe(0);
  reads = readWholeFiles(collected, attemptId, visibleSources);
}, 240_000);

afterAll(() => removeScratch(scratch));

// A new copy of the run after components start, collect and one read of each source file that the attempt does not hide.
const passRun = (): StageOneRun => copyPassRun(collected, join(scratch, `run-${++copies}`));
// The reviewed packet without the note of the hidden file and without the entry of unknownOwners that gives it a reason.
function hiddenPacket(): ComponentPacket {
  const { unknownOwners: _owners, ...packet } = reviewedPacket({ attemptId, snapshotRef: "snapshot-check" },
    { ...reads, [exporter]: `${attemptId}-read-099` });
  return { ...packet, fileNotes: packet.fileNotes.filter(({ path }) => path !== exporter) };
}
// Writes a packet in the scratch folder and returns its path.
function packetFile(packet: unknown): string {
  const path = join(scratch, `packet-${++copies}.yaml`);
  writeFileSync(path, stringify(packet));
  return path;
}
const reviewFolder = (packet: ComponentPacket): string => writeComponentReview(join(scratch, `review-${++copies}`),
  componentReview(packet));

describe("components collect in an attempt that hides a source file", () => {
  // Ticket C8 (finding F10 of evaluation E1 on Choom): the outline does not list the hidden file in skipped, so no record
  // of the worker names it.
  test("leaves the hidden file out of the outline and the scope list, and gives the number of hidden files", () => {
    const outline = saved<Outline>(collected, "outline.json");
    const scope = saved<ComponentScope>(collected, "scope.json");
    expect({ files: outline.files.map(({ path }) => path), skipped: outline.skipped, scope: scope.files.map(({ path }) => path) })
      .toEqual({ files: visibleSources, skipped: [], scope: visibleSources });
    expect(outline.limits.at(-1)).toBe("The attempt hides files. The outline does not list a hidden file.");
    expect(scope.files).toHaveLength(8);
    const prompt = readFileSync(attemptFile(collected, "review-prompt.md"), "utf8");
    expect(prompt).toContain("Hidden files in this attempt: 1.");
    expect(prompt).toContain("Files that the outline did not read: 0.");
    const naming = ["outline.json", "scope.json", "review-prompt.md"].filter((name) =>
      readFileSync(attemptFile(collected, name), "utf8").includes(exporter));
    expect(naming).toEqual([]);
  });

  test("components read refuses the hidden source file with the sentence of a path that the inventory does not have", () => {
    const run = passRun();
    expectRefusal(run, () => components(run, "read", exporter, "1", "2"),
      `The path ${exporter} is not a regular file of the inventory, or this attempt hides it.`);
  }, commandTimeout);
});

describe("components check in an attempt that hides a source file", () => {
  test("accepts the reviewed packet without a note and without an owner for the hidden file", () => {
    const run = passRun();
    expect(commandOutcome(run, () => components(run, "check", packetFile(hiddenPacket())))).toEqual({ status: 0, stderr: "",
      changedRun: false, stdout: "The packet has no problem: 4 components, 8 files with an owner, 0 files with an unknown owner and " +
        "8 file notes.\n" });
  }, commandTimeout);

  test("accepts an entry of unknownOwners that selects the hidden file, and names a note of it", () => {
    const run = passRun();
    const packet = hiddenPacket();
    const withReason = { ...packet, unknownOwners: [{ paths: ["src/legacy/**"], reason: "An old export." }] };
    expect(outcome(components(run, "check", packetFile(withReason))).status).toBe(0);
    expectRefusal(run, () => components(run, "check", packetFile({ ...packet,
      fileNotes: [...packet.fileNotes, { path: exporter, notRead: "The file is hidden in this attempt." }] })),
    `The note of ${exporter} names a hidden file.`);
  }, commandTimeout);

  // The read action refuses the hidden path, so read-009.json is a copy of read-001.json with the path of the hidden file.
  test("refuses a read record of the hidden file", () => {
    const run = passRun();
    writeFileSync(attemptFile(run, "read-009.json"), JSON.stringify({ ...saved<PassRead>(run, "read-001.json"),
      id: `${attemptId}-read-009`, path: exporter, sha256: sha256(seededRepository[exporter] ?? "") }, null, 2) + "\n");
    expectRefusal(run, () => components(run, "check", packetFile(hiddenPacket())),
      `evidence/${attemptId}/read-009.json is not a read record of the attempt ${attemptId}.`);
  }, commandTimeout);

  test("refuses a scope list that lists the hidden file", () => {
    const run = passRun();
    const scope = saved<ComponentScope>(run, "scope.json");
    writeFileSync(attemptFile(run, "scope.json"), JSON.stringify({ ...scope, files: [...scope.files,
      { path: exporter, roles: [], roleRefs: [], noteRequired: true }] }, null, 2) + "\n");
    expectRefusal(run, () => components(run, "check", packetFile(hiddenPacket())),
      `evidence/${attemptId}/scope.json is not a scope list of the attempt ${attemptId}.`);
  }, commandTimeout);
});

describe("components finish and verify in an attempt that hides a source file", () => {
  test("publish a component model with the hidden paths of start.json, which the contract accepts", () => {
    const run = passRun();
    const packet = hiddenPacket();
    expect(outcome(components(run, "finish", reviewFolder(packet)))).toEqual({ status: 0, stderr: "",
      stdout: `Published the component pass of ${attemptId}: 4 components, 8 files with an owner, 0 files with an unknown owner ` +
        "and 1 split candidate. Run components verify.\n" });
    const text = readFileSync(attemptFile(run, "component-model.json"), "utf8");
    const model = JSON.parse(text) as ComponentModel;
    const { hidden } = saved<PassAttemptStart>(run, "start.json");
    expect(hidden).toEqual({ patterns: ["src/legacy/**"], paths: [exporter] });
    expect(modelContract(model)).toBe(true);
    expect({ hidden: model.hidden, files: model.files.map(({ path }) => path) }).toEqual({ hidden, files: visibleSources });
    expect(text).toBe(new ComponentModelBuilder({ packet, scope: saved<ComponentScope>(run, "scope.json").files,
      packetRef: `${attemptId}-file@packet.yaml`, hidden }).text());
    // start.json, outline.json, scope.json, review-prompt.md, eight read records and the four files of finish.
    expect(commandOutcome(run, () => components(run, "verify"))).toEqual({ status: 0, stderr: "", changedRun: false,
      stdout: `Verified the component pass of ${attemptId}: 16 registered files.\n` });
  }, commandTimeout);

  test("verify refuses a saved model without the hidden paths", () => {
    const run = passRun();
    expect(outcome(components(run, "finish", reviewFolder(hiddenPacket()))).status).toBe(0);
    const { hidden: _hidden, ...model } = saved<ComponentModel>(run, "component-model.json");
    const text = JSON.stringify(model, null, 2) + "\n";
    writeFileSync(attemptFile(run, "component-model.json"), text);
    editManifest(run, (manifest) => {
      const artifacts = manifest.artifacts as Record<string, Record<string, unknown>>;
      const ref = `${attemptId}-file@component-model.json`;
      return { ...manifest, artifacts: { ...artifacts, [ref]: { ...artifacts[ref], sha256: sha256(text) } } };
    });
    expectRefusal(run, () => components(run, "verify"), `The saved component-model.json of the attempt ${attemptId} is not the ` +
      "component model that the tool makes from the saved packet.");
  }, commandTimeout);
});

describe("the hidden field of start.json in a later action", () => {
  test.each<[string, (start: PassAttemptStart) => unknown]>([
    ["a hidden path that the inventory does not list", (start) => ({ ...start, hidden: { ...start.hidden, paths: ["src/missing.ts"] } })],
    ["no hidden path", (start) => ({ ...start, hidden: { ...start.hidden, paths: [] } })],
    ["a hidden field of null", (start) => ({ ...start, hidden: null })],
  ])("refuses %s", (_name, change) => {
    const run = passRun();
    writeFileSync(attemptFile(run, "start.json"), JSON.stringify(change(saved<PassAttemptStart>(run, "start.json")), null, 2) + "\n");
    expectRefusal(run, () => components(run, "read", "src/orders/orders.ts"),
      `evidence/${attemptId}/start.json is not a start record of the attempt ${attemptId}.`);
  }, commandTimeout);
});
