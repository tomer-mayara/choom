import type { ComponentPacket } from "../../src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../fixtures/passes/component-packet.ts";
import { componentReview, writeComponentReview } from "./component-review.ts";
import { passCommand, readWholeFiles } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The component pass of a pass run through the command line (CR-006, tickets C1 to C5),
// as the worker and the manager run it: components start, collect, a read of each
// source file, and finish with a review folder outside the run. The interface pass
// (ticket I1) starts from the published component model.
type Run = Pick<StageOneRun, "work" | "tools">;

// Runs one action of the components command in the attempt, and stops with its output when the action fails.
function components(run: Run, attemptId: string, args: readonly string[], settings: Record<string, string> = {}): void {
  const result = passCommand(run, attemptId, ["components", ...args], settings);
  if (result.status !== 0) throw new Error(`components ${args.join(" ")} failed: ${result.stderr}`);
}

// Starts and collects a component pass attempt, with the settings of start such as CHOOM_HIDE_PATHS,
// and saves a read record of each source file. Returns the ID of the read record of each path.
export function collectedComponentPass(run: Run, attemptId: string, sources: readonly string[],
  settings: Record<string, string> = {}): SeededReads {
  components(run, attemptId, ["start"], settings);
  components(run, attemptId, ["collect"]);
  return readWholeFiles(run, attemptId, sources);
}

// Publishes the packet with components finish, from a new review folder at `folder` outside the run.
export function finishComponentPass(run: Run, attemptId: string, folder: string, packet: ComponentPacket): void {
  components(run, attemptId, ["finish", writeComponentReview(folder, componentReview(packet))]);
}

// Publishes the component pass of the seeded repository with the reviewed packet, from a review folder at `folder`.
export function publishSeededComponentPass(run: Run, attemptId: string, folder: string,
  settings: Record<string, string> = {}): void {
  const reads = collectedComponentPass(run, attemptId, seededSources, settings);
  finishComponentPass(run, attemptId, folder, reviewedPacket({ attemptId, snapshotRef: "snapshot-check" }, reads));
}
