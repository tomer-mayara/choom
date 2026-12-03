import { afterAll, beforeAll, expect } from "bun:test";
import { join } from "node:path";
import type { ComponentPacket, InterfacePacket } from "../../src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../fixtures/passes/component-packet.ts";
import { type DeclarationReads, reviewedInterfacePacket } from "../fixtures/passes/interface-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "./commands.ts";
import { publishSeededComponentPass } from "./component-pass-run.ts";
import { type ComponentReview, componentReview, writeComponentReview } from "./component-review.ts";
import { collectedInterfacePass, interfaceReview } from "./interface-pass-run.ts";
import { commandOutcome, copyPassRun, passCommand, readWholeFiles, seededPassRun } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The cases of a test file on copies of one pass run of the seeded repository after
// components start (CR-006). The constructor adds the hooks of the file: they make the
// run before the first case and remove the scratch folder after the last case. A run
// that is collected also has a read record of each source file, from read-001, and a
// published run also has the component pass of the reviewed packet (ticket C5). Ticket
// I4 adds the cases of the interface pass (InterfacePassRun), and the copies of a run and
// the review folders that both kinds of cases use (PassRunCopies).
export type PassRunState = "started" | "collected" | "published";

// The copies of one pass run of a test file, and its review folders outside the run. Before the first case, `prepare` makes
// the run in a new scratch folder within `timeout` milliseconds. After the last case, the scratch folder is removed.
class PassRunCopies {
  #scratch = "";
  #base: StageOneRun | undefined;
  #copies = 0;
  #reviews = 0;

  constructor(prepare: (scratch: string) => StageOneRun, timeout: number) {
    beforeAll(() => {
      this.#scratch = makeScratch();
      this.#base = prepare(this.#scratch);
    }, timeout);
    afterAll(() => removeScratch(this.#scratch));
  }

  // The scratch folder of the test file, for a run that a test makes itself.
  get scratch(): string {
    return this.#scratch;
  }

  // A new copy of the pass run, so that a case can change it.
  copy(): StageOneRun {
    if (this.#base === undefined) throw new Error("The pass run is made before the first case.");
    return copyPassRun(this.#base, join(this.#scratch, `run-${++this.#copies}`));
  }

  // Writes a new review folder with the review outside the run, and returns its path.
  reviewFolder(review: ComponentReview): string {
    return writeComponentReview(join(this.#scratch, "reviews", `review-${++this.#reviews}`), review);
  }
}

export class StartedPassRun {
  readonly attemptId: string;
  readonly #runs: PassRunCopies;
  #reads: SeededReads = {};

  constructor(attemptId: string, state: PassRunState = "started") {
    this.attemptId = attemptId;
    this.#runs = new PassRunCopies((scratch) => {
      const base = seededPassRun(scratch);
      expect(passCommand(base, attemptId, ["components", "start"]).status).toBe(0);
      if (state === "started") return base;
      expect(this.components(base, "collect").status).toBe(0);
      this.#reads = readWholeFiles(base, attemptId, seededSources);
      if (state === "published")
        expect(this.components(base, "finish", this.reviewFolder())).toMatchObject({ status: 0, stderr: "" });
      return base;
    }, 240_000);
  }

  // The scratch folder of the test file, for a run that a test makes itself.
  get scratch(): string {
    return this.#runs.scratch;
  }

  // The read record of each source file, by path, in a collected or a published run.
  get reads(): SeededReads {
    return this.#reads;
  }

  // A new copy of the pass run, so that a case can change it.
  copy(): StageOneRun {
    return this.#runs.copy();
  }

  // Runs one action of the components command in the attempt, such as ["read", PATH].
  components(run: StageOneRun, ...args: string[]): CommandResult {
    return passCommand(run, this.attemptId, ["components", ...args]);
  }

  // A new copy of the reviewed packet of the seeded repository, which cites the read records of the run.
  packet(): ComponentPacket {
    return reviewedPacket({ attemptId: this.attemptId, snapshotRef: "snapshot-check" }, this.#reads);
  }

  // Writes a new review folder outside the run, by default with the reviewed packet, and returns its path.
  reviewFolder(review: ComponentReview = componentReview(this.packet())): string {
    return this.#runs.reviewFolder(review);
  }
}

// The cases of a test file on copies of one pass run of the seeded repository after the published component pass, interfaces
// start, collect and a read of the declaration of each member that the reviewed interface packet marks public, in the attempt
// interfaces-001 (ticket I4). A published run also has the interface pass of the reviewed interface packet.
export class InterfacePassRun {
  readonly attemptId = "interfaces-001";
  readonly #runs: PassRunCopies;
  #reads: DeclarationReads = {};

  constructor(state: Exclude<PassRunState, "started"> = "collected") {
    this.#runs = new PassRunCopies((scratch) => {
      const base = seededPassRun(scratch);
      publishSeededComponentPass(base, "components-001", join(scratch, "component-review"));
      this.#reads = collectedInterfacePass(base, this.attemptId);
      if (state === "published")
        expect(this.interfaces(base, "finish", this.reviewFolder())).toMatchObject({ status: 0, stderr: "" });
      return base;
    }, 300_000);
  }

  // A new copy of the pass run, so that a case can change it.
  copy(): StageOneRun {
    return this.#runs.copy();
  }

  // Runs one action of the interfaces command in the attempt, such as ["finish", FOLDER].
  interfaces(run: StageOneRun, ...args: string[]): CommandResult {
    return passCommand(run, this.attemptId, ["interfaces", ...args]);
  }

  // A new copy of the reviewed interface packet of the seeded repository, which cites the read records of the run.
  packet(): InterfacePacket {
    return reviewedInterfacePacket({ attemptId: this.attemptId, snapshotRef: "snapshot-check" }, this.#reads);
  }

  // Writes a new review folder outside the run, by default with the reviewed interface packet, and returns its path.
  reviewFolder(review: ComponentReview = interfaceReview(this.packet())): string {
    return this.#runs.reviewFolder(review);
  }
}

// The command refuses with exit code 1 and the message, and the run does not change.
export function expectRefusal(run: StageOneRun, command: () => CommandResult, message: string): void {
  expect(commandOutcome(run, command)).toEqual({ status: 1, stdout: "", stderr: message + "\n", changedRun: false });
}
