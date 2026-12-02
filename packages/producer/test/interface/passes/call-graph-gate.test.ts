import { describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CallGraphPassRun, type CallGraphState } from "../../support/call-graph-pass-run.ts";
import type { CommandResult } from "../../support/commands.ts";
import type { SeededState } from "../../support/frozen-pass-run.ts";
import { editManifest, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// The gate of the call graph (CR-006, ticket C4) on copies of one pass run of the seeded
// repository in each state on the way to the frozen model, and of its call graph attempt.
// call-graph start makes the check of the frozen model after check 4 and before check 5, so a
// refused start makes no attempt folder. collect, finish and verify make it after their checks
// of start.json and of the inventory, and before each other check. A refusal prints one
// sentence and changes no file of the run. The refusal of CHOOM_HIDE_PATHS stays a rule of start.
const runs = new CallGraphPassRun("published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const notFrozen = "The model of the run is not frozen: run interfaces finish.";
const hidePaths = { CHOOM_HIDE_PATHS: JSON.stringify(["**/component.yaml"]) };
type Json = Record<string, unknown>;
// The three records of the model that the freeze record names, by their name in a sentence, with their artifact IDs.
const frozenRecords: [name: string, ref: string][] = [["component model", "components-001-file@component-model.json"],
  ["surface inventory", "interfaces-001-file@surface.json"], ["interface model", "interfaces-001-file@interface-model.json"]];
const changed = (name: string, ref: string): string => `The ${name} ${ref} changed after the freeze of the model.`;
const laterActions = ["collect", "finish", "verify"];
const call = (run: StageOneRun, action: string, settings?: Record<string, string>) => (): CommandResult =>
  runs.callGraph(run, action, settings);

// Saves a record of the run as JSON without the indent: other bytes with the same values, with their SHA-256 in run.yaml, as a
// person who changes the record and the manifest after the freeze can do.
function changeRecord(run: StageOneRun, ref: string): void {
  const path = join(run.work, "evidence", ...ref.split("-file@"));
  replaceArtifact(run, ref, JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) + "\n");
}

// run.yaml without the published interface pass: the run has no frozen model.
const unfreeze = (run: StageOneRun): void => editManifest(run, ({ progress, passes, ...manifest }) => ({ ...manifest,
  progress: { ...progress as Json, interfaces: undefined }, passes: { ...passes as Json, interfaces: undefined } }));

describe("call-graph start", () => {
  test.each<[string, SeededState]>([
    ["right after Stage 1", "stage-1"],
    ["after components finish, before interfaces start", "components published"],
    ["after interfaces collect, before interfaces finish", "interfaces collected"],
  ])("refuses a run %s: the model is not frozen, and the run gets no attempt folder", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, call(run, "start"), notFrozen);
  }, commandTimeout);

  test("starts an attempt on a run with a frozen model, and the start record gets no new field", () => {
    const run = runs.copy("frozen");
    const { status, stdout, stderr } = runs.callGraph(run, "start");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    expect(Object.keys(JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8")) as Json)).toEqual([
      "formatVersion", "command", "attemptId", "runRef", "snapshotRef", "inventoryRef", "inventorySha256", "startedAt"]);
  }, commandTimeout);

  test.each(frozenRecords)("refuses a run whose %s %s changed after the freeze, and the run gets no attempt folder", (name, ref) => {
    const run = runs.copy("frozen");
    changeRecord(run, ref);
    expectRefusal(run, call(run, "start"), changed(name, ref));
  }, commandTimeout);

  test("makes check 4 of the start checks before the check of the frozen model", () => {
    const run = runs.copy("stage-1");
    appendFileSync(join(run.work, "evidence/inventory.json"), " ");
    expectRefusal(run, call(run, "start"), "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers.");
  }, commandTimeout);

  test("makes check 5 of the start checks after the check of the frozen model", () => {
    const [stageOne, frozen] = [runs.copy("stage-1"), runs.copy("frozen")];
    for (const run of [stageOne, frozen]) mkdirSync(join(run.work, "evidence", attemptId));
    expectRefusal(stageOne, call(stageOne, "start"), notFrozen);
    expectRefusal(frozen, call(frozen, "start"), `The attempt folder evidence/${attemptId} already exists.`);
  }, commandTimeout);

  test("refuses CHOOM_HIDE_PATHS on a run with a frozen model", () => {
    const run = runs.copy("frozen");
    expectRefusal(run, call(run, "start", hidePaths),
      "The call graph needs each file of the snapshot, so call-graph start refuses CHOOM_HIDE_PATHS.");
  }, commandTimeout);
});

describe("the check of the frozen model in collect, finish and verify", () => {
  // On a collected attempt, another check of each action decides first when the check of the frozen model comes later: collect
  // refuses an attempt that has call-graph.json, finish publishes the attempt, and verify refuses an attempt that run.yaml does not
  // publish. The sentence of the changed record shows that the check of the frozen model comes before them.
  test.each(laterActions.flatMap((action) => frozenRecords.map(([name, ref]) => [action, name, ref])))(
    "%s refuses a run whose %s %s changed after the freeze, before its other checks", (action, name, ref) => {
      const run = runs.copy("collected");
      changeRecord(run, ref);
      expectRefusal(run, call(run, action), changed(name, ref));
    }, commandTimeout);

  test.each(laterActions)("%s refuses a run whose model is not frozen, before its other checks", (action) => {
    const run = runs.copy("collected");
    unfreeze(run);
    expectRefusal(run, call(run, action), notFrozen);
  }, commandTimeout);

  test.each(laterActions)("%s reads start.json before the check of the frozen model", (action) => {
    const run = runs.copy("collected");
    unfreeze(run);
    rmSync(join(run.work, "evidence", attemptId, "start.json"));
    expectRefusal(run, call(run, action), `The attempt ${attemptId} has no start.json.`);
  }, commandTimeout);

  test("verify refuses a published call graph whose component model changed after the freeze", () => {
    const run = runs.copy("published");
    const [name, ref] = frozenRecords[0] as [string, string];
    changeRecord(run, ref);
    expectRefusal(run, call(run, "verify"), changed(name, ref));
  }, commandTimeout);
});

describe("CHOOM_HIDE_PATHS in collect, finish and verify", () => {
  test.each<[string, CallGraphState]>([["collect", "started"], ["finish", "collected"], ["verify", "published"]])(
    "%s does not refuse the setting: its refusal is a rule of start", (action, state) => {
      const run = runs.copy(state);
      expect(runs.callGraph(run, action, hidePaths)).toMatchObject({ status: 0, stderr: "" });
    }, commandTimeout);
});
