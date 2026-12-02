import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ComponentPacketNote, ComponentScope, InterfacePacket, SurfaceInventory } from "../../src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../fixtures/passes/component-packet.ts";
import { type DeclarationReads, reviewedInterfacePacket } from "../fixtures/passes/interface-packet.ts";
import { makeScratch, removeScratch } from "./commands.ts";
import { collectedComponentPass, finishComponentPass } from "./component-pass-run.ts";
import { writeComponentReview } from "./component-review.ts";
import { collectedInterfacePass, interfaceReview } from "./interface-pass-run.ts";
import { copyPassRun, passCommand, type RoleRecord, savedRead, seededPassRun } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The model of a pass run, frozen through the command line as the workers and the manager
// freeze it (CR-006, tickets C4 and G6): the component pass and then the interface pass, each
// published with finish from a review folder outside the run. Each action of the call graph
// command needs a run with a frozen model. The seeded repository gets the reviewed packets of
// its fixtures, and a copy of its run folder in each state on the way (SeededPassChain).
// Another target, such as the workspace of ticket G5, gets a small generated packet for each
// pass (freezeGeneratedModel). The scenarios use these helpers too, so this module does not
// load the test runner.
type Run = Pick<StageOneRun, "work" | "tools">;

// The states of a pass run of the seeded repository on the way to the freeze of its model, in
// their order: after Stage 1, after components collect and a read of each source file, after
// components finish, after interfaces collect and a read of the declaration of each public
// member, and after interfaces finish, which freezes the model.
export type SeededState = "stage-1" | "components collected" | "components published" | "interfaces collected" | "frozen";

// The attempts of the two passes of the model.
const componentAttempt = "components-001";
const interfaceAttempt = "interfaces-001";
const snapshotRef = "snapshot-check";
// The words of a generated packet. A generated packet shows the commands, and not the components of the target.
const generated = "A generated packet of a test";

// Runs one action of a pass command in the attempt, and stops with its output when the action fails.
function passed(run: Run, attemptId: string, args: readonly string[]): void {
  const result = passCommand(run, attemptId, args);
  if (result.status !== 0) throw new Error(`${args.join(" ")} failed: ${result.stderr}`);
}

// The value of a JSON record of an attempt of the run.
const savedJson = <Saved>(run: Run, attemptId: string, name: string): Saved =>
  JSON.parse(readFileSync(join(run.work, "evidence", attemptId, name), "utf8")) as Saved;

// Publishes the interface packet of the attempt of the interface pass from a new review folder at `folder`, which freezes the model.
function freeze(run: Run, folder: string, packet: InterfacePacket): void {
  passed(run, interfaceAttempt, ["interfaces", "finish", writeComponentReview(folder, interfaceReview(packet))]);
}

// Publishes a small generated packet for each pass of the model of a pass run after Stage 1,
// from review folders below `folder`, so that the model of the run is frozen. One component
// owns all files of the scope list, and the worker reads only the first file. The interface
// packet gives each top-level member of the surface inventory the class unknown, so it cites
// no read record and has no interface.
export function freezeGeneratedModel(run: Run, folder: string): void {
  for (const action of ["start", "collect"]) passed(run, componentAttempt, ["components", action]);
  const scope = savedJson<ComponentScope>(run, componentAttempt, "scope.json");
  const paths = scope.files.map(({ path }) => path);
  const [first = ""] = paths;
  const read = savedRead(run, componentAttempt, ["components", "read", first]);
  const fileNotes = scope.files.filter(({ path, noteRequired }) => noteRequired || path === first)
    .map(({ path }): ComponentPacketNote => (path === first
      ? { path, does: "Holds code of the target.", hides: [], state: null, words: [], readRefs: [read] }
      : { path, notRead: `${generated} reads one file.` }));
  finishComponentPass(run, componentAttempt, join(folder, "component-review"), { formatVersion: 1, attemptId: componentAttempt,
    snapshotRef: scope.snapshotRef, fileNotes, components: [{ id: "target", name: "Target", purpose: "Holds the code of the target.",
      groupingReason: `${generated} gives each file to one component.`, paths, readRefs: [read] }] });
  for (const action of ["start", "collect"]) passed(run, interfaceAttempt, ["interfaces", action]);
  const surface = savedJson<SurfaceInventory>(run, interfaceAttempt, "surface.json");
  const members = surface.components.flatMap((component) => component.members).filter(({ member }) => member === null)
    .map(({ id }) => id);
  freeze(run, join(folder, "interface-review"), { formatVersion: 1, attemptId: interfaceAttempt, snapshotRef: surface.snapshotRef,
    classification: members.length === 0 ? [] : [{ members, class: "unknown", reason: `${generated} does not decide the class.` }],
    interfaces: [] });
}

// A pass run of the seeded repository, made one time through the command line with the
// reviewed packets of the fixtures, and a copy of its run folder in each state. A test copies
// a state for each case.
export class SeededPassChain {
  // The read record of each source file in the attempt of the component pass, by path.
  readonly componentReads: SeededReads;
  // The read record of the declaration of each public member in the attempt of the interface pass, by member.
  readonly declarationReads: DeclarationReads;
  readonly #states: ReadonlyMap<SeededState, StageOneRun>;

  private constructor(states: ReadonlyMap<SeededState, StageOneRun>, componentReads: SeededReads, declarationReads: DeclarationReads) {
    this.#states = states;
    this.componentReads = componentReads;
    this.declarationReads = declarationReads;
  }

  // Makes the chain in the folder `scratch`: the run in scratch/run, and the copy of each state below scratch/states. The Stage 1
  // review has the role records `roles` after its first role record, such as [["test", ["tests"]]] for the comparison (ticket L3).
  static make(scratch: string, roles: readonly RoleRecord[] = []): SeededPassChain {
    mkdirSync(scratch, { recursive: true });
    const run = seededPassRun(scratch, roles);
    const states = new Map<SeededState, StageOneRun>();
    const keep = (state: SeededState): void => {
      states.set(state, copyPassRun(run, join(scratch, "states", state.replaceAll(" ", "-"))));
    };
    keep("stage-1");
    const componentReads = collectedComponentPass(run, componentAttempt, seededSources);
    keep("components collected");
    finishComponentPass(run, componentAttempt, join(scratch, "component-review"),
      reviewedPacket({ attemptId: componentAttempt, snapshotRef }, componentReads));
    keep("components published");
    const declarationReads = collectedInterfacePass(run, interfaceAttempt);
    keep("interfaces collected");
    freeze(run, join(scratch, "interface-review"), reviewedInterfacePacket({ attemptId: interfaceAttempt, snapshotRef },
      declarationReads));
    keep("frozen");
    return new SeededPassChain(states, componentReads, declarationReads);
  }

  // A new copy of the run in the state, in the folder `work`, so that a case can change it.
  copy(state: SeededState, work: string): StageOneRun {
    const run = this.#states.get(state);
    if (run === undefined) throw new Error(`The chain has no run in the state ${state}.`);
    return copyPassRun(run, work);
  }
}

// The seeded pass chain of the scenarios of one test process. The first scenario that needs a
// state of it makes it in a new scratch folder, and each scenario copies a state. The step
// files remove the folder after the last scenario.
class ScenarioChain {
  #scratch: string | undefined;
  #chain: SeededPassChain | undefined;

  // The chain, which the first call makes.
  get(): SeededPassChain {
    if (this.#chain === undefined) {
      this.remove();
      this.#scratch = makeScratch();
      this.#chain = SeededPassChain.make(this.#scratch);
    }
    return this.#chain;
  }

  // Removes the folder of the chain, when a call made it.
  remove(): void {
    if (this.#scratch !== undefined) removeScratch(this.#scratch);
    this.#scratch = undefined;
    this.#chain = undefined;
  }
}

export const scenarioChain = new ScenarioChain();
