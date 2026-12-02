import { beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewPrompt } from "../../../src/comparison-review-prompt.ts";
import type { ComparisonReviewList, ComponentModel, PassAttemptStart, PassSearch } from "../../../src/generated/contracts.ts";
import { componentDeclarations } from "../../fixtures/passes/seeded-repository.ts";
import type { CommandResult } from "../../support/commands.ts";
import { ComparisonPassRun, type ComparisonState, hiddenGraphRun } from "../../support/comparison-pass-run.ts";
import { comparisonUsage as usage, copyPassRun, editManifest, passCommand, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// comparison start (CR-006, ticket L1) on copies of one pass run of the seeded repository in
// each state on the way to the published call graph, and of a run whose component pass hid the
// component.yaml files. start makes the checks of each pass command. After check 4 and before
// check 5, it makes the check of the frozen model, and then it needs the published call graph of
// the run. It refuses CHOOM_HIDE_PATHS, and it copies the field hidden of the component model. A
// refused start writes no file and makes no attempt folder. Ticket L6: the actions of the leak
// review in the attempt hide the files that the component pass hid, so the cases of the read
// actions and of the prompt in an attempt that hides files use the run of that start.
type Json = Record<string, unknown>;

const runs = new ComparisonPassRun("published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const notFrozen = "The model of the run is not frozen: run interfaces finish.";
const noCallGraph = "Run call-graph finish before comparison start: run.yaml names no published call graph.";
const hideRefusal = "The comparison hides the files that the component pass hid, so comparison start refuses CHOOM_HIDE_PATHS.";
const startContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassAttemptStart.json" });
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const start = (run: StageOneRun, settings?: Record<string, string>) => (): CommandResult =>
  runs.comparison(run, "start", settings);
const savedJson = <Saved>(run: StageOneRun, attempt: string, name: string): Saved =>
  JSON.parse(readFileSync(join(run.work, "evidence", attempt, name), "utf8")) as Saved;

// The run whose component pass hid the three component.yaml files, with a published call graph, and the number of its copies.
let hidden: StageOneRun;
let hiddenCopies = 0;
beforeAll(() => {
  hidden = hiddenGraphRun(join(runs.scratch, "hidden"));
}, 300_000);

describe("comparison start", () => {
  test("makes the attempt folder with start.json of the comparison command, which the contract accepts", () => {
    const run = runs.copy("published");
    expect(outcome(start(run)())).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    const text = readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8");
    const record = JSON.parse(text) as PassAttemptStart;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(startContract(record)).toBe(true);
    expect(Object.keys(record)).toEqual(["formatVersion", "command", "attemptId", "runRef", "snapshotRef", "inventoryRef",
      "inventorySha256", "startedAt"]);
    expect({ command: record.command, attemptId: record.attemptId, snapshotRef: record.snapshotRef })
      .toEqual({ command: "comparison", attemptId, snapshotRef: "snapshot-check" });
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
  }, commandTimeout);

  test("copies the field hidden of the component model, and prints the number of hidden files", () => {
    const run = copyPassRun(hidden, join(runs.scratch, "hidden-start"));
    expect(outcome(start(run)())).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/start.json. The attempt hides 3 files.\n` });
    const model = savedJson<ComponentModel>(run, "components-001", "component-model.json");
    expect(model.hidden).toEqual({ patterns: ["**/component.yaml"], paths: Object.keys(componentDeclarations).sort() });
    const record = savedJson<PassAttemptStart>(run, attemptId, "start.json");
    expect(startContract(record)).toBe(true);
    expect(record.hidden).toEqual(model.hidden);
    expect(Object.keys(record).slice(-2)).toEqual(["startedAt", "hidden"]);
  }, commandTimeout);

  // Ticket L6 adds the actions of the leak review: read, search, check, finish and verify.
  test.each<[string, string, string[], string]>([
    ["no action", attemptId, ["comparison"], usage],
    ["an unknown action", attemptId, ["comparison", "publish"], usage],
    ["finish without the review folder", attemptId, ["comparison", "finish"], usage],
    ["finish with two arguments", attemptId, ["comparison", "finish", "one", "--all"], usage],
    ["an extra argument of start", attemptId, ["comparison", "start", "now"], usage],
    ["an extra argument of collect", attemptId, ["comparison", "collect", "now"], usage],
    ["an extra argument of verify", attemptId, ["comparison", "verify", "now"], usage],
    ["check without the packet, or with an option before the packet", attemptId, ["comparison", "check", "--all", "packet.yaml"],
      usage],
    ["an attempt ID with a capital letter", "Comparison-001", ["comparison", "start"],
      "Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as comparison-001."],
  ])("refuses %s before it reads the run", (_name, id, args, message) => {
    const run = runs.copy("published");
    expectRefusal(run, () => passCommand(run, id, args), message);
  }, commandTimeout);

  test.each([["a pattern list", JSON.stringify(["**/component.yaml"])], ["an empty value", ""]])(
    "refuses CHOOM_HIDE_PATHS with %s", (_name, value) => {
      const run = runs.copy("published");
      expectRefusal(run, start(run, { CHOOM_HIDE_PATHS: value }), hideRefusal);
    }, commandTimeout);
});

describe("the leak review in an attempt that hides files", () => {
  // A new copy of the run whose component pass hid the three component.yaml files, after comparison start.
  const startedHidden = (): StageOneRun => {
    const run = copyPassRun(hidden, join(runs.scratch, `hidden-review-${++hiddenCopies}`));
    expect(start(run)().status).toBe(0);
    return run;
  };

  test.each([...Object.keys(componentDeclarations).sort(), "src/plugins/component.yaml"])(
    "refuses a read of %s with the sentence of a path that the inventory does not have", (path) => {
      const run = startedHidden();
      expectRefusal(run, () => passCommand(run, attemptId, ["comparison", "read", path, "1", "2"]),
        `The path ${path} is not a regular file of the inventory, or this attempt hides it.`);
    }, commandTimeout);

  // Only the hidden component.yaml files hold the text component-declaration.
  test("saves a search without a match in a hidden file, with the number of hidden files", () => {
    const run = startedHidden();
    const result = passCommand(run, attemptId, ["comparison", "search", "component-declaration"]);
    expect({ status: result.status, stderr: result.stderr, last: result.stdout.split("\n")[1] }).toEqual({ status: 0, stderr: "",
      last: `The ID of the record is ${attemptId}-search-001. The record holds 0 of 0 matching lines.` });
    const record = savedJson<PassSearch>(run, attemptId, "search-001.json");
    expect({ outcome: record.outcome, hiddenFiles: record.scope.hiddenFiles }).toEqual({ outcome: "no-match", hiddenFiles: 3 });
  }, commandTimeout);

  test("saves a prompt with the paragraph of the three hidden files", () => {
    const run = startedHidden();
    expect(runs.comparison(run, "collect").status).toBe(0);
    const { groups } = savedJson<ComparisonReviewList>(run, attemptId, "leak-groups.json");
    const role = (name: string): number => groups.filter(({ callerRole }) => callerRole === name).length;
    const { runRef } = savedJson<PassAttemptStart>(run, attemptId, "start.json");
    const prompt = readFileSync(join(run.work, "evidence", attemptId, "review-prompt.md"), "utf8");
    expect(prompt).toBe(new LeakReviewPrompt({ runRef, snapshotRef: "snapshot-check", attemptId, groups: groups.length,
      production: role("production"), test: role("test"), other: role("other"),
      componentModelPath: "evidence/components-001/component-model.json", interfaceModelPath: "evidence/interfaces-001/interface-model.json",
      callGraphPath: "evidence/call-graph-001/call-graph.json", hiddenFiles: 3 }).text());
    expect(prompt).toContain("Hidden files in this attempt: 3.");
  }, commandTimeout);
});

describe("the frozen model and the published call graph of comparison start", () => {
  test.each<[string, ComparisonState]>([
    ["right after Stage 1", "stage-1"],
    ["after components finish", "components published"],
    ["after interfaces collect, before interfaces finish", "interfaces collected"],
  ])("refuses a run %s: the model is not frozen, and the run gets no attempt folder", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, start(run), notFrozen);
  }, commandTimeout);

  test.each<[string, ComparisonState]>([
    ["has no call graph attempt", "frozen"],
    ["has a started call graph attempt", "started"],
    ["has a collected call graph attempt that call-graph finish did not publish", "collected"],
  ])("refuses a run with a frozen model that %s, and the run gets no attempt folder", (_name, state) => {
    const run = runs.copy(state);
    expectRefusal(run, start(run), noCallGraph);
  }, commandTimeout);

  test.each<[string, (manifest: Json) => Json]>([
    ["no key callGraph in progress", ({ progress, ...manifest }) => ({ ...manifest, progress: { ...progress as Json, callGraph: undefined } })],
    ["no entry callGraph in passes", ({ passes, ...manifest }) => ({ ...manifest, passes: { ...passes as Json, callGraph: undefined } })],
    ["an entry callGraph without the record", ({ passes, ...manifest }) => ({ ...manifest,
      passes: { ...passes as Json, callGraph: { attemptRef: "call-graph-001" } } })],
  ])("refuses a run.yaml with %s", (_name, change) => {
    const run = runs.copy("published");
    editManifest(run, change);
    expectRefusal(run, start(run), noCallGraph);
  }, commandTimeout);

  test("refuses a run whose interface model changed after the freeze", () => {
    const run = runs.copy("published");
    const ref = "interfaces-001-file@interface-model.json";
    const path = join(run.work, "evidence/interfaces-001/interface-model.json");
    replaceArtifact(run, ref, JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) + "\n");
    expectRefusal(run, start(run), `The interface model ${ref} changed after the freeze of the model.`);
  }, commandTimeout);

  // The check of the frozen model does not read progress.components, and the component model gives the hidden paths.
  test("needs the published component pass after the two checks, with the sentence of the comparison", () => {
    const run = runs.copy("published");
    editManifest(run, ({ progress, ...manifest }) => ({ ...manifest, progress: { ...progress as Json, components: undefined } }));
    expectRefusal(run, start(run), "Run components finish before comparison start: run.yaml names no published component pass.");
  }, commandTimeout);
});

describe("the order of the checks of comparison start", () => {
  test("makes check 4 of the start checks before the check of the frozen model", () => {
    const run = runs.copy("stage-1");
    appendFileSync(join(run.work, "evidence/inventory.json"), " ");
    expectRefusal(run, start(run), "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers.");
  }, commandTimeout);

  test("makes the check of the frozen model before the check of the call graph, and both before check 5", () => {
    const [stageOne, collected, published] = [runs.copy("stage-1"), runs.copy("collected"), runs.copy("published")];
    for (const run of [stageOne, collected, published]) mkdirSync(join(run.work, "evidence", attemptId));
    expectRefusal(stageOne, start(stageOne), notFrozen);
    expectRefusal(collected, start(collected), noCallGraph);
    expectRefusal(published, start(published), `The attempt folder evidence/${attemptId} already exists.`);
  }, commandTimeout);
});
