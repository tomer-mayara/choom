import { parse, stringify } from "yaml";
import { PacketCheck, type PacketFacts, type PacketReport } from "../../src/components-packet.ts";
import type { ComponentPacket } from "../../src/generated/contracts.ts";
import { reviewedPacket, seededSources } from "../fixtures/passes/component-packet.ts";
import { seededRepository } from "../fixtures/passes/seeded-repository.ts";

// The facts of the unit tests of components check (CR-006, ticket C3): an attempt of the
// seeded repository with one whole-file read record of each source file in path order,
// read-001 to read-009, and read-010 of README.md. Each source file needs a note. The
// attempt hides no file.
const attempt = { attemptId: "components-001", snapshotRef: "snapshot-check" };
export const readIds: Record<string, string> = Object.fromEntries(seededSources.map((path, index) =>
  [path, `components-001-read-${String(index + 1).padStart(3, "0")}`]));
export const readmeRead = "components-001-read-010";
export const seededFacts: PacketFacts = {
  ...attempt, inventory: Object.keys(seededRepository).sort(),
  scope: seededSources.map((path) => ({ path, roles: [], roleRefs: [], noteRequired: true })),
  reads: new Map([...Object.entries(readIds).map(([path, id]): [string, string] => [id, path]), [readmeRead, "README.md"]]),
  hidden: [],
};

// A new copy of the reviewed packet of the seeded repository.
export const packet = (): ComponentPacket => reviewedPacket(attempt, readIds);

// The report of components check on a value, which the test writes as YAML.
export const report = (value: unknown, facts: PacketFacts = seededFacts): PacketReport =>
  new PacketCheck(facts, (text) => parse(text)).check(stringify(value));

// The problems of a changed copy of the reviewed packet.
export const problems = (change: (value: ComponentPacket) => unknown): string[] => report(change(packet())).problems;
