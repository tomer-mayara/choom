import { describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { PassAttemptStart } from "../../../src/generated/contracts.ts";
import type { CommandResult } from "../../support/commands.ts";
import type { ComparisonState } from "../../support/comparison-pass-run.ts";
import { editManifest, passCommand, replaceArtifact, saveUsage as usage } from "../../support/pass-run.ts";
import { SavePassRun } from "../../support/save-pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// save start (CR-006, ticket S1) on copies of one pass run of the seeded repository in each
// state on the way to the published comparison. start makes the checks of each pass command.
// After check 4 and before check 5, it makes five more checks: the check of the frozen model, a
// published call graph, a published comparison, a run that is not complete and a run without a
// reference baseline. It refuses CHOOM_HIDE_PATHS, and start.json has no field hidden. A refused
// start writes no file and makes no attempt folder.
type Json = Record<string, unknown>;

const runs = new SavePassRun();
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const notFrozen = "The model of the run is not frozen: run interfaces finish.";
const noCallGraph = "Run call-graph finish before save start: run.yaml names no published call graph.";
const noComparison = "Run comparison finish before save start: run.yaml names no published comparison.";
const complete = "The run run-check is complete: run.yaml names its fixed files.";
const startContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassAttemptStart.json" });
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const start = (run: StageOneRun, settings?: Record<string, string>) => (): CommandResult => runs.save(run, "start", settings);
// A change of run.yaml that sets one field, and a change that sets one key of progress.
const withField = (field: string, value: unknown) => (manifest: Json): Json => ({ ...manifest, [field]: value });
const withProgress = (key: string, value: unknown) => ({ progress, ...manifest }: Json): Json =>
  ({ ...manifest, progress: { ...progress as Json, [key]: value } });

describe("save start", () => {
  test("makes the attempt folder with start.json of the save command, without the field hidden", () => {
    const run = runs.copy("comparison published");
    expect(outcome(start(run)())).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    const text = readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8");
    const record = JSON.parse(text) as PassAttemptStart;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(startContract(record)).toBe(true);
    expect(Object.keys(record)).toEqual(["formatVersion", "command", "attemptId", "runRef", "snapshotRef", "inventoryRef",
      "inventorySha256", "startedAt"]);
    expect({ command: record.command, attemptId: record.attemptId, runRef: record.runRef, snapshotRef: record.snapshotRef })
      .toEqual({ command: "save", attemptId, runRef: "run-check", snapshotRef: "snapshot-check" });
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
  }, commandTimeout);

  test.each([["a pattern list", JSON.stringify(["**/component.yaml"])], ["an empty value", ""]])(
    "refuses CHOOM_HIDE_PATHS with %s", (_name, value) => {
      const run = runs.copy("comparison published");
      expectRefusal(run, start(run, { CHOOM_HIDE_PATHS: value }), "The save pass hides no file, so save start refuses CHOOM_HIDE_PATHS.");
    }, commandTimeout);

  // No action takes an argument: finish reads no review folder.
  test.each<[string, string[]]>([
    ["no action", ["save"]],
    ["an unknown action", ["save", "publish"]],
    ["an extra argument of start", ["save", "start", "now"]],
    ["an extra argument of collect", ["save", "collect", "now"]],
    ["a review folder for finish", ["save", "finish", "/tmp/review"]],
    ["an extra argument of verify", ["save", "verify", "now"]],
  ])("refuses %s with the usage before it reads the run", (_name, args) => {
    const run = runs.copy("comparison published");
    expectRefusal(run, () => passCommand(run, attemptId, args), usage);
  }, commandTimeout);
});

describe("the five checks of save start", () => {
  test.each<[string, ComparisonState]>([
    ["right after Stage 1", "stage-1"],
    ["after components finish", "components published"],
    ["after interfaces collect, before interfaces finish", "interfaces collected"],
  ])("refuse a run %s: the model is not frozen", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, start(run), notFrozen);
  }, commandTimeout);

  test.each<[string, ComparisonState]>([
    ["no call graph attempt", "frozen"],
    ["a collected call graph attempt that call-graph finish did not publish", "collected"],
  ])("refuse a run with a frozen model and %s", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, start(run), noCallGraph);
  }, commandTimeout);

  test.each<[string, ComparisonState]>([
    ["no comparison attempt", "published"],
    ["a started comparison attempt", "comparison started"],
    ["a collected comparison attempt that comparison finish did not publish", "comparison collected"],
  ])("refuse a run with a published call graph and %s, and name comparison finish", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, start(run), noComparison);
  }, commandTimeout);

  test.each<[string, (manifest: Json) => Json]>([
    ["no key comparison in progress", withProgress("comparison", undefined)],
    ["no entry comparison in passes", ({ passes, ...manifest }) => ({ ...manifest, passes: { ...passes as Json, comparison: undefined } })],
    ["an entry comparison without the record", ({ passes, ...manifest }) => ({ ...manifest,
      passes: { ...passes as Json, comparison: { attemptRef: "comparison-001" } } })],
  ])("refuse a run.yaml with %s", (_name, change) => {
    const run = runs.copy("comparison published");
    editManifest(run, change);
    expectRefusal(run, start(run), noComparison);
  }, commandTimeout);

  test.each<[string, (manifest: Json) => Json]>([
    ["status: completed", withField("status", "completed")],
    ["baselineRecovery: complete", withProgress("baselineRecovery", "complete")],
    ["a baselineRef", withField("baselineRef", "baseline-check")],
    ["a discoveryRef", withField("discoveryRef", "save-001-discovery")],
    ["a findingsRef", withField("findingsRef", "save-001-findings")],
    ["a reportRef", withField("reportRef", "save-001-report")],
    ["a completedAt", withField("completedAt", "2026-11-28T00:00:00.000Z")],
  ])("refuse a complete run with %s", (_name, change) => {
    const run = runs.copy("comparison published");
    editManifest(run, change);
    expectRefusal(run, start(run), complete);
  }, commandTimeout);

  test("refuse a run with a reference baseline", () => {
    const run = runs.copy("comparison published");
    editManifest(run, withField("referenceBaseline", { artifactRef: "reference-baseline-001", sha256: "0".repeat(64) }));
    expectRefusal(run, start(run), "The save pass has no support for a reference baseline, and the run run-check names one.");
  }, commandTimeout);

  test("refuse a run whose interface model changed after the freeze", () => {
    const run = runs.copy("comparison published");
    const ref = "interfaces-001-file@interface-model.json";
    const path = join(run.work, "evidence/interfaces-001/interface-model.json");
    replaceArtifact(run, ref, JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) + "\n");
    expectRefusal(run, start(run), `The interface model ${ref} changed after the freeze of the model.`);
  }, commandTimeout);
});

describe("the order of the checks of save start", () => {
  test("makes check 4 of the start checks before the check of the frozen model", () => {
    const run = runs.copy("stage-1");
    appendFileSync(join(run.work, "evidence/inventory.json"), " ");
    expectRefusal(run, start(run), "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers.");
  }, commandTimeout);

  test("makes the five checks in their order, and each before check 5", () => {
    const states: ComparisonState[] = ["stage-1", "collected", "comparison collected", "comparison published", "comparison published",
      "comparison published"];
    const [stageOne, collected, comparison, finished, referenced, published] = states.map((state) => runs.copy(state)) as StageOneRun[];
    editManifest(finished as StageOneRun, withField("findingsRef", "save-001-findings"));
    editManifest(referenced as StageOneRun, withField("referenceBaseline", { artifactRef: "reference-baseline-001",
      sha256: "0".repeat(64) }));
    editManifest(finished as StageOneRun, withField("referenceBaseline", { artifactRef: "reference-baseline-001", sha256: "0".repeat(64) }));
    for (const run of [stageOne, collected, comparison, finished, referenced, published] as StageOneRun[])
      mkdirSync(join(run.work, "evidence", attemptId));
    expectRefusal(stageOne as StageOneRun, start(stageOne as StageOneRun), notFrozen);
    expectRefusal(collected as StageOneRun, start(collected as StageOneRun), noCallGraph);
    expectRefusal(comparison as StageOneRun, start(comparison as StageOneRun), noComparison);
    expectRefusal(finished as StageOneRun, start(finished as StageOneRun), complete);
    expectRefusal(referenced as StageOneRun, start(referenced as StageOneRun),
      "The save pass has no support for a reference baseline, and the run run-check names one.");
    expectRefusal(published as StageOneRun, start(published as StageOneRun), `The attempt folder evidence/${attemptId} already exists.`);
  }, commandTimeout * 3);
});
