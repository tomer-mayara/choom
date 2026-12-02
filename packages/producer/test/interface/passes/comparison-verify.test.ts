import { describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { ComparisonPassRun } from "../../support/comparison-pass-run.ts";
import { commandOutcome, comparisonUsage, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// comparison verify (CR-006, pass 5, tickets L6 and L7) on copies of one pass run of the seeded
// repository whose comparison comparison finish published from the reviewed leak review packet:
// the line, the registered files of the attempt, the comparison record and the review list that
// the tool makes again, the search records, the saved packet and the saved leak review. Then the
// actions that a published attempt refuses or still runs.
type Json = Record<string, unknown>;

const runs = new ComparisonPassRun("comparison published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
// start.json, comparison.json, leak-groups.json, review-prompt.md, three read records, the search record (ticket L7) and the
// four files of finish.
const verified = `Verified the comparison of ${attemptId}: 12 registered files, and the 3 frozen records have their SHA-256.\n`;
const ref = (name: string): string => `${attemptId}-file@${name}`;
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const verify = (run: StageOneRun, ...args: string[]) => () => runs.comparison(run, "verify", {}, ...args);
// Saves the record of the attempt with the name as JSON without the indent, with its SHA-256 in run.yaml.
const compactRecord = (run: StageOneRun, name: string): void => replaceArtifact(run, ref(name),
  JSON.stringify(JSON.parse(readFileSync(attemptFile(run, name), "utf8"))) + "\n");
const notMade = (name: string, record: string): string => `The file evidence/${attemptId}/${name} is not the ${record} that ` +
  "comparison collect makes from the records of the run.";

describe("comparison verify", () => {
  test("checks the published comparison, prints one line and changes no file", () => {
    const run = runs.copy("comparison published");
    expect(commandOutcome(run, verify(run))).toEqual({ status: 0, stdout: verified, stderr: "", changedRun: false });
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a run without the published comparison", (run) => editManifest(run, ({ passes, progress, ...manifest }) => ({ ...manifest,
      progress: { ...progress as Json, comparison: undefined }, passes: { ...passes as Json, comparison: undefined } })),
    `The run has no published comparison of the attempt ${attemptId}.`],
    ["a file of the attempt that run.yaml does not register", (run) => writeFileSync(attemptFile(run, "notes.md"), "Notes.\n"),
      `The file evidence/${attemptId}/notes.md is not registered in run.yaml.`],
    ["a changed packet without its SHA-256 in run.yaml", (run) => appendFileSync(attemptFile(run, "packet.yaml"), "# A later change.\n"),
      `The artifact ${ref("packet.yaml")} (evidence/${attemptId}/packet.yaml) does not have the SHA-256 that run.yaml registers.`],
    ["a saved packet with a problem, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, ref("packet.yaml"),
      stringify({ ...runs.packet(), notExplained: [] })), `The leak group ${attemptId}-leak-3 has no explanation, and no entry of ` +
      "notExplained names it."],
    ["a saved leak review that the saved packet does not give, with its SHA-256 in run.yaml", (run) => compactRecord(run,
      "leak-review.json"), `The saved leak-review.json of the attempt ${attemptId} is not the leak review that the tool makes from ` +
      "the saved packet."],
    ["a saved comparison record with other bytes, with its SHA-256 in run.yaml", (run) => compactRecord(run, "comparison.json"),
      notMade("comparison.json", "comparison record")],
    ["a saved review list with other bytes, with its SHA-256 in run.yaml", (run) => compactRecord(run, "leak-groups.json"),
      notMade("leak-groups.json", "review list")],
    ["a search record of another attempt, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, ref("search-001.json"),
      JSON.stringify({ ...JSON.parse(readFileSync(attemptFile(run, "search-001.json"), "utf8")) as Json, attemptId: "comparison-002" })),
    `evidence/${attemptId}/search-001.json is not a search record of the attempt ${attemptId}.`],
    ["a call graph that changed after the publication, with its SHA-256 in run.yaml", (run) => replaceArtifact(run,
      "call-graph-001-file@call-graph.json", JSON.stringify(JSON.parse(readFileSync(join(run.work, "evidence/call-graph-001/" +
        "call-graph.json"), "utf8"))) + "\n"), notMade("comparison.json", "comparison record")],
    ["an interface model that changed after the freeze", (run) => replaceArtifact(run, "interfaces-001-file@interface-model.json",
      JSON.stringify(JSON.parse(readFileSync(join(run.work, "evidence/interfaces-001/interface-model.json"), "utf8"))) + "\n"),
    "The interface model interfaces-001-file@interface-model.json changed after the freeze of the model."],
    ["a run.yaml that names no published call graph", (run) => editManifest(run, ({ passes, ...manifest }) => ({ ...manifest,
      passes: { ...passes as Json, callGraph: undefined } })),
    "Run call-graph finish before comparison verify: run.yaml names no published call graph."],
  ])("refuses %s, and changes nothing", (_name, change, message) => {
    const run = runs.copy("comparison published");
    change(run);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);

  test("refuses an argument with the usage", () => {
    const run = runs.copy("comparison published");
    expectRefusal(run, verify(run, "now"), comparisonUsage);
  }, commandTimeout);

  test("refuses an attempt whose comparison the run did not publish", () => {
    const run = runs.copy("comparison collected");
    expectRefusal(run, verify(run), `The run has no published comparison of the attempt ${attemptId}.`);
  }, commandTimeout);
});

describe("a published attempt of the comparison", () => {
  test.each([[["read", "src/orders/orders.ts", "1", "19"]], [["search", "formatLine"]], [["collect"]]])(
    "is closed: comparison %p refuses it and saves no file", ([name = "", ...args]: string[]) => {
      const run = runs.copy("comparison published");
      expectRefusal(run, () => runs.comparison(run, name, {}, ...args), `The attempt ${attemptId} is published. Start a new attempt.`);
    }, commandTimeout);

  test("still takes comparison check of a packet", () => {
    const run = runs.copy("comparison published");
    expect(commandOutcome(run, () => runs.comparison(run, "check", {}, join(runs.reviewFolder(), "packet.yaml")))).toEqual({
      status: 0, stderr: "", changedRun: false, stdout: "The packet has no problem: 3 leak groups with 1 leak, 1 interface too " +
        "narrow, 0 wrong owner, 0 unclear and 1 not explained.\n" });
  }, commandTimeout);
});
