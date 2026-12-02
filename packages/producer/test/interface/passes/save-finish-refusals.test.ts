import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import type { CommandResult } from "../../support/commands.ts";
import { editArtifact, editManifest, passCommand, replaceArtifact } from "../../support/pass-run.ts";
import { candidateNames, SavePassRun, stoppedFinish } from "../../support/save-pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// The refusals of save finish (CR-006, tickets S1 and S3) on copies of one pass run of the seeded
// repository after save collect: checks 1 to 5 of the save pass again, and the four checks of
// finish: the six records of collect, the records that the tool makes again, the registered files
// and artifact IDs, and the paths of the four fixed files. Then the publication lock, and a
// complete run, which finish, start and collect refuse. Each refusal prints one sentence and
// changes no file of the run.
type Json = Record<string, unknown>;

const runs = new SavePassRun("save finished");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const folder = `evidence/${attemptId}`;
const names = [...Object.values(candidateNames), "not-assessed.json", "save.json"];
const fixed = [["baseline-check", "baselines/baseline-check/baseline.yaml"], [`${attemptId}-discovery`, "runs/run-check/discovery.yaml"],
  [`${attemptId}-findings`, "runs/run-check/findings.yaml"], [`${attemptId}-report`, "runs/run-check/report.md"]];
const complete = "The run run-check is complete: run.yaml names its fixed files.";
const sha256 = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const finish = (run: StageOneRun) => (): CommandResult => passCommand(run, attemptId, ["save", "finish"]);
const notMade = (name: string): string => `The file ${folder}/${name} is not the ${name.includes(".candidate.") ? "candidate" : "record"} ` +
  "that save collect makes from the records of the run.";
// Saves a record of the run with a change of its value, with its SHA-256 in run.yaml.
function changeRecord(run: StageOneRun, ref: string, path: string, change: (value: Json) => Json): void {
  const text = readFileSync(join(run.work, path), "utf8");
  replaceArtifact(run, ref, path.endsWith(".json") ? JSON.stringify(change(JSON.parse(text) as Json), null, 2) + "\n"
    : stringify(change(parse(text) as Json)));
}

describe("checks 1 and 2 of save finish: the records of collect, and the records that the tool makes again", () => {
  test.each(names)("refuses an attempt without %s", (name) => {
    const run = runs.copy("save collected");
    rmSync(join(run.work, folder, name));
    expectRefusal(run, finish(run), `Run save collect before save finish: the attempt ${attemptId} has no ${name}.`);
  }, commandTimeout);

  test.each(names)("refuses a saved %s with other bytes", (name) => {
    const run = runs.copy("save collected");
    appendFileSync(join(run.work, folder, name), name.endsWith(".json") ? " " : "# A later change.\n");
    expectRefusal(run, finish(run), notMade(name));
  }, commandTimeout);

  // The refusal names the first of the six records that differs, in the order of collect. The explanation of a leak group is
  // in the findings record, in the report and in the question of the group in the discovery result (ticket S2).
  test.each<[string, string, string, (value: Json) => Json, string]>([
    ["the leak review", "comparison-001-file@leak-review.json", "evidence/comparison-001/leak-review.json", (review) => ({ ...review,
      groups: (review.groups as Json[]).map((group, index) => (index === 0 ? { ...group, explanation: "Another reason." } : group)) }),
    "discovery.candidate.yaml"],
    ["the Stage 1 discovery result", "discovery-001", "evidence/stage1-discovery.yaml", (discovery) => ({ ...discovery,
      questions: (discovery.questions as Json[]).map((question) => ({ ...question, text: "Which command starts the server?" })) }),
    "discovery.candidate.yaml"],
    ["the read record of the scope note of Billing", "components-001-file@read-001.json", "evidence/components-001/read-001.json",
      (read) => ({ ...read, text: `${read.text as string}\n` }), "save.json"],
  ])("refuses a run whose %s changed after collect, with its SHA-256 in run.yaml", (_name, ref, path, change, name) => {
    const run = runs.copy("save collected");
    changeRecord(run, ref, path, change);
    expectRefusal(run, finish(run), notMade(name));
  }, commandTimeout);
});

describe("checks 3 and 4 of save finish: the registered files, and the paths of the fixed files", () => {
  test("refuses an attempt that run.yaml registers", () => {
    const run = runs.copy("save collected");
    editArtifact(run, `${attemptId}-file@start.json`, () => ({ path: `${folder}/start.json`,
      sha256: sha256(readFileSync(join(run.work, folder, "start.json"))) }));
    expectRefusal(run, finish(run), `The attempt ${attemptId} is published. Start a new attempt.`);
  }, commandTimeout);

  test.each(fixed)("refuses a run.yaml that registers the artifact ID %s of a fixed file", (ref) => {
    const run = runs.copy("save collected");
    editArtifact(run, ref as string, () => ({ path: "evidence/stage1-inputs.json",
      sha256: sha256(readFileSync(join(run.work, "evidence/stage1-inputs.json"))) }));
    expectRefusal(run, finish(run), `run.yaml already registers ${ref}, which is the artifact ID of a fixed file.`);
  }, commandTimeout);

  test.each(fixed)("refuses a fixed file %s that exists with other bytes", (_ref, path) => {
    const run = runs.copy("save collected");
    mkdirSync(dirname(join(run.work, path as string)), { recursive: true });
    writeFileSync(join(run.work, path as string), "formatVersion: 1\n");
    expectRefusal(run, finish(run), `The fixed file ${path} exists with other bytes.`);
  }, commandTimeout);

  // A finish that stopped wrote finish.json and the first three fixed files. A report that a person changed is in the place of
  // the fixed report.
  test("refuses a fixed report with other bytes after a stopped finish, and changes no file", () => {
    const run = runs.copy("save collected");
    writeFileSync(join(run.work, folder, "finish.json"), stoppedFinish(run, "2026-11-28T08:00:00.000Z"));
    const written = { baseline: "baselines/baseline-check/baseline.yaml", discovery: "runs/run-check/discovery.yaml",
      findings: "runs/run-check/findings.yaml" };
    for (const [kind, path] of Object.entries(written) as [keyof typeof written, string][]) {
      mkdirSync(dirname(join(run.work, path)), { recursive: true });
      writeFileSync(join(run.work, path), readFileSync(join(run.work, folder, candidateNames[kind])));
    }
    writeFileSync(join(run.work, "runs/run-check/report.md"), readFileSync(join(run.work, folder, "report.candidate.md"), "utf8")
      .replace("# Architecture report", "# The architecture report"));
    expectRefusal(run, finish(run), "The fixed file runs/run-check/report.md exists with other bytes.");
  }, commandTimeout);

  test("refuses a folder of a fixed file that is a file", () => {
    const run = runs.copy("save collected");
    writeFileSync(join(run.work, "runs"), "Not a folder.\n");
    expectRefusal(run, finish(run), "The fixed file runs/run-check/discovery.yaml cannot be written: runs is not a folder.");
  }, commandTimeout);

  // The state of the run folder does not follow a link, so the case checks the folder outside the run.
  test("refuses a folder of a fixed file that is a link to a folder outside the run, and writes nothing there", () => {
    const run = runs.copy("save collected");
    const outside = join(dirname(run.work), `outside-${basename(run.work)}`);
    mkdirSync(outside);
    symlinkSync(outside, join(run.work, "baselines"));
    expect(outcome(finish(run)())).toEqual({ status: 1, stdout: "", stderr: "The fixed file baselines/baseline-check/baseline.yaml " +
      "cannot be written: baselines is not a folder.\n" });
    expect([readdirSync(outside), existsSync(join(run.work, folder, "finish.json"))]).toEqual([[], false]);
  }, commandTimeout);

  test("refuses a run with the publication lock", () => {
    const run = runs.copy("save collected");
    const lock = join(run.work, ".app-a-publish.lock");
    mkdirSync(lock);
    expectRefusal(run, finish(run), `Another publication owns the lock or cleanup is pending: ${lock}`);
  }, commandTimeout);
});

describe("the checks of the save pass before save finish", () => {
  test.each<[string, (manifest: Json) => Json, string]>([
    ["no published comparison", ({ progress, ...rest }) => ({ ...rest, progress: { ...progress as Json, comparison: undefined } }),
      "Run comparison finish before save finish: run.yaml names no published comparison."],
    ["a completedAt", (manifest) => ({ ...manifest, completedAt: "2026-11-28T08:00:00.000Z" }), complete],
    ["a reference baseline", (manifest) => ({ ...manifest, referenceBaseline: { artifactRef: "reference-baseline-001",
      sha256: "0".repeat(64) } }), "The save pass has no support for a reference baseline, and the run run-check names one."],
  ])("refuse a run.yaml with %s", (_name, change, message) => {
    const run = runs.copy("save collected");
    editManifest(run, change);
    expectRefusal(run, finish(run), message);
  }, commandTimeout);
});

// After finish, the run is complete: checks 4 of the save pass refuses it.
describe("a complete run", () => {
  test.each<[string, string, string]>([["save finish", "finish", attemptId], ["save collect", "collect", attemptId],
    ["save start of the same attempt", "start", attemptId], ["save start of a new attempt", "start", "save-002"]])(
    "is refused by %s with the sentence of check 4", (_name, action, attempt) => {
      const run = runs.copy("save finished");
      expectRefusal(run, () => passCommand(run, attempt, ["save", action]), complete);
    }, commandTimeout);
});
