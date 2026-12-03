import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { readCompletedRun, readRegisteredFile } from "../../../src/completed-run.ts";
import type { RunManifest, SaveFinish } from "../../../src/generated/contracts.ts";
import { commandOutcome, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import { SavePassRun, stoppedFinish } from "../../support/save-pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// save verify (CR-006, tickets S1 and S3) on copies of one pass run of the seeded repository that
// save finish completed: the line, and each of the six checks: the fields of run.yaml, the
// registered files of the attempt, the four fixed files and the working drafts, the records that
// the tool makes again, the checks of collect on the fixed files and the report of these files,
// and the summary. verify writes nothing. Then the complete run in the reader of baseline decide
// and baseline next.
type Json = Record<string, unknown>;

const runs = new SavePassRun("save finished");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const folder = `evidence/${attemptId}`;
// start.json, the six records of collect and finish.json.
const verified = `Verified the complete run run-check: 8 registered files of ${attemptId}, the 4 fixed files have their SHA-256, and ` +
  "the 3 frozen records have their SHA-256.\n";
const fixed = { baseline: "baselines/baseline-check/baseline.yaml", discovery: "runs/run-check/discovery.yaml",
  findings: "runs/run-check/findings.yaml", report: "runs/run-check/report.md" };
const reportCandidate = `${folder}/report.candidate.md`;
const sha256 = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");
const verify = (run: StageOneRun) => () => runs.save(run, "verify");
const completedAt = (run: StageOneRun): string =>
  (JSON.parse(readFileSync(join(run.work, folder, "finish.json"), "utf8")) as SaveFinish).completedAt;
// A change of one field of run.yaml, and of one field of an entry of run.yaml.
const withField = (field: string, value: unknown) => (manifest: Json): Json => ({ ...manifest, [field]: value });
const withEntry = (field: string, key: string, value: unknown) => (manifest: Json): Json =>
  ({ ...manifest, [field]: { ...manifest[field] as Json, [key]: value } });
const notMade = (name: string, kind: string): string => `The file ${folder}/${name} is not the ${kind} that save collect makes from ` +
  "the records of the run.";

describe("save verify", () => {
  test("checks the complete run, prints one line and changes no file", () => {
    const run = runs.copy("save finished");
    expect(commandOutcome(run, verify(run))).toEqual({ status: 0, stdout: verified, stderr: "", changedRun: false });
  }, commandTimeout);

  test("refuses a run that save finish did not complete", () => {
    const run = runs.copy("save collected");
    expectRefusal(run, verify(run), "run.yaml does not have status: completed.");
  }, commandTimeout);

  // The summary counts the question of Stage 1 and the four questions of the findings (ticket S2). A summary that counts only
  // the question of Stage 1 is not the summary of the complete run.
  test("accepts the summary that counts the questions of the findings, and refuses a summary without them", () => {
    const run = runs.copy("save finished");
    const recorded = `${attemptId}-discovery records 5 questions and 6 gaps. ${attemptId}-findings records 3 leak groups, 1 split ` +
      "candidate and 2 proposals.";
    expect((parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest).coverage.recorded).toBe(recorded);
    expect(verify(run)()).toMatchObject({ status: 0, stderr: "" });
    editManifest(run, withEntry("coverage", "recorded", recorded.replace("5 questions", "1 question")));
    expectRefusal(run, verify(run), "run.yaml does not have the summary of the complete run in coverage.recorded.");
  }, commandTimeout);
});

describe("check 1 of save verify: the fields of run.yaml", () => {
  test.each<[string, (manifest: Json) => Json, string]>([
    ["status", withField("status", "in-progress"), "run.yaml does not have status: completed."],
    ["baselineRecovery", withEntry("progress", "baselineRecovery", "pending"), "run.yaml does not have baselineRecovery: complete in " +
      "progress."],
    ["passes.save", withEntry("passes", "save", { attemptRef: "save-002", recordRef: `${attemptId}-findings` }), "run.yaml does not " +
      `have the entry save in passes with the attempt ${attemptId} and the record ${attemptId}-findings.`],
    ["baselineRef", withField("baselineRef", "baseline-other"), "run.yaml does not have baselineRef: baseline-check."],
    ["discoveryRef", withField("discoveryRef", "discovery-001"), `run.yaml does not have discoveryRef: ${attemptId}-discovery.`],
    ["findingsRef", withField("findingsRef", undefined), `run.yaml does not have findingsRef: ${attemptId}-findings.`],
    ["reportRef: none", withField("reportRef", undefined), `run.yaml does not have reportRef: ${attemptId}-report.`],
    ["reportRef: the findings record", withField("reportRef", `${attemptId}-findings`),
      `run.yaml does not have reportRef: ${attemptId}-report.`],
  ])("refuses a run.yaml with another %s", (_name, change, message) => {
    const run = runs.copy("save finished");
    editManifest(run, change);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);

  test("refuses a completedAt that is not the time of finish.json", () => {
    const run = runs.copy("save finished");
    editManifest(run, withField("completedAt", "2026-11-28T08:00:00.000Z"));
    expectRefusal(run, verify(run), `run.yaml does not have completedAt: ${completedAt(run)}, the time of ${folder}/finish.json.`);
  }, commandTimeout);

  test("refuses a finish.json with another time, with its SHA-256 in run.yaml, by the time of finish.json", () => {
    const run = runs.copy("save finished");
    replaceArtifact(run, `${attemptId}-file@finish.json`, stoppedFinish(run, "2026-11-28T08:00:00.000Z"));
    expectRefusal(run, verify(run), `run.yaml does not have completedAt: 2026-11-28T08:00:00.000Z, the time of ${folder}/finish.json.`);
  }, commandTimeout);
});

describe("checks 2 and 3 of save verify: the registered files, the fixed files and the working drafts", () => {
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a file of the attempt that run.yaml does not register", (run) => writeFileSync(join(run.work, folder, "notes.md"), "Notes.\n"),
      `The file ${folder}/notes.md is not registered in run.yaml.`],
    ["a changed candidate without its SHA-256 in run.yaml", (run) => appendFileSync(join(run.work, folder, "baseline.candidate.yaml"),
      "# A later change.\n"), `The artifact ${attemptId}-file@baseline.candidate.yaml (${folder}/baseline.candidate.yaml) does not ` +
      "have the SHA-256 that run.yaml registers."],
    ["a changed candidate with its SHA-256 in run.yaml", (run) => replaceArtifact(run, `${attemptId}-file@findings.candidate.yaml`,
      readFileSync(join(run.work, folder, "findings.candidate.yaml"), "utf8") + "# A later change.\n"),
    `The fixed file ${fixed.findings} does not have the bytes of its candidate ${folder}/findings.candidate.yaml.`],
    ...Object.values(fixed).map((path): [string, (run: StageOneRun) => void, string] => [`a changed fixed file ${path}`, (run) =>
      appendFileSync(join(run.work, path), "# A later change.\n"), `The fixed file ${path} does not have the SHA-256 of run.yaml.`]),
    ["a changed fixed file with its SHA-256 in run.yaml", (run) => replaceArtifact(run, `${attemptId}-discovery`,
      readFileSync(join(run.work, fixed.discovery), "utf8") + "# A later change.\n"), `The fixed file ${fixed.discovery} does not ` +
      `have the bytes of its candidate ${folder}/discovery.candidate.yaml.`],
    ["a fixed file that run.yaml registers at another path", (run) => editManifest(run, withEntry("artifacts", "baseline-check",
      { path: fixed.discovery, sha256: sha256(readFileSync(join(run.work, fixed.discovery))) })),
    `The fixed file ${fixed.baseline} does not have the SHA-256 of run.yaml.`],
    ...(["baseline", "discovery"] as const).map((kind): [string, (run: StageOneRun) => void, string] => [`a changed working draft ${kind}.yaml`,
      (run) => appendFileSync(join(run.work, `${kind}.yaml`), "# A later change.\n"),
      `The working draft ${kind}.yaml does not have the bytes of the fixed file ${fixed[kind]}.`]),
  ])("refuse %s", (_name, change, message) => {
    const run = runs.copy("save finished");
    change(run);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);
});

// A changed fixed report gets the sentence of the first check that it does not pass: check 3 for the SHA-256 of run.yaml and
// for the bytes of the candidate, and check 4 for a candidate that is not the report that the tool makes again.
describe("a changed report in save verify", () => {
  const changed = (text: string): string => text.replace("## Summary\n", "## Summary of the run\n");
  const reportText = (run: StageOneRun): string => readFileSync(join(run.work, fixed.report), "utf8");

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a changed fixed report", (run) => writeFileSync(join(run.work, fixed.report), changed(reportText(run))),
      `The fixed file ${fixed.report} does not have the SHA-256 of run.yaml.`],
    ["a changed fixed report with its SHA-256 in run.yaml", (run) => replaceArtifact(run, `${attemptId}-report`,
      changed(reportText(run))), `The fixed file ${fixed.report} does not have the bytes of its candidate ${reportCandidate}.`],
    ["a report candidate with other bytes", (run) => writeFileSync(join(run.work, reportCandidate), changed(reportText(run))),
      `The artifact ${attemptId}-file@report.candidate.md (${reportCandidate}) does not have the SHA-256 that run.yaml registers.`],
    ["a report candidate with other bytes, with its SHA-256 in run.yaml", (run) => replaceArtifact(run,
      `${attemptId}-file@report.candidate.md`, changed(reportText(run))),
    `The fixed file ${fixed.report} does not have the bytes of its candidate ${reportCandidate}.`],
    ["a fixed report and its candidate with other bytes, each with its SHA-256 in run.yaml", (run) => {
      const text = changed(reportText(run));
      replaceArtifact(run, `${attemptId}-file@report.candidate.md`, text);
      replaceArtifact(run, `${attemptId}-report`, text);
    }, notMade("report.candidate.md", "candidate")],
  ])("refuse %s", (_name, change, message) => {
    const run = runs.copy("save finished");
    change(run);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);
});

// The explanation of a leak group is in the findings record and in the question of the group in the discovery result (ticket
// S2). The discovery result is the first of the six records that differs, in the order of collect.
describe("checks 4 and 6 of save verify: the records that the tool makes again, and the summary", () => {
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a saved save.json with other bytes, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, `${attemptId}-file@save.json`,
      JSON.stringify(JSON.parse(readFileSync(join(run.work, folder, "save.json"), "utf8"))) + "\n"), notMade("save.json", "record")],
    ["a leak review that changed after the publication, with its SHA-256 in run.yaml", (run) => {
      const path = join(run.work, "evidence/comparison-001/leak-review.json");
      const review = JSON.parse(readFileSync(path, "utf8")) as { groups: Json[] };
      replaceArtifact(run, "comparison-001-file@leak-review.json", JSON.stringify({ ...review, groups: review.groups.map((group, index) =>
        (index === 0 ? { ...group, explanation: "Another reason." } : group)) }, null, 2) + "\n");
    }, notMade("discovery.candidate.yaml", "candidate")],
    ["a finish.json with another fixed file, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, `${attemptId}-file@finish.json`,
      stoppedFinish(run, completedAt(run)).replace(fixed.findings, "runs/run-check/other.yaml")),
    `The file ${folder}/finish.json is not the record of the fixed files of the attempt ${attemptId}.`],
    ...["inventoried", "inspected", "recorded"].map((key): [string, (run: StageOneRun) => void, string] => [`a changed text ${key} of ` +
      "coverage", (run) => editManifest(run, withEntry("coverage", key, "A summary that a person wrote.")),
    `run.yaml does not have the summary of the complete run in coverage.${key}.`]),
  ])("refuse %s", (_name, change, message) => {
    const run = runs.copy("save finished");
    change(run);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);
});

describe("the complete pass run in the reader of baseline decide and baseline next", () => {
  test("names the fixed baseline, which run.yaml registers with its SHA-256, and accepts reportRef and the fixed report", () => {
    const run = runs.copy("save finished");
    const complete = readCompletedRun(run.work);
    const bytes = readFileSync(join(run.work, fixed.baseline));
    expect(complete.baseline).toEqual({ ref: "baseline-check", path: fixed.baseline, sha256: sha256(bytes) });
    expect(readRegisteredFile(complete, complete.baseline, bytes.length).equals(bytes)).toBe(true);
    expect(complete.files.map(({ ref }) => ref).slice(-4)).toEqual(["baseline-check", `${attemptId}-discovery`, `${attemptId}-findings`,
      `${attemptId}-report`]);
    const report = complete.files.at(-1);
    expect(report?.path).toBe(fixed.report);
    if (report !== undefined) expect(readRegisteredFile(complete, report, 1024 * 1024).equals(readFileSync(join(run.work, fixed.report))))
      .toBe(true);
  }, commandTimeout);
});
