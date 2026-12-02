import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse, stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { RunManifest, SaveRecord } from "../../../src/generated/contracts.ts";
import type { CommandResult } from "../../support/commands.ts";
import { editArtifact, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import { seededReport } from "../../support/report-text.ts";
import { candidateNames, SavePassRun } from "../../support/save-pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// save collect (CR-006, tickets S1 and S3) on copies of one pass run of the seeded repository
// after save start. collect makes the checks of save start again, refuses a published attempt and
// an attempt that has one of its six files, reads the eleven records of the run and the read
// records of the scope notes with their SHA-256, and saves the candidates of the four fixed files,
// not-assessed.json and save.json. The candidate of the report is the report of the other three
// candidates. collect makes the six files before it saves one, so a refusal saves no file. The
// same records give the same bytes. save-readers.test.ts has the candidates of the seeded
// repository in the readers of the viewer.
type Json = Record<string, unknown>;

const runs = new SavePassRun("save started");
const { attemptId } = runs;
const commandTimeout = 60_000;
const folder = `evidence/${attemptId}`;
const names = [...Object.values(candidateNames), "not-assessed.json", "save.json"];
const lines = [
  "Saved evidence/save-001/baseline.candidate.yaml: 4 components, 4 interfaces with 14 entries, 17 operations and 11 accesses.",
  "Saved evidence/save-001/discovery.candidate.yaml: 5 questions and 6 gaps.",
  "Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 1 split candidate and 2 proposals.",
  "Saved evidence/save-001/report.candidate.md: the report of 4 components, in 179 lines.",
  "Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.",
];
const schema = (name: string) => addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: `${name}.json` });
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const collect = (run: StageOneRun) => (): CommandResult => runs.save(run, "collect");
const saved = (run: StageOneRun, name: string): Buffer => readFileSync(join(run.work, folder, name));
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const manifest = (run: StageOneRun): RunManifest => parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;

describe("save collect", () => {
  test("saves the six files and prints the five lines", () => {
    const run = runs.copy("save started");
    expect(outcome(collect(run)())).toEqual({ status: 0, stdout: lines.join("\n") + "\n", stderr: "" });
    expect(readdirSync(join(run.work, folder)).sort()).toEqual([...names, "start.json"].sort());
    const record = JSON.parse(saved(run, "save.json").toString("utf8")) as SaveRecord;
    expect(saved(run, "save.json").toString("utf8")).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(schema("SaveRecord")(record)).toBe(true);
    expect(schema("SaveNotAssessed")(JSON.parse(saved(run, "not-assessed.json").toString("utf8")))).toBe(true);
    expect(record.candidates.map(({ kind, name, fixedPath, sha256: digest }) => [kind, name, fixedPath, digest])).toEqual([
      ["baseline", "baseline.candidate.yaml", "baselines/baseline-check/baseline.yaml", sha256(saved(run, "baseline.candidate.yaml"))],
      ["discovery", "discovery.candidate.yaml", "runs/run-check/discovery.yaml", sha256(saved(run, "discovery.candidate.yaml"))],
      ["findings", "findings.candidate.yaml", "runs/run-check/findings.yaml", sha256(saved(run, "findings.candidate.yaml"))],
      ["report", "report.candidate.md", "runs/run-check/report.md", sha256(saved(run, "report.candidate.md"))]]);
  }, commandTimeout);

  // fixed-report.md has the two values that change with each run as marks: the SHA-256 of the baseline candidate, and the
  // inventory digest of the run, the SHA-256 of the inventory that run.yaml registers.
  test("saves the report of the seeded repository: fixed-report.md with the two values of the run", () => {
    const run = runs.copy("save started");
    expect(collect(run)().status).toBe(0);
    const { snapshot, artifacts } = manifest(run);
    const text = saved(run, "report.candidate.md").toString("utf8");
    expect(text).toBe(seededReport({ baseline: sha256(saved(run, "baseline.candidate.yaml")),
      inventory: artifacts[snapshot.inventoryRef]?.sha256 ?? "" }));
    expect(text.split("\n")).toHaveLength(180);
  }, commandTimeout);

  // After the eleven records, the first read record of each component, in the order of the components: Billing, Orders,
  // Reporting and Plugins.
  test("names the eleven records and the read records of the scope notes with the SHA-256 that run.yaml registers", () => {
    const run = runs.copy("save started");
    expect(collect(run)().status).toBe(0);
    const { inputs } = JSON.parse(saved(run, "save.json").toString("utf8")) as SaveRecord;
    const { artifacts } = manifest(run);
    expect(inputs.map(({ kind, ref }) => [kind, ref])).toEqual([["stage-1-inputs", "s1-file@evidence%2Fstage1-inputs.json"],
      ["stage-1-discovery", "discovery-001"], ["inventory", "inventory-001"], ["model-freeze", "interfaces-001-file@freeze.json"],
      ["component-model", "components-001-file@component-model.json"], ["surface-inventory", "interfaces-001-file@surface.json"],
      ["interface-model", "interfaces-001-file@interface-model.json"], ["scope-list", "components-001-file@scope.json"],
      ["call-graph", "call-graph-001-file@call-graph.json"], ["comparison", "comparison-001-file@comparison.json"],
      ["leak-review", "comparison-001-file@leak-review.json"],
      ...["001", "004", "007", "006"].map((number) => ["read-record", `components-001-file@read-${number}.json`])]);
    expect(inputs.map(({ ref, sha256: digest }) => artifacts[ref]?.sha256 === digest)).toEqual(inputs.map(() => true));
  }, commandTimeout);

  test("gives the numbers of the seeded repository in save.json", () => {
    const run = runs.copy("save started");
    expect(collect(run)().status).toBe(0);
    const { baseline, discovery, findings } = JSON.parse(saved(run, "save.json").toString("utf8")) as SaveRecord;
    expect({ ...baseline, reviewBytes: undefined }).toEqual({ id: "baseline-check", components: 4, interfaces: 4, entries: 14,
      documentedEntries: 14, publicOperations: 14, privateOperations: 3, units: 8, accesses: { leakSites: { kept: 4, total: 5 },
        useGroups: { kept: 6, total: 6 }, unownedUses: { kept: 1, total: 1 }, mergedSites: 1 }, sourceNotes: 18, reviewBytes: undefined });
    const review = (parse(saved(run, "baseline.candidate.yaml").toString("utf8")) as { boundaryReview: unknown }).boundaryReview;
    expect(baseline.reviewBytes).toBe(Buffer.byteLength(JSON.stringify(review)));
    // The question of Stage 1 and a question for each of the three leak groups and the split candidate (ticket S2).
    expect(discovery).toEqual({ questions: 5, gaps: 6, madeQuestions: 4, madeGaps: 4 });
    expect(findings).toEqual({ leakGroups: 3, splitCandidates: 1, proposals: 2 });
    // The report has no numbers in save.json (ticket S3).
    expect(Object.keys(JSON.parse(saved(run, "save.json").toString("utf8")) as SaveRecord)).toEqual(["formatVersion", "attemptId",
      "snapshotRef", "inputs", "candidates", "baseline", "discovery", "findings", "limits"]);
  }, commandTimeout);

  test("gives the same bytes in a second copy of the run", () => {
    const [first, second] = [runs.copy("save started"), runs.copy("save started")];
    expect([collect(first)().status, collect(second)().status]).toEqual([0, 0]);
    for (const name of names) expect(saved(second, name).equals(saved(first, name))).toBe(true);
  }, commandTimeout * 2);
});

describe("the refusals of save collect", () => {
  test("refuses an attempt without start.json and an attempt of another command", () => {
    const fresh = runs.copy("comparison published");
    expectRefusal(fresh, collect(fresh), `The attempt ${attemptId} has no start.json.`);
    const other = runs.copy("save started");
    const path = join(other.work, folder, "start.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"command": "save"', '"command": "comparison"'));
    expectRefusal(other, collect(other), `The attempt ${attemptId} is an attempt of comparison, not of save.`);
  }, commandTimeout);

  test.each<[string, (manifest: Json) => Json, string]>([
    ["no published comparison", ({ progress, ...rest }) => ({ ...rest, progress: { ...progress as Json, comparison: undefined } }),
      "Run comparison finish before save collect: run.yaml names no published comparison."],
    ["no published call graph", ({ passes, ...rest }) => ({ ...rest, passes: { ...passes as Json, callGraph: undefined } }),
      "Run call-graph finish before save collect: run.yaml names no published call graph."],
    ["a findingsRef", (value) => ({ ...value, findingsRef: "save-001-findings" }),
      "The run run-check is complete: run.yaml names its fixed files."],
    ["a reportRef", (value) => ({ ...value, reportRef: "save-001-report" }),
      "The run run-check is complete: run.yaml names its fixed files."],
    ["a reference baseline", (value) => ({ ...value, referenceBaseline: { artifactRef: "reference-baseline-001", sha256: "0".repeat(64) } }),
      "The save pass has no support for a reference baseline, and the run run-check names one."],
  ])("makes the checks of save start again: refuses a run.yaml with %s", (_name, change, message) => {
    const run = runs.copy("save started");
    editManifest(run, change);
    expectRefusal(run, collect(run), message);
  }, commandTimeout);

  test("refuses a published attempt", () => {
    const run = runs.copy("save started");
    editArtifact(run, `${attemptId}-file@start.json`, () => ({ path: `${folder}/start.json`, sha256: sha256(saved(run, "start.json")) }));
    expectRefusal(run, collect(run), `The attempt ${attemptId} is published. Start a new attempt.`);
  }, commandTimeout);

  test.each(names)("refuses an attempt that has %s, and saves no other file", (name) => {
    const run = runs.copy("save started");
    writeFileSync(join(run.work, folder, name), "{}\n");
    expectRefusal(run, collect(run), `The attempt ${attemptId} already has ${name}.`);
  }, commandTimeout);
});

describe("the records that save collect reads", () => {
  test("refuses a comparison record that does not name the call graph of the run with its SHA-256", () => {
    const run = runs.copy("save started");
    const path = join(run.work, "evidence/call-graph-001/call-graph.json");
    replaceArtifact(run, "call-graph-001-file@call-graph.json", JSON.stringify(JSON.parse(readFileSync(path, "utf8"))) + "\n");
    expectRefusal(run, collect(run), "The comparison record comparison-001-file@comparison.json does not name the record " +
      "call-graph-001-file@call-graph.json with its SHA-256.");
  }, commandTimeout);

  test.each<[string, string, string]>([
    ["the Stage 1 inputs record", "s1-file@evidence%2Fstage1-inputs.json",
      "The record s1-file@evidence%2Fstage1-inputs.json is not the inputs record of Stage 1 of the run run-check."],
    ["the Stage 1 discovery result", "discovery-001", "The record discovery-001 is not the discovery result of Stage 1 of the run run-check."],
    ["the comparison record", "comparison-001-file@comparison.json",
      "The record comparison-001-file@comparison.json is not a comparison record of the snapshot snapshot-check."],
    ["the leak review", "comparison-001-file@leak-review.json",
      "The record comparison-001-file@leak-review.json is not a leak review of the snapshot snapshot-check."],
    ["the first read record of a component", "components-001-file@read-001.json",
      "The record components-001-file@read-001.json is not a read record of the attempt components-001."],
  ])("refuses %s in another form, with the sentence of its kind", (_name, ref, message) => {
    const run = runs.copy("save started");
    replaceArtifact(run, ref, "{}\n");
    expectRefusal(run, collect(run), message);
  }, commandTimeout);

  // Ticket S4: the findings record has the unbound call sites of each reason from unboundCounts of the call graph record. collect
  // reads them with the call graph, before it compares the records that the comparison record names.
  test.each<[string, (entries: Json[]) => unknown]>([
    ["no unboundCounts", () => undefined],
    ["unboundCounts without its last reason", (entries) => entries.slice(0, -1)],
    ["the reasons of unboundCounts in another order", ([first, second, ...others]) => [second, first, ...others]],
    ["an entry of unboundCounts without its number of saved sites", (entries) => entries.map(({ saved: _saved, ...entry }) => entry)],
  ])("refuses a call graph with %s, with the sentence of a call graph", (_name, change) => {
    const run = runs.copy("save started");
    const graph = JSON.parse(readFileSync(join(run.work, "evidence/call-graph-001/call-graph.json"), "utf8")) as Json;
    replaceArtifact(run, "call-graph-001-file@call-graph.json", JSON.stringify({ ...graph,
      unboundCounts: change(graph.unboundCounts as Json[]) }, null, 2) + "\n");
    expectRefusal(run, collect(run), "The record call-graph-001-file@call-graph.json is not a call graph of the snapshot snapshot-check.");
  }, commandTimeout);

  test("refuses a leak review that does not review the leak groups of the comparison record", () => {
    const run = runs.copy("save started");
    const path = join(run.work, "evidence/comparison-001/leak-review.json");
    const review = JSON.parse(readFileSync(path, "utf8")) as { groups: unknown[] };
    replaceArtifact(run, "comparison-001-file@leak-review.json", JSON.stringify({ ...review, groups: review.groups.slice(1) }, null, 2) + "\n");
    expectRefusal(run, collect(run), "The leak review comparison-001-file@leak-review.json does not review the leak groups of the " +
      "comparison record comparison-001-file@comparison.json.");
  }, commandTimeout);

  // The question and the 4,992 gaps of Stage 1, and the four questions and the four gaps of the save pass.
  test("refuses a candidate that a check of the shared model refuses, with the candidate and the first problem", () => {
    const run = runs.copy("save started");
    const path = join(run.work, "evidence/stage1-discovery.yaml");
    const discovery = parse(readFileSync(path, "utf8")) as { gaps: Json[] };
    const [gap] = discovery.gaps;
    const gaps = Array.from({ length: 4992 }, (_value, index) => ({ ...gap, id: `s1-gap-${index + 1}` }));
    replaceArtifact(run, "discovery-001", stringify({ ...discovery, gaps }, { aliasDuplicateObjects: false }));
    expectRefusal(run, collect(run), "The candidate evidence/save-001/discovery.candidate.yaml has a problem: The viewer could not " +
      "open the fixed discovery result. The discovery result has 5001 questions and gaps. The limit is 5000 together.");
  }, commandTimeout);
});
