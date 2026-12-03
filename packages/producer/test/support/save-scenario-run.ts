import { join } from "node:path";
import { makeScratch, removeScratch } from "./commands.ts";
import { leakReviewRuns } from "./leak-review-run.ts";
import { copyPassRun, passCommand } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The pass runs of the scenarios of the save pass (CR-006, ticket S1): the run of the leak review
// scenarios (leak-review-run.ts) after comparison collect and the records of the leak review, the
// same run after comparison finish with the reviewed leak review packet, and the complete run after
// save start, save collect and save finish in the attempt save-001. The first scenario of the test
// process that needs a run makes the two states of the comparison in a new scratch folder, and the
// first scenario that needs the complete run makes it from the published comparison. Each scenario
// copies a state. The step files remove the folder after the last scenario. This module does not
// load the test runner.
type SaveScenarioState = "comparison collected" | "comparison published" | "save finished";

const comparisonAttempt = "comparison-001";
const saveAttempt = "save-001";

// Runs one action of a pass command in the attempt, and stops with its output when the action fails.
function passed(run: StageOneRun, attemptId: string, args: readonly string[]): void {
  const result = passCommand(run, attemptId, args);
  if (result.status !== 0) throw new Error(`${args.join(" ")} failed: ${result.stderr}`);
}

class SaveScenarioRuns {
  #scratch: string | undefined;
  readonly #states = new Map<SaveScenarioState, StageOneRun>();

  // A new copy of the run in the state, in the folder `work`. The first call makes the states of the comparison, and the first
  // call for the complete run makes it.
  copy(state: SaveScenarioState, work: string): StageOneRun {
    if (this.#states.size === 0) {
      this.#scratch = makeScratch();
      const run = leakReviewRuns.copy(join(this.#scratch, "run"));
      this.#states.set("comparison collected", copyPassRun(run, join(this.#scratch, "comparison-collected")));
      passed(run, comparisonAttempt, ["comparison", "finish", leakReviewRuns.reviewFolder(this.#scratch)]);
      this.#states.set("comparison published", copyPassRun(run, join(this.#scratch, "comparison-published")));
    }
    if (state === "save finished" && !this.#states.has(state)) {
      const run = copyPassRun(this.#states.get("comparison published") as StageOneRun, join(this.#scratch as string, "save-finished"));
      for (const action of ["start", "collect", "finish"]) passed(run, saveAttempt, ["save", action]);
      this.#states.set(state, run);
    }
    const run = this.#states.get(state);
    if (run === undefined) throw new Error(`The scenarios have no run in the state ${state}.`);
    return copyPassRun(run, work);
  }

  // Removes the folder of the runs, when a call made it.
  remove(): void {
    if (this.#scratch !== undefined) removeScratch(this.#scratch);
    this.#scratch = undefined;
    this.#states.clear();
  }
}

export const saveScenarioRuns = new SaveScenarioRuns();
