import { join } from "node:path";
import { type LeakReviewRecords, leakReviewPaths, leakReviewSearch, reviewedLeakPacket } from "../fixtures/passes/leak-review-packet.ts";
import { makeScratch, removeScratch } from "./commands.ts";
import { type ComponentReview, componentReview, writeComponentReview } from "./component-review.ts";
import { SeededPassChain } from "./frozen-pass-run.ts";
import { copyPassRun, passCommand, savedRead, savedSearch } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The leak review of a pass run of the seeded repository through the command line (CR-006,
// pass 5, tickets L6 and L7), as the worker and the manager run it after the published call
// graph: comparison start and collect, a read of each file of leakReviewPaths and the search of
// leakReviewSearch, and finish with a review folder outside the run. The Stage 1 review of the
// run gives the folder test the role tests, so the comparison has a leak group from test code.
// The cases of a test file use these helpers in comparison-pass-run.ts. The scenarios use them
// too (LeakReviewRuns), so this module does not load the test runner.
type Run = Pick<StageOneRun, "work" | "tools">;

// The attempts of the call graph and of the comparison.
const callGraphAttempt = "call-graph-001";
const comparisonAttempt = "comparison-001";

// The last report of the worker of the leak review.
const leakReviewResponse = "I read the declaration and a use site of each leak group from production code and wrote the packet " +
  "as packet.yaml. comparison check prints no problem.\n";

// The review files of a leak review packet: the packet as YAML, the last report of the worker and the call record.
export const leakReview = (packet: object): ComponentReview => ({ ...componentReview(packet), response: leakReviewResponse });

// Runs one action of a pass command in the attempt, and stops with its output when the action fails.
function passed(run: Run, attemptId: string, args: readonly string[]): void {
  const result = passCommand(run, attemptId, args);
  if (result.status !== 0) throw new Error(`${args.join(" ")} failed: ${result.stderr}`);
}

// Publishes the call graph of a run with a frozen model in the attempt call-graph-001.
export function publishCallGraph(run: Run): void {
  for (const action of ["start", "collect", "finish"]) passed(run, callGraphAttempt, ["call-graph", action]);
}

// Reads each file of leakReviewPaths in their order with comparison read in the attempt, and then searches leakReviewSearch
// with comparison search (ticket L7). Returns the ID of the read record of each path and the ID of the search record.
export const saveLeakReviewRecords = (run: Run, attemptId: string): LeakReviewRecords => ({
  reads: Object.fromEntries(leakReviewPaths.map((path) => [path, savedRead(run, attemptId, ["comparison", "read", path])])),
  search: savedSearch(run, attemptId, ["comparison", "search", leakReviewSearch]),
});

// A pass run of the seeded repository after comparison collect and the records of the leak review, made one time in a new
// scratch folder, and a copy of it for each scenario. The step files remove the folder after the last scenario.
class LeakReviewRuns {
  #scratch: string | undefined;
  #run: StageOneRun | undefined;
  #records: LeakReviewRecords = { reads: {}, search: "" };
  #copies = 0;

  // A new copy of the collected run in the folder `work`. The first call makes the run.
  copy(work: string): StageOneRun {
    if (this.#run === undefined) {
      this.remove();
      this.#scratch = makeScratch();
      const run = SeededPassChain.make(join(this.#scratch, "chain"), [["test", ["tests"]]]).copy("frozen", join(this.#scratch, "run"));
      publishCallGraph(run);
      for (const action of ["start", "collect"]) passed(run, comparisonAttempt, ["comparison", action]);
      this.#records = saveLeakReviewRecords(run, comparisonAttempt);
      this.#run = run;
    }
    return copyPassRun(this.#run, work);
  }

  // The read records and the search record of the leak review in the collected run.
  get records(): LeakReviewRecords {
    return this.#records;
  }

  // Writes a new review folder of the packet below `folder`, and returns its path. The packet is by default the reviewed
  // packet of the collected run.
  reviewFolder(folder: string, packet: object = reviewedLeakPacket({ attemptId: comparisonAttempt, snapshotRef: "snapshot-check" },
    this.#records)): string {
    return writeComponentReview(join(folder, `leak-review-${++this.#copies}`), leakReview(packet));
  }

  // Removes the folder of the run, when a call made it.
  remove(): void {
    if (this.#scratch !== undefined) removeScratch(this.#scratch);
    this.#scratch = undefined;
    this.#run = undefined;
  }
}

export const leakReviewRuns = new LeakReviewRuns();
