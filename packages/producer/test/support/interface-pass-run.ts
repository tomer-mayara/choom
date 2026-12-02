import type { InterfacePacket } from "../../src/generated/contracts.ts";
import { type DeclarationReads, seededDeclarationLines, seededPublicMembers } from "../fixtures/passes/interface-packet.ts";
import { type ComponentReview, componentReview } from "./component-review.ts";
import { passCommand, savedRead } from "./pass-run.ts";
import type { StageOneRun } from "./stage-1-run.ts";

// The interface pass of a pass run of the seeded repository through the command line
// (CR-006, ticket I4), as the worker and the manager run it after the published component
// pass: interfaces start, collect, a read of the declaration of each member that the reviewed
// interface packet marks public, and finish with a review folder outside the run. The cases
// of a test file that work on copies of one such run are in started-pass-run.ts
// (InterfacePassRun). The scenarios use these helpers too, so this module does not load the
// test runner.
type Run = Pick<StageOneRun, "work" | "tools">;

// The last report of the worker of the interface pass.
const interfaceResponse = "I read the declaration of each member that I mark public and wrote the packet as packet.yaml. " +
  "interfaces check prints no problem.\n";

// The review files of an interface packet: the packet as YAML, the last report of the worker and the call record.
export const interfaceReview = (packet: InterfacePacket | object): ComponentReview =>
  ({ ...componentReview(packet), response: interfaceResponse });

// Saves a read record of the declaration of each member that the reviewed interface packet marks public, with interfaces read,
// in the order of the entries, and returns the ID of the read record of each member.
export function readDeclarations(run: Run, attemptId: string): DeclarationReads {
  return Object.fromEntries(seededPublicMembers.map((member) => {
    const [path = ""] = member.split("#");
    const lines = (seededDeclarationLines[member] ?? []).map(String);
    return [member, savedRead(run, attemptId, ["interfaces", "read", path, ...lines])];
  }));
}

// Starts and collects an attempt of the interface pass after the published component pass, and reads the declarations of the
// public members. Returns the ID of the read record of each public member.
export function collectedInterfacePass(run: Run, attemptId: string): DeclarationReads {
  for (const action of ["start", "collect"]) {
    const result = passCommand(run, attemptId, ["interfaces", action]);
    if (result.status !== 0) throw new Error(`interfaces ${action} failed: ${result.stderr}`);
  }
  return readDeclarations(run, attemptId);
}
