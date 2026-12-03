import { afterAll, beforeAll, expect } from "bun:test";
import { join } from "node:path";
import type { DeclarationReads } from "../fixtures/passes/interface-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "./commands.ts";
import { SeededPassChain, type SeededState } from "./frozen-pass-run.ts";
import { copyPassRun, passCommand, type RoleRecord } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The cases of a test file on copies of one pass run of the seeded repository (CR-006, tickets
// C4 and G6): each state of the seeded pass chain up to the frozen model, and then each state of
// the call graph attempt call-graph-001 up to the last state that the file needs: after
// call-graph start, after collect, and after finish. The constructor adds the hooks of the file:
// they make the run before the first case and remove the scratch folder after the last case. The
// comparison (ticket L3) gives the run a Stage 1 role record for the folder test.
export type CallGraphState = "started" | "collected" | "published";

// The action that makes each state of the call graph attempt, in their order.
const actions: readonly [CallGraphState, string][] = [["started", "start"], ["collected", "collect"], ["published", "finish"]];

export class CallGraphPassRun {
  readonly attemptId = "call-graph-001";
  #scratch = "";
  #chain: SeededPassChain | undefined;
  readonly #states = new Map<CallGraphState, StageOneRun>();
  #copies = 0;

  // `last` is the last state that the cases of the file copy. The Stage 1 review of the run has the role records `roles` after
  // its first role record.
  constructor(last: CallGraphState | "frozen", roles: readonly RoleRecord[] = []) {
    beforeAll(() => {
      this.#scratch = makeScratch();
      this.#chain = SeededPassChain.make(join(this.#scratch, "chain"), roles);
      const run = this.#chain.copy("frozen", join(this.#scratch, "call-graph"));
      for (const [state, action] of actions.slice(0, actions.findIndex(([name]) => name === last) + 1)) {
        expect(this.callGraph(run, action)).toMatchObject({ status: 0, stderr: "" });
        this.#states.set(state, copyPassRun(run, join(this.#scratch, "states", state)));
      }
    }, 300_000);
    afterAll(() => removeScratch(this.#scratch));
  }

  // The scratch folder of the test file, for a run that a test makes itself.
  get scratch(): string {
    return this.#scratch;
  }

  // The read record of the declaration of each public member in the attempt of the interface pass, by member.
  get declarationReads(): DeclarationReads {
    if (this.#chain === undefined) throw new Error("The pass run is made before the first case.");
    return this.#chain.declarationReads;
  }

  // A new copy of the pass run in the state, so that a case can change it.
  copy(state: SeededState | CallGraphState): StageOneRun {
    const work = join(this.#scratch, `run-${++this.#copies}`);
    const run = this.#states.get(state as CallGraphState);
    if (run !== undefined) return copyPassRun(run, work);
    if (this.#chain === undefined) throw new Error("The pass run is made before the first case.");
    return this.#chain.copy(state as SeededState, work);
  }

  // Runs one action of the call-graph command in the attempt, such as finish, with the other `settings`, such as CHOOM_HIDE_PATHS.
  callGraph(run: StageOneRun, action: string, settings: Record<string, string> = {}): CommandResult {
    return passCommand(run, this.attemptId, ["call-graph", action], settings);
  }
}
