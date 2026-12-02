import { beforeAll, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SaveFinish, SaveRecord } from "../../src/generated/contracts.ts";
import type { CommandResult } from "./commands.ts";
import { ComparisonPassRun, type ComparisonState } from "./comparison-pass-run.ts";
import { copyPassRun, passCommand } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The cases of a test file of the save pass (CR-006, ticket S1) on copies of one pass run of the
// seeded repository whose Stage 1 review gives the folder test the role tests: each state of the
// comparison pass run (comparison-pass-run.ts) up to the published comparison of the attempt
// comparison-001 with the reviewed leak review packet, and, when the file needs it, the states of
// the attempt save-001 up to the last state that the file needs: after save start, after save
// collect, and after save finish, which completes the run. The constructor adds the hooks of the file.
type SaveState = "save started" | "save collected" | "save finished";
export type SavePassState = ComparisonState | SaveState;

const saveStates: readonly SaveState[] = ["save started", "save collected", "save finished"];

// The kinds of the fixed files, in the order of finish.json, and the file names of their candidates in the attempt (ticket S3
// added the report).
export const fixedKinds = ["baseline", "discovery", "findings", "report"] as const;
export const candidateNames: Readonly<Record<(typeof fixedKinds)[number], string>> = { baseline: "baseline.candidate.yaml",
  discovery: "discovery.candidate.yaml", findings: "findings.candidate.yaml", report: "report.candidate.md" };
// The line of save finish for the seeded repository.
export const publishedLine = "Published the fixed files of save-001: baselines/baseline-check/baseline.yaml, " +
  "runs/run-check/discovery.yaml, runs/run-check/findings.yaml and runs/run-check/report.md. The run run-check is complete. " +
  "Run save verify.\n";

// The bytes of finish.json that save finish saves at `completedAt` in the attempt save-001 of the run, from the candidates of
// save.json: each fixed file with its artifact ID, its path and the SHA-256 of its candidate.
export function stoppedFinish(run: Pick<StageOneRun, "work">, completedAt: string): string {
  const { attemptId, baseline, candidates } = JSON.parse(readFileSync(join(run.work, "evidence/save-001/save.json"), "utf8")) as SaveRecord;
  const refs = { baseline: baseline.id, discovery: `${attemptId}-discovery`, findings: `${attemptId}-findings`,
    report: `${attemptId}-report` };
  const record: SaveFinish = { formatVersion: 1, attemptId, completedAt, fixed: candidates.map(({ kind, fixedPath, sha256 }) =>
    ({ kind, ref: refs[kind], path: fixedPath, sha256 })) };
  return JSON.stringify(record, null, 2) + "\n";
}

export class SavePassRun {
  readonly attemptId = "save-001";
  readonly #runs = new ComparisonPassRun("comparison published");
  readonly #states = new Map<SaveState, StageOneRun>();
  #copies = 0;

  // `last` is the last state that the cases of the file copy.
  constructor(last: "comparison published" | SaveState = "comparison published") {
    if (last === "comparison published") return;
    beforeAll(() => {
      const run = this.#runs.copy("comparison published");
      const actions = ["start", "collect", "finish"].slice(0, saveStates.indexOf(last) + 1);
      actions.forEach((action, index) => {
        expect(this.save(run, action)).toMatchObject({ status: 0, stderr: "" });
        this.#keep(saveStates[index] as SaveState, run);
      });
    }, 120_000);
  }

  // The scratch folder of the test file, for a run that a test makes itself.
  get scratch(): string {
    return this.#runs.scratch;
  }

  // A new copy of the pass run in the state, so that a case can change it.
  copy(state: SavePassState): StageOneRun {
    const run = this.#states.get(state as SaveState);
    if (run !== undefined) return copyPassRun(run, join(this.#runs.scratch, `save-${++this.#copies}`));
    if (saveStates.includes(state as SaveState)) throw new Error(`The test file has no run in the state ${state}.`);
    return this.#runs.copy(state as ComparisonState);
  }

  // Runs one action of the save command in the attempt, with the other `settings`, such as CHOOM_HIDE_PATHS.
  save(run: StageOneRun, action: string, settings: Record<string, string> = {}): CommandResult {
    return passCommand(run, this.attemptId, ["save", action], settings);
  }

  // Keeps a copy of the run in the state.
  #keep(state: SaveState, run: StageOneRun): void {
    this.#states.set(state, copyPassRun(run, join(this.#runs.scratch, "save-states", state.replaceAll(" ", "-"))));
  }
}
