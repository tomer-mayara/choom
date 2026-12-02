import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewBuilder } from "../../../src/comparison-review.ts";
import type { ComparisonReview, ComparisonReviewPacket, ComponentModel, InterfaceModel, RunManifest }
  from "../../../src/generated/contracts.ts";
import { seededLeakGroups, wrongOwnerLeakPacket } from "../../fixtures/passes/leak-review-packet.ts";
import type { CommandResult } from "../../support/commands.ts";
import { ComparisonPassRun } from "../../support/comparison-pass-run.ts";
import { leakReview } from "../../support/leak-review-run.ts";
import { folderState } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// comparison finish (CR-006, pass 5, tickets L6 and L7) on copies of one pass run of the seeded
// repository after comparison collect, a read of the three files of the leak review and the
// search of formatLine: the published comparison of the reviewed leak review packet, the four
// saved files with the leak review, the three changed fields of run.yaml, the frozen model that
// does not change, and a second finish after a stop. The reviewed packet gives two proposals:
// use Item in place of Row (ticket L7), and make formatLine public.
// comparison-finish-refusals.test.ts has the refusals.
const runs = new ComparisonPassRun("comparison collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const published = `Published the comparison of ${attemptId}: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, ` +
  "0 unclear and 1 not explained, and 2 proposals. Run comparison verify.\n";
const reviewRef = `${attemptId}-file@leak-review.json`;
const savedNames = ["packet.yaml", "llm-response.md", "llm-call.yaml", "leak-review.json"];
// The records of the frozen model, of the call graph and of the comparison, by their paths in the run.
const frozenPaths = ["evidence/components-001/component-model.json", "evidence/interfaces-001/surface.json",
  "evidence/interfaces-001/interface-model.json", "evidence/interfaces-001/freeze.json", "evidence/call-graph-001/call-graph.json"];
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const manifest = (run: StageOneRun): RunManifest => parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
const finish = (run: StageOneRun, folder: string): CommandResult => runs.comparison(run, "finish", {}, folder);
const savedJson = <Saved>(run: StageOneRun, path: string): Saved => JSON.parse(readFileSync(join(run.work, path), "utf8")) as Saved;

// The four files that finish saves for a packet, by name: the three files of the review folder and the leak review that the
// tool makes from the packet and the review list of the seeded repository.
function savedFiles(packet: ComparisonReviewPacket): Record<string, string> {
  const review = leakReview(packet);
  return { "packet.yaml": review.packet, "llm-response.md": review.response, "llm-call.yaml": review.call,
    "leak-review.json": new LeakReviewBuilder({ packet, groups: seededLeakGroups, refs: { packetRef: `${attemptId}-file@packet.yaml`,
      comparisonRef: `${attemptId}-file@comparison.json`, listRef: `${attemptId}-file@leak-groups.json` } }).text() };
}
const savedTexts = (run: StageOneRun): Record<string, string> =>
  Object.fromEntries(savedNames.map((name) => [name, readFileSync(attemptFile(run, name), "utf8")]));

describe("comparison finish", () => {
  test("publishes the reviewed packet: it prints one line and saves the review folder and the leak review", () => {
    const run = runs.copy("comparison collected");
    expect(outcome(finish(run, runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    expect(savedTexts(run)).toEqual(savedFiles(runs.packet()));
    const review = savedJson<ComparisonReview>(run, `evidence/${attemptId}/leak-review.json`);
    expect(schemas.compile({ $ref: "ComparisonReview.json" })(review)).toBe(true);
    expect({ groups: review.groups.map(({ group, selection, publicMember, searchRefs }) => [group, selection, publicMember, searchRefs]),
      proposals: review.proposals }).toEqual({
      groups: [[`${attemptId}-leak-1`, "leak", "src/billing/invoice.ts#Item", []],
        [`${attemptId}-leak-2`, "interface-too-narrow", null, [`${attemptId}-search-001`]],
        [`${attemptId}-leak-3`, "not-explained", null, []]],
      proposals: [{ id: `${attemptId}-proposal-1`, kind: "use-public", groupRefs: [`${attemptId}-leak-1`],
        member: "src/billing/invoice.ts#Row", publicMember: "src/billing/invoice.ts#Item", paths: [], from: null, to: null },
      { id: `${attemptId}-proposal-2`, kind: "make-public", groupRefs: [`${attemptId}-leak-2`],
        member: "src/billing/invoice.ts#formatLine", publicMember: null, paths: [], from: null, to: null }] });
  }, commandTimeout);

  test("changes three fields of run.yaml, registers each file of the attempt and writes run.yaml through a new file", () => {
    const run = runs.copy("comparison collected");
    const before = manifest(run);
    const beforeFiles = new Map(folderState(run.work));
    expect(outcome(finish(run, runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    const after = manifest(run);
    expect(schemas.compile({ $ref: "RunManifest.json" })(after)).toBe(true);
    const names = readdirSync(join(run.work, "evidence", attemptId)).sort();
    expect(names).toEqual(["comparison.json", "leak-groups.json", "leak-review.json", "llm-call.yaml", "llm-response.md",
      "packet.yaml", "read-001.json", "read-002.json", "read-003.json", "review-prompt.md", "search-001.json", "start.json"]);
    const registered = names.map((name): [string, { path: string; sha256: string }] => [`${attemptId}-file@${name}`,
      { path: `evidence/${attemptId}/${name}`, sha256: sha256(readFileSync(attemptFile(run, name))) }]);
    expect(after).toEqual({ ...before, progress: { ...before.progress, comparison: "complete" },
      passes: { ...before.passes, comparison: { attemptRef: attemptId, recordRef: reviewRef } },
      artifacts: { ...before.artifacts, ...Object.fromEntries(registered) } });
    // The keys of run.yaml keep their order. Only run.yaml and the four saved files changed, and no lock or temporary file stays.
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(folderState(run.work).flatMap(([path, state]) => (beforeFiles.get(path) === state ? [] : [path]))).toEqual(
      [...savedNames.map((name) => `evidence/${attemptId}/${name}`).sort(), "run.yaml"]);
  }, commandTimeout);

  // The packet of the wrong owner names no public member, so it gives no use-public proposal.
  test("changes no record of the frozen model: formatLine is still internal, and the model still gives refunds.ts to Orders", () => {
    const run = runs.copy("comparison collected");
    const before = frozenPaths.map((path) => readFileSync(join(run.work, path), "utf8"));
    const folder = runs.reviewFolder(leakReview(wrongOwnerLeakPacket({ attemptId, snapshotRef: "snapshot-check" }, runs.records)));
    expect(outcome(finish(run, folder))).toEqual({ status: 0, stderr: "", stdout: `Published the comparison of ${attemptId}: 3 leak ` +
      "groups with 0 leak, 1 interface too narrow, 1 wrong owner, 0 unclear and 1 not explained, and 2 proposals. Run comparison " +
      "verify.\n" });
    expect(savedJson<ComparisonReview>(run, `evidence/${attemptId}/leak-review.json`).proposals.map(({ kind, member, publicMember,
      paths, from, to }) => ({ kind, member, publicMember, paths, from, to }))).toEqual([
      { kind: "change-owner", member: null, publicMember: null, paths: ["src/orders/refunds.ts"], from: "orders", to: "billing" },
      { kind: "make-public", member: "src/billing/invoice.ts#formatLine", publicMember: null, paths: [], from: null, to: null }]);
    expect(frozenPaths.map((path) => readFileSync(join(run.work, path), "utf8"))).toEqual(before);
    expect(savedJson<InterfaceModel>(run, frozenPaths[2] as string).members.find(({ id }) => id.endsWith("#formatLine"))?.class)
      .toBe("internal");
    expect(savedJson<ComponentModel>(run, frozenPaths[0] as string).files.find(({ path }) => path === "src/orders/refunds.ts")?.owner)
      .toBe("orders");
  }, commandTimeout);
});

describe("a second comparison finish after a stop", () => {
  test.each([["one saved file", ["packet.yaml"]], ["the leak review", ["leak-review.json"]], ["the four saved files", savedNames]])(
    "keeps %s with the same bytes and completes the publication", (_name, names) => {
      const run = runs.copy("comparison collected");
      const files = savedFiles(runs.packet());
      for (const name of names) writeFileSync(attemptFile(run, name), files[name] as string);
      expect(outcome(finish(run, runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
      expect(savedTexts(run)).toEqual(files);
      expect(manifest(run).passes?.comparison).toEqual({ attemptRef: attemptId, recordRef: reviewRef });
    }, commandTimeout);

  test.each(savedNames)("refuses a saved %s with other bytes, and changes nothing", (name) => {
    const run = runs.copy("comparison collected");
    const files = savedFiles(runs.packet());
    writeFileSync(attemptFile(run, "packet.yaml"), files["packet.yaml"] as string);
    writeFileSync(attemptFile(run, name), (files[name] as string) + "\n");
    expectRefusal(run, () => finish(run, runs.reviewFolder()), `The attempt ${attemptId} already has ${name} with other bytes.`);
  }, commandTimeout);
});
