import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { RunManifest, SaveFinish } from "../../../src/generated/contracts.ts";
import type { CommandResult } from "../../support/commands.ts";
import { folderState } from "../../support/producer-record.ts";
import { candidateNames, fixedKinds, publishedLine, SavePassRun, stoppedFinish } from "../../support/save-pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// save finish (CR-006, tickets S1 and S3) on copies of one pass run of the seeded repository after
// save collect: the line, finish.json, the four fixed files with the bytes of their candidates, the
// two working drafts with the bytes of the fixed files, the changed fields of run.yaml, the new
// file of each fixed file, a finish that a failed write stops, and a second finish after a stop at
// each point. save-finish-refusals.test.ts has the refusals.
const runs = new SavePassRun("save collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const folder = `evidence/${attemptId}`;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const refs = { baseline: "baseline-check", discovery: `${attemptId}-discovery`, findings: `${attemptId}-findings`,
  report: `${attemptId}-report` };
const paths = { baseline: "baselines/baseline-check/baseline.yaml", discovery: "runs/run-check/discovery.yaml",
  findings: "runs/run-check/findings.yaml", report: "runs/run-check/report.md" };
const drafts = { baseline: "baseline.yaml", discovery: "discovery.yaml" };
const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const finish = (run: StageOneRun) => (): CommandResult => runs.save(run, "finish");
const bytes = (run: StageOneRun, path: string): Buffer => readFileSync(join(run.work, path));
const candidate = (run: StageOneRun, kind: keyof typeof paths): Buffer => bytes(run, `${folder}/${candidateNames[kind]}`);
// The new file of a fixed file, in the folder of the fixed file: runs/run-check/.report.md.next for runs/run-check/report.md.
const nextFile = (kind: keyof typeof paths): string => join(dirname(paths[kind]), `.${basename(paths[kind])}.next`);
const manifest = (run: StageOneRun): RunManifest => parse(bytes(run, "run.yaml").toString("utf8")) as RunManifest;
const finishRecord = (run: StageOneRun): SaveFinish => JSON.parse(bytes(run, `${folder}/finish.json`).toString("utf8")) as SaveFinish;

// Writes the files of a finish that stopped at `completedAt`: finish.json, and then the fixed files and the working drafts of
// `written`, with the bytes that finish writes.
function stopped(run: StageOneRun, completedAt: string, written: { fixed?: (keyof typeof paths)[]; drafts?: boolean } = {}): void {
  writeFileSync(join(run.work, folder, "finish.json"), stoppedFinish(run, completedAt));
  for (const kind of written.fixed ?? []) {
    mkdirSync(dirname(join(run.work, paths[kind])), { recursive: true });
    writeFileSync(join(run.work, paths[kind]), candidate(run, kind));
  }
  if (written.drafts) for (const kind of ["baseline", "discovery"] as const) writeFileSync(join(run.work, drafts[kind]), candidate(run, kind));
}

// The fixed files and the working drafts of a complete run have the bytes of the candidates.
function expectFixedFiles(run: StageOneRun): void {
  for (const kind of fixedKinds) expect(bytes(run, paths[kind]).equals(candidate(run, kind))).toBe(true);
  for (const kind of ["baseline", "discovery"] as const) expect(bytes(run, drafts[kind]).equals(candidate(run, kind))).toBe(true);
}

describe("save finish", () => {
  // The folders of the fixed files have the fixed files and no new file.
  test("prints one line and writes each fixed file and each working draft with the bytes of its candidate", () => {
    const run = runs.copy("save collected");
    expect(outcome(finish(run)())).toEqual({ status: 0, stdout: publishedLine, stderr: "" });
    expectFixedFiles(run);
    expect(readdirSync(join(run.work, "runs/run-check")).sort()).toEqual(["discovery.yaml", "findings.yaml", "report.md"]);
    expect(readdirSync(join(run.work, "baselines/baseline-check"))).toEqual(["baseline.yaml"]);
  }, commandTimeout);

  test("writes the report as the fourth fixed file, runs/run-check/report.md, with the bytes of report.candidate.md", () => {
    const run = runs.copy("save collected");
    expect(finish(run)().status).toBe(0);
    expect(bytes(run, "runs/run-check/report.md").equals(bytes(run, `${folder}/report.candidate.md`))).toBe(true);
    expect(bytes(run, "runs/run-check/report.md").toString("utf8")).toStartWith("# Architecture report of the run run-check\n\n");
  }, commandTimeout);

  test("saves finish.json with the time of completion and the four fixed files", () => {
    const run = runs.copy("save collected");
    const before = Date.now();
    expect(finish(run)().status).toBe(0);
    const record = finishRecord(run);
    expect(bytes(run, `${folder}/finish.json`).toString("utf8")).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(schemas.compile({ $ref: "SaveFinish.json" })(record)).toBe(true);
    expect(record).toEqual({ formatVersion: 1, attemptId, completedAt: record.completedAt, fixed: fixedKinds.map((kind) => ({ kind,
      ref: refs[kind], path: paths[kind], sha256: sha256(candidate(run, kind)) })) });
    expect(new Date(record.completedAt).toISOString()).toBe(record.completedAt);
    expect(Date.parse(record.completedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(record.completedAt)).toBeLessThanOrEqual(Date.now());
  }, commandTimeout);

  test("changes the fields of run.yaml that the text names, and adds the five new keys after artifacts, with reportRef last", () => {
    const run = runs.copy("save collected");
    const before = manifest(run);
    expect(finish(run)().status).toBe(0);
    const after = manifest(run);
    expect(schemas.compile({ $ref: "RunManifest.json" })(after)).toBe(true);
    const names = readdirSync(join(run.work, folder)).sort();
    expect(names).toEqual(["baseline.candidate.yaml", "discovery.candidate.yaml", "findings.candidate.yaml", "finish.json",
      "not-assessed.json", "report.candidate.md", "save.json", "start.json"]);
    const registered = names.map((name): [string, { path: string; sha256: string }] => [`${attemptId}-file@${name}`,
      { path: `${folder}/${name}`, sha256: sha256(bytes(run, `${folder}/${name}`)) }]);
    const fixed = fixedKinds.map((kind): [string, { path: string; sha256: string }] => [refs[kind],
      { path: paths[kind], sha256: sha256(candidate(run, kind)) }]);
    expect(after).toEqual({ ...before, status: "completed", progress: { ...before.progress, baselineRecovery: "complete" },
      coverage: { inventoried: before.coverage.inventoried, inspected: "components-001-file@component-model.json#/fileNotes lists " +
        "the production source files that the workers of the component pass read, with their read records. The read records of " +
        "the interface pass and of the comparison have the other source ranges that a worker read. Tool reads are not LLM " +
        "inspection.", recorded: `${refs.discovery} records 5 questions and 6 gaps. ${refs.findings} records 3 leak groups, 1 split ` +
        "candidate and 2 proposals." },
      passes: { ...before.passes, save: { attemptRef: attemptId, recordRef: refs.findings } },
      artifacts: { ...before.artifacts, ...Object.fromEntries([...registered, ...fixed]) }, baselineRef: refs.baseline,
      discoveryRef: refs.discovery, completedAt: finishRecord(run).completedAt, findingsRef: refs.findings, reportRef: refs.report });
    // The changed fields keep their places, and the new entries follow the old ones. The report is the last fixed file.
    expect(Object.keys(after)).toEqual([...Object.keys(before), "baselineRef", "discoveryRef", "completedAt", "findingsRef",
      "reportRef"]);
    expect(Object.keys(after.artifacts).slice(-2)).toEqual([refs.findings, refs.report]);
    expect(Object.keys(after.progress)).toEqual(Object.keys(before.progress));
    expect(Object.keys(after.passes ?? {})).toEqual([...Object.keys(before.passes ?? {}), "save"]);
    expect(Object.keys(after.artifacts)).toEqual([...Object.keys(before.artifacts), ...[...registered, ...fixed].map(([ref]) => ref)]);
  }, commandTimeout);

  test("writes run.yaml and the two working drafts through new files, keeps no lock, and changes no other file", () => {
    const run = runs.copy("save collected");
    const files = ["run.yaml", drafts.baseline, drafts.discovery];
    const inodes = files.map((name) => statSync(join(run.work, name)).ino);
    const beforeFiles = new Map(folderState(run.work));
    expect(finish(run)().status).toBe(0);
    expect(files.map((name) => statSync(join(run.work, name)).ino).filter((inode, index) => inode === inodes[index])).toEqual([]);
    expect(folderState(run.work).flatMap(([path, state]) => (beforeFiles.get(path) === state ? [] : [path]))).toEqual([
      "baseline.yaml", "baselines", "baselines/baseline-check", paths.baseline, "discovery.yaml", `${folder}/finish.json`, "run.yaml",
      "runs", "runs/run-check", paths.discovery, paths.findings, paths.report]);
  }, commandTimeout);
});

describe("a second save finish after a stop", () => {
  test.each<[string, Parameters<typeof stopped>[2]]>([
    ["finish.json", {}],
    ["finish.json and the fixed baseline", { fixed: ["baseline"] }],
    ["finish.json and the first three fixed files", { fixed: ["baseline", "discovery", "findings"] }],
    ["finish.json and the four fixed files", { fixed: [...fixedKinds] }],
    ["finish.json, the four fixed files and the two working drafts", { fixed: [...fixedKinds], drafts: true }],
  ])("keeps %s with the same bytes, completes the publication and keeps the time of the first finish", (_name, written) => {
    const run = runs.copy("save collected");
    const completedAt = "2026-11-28T08:00:00.000Z";
    stopped(run, completedAt, written);
    const saved = bytes(run, `${folder}/finish.json`);
    expect(outcome(finish(run)())).toEqual({ status: 0, stdout: publishedLine, stderr: "" });
    expect(bytes(run, `${folder}/finish.json`).equals(saved)).toBe(true);
    expectFixedFiles(run);
    expect({ completedAt: manifest(run).completedAt, status: manifest(run).status }).toEqual({ completedAt, status: "completed" });
  }, commandTimeout);

  // A folder runs/run-check that the action cannot write stops it at the new file of the fixed discovery result: finish.json and
  // the fixed baseline come first, and the working drafts and run.yaml do not change. The tests run without root rights.
  test("stops after finish.json and the fixed baseline when a write fails, and a second finish completes the publication", () => {
    const run = runs.copy("save collected");
    const blocked = join(run.work, "runs/run-check");
    mkdirSync(blocked, { recursive: true });
    chmodSync(blocked, 0o555);
    const unchanged = ["run.yaml", drafts.baseline, drafts.discovery];
    const before = unchanged.map((name) => bytes(run, name));
    const result = finish(run)();
    chmodSync(blocked, 0o755);
    expect({ status: result.status, stdout: result.stdout, names: result.stderr.includes(nextFile("discovery")) })
      .toEqual({ status: 1, stdout: "", names: true });
    expect(bytes(run, paths.baseline).equals(candidate(run, "baseline"))).toBe(true);
    expect([paths.discovery, nextFile("discovery"), ".app-a-publish.lock"].map((path) => existsSync(join(run.work, path))))
      .toEqual([false, false, false]);
    expect(unchanged.map((name) => bytes(run, name))).toEqual(before);
    const { completedAt } = finishRecord(run);
    expect(outcome(finish(run)())).toEqual({ status: 0, stdout: publishedLine, stderr: "" });
    expectFixedFiles(run);
    expect(manifest(run).completedAt).toBe(completedAt);
  }, commandTimeout);

  // A finish that stopped in the middle of the write of a fixed file left a part of the file in its new file, and the path of
  // the fixed file is free.
  test.each<[string, Parameters<typeof stopped>[2], keyof typeof paths]>([
    ["the fixed baseline", {}, "baseline"],
    ["the fixed report", { fixed: ["baseline", "discovery", "findings"] }, "report"],
  ])("removes the new file of %s that a stopped finish left, and completes the publication", (_name, written, kind) => {
    const run = runs.copy("save collected");
    stopped(run, "2026-11-28T08:00:00.000Z", written);
    mkdirSync(join(run.work, dirname(paths[kind])), { recursive: true });
    writeFileSync(join(run.work, nextFile(kind)), candidate(run, kind).subarray(0, 100));
    expect(existsSync(join(run.work, paths[kind]))).toBe(false);
    expect(outcome(finish(run)())).toEqual({ status: 0, stdout: publishedLine, stderr: "" });
    expect(existsSync(join(run.work, nextFile(kind)))).toBe(false);
    expectFixedFiles(run);
  }, commandTimeout);

  test("removes a new run.yaml that a stopped finish left, and completes the publication", () => {
    const run = runs.copy("save collected");
    stopped(run, "2026-11-28T08:00:00.000Z", { fixed: [...fixedKinds], drafts: true });
    writeFileSync(join(run.work, ".run.next.yaml"), "status: in-progress\n");
    expect(outcome(finish(run)())).toEqual({ status: 0, stdout: publishedLine, stderr: "" });
    expect(readdirSync(run.work).filter((name) => name.startsWith("."))).toEqual([]);
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void]>([
    ["finish.json with another fixed file", (run) => writeFileSync(join(run.work, folder, "finish.json"),
      stoppedFinish(run, "2026-11-28T08:00:00.000Z").replace(paths.findings, "runs/run-check/other.yaml"))],
    ["finish.json with a time that is not a time of UTC", (run) => writeFileSync(join(run.work, folder, "finish.json"),
      stoppedFinish(run, "yesterday"))],
    ["finish.json without its indent", (run) => writeFileSync(join(run.work, folder, "finish.json"),
      JSON.stringify(JSON.parse(stoppedFinish(run, "2026-11-28T08:00:00.000Z"))) + "\n")],
  ])("refuses %s, and changes nothing", (_name, change) => {
    const run = runs.copy("save collected");
    change(run);
    expectRefusal(run, finish(run), `The file ${folder}/finish.json is not the record of the fixed files of the attempt ${attemptId}.`);
  }, commandTimeout);
});
