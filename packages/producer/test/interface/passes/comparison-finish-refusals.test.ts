import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { stringify } from "yaml";
import type { ComparisonReviewPacket } from "../../../src/generated/contracts.ts";
import type { CommandResult } from "../../support/commands.ts";
import { ComparisonPassRun } from "../../support/comparison-pass-run.ts";
import { reviewCall } from "../../support/component-review.ts";
import { leakReview, saveLeakReviewRecords } from "../../support/leak-review-run.ts";
import { editArtifact, editManifest, passCommand, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// The refusals of comparison finish (CR-006, pass 5, tickets L6 and L7) on copies of one pass run
// of the seeded repository after comparison collect, a read of the three files of the leak
// review and the search of formatLine: each of the five checks of finish after the two checks of
// the comparison, the review folder, whose rules are those of the component pass. Each refusal
// prints one sentence, or the problems of the packet, and changes no file of the run. A run has
// one published comparison: a new attempt can start and collect, and finish refuses it.
type Json = Record<string, unknown>;

const runs = new ComparisonPassRun("comparison collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const refs = { interfaces: "interfaces-001-file@interface-model.json", freeze: "interfaces-001-file@freeze.json",
  callGraph: "call-graph-001-file@call-graph.json", scope: "components-001-file@scope.json" };
const notCollected = (name: string): string => `Run comparison collect before comparison finish: the attempt ${attemptId} has no ${name}.`;
const notMade = (name: string, record: string): string => `The file evidence/${attemptId}/${name} is not the ${record} that ` +
  "comparison collect makes from the records of the run.";
const publishedRun = "The run already has a published comparison.";
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const recordPath = (run: StageOneRun, ref: string): string => join(run.work, "evidence", ...ref.split("-file@"));
const finish = (run: StageOneRun, ...args: string[]) => (): CommandResult => runs.comparison(run, "finish", {}, ...args);
// The same JSON record without the indent: other bytes with the same values.
const compact = (path: string): string => JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) + "\n";
// Saves the record `ref` as JSON without the indent, with its SHA-256 in run.yaml.
const reformat = (run: StageOneRun, ref: string): void => replaceArtifact(run, ref, compact(recordPath(run, ref)));
// A review folder of the reviewed packet after a change to the packet, and to the other files of the review.
const reviewOf = (change: (packet: ComparisonReviewPacket) => unknown, files: Partial<Record<"response" | "call", string>> = {}):
  string => runs.reviewFolder({ ...leakReview(change(runs.packet()) as object), ...files });

describe("checks 1 and 2 of comparison finish: the records of collect and no published comparison", () => {
  test.each<[string, (run: StageOneRun) => void, (run: StageOneRun) => string]>([
    ["has no comparison.json", (run) => rmSync(attemptFile(run, "comparison.json")), () => notCollected("comparison.json")],
    ["has no leak-groups.json", (run) => rmSync(attemptFile(run, "leak-groups.json")), () => notCollected("leak-groups.json")],
    ["has no review-prompt.md", (run) => rmSync(attemptFile(run, "review-prompt.md")), () => notCollected("review-prompt.md")],
    ["is in a run with comparison: complete", (run) => editManifest(run, (manifest) => ({ ...manifest,
      progress: { ...manifest.progress as Json, comparison: "complete" } })), () => publishedRun],
    ["is in a run whose passes name a comparison", (run) => editManifest(run, (manifest) => ({ ...manifest,
      passes: { ...manifest.passes as Json, comparison: { attemptRef: "comparison-000", recordRef: "comparison-000-file@x.json" } } })),
    () => publishedRun],
    ["is registered in run.yaml", (run) => editArtifact(run, `${attemptId}-file@start.json`, () =>
      ({ path: `evidence/${attemptId}/start.json`, sha256: "0".repeat(64) })), () => `The attempt ${attemptId} is published. Start a new attempt.`],
    ["is in a run with the publication lock", (run) => mkdirSync(join(run.work, ".app-a-publish.lock")),
      (run) => `Another publication owns the lock or cleanup is pending: ${join(run.work, ".app-a-publish.lock")}`],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = runs.copy("comparison collected");
    change(run);
    expectRefusal(run, finish(run, runs.reviewFolder()), message(run));
  }, commandTimeout);

  test("refuses a second finish of the published attempt", () => {
    const run = runs.copy("comparison collected");
    expect(finish(run, runs.reviewFolder())().status).toBe(0);
    expectRefusal(run, finish(run, runs.reviewFolder()), publishedRun);
  }, commandTimeout);

  // comparison start and collect do not refuse a new attempt in a run that has a published comparison.
  test("lets a new attempt start and collect after the publication, and refuses to publish a second comparison", () => {
    const run = runs.copy("comparison collected");
    expect(finish(run, runs.reviewFolder())().status).toBe(0);
    const other = "comparison-002";
    for (const action of ["start", "collect"]) expect(passCommand(run, other, ["comparison", action])).toMatchObject({ status: 0, stderr: "" });
    const { reads, search } = saveLeakReviewRecords(run, other);
    expect([...Object.values(reads), search]).toEqual([...[1, 2, 3].map((number) => `${other}-read-00${number}`), `${other}-search-001`]);
    expectRefusal(run, () => passCommand(run, other, ["comparison", "finish", runs.reviewFolder()]), publishedRun);
  }, commandTimeout);
});

describe("check 3 of comparison finish: the comparison record and the review list that the tool makes again", () => {
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["comparison.json changed after collect", (run) => writeFileSync(attemptFile(run, "comparison.json"),
      compact(attemptFile(run, "comparison.json"))), notMade("comparison.json", "comparison record")],
    ["leak-groups.json changed after collect", (run) => writeFileSync(attemptFile(run, "leak-groups.json"),
      compact(attemptFile(run, "leak-groups.json"))), notMade("leak-groups.json", "review list")],
    ["the call graph changed after collect, with its SHA-256 in run.yaml", (run) => reformat(run, refs.callGraph),
      notMade("comparison.json", "comparison record")],
    ["the scope list changed after collect, with its SHA-256 in run.yaml", (run) => reformat(run, refs.scope),
      notMade("comparison.json", "comparison record")],
  ])("refuses an attempt when %s", (_name, change, message) => {
    const run = runs.copy("comparison collected");
    change(run);
    expectRefusal(run, finish(run, runs.reviewFolder()), message);
  }, commandTimeout);

  test("refuses a run whose interface model changed after the freeze, before each other check", () => {
    const run = runs.copy("comparison collected");
    reformat(run, refs.interfaces);
    rmSync(attemptFile(run, "comparison.json"));
    expectRefusal(run, finish(run, runs.reviewFolder()), `The interface model ${refs.interfaces} changed after the freeze of the model.`);
  }, commandTimeout);

  // The check of the frozen model finds no difference when the freeze record names the new bytes, but the comparison of the
  // run then has another record: the SHA-256 of the interface model is one of its inputs.
  test("refuses a run whose interface model and freeze record changed together after collect", () => {
    const run = runs.copy("comparison collected");
    reformat(run, refs.interfaces);
    const model = readFileSync(recordPath(run, refs.interfaces));
    const freeze = JSON.parse(readFileSync(recordPath(run, refs.freeze), "utf8")) as { records: Json[] };
    replaceArtifact(run, refs.freeze, JSON.stringify({ ...freeze, records: freeze.records.map((record) =>
      (record.ref === refs.interfaces ? { ...record, sha256: sha256(model) } : record)) }, null, 2) + "\n");
    expectRefusal(run, finish(run, runs.reviewFolder()), notMade("comparison.json", "comparison record"));
  }, commandTimeout);
});

describe("checks 4 and 5 of comparison finish: the packet, the response and the call record", () => {
  test("prints the problems of a packet as comparison check does without an option", () => {
    const run = runs.copy("comparison collected");
    const groups = Array.from({ length: 23 }, (_, index) => `${attemptId}-leak-${index + 10}`);
    const folder = reviewOf((packet) => ({ ...packet, notExplained: [{ groups: [`${attemptId}-leak-3`, ...groups], reason: "None." }] }));
    expectRefusal(run, finish(run, folder), [...groups.slice(0, 20).map((group) => `The entry 1 of notExplained names ${group}, ` +
      "which is not a leak group of this attempt."), "The packet has 3 more problems."].join("\n"));
  }, commandTimeout);

  test.each<[string, Partial<Record<"response" | "call", string>>, string]>([
    ["a response with a hidden reasoning block", { response: "<thinking>\nMake formatLine public.\n</thinking>\n\nDone.\n" },
      "llm-response.md contains a hidden reasoning block. Save only the visible response."],
    ["a call record without a date", { call: stringify({ ...reviewCall, date: "" }) },
      "Record LLM provider, model, date and settings; use unknown for unavailable metadata."],
    ["an empty response", { response: "" }, "Empty review packet file."],
  ])("refuses a review folder with %s", (_name, files, message) => {
    const run = runs.copy("comparison collected");
    expectRefusal(run, finish(run, reviewOf((packet) => packet, files)), message);
  }, commandTimeout);

  // Ticket L7: finish reads the classes of the frozen interface model and the search records of the attempt for checks 9 and 10.
  test("prints the problems of checks 9 and 10", () => {
    const run = runs.copy("comparison collected");
    const folder = reviewOf((packet) => ({ ...packet, explanations: [{ ...packet.explanations[0], publicMember: "src/billing/invoice.ts#Row" },
      { ...packet.explanations[1], searchRefs: [`${attemptId}-search-002`] }] }));
    expectRefusal(run, finish(run, folder), ["The entry 1 of explanations names the public member src/billing/invoice.ts#Row, which " +
      "has the class internal.", `The entry 2 of explanations cites ${attemptId}-search-002, which is not a search record of this ` +
      "attempt."].join("\n"));
  }, commandTimeout);

  test("refuses an attempt whose search-001.json is not a search record of the attempt, before the packet", () => {
    const run = runs.copy("comparison collected");
    const path = attemptFile(run, "search-001.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as Json, id: `${attemptId}-search-009` }));
    expectRefusal(run, finish(run, reviewOf((packet) => ({ ...packet, explanations: [] }))),
      `evidence/${attemptId}/search-001.json is not a search record of the attempt ${attemptId}.`);
  }, commandTimeout);

  test("checks the packet before the response", () => {
    const run = runs.copy("comparison collected");
    const folder = reviewOf((packet) => ({ ...packet, explanations: [] }), { response: "" });
    expectRefusal(run, finish(run, folder), [1, 2].map((number) => `The leak group ${attemptId}-leak-${number} has no explanation, ` +
      "and no entry of notExplained names it.").join("\n"));
  }, commandTimeout);
});

// The rules of the review folder are those of the component pass. comparison-start.test.ts has the arguments of finish.
describe("the review folder of comparison finish", () => {
  test.each<[string, (run: StageOneRun) => string, (folder: string) => string]>([
    ["in the run folder", (run) => {
      mkdirSync(join(run.work, "review"));
      return join(run.work, "review");
    }, (folder) => `The review folder ${folder} is in the run folder. Use a folder outside the run folder.`],
    ["without llm-call.yaml", () => {
      const folder = runs.reviewFolder();
      rmSync(join(folder, "llm-call.yaml"));
      return folder;
    }, () => "The review folder has no regular file llm-call.yaml."],
    ["at a relative path", () => relative(process.cwd(), runs.reviewFolder()),
      (folder) => `The review folder ${folder} is not an absolute path.`],
  ])("refuses a review folder %s", (_name, make, message) => {
    const run = runs.copy("comparison collected");
    const folder = make(run);
    expectRefusal(run, finish(run, folder), message(folder));
  }, commandTimeout);
});
