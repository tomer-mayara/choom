import { expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { SaveBaselineNumbers, SaveInput } from "../../src/generated/contracts.ts";
import { collectedNames, finishRecord, fixedFiles, fixedPaths, notAssessedRecord, saveRecord } from "../../src/save-records.ts";
import { run } from "../support/save-sources.ts";

// The records of the attempt of the save pass (CR-006, ticket S1): not-assessed.json, the facts
// that the pass workflow does not assess, save.json, the inputs, the four candidates and the
// numbers of the first three, and finish.json, the four fixed files. The candidate of the report
// (ticket S3) has no numbers. The contract of each record accepts it.
const schema = (name: string) => addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: `${name}.json` });
const kinds: SaveInput["kind"][] = ["stage-1-inputs", "stage-1-discovery", "inventory", "model-freeze", "component-model",
  "surface-inventory", "interface-model", "scope-list", "call-graph", "comparison", "leak-review"];
const inputs: SaveInput[] = kinds.map((kind, index) => ({ kind, ref: `${kind}-ref`, sha256: String(index % 10).repeat(64) }));
const baseline: SaveBaselineNumbers = { id: "baseline-check", components: 4, interfaces: 4, entries: 14, documentedEntries: 14,
  publicOperations: 14, privateOperations: 3, units: 8, accesses: { leakSites: { kept: 4, total: 5 }, useGroups: { kept: 6, total: 6 },
    unownedUses: { kept: 1, total: 1 }, mergedSites: 1 }, sourceNotes: 18, reviewBytes: 12_345 };

test("the six files of collect have their names, in the order in which collect saves them", () => {
  expect(collectedNames).toEqual(["baseline.candidate.yaml", "discovery.candidate.yaml", "findings.candidate.yaml", "report.candidate.md",
    "not-assessed.json", "save.json"]);
});

test("not-assessed.json names the entry analysis and the resource access, each with its reason", () => {
  const record = notAssessedRecord(run);
  expect(record).toEqual({ formatVersion: 1, attemptId: "save-001", snapshotRef: "snapshot-check",
    entryAnalysis: { status: "not-assessed", reason: "The pass workflow has no entry analysis. No entry point of the snapshot is " +
      "assessed." },
    resourceAccess: { status: "not-assessed", reason: "The pass workflow has no resource access record. No resource of the snapshot " +
      "is assessed." },
    limits: ["The pass workflow has no entry candidates, no Knip run, no resource access records and no system entry points " +
      "(decision M8 of CR-006)."] });
  expect(schema("SaveNotAssessed")(record)).toBe(true);
});

// The SHA-256 of the four candidates in save.json.
const digests = { baseline: "a".repeat(64), discovery: "b".repeat(64), findings: "c".repeat(64), report: "d".repeat(64) };
const record = saveRecord(run, inputs, digests, { baseline, discovery: { questions: 5, gaps: 6, madeQuestions: 4, madeGaps: 4 },
  findings: { leakGroups: 3, splitCandidates: 1, proposals: 2 } });

test("save.json has the inputs, the four candidates with the paths of their fixed files, the numbers of three and the limits", () => {
  expect(record).toEqual({ formatVersion: 1, attemptId: "save-001", snapshotRef: "snapshot-check", inputs,
    candidates: [
      { kind: "baseline", name: "baseline.candidate.yaml", fixedPath: "baselines/baseline-check/baseline.yaml", sha256: digests.baseline },
      { kind: "discovery", name: "discovery.candidate.yaml", fixedPath: "runs/run-check/discovery.yaml", sha256: digests.discovery },
      { kind: "findings", name: "findings.candidate.yaml", fixedPath: "runs/run-check/findings.yaml", sha256: digests.findings },
      { kind: "report", name: "report.candidate.md", fixedPath: "runs/run-check/report.md", sha256: digests.report }],
    baseline, discovery: { questions: 5, gaps: 6, madeQuestions: 4, madeGaps: 4 },
    findings: { leakGroups: 3, splitCandidates: 1, proposals: 2 },
    limits: ["A tool made the four candidates from the registered records of the run. No LLM took part.",
      "The fixed baseline has a part of the use sites: the field baseline.accesses gives the numbers. The comparison record has " +
        "each site.",
      "The validators of the shared model checked the baseline, the discovery result and the findings record. The report is a " +
        "view of these three records. No check compared them with the code of the target."] });
  expect(schema("SaveRecord")(record)).toBe(true);
  expect(fixedPaths(run)).toEqual({ baseline: "baselines/baseline-check/baseline.yaml", discovery: "runs/run-check/discovery.yaml",
    findings: "runs/run-check/findings.yaml", report: "runs/run-check/report.md" });
});

test("finish.json has the time of completion and the four fixed files with their artifact IDs, in the order of save.json", () => {
  const finish = finishRecord("save-001", "2026-11-28T08:00:00.000Z", fixedFiles(record));
  expect(finish).toEqual({ formatVersion: 1, attemptId: "save-001", completedAt: "2026-11-28T08:00:00.000Z", fixed: [
    { kind: "baseline", ref: "baseline-check", path: "baselines/baseline-check/baseline.yaml", sha256: digests.baseline },
    { kind: "discovery", ref: "save-001-discovery", path: "runs/run-check/discovery.yaml", sha256: digests.discovery },
    { kind: "findings", ref: "save-001-findings", path: "runs/run-check/findings.yaml", sha256: digests.findings },
    { kind: "report", ref: "save-001-report", path: "runs/run-check/report.md", sha256: digests.report }] });
  expect(schema("SaveFinish")(finish)).toBe(true);
});
