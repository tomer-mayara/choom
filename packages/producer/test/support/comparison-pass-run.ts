import { beforeAll, expect } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { ComparisonReviewPacket, InterfacePacket } from "../../src/generated/contracts.ts";
import { reviewedInterfacePacket } from "../fixtures/passes/interface-packet.ts";
import { type LeakReviewRecords, reviewedLeakPacket } from "../fixtures/passes/leak-review-packet.ts";
import { componentDeclarations, seededRepository } from "../fixtures/passes/seeded-repository.ts";
import { CallGraphPassRun, type CallGraphState } from "./call-graph-pass-run.ts";
import type { CommandResult } from "./commands.ts";
import { publishSeededComponentPass } from "./component-pass-run.ts";
import { type ComponentReview, writeComponentReview } from "./component-review.ts";
import type { SeededState } from "./frozen-pass-run.ts";
import { collectedInterfacePass, interfaceReview } from "./interface-pass-run.ts";
import { leakReview, publishCallGraph, saveLeakReviewRecords } from "./leak-review-run.ts";
import { completeStageOne, copyPassRun, newPassRun, passCommand, type RoleRecord } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The cases of a test file of the comparison (CR-006, tickets L1 to L4) on copies of one pass
// run of the seeded repository whose Stage 1 review gives the folder test the role tests (ticket
// L3): each state of the seeded pass chain up to the frozen model, each state of the call graph
// attempt call-graph-001 up to the published call graph (call-graph-pass-run.ts), and, when the
// file needs it, the states of the attempt comparison-001 up to the last state that the file
// needs: after comparison start, after collect with a read of each file of the leak review
// (ticket L6) and the search of the leak review (ticket L7), and after finish with the reviewed
// leak review packet. The constructor adds the
// hooks of the file. A run whose interface packet gives one member the class unknown is in
// unknownMemberRun, and a run whose component pass hid the three component.yaml files of the
// target is in hiddenGraphRun.
type AttemptState = "comparison started" | "comparison collected" | "comparison published";
export type ComparisonState = SeededState | CallGraphState | AttemptState;

// The role record of the Stage 1 review of the comparison tests.
const testRoles: readonly RoleRecord[] = [["test", ["tests"]]];
const interfaceAttempt = "interfaces-001";

// Runs one action of a pass command in the attempt, and stops with its output when the action fails.
function passed(run: StageOneRun, attemptId: string, args: readonly string[]): void {
  const result = passCommand(run, attemptId, args);
  if (result.status !== 0) throw new Error(`${args.join(" ")} failed: ${result.stderr}`);
}

// The packet with the member `id` in a new last entry of the classification with the class unknown. No other entry and no
// interface names the member.
const unknownMember = (packet: InterfacePacket, id: string): InterfacePacket => ({ ...packet,
  classification: [...packet.classification.map((entry) => ({ ...entry, members: entry.members.filter((member) => member !== id) })),
    { members: [id], class: "unknown", reason: "The documents do not say if another component needs this member." }],
  interfaces: packet.interfaces.map((item) => ({ ...item, entries: item.entries.filter((entry) => entry.member !== id) })) });

export class ComparisonPassRun {
  readonly attemptId = "comparison-001";
  readonly #runs = new CallGraphPassRun("published", testRoles);
  readonly #states = new Map<AttemptState, StageOneRun>();
  // The read record of each file of the leak review and the search record in a collected or a published attempt (tickets L6
  // and L7).
  #records: LeakReviewRecords = { reads: {}, search: "" };
  #copies = 0;

  // `last` is the last state that the cases of the file copy.
  constructor(last: "published" | AttemptState) {
    if (last === "published") return;
    beforeAll(() => {
      const run = this.#runs.copy("published");
      expect(this.comparison(run, "start")).toMatchObject({ status: 0, stderr: "" });
      this.#keep("comparison started", run);
      if (last === "comparison started") return;
      expect(this.comparison(run, "collect")).toMatchObject({ status: 0, stderr: "" });
      this.#records = saveLeakReviewRecords(run, this.attemptId);
      this.#keep("comparison collected", run);
      if (last !== "comparison published") return;
      expect(this.comparison(run, "finish", {}, this.reviewFolder())).toMatchObject({ status: 0, stderr: "" });
      this.#keep("comparison published", run);
    }, 120_000);
  }

  // The scratch folder of the test file, for a run that a test makes itself.
  get scratch(): string {
    return this.#runs.scratch;
  }

  // The read record of each file of the leak review, by path, and the search record, in a collected or a published attempt
  // (tickets L6 and L7).
  get records(): LeakReviewRecords {
    return this.#records;
  }

  // A new copy of the pass run in the state, so that a case can change it.
  copy(state: ComparisonState): StageOneRun {
    const run = this.#states.get(state as AttemptState);
    if (run !== undefined) return copyPassRun(run, join(this.#runs.scratch, `comparison-${++this.#copies}`));
    if (["comparison started", "comparison collected", "comparison published"].includes(state))
      throw new Error(`The test file has no run in the state ${state}.`);
    return this.#runs.copy(state as SeededState | CallGraphState);
  }

  // Runs one action of the comparison command in the attempt, with the other `settings`, such as CHOOM_HIDE_PATHS, and the
  // arguments of the action.
  comparison(run: StageOneRun, action: string, settings: Record<string, string> = {}, ...args: string[]): CommandResult {
    return passCommand(run, this.attemptId, ["comparison", action, ...args], settings);
  }

  // A new copy of the reviewed leak review packet of the seeded repository, which cites the read records and the search record
  // of the run (tickets L6 and L7).
  packet(): ComparisonReviewPacket {
    return reviewedLeakPacket({ attemptId: this.attemptId, snapshotRef: "snapshot-check" }, this.#records);
  }

  // Writes a new review folder outside the run, by default with the reviewed leak review packet, and returns its path.
  reviewFolder(review: ComponentReview = leakReview(this.packet())): string {
    return writeComponentReview(join(this.#runs.scratch, "reviews", `review-${++this.#copies}`), review);
  }

  // Keeps a copy of the run in the state, when the file needs that state.
  #keep(state: AttemptState, run: StageOneRun): void {
    this.#states.set(state, copyPassRun(run, join(this.#runs.scratch, "comparison-states", state.replaceAll(" ", "-"))));
  }

  // A new copy of the run after interfaces collect, whose interface pass publishes the reviewed packet with the member `id` in a
  // new last entry with the class unknown. The run then has a published call graph and a started comparison attempt.
  unknownMemberRun(id: string): StageOneRun {
    const run = this.#runs.copy("interfaces collected");
    const packet = unknownMember(reviewedInterfacePacket({ attemptId: interfaceAttempt, snapshotRef: "snapshot-check" },
      this.#runs.declarationReads), id);
    const review = writeComponentReview(join(this.#runs.scratch, `unknown-review-${++this.#copies}`), interfaceReview(packet));
    passed(run, interfaceAttempt, ["interfaces", "finish", review]);
    publishCallGraph(run);
    passed(run, this.attemptId, ["comparison", "start"]);
    return run;
  }
}

// A pass run in the folder of the seeded repository with its three component.yaml files, whose component pass hid them: the
// component pass and the interface pass with the reviewed packets, and the published call graph call-graph-001.
export function hiddenGraphRun(folder: string): StageOneRun {
  mkdirSync(folder, { recursive: true });
  const run = completeStageOne(newPassRun(folder, { ...seededRepository, ...componentDeclarations }));
  publishSeededComponentPass(run, "components-001", join(folder, "component-review"),
    { CHOOM_HIDE_PATHS: JSON.stringify(["**/component.yaml"]) });
  const reads = collectedInterfacePass(run, interfaceAttempt);
  const packet = reviewedInterfacePacket({ attemptId: interfaceAttempt, snapshotRef: "snapshot-check" }, reads);
  passed(run, interfaceAttempt, ["interfaces", "finish", writeComponentReview(join(folder, "interface-review"), interfaceReview(packet))]);
  publishCallGraph(run);
  return run;
}
