import { parse, stringify } from "yaml";
import type { InterfacePacket, InterfacePacketClassification, InterfacePacketInterface, SurfaceDeclaration, SurfaceMember }
  from "../../src/generated/contracts.ts";
import { InterfacePacketCheck, type InterfacePacketFacts, type InterfacePacketReport } from "../../src/interfaces-packet.ts";
import type { TypeFacts } from "../../src/interfaces-types.ts";
import type { LineRange, ReadRange } from "../../src/pass-reads.ts";
import { reviewedInterfacePacket, seededDeclarationKinds, seededDeclarationLines, seededPublicMembers, seededSignatures,
  seededSurfaceMembers, seededTypeFacts } from "../fixtures/passes/interface-packet.ts";

// The facts of the unit tests of interfaces check (CR-006, tickets I2 to I4): an attempt of
// the seeded repository whose surface inventory has the 24 members of its 4 components, with
// the signature and the lines of each declaration, and changed copies of the reviewed
// interface packet. Each copy has its own lists. Ticket I4: the attempt has a read record of
// the declaration of each member that the reviewed packet marks public, interfaces-001-read-001
// to interfaces-001-read-014 in the order of the entries, as the fixture run reads them. Ticket
// D2: each declaration of the seeded facts has its kind, and the seeded facts have the types that
// the members and the types of the seeded repository name. Other facts name no type.
const attempt = { attemptId: "interfaces-001", snapshotRef: "snapshot-check" };
type InventoryMember = InterfacePacketFacts["components"][number]["members"][number];
type Kind = SurfaceDeclaration["kind"];

// No type that a member names, and no type with fields (ticket D2): check 10 finds no problem with these facts.
const noTypes: TypeFacts = { named: new Map(), types: new Map() };

// The ID of the read record NNN of the attempt, such as interfaces-001-read-003.
export const readId = (number: number): string => `${attempt.attemptId}-read-${String(number).padStart(3, "0")}`;

// A member of a surface inventory from its ID: the path before the #, the symbol, and the member path after the first dot.
// The member has one declaration for each of the signatures, in this order: null is a declaration without a signature. The
// declaration has the lines of the same place in `lines`, or the line 1. Each declaration has the kind `kind` (ticket D2).
export function memberOf(id: string, signatures: readonly (string | null)[] = [null], lines: readonly LineRange[] = [],
  kind: Kind = "function", visibility: SurfaceMember["visibility"] = "public"): InventoryMember {
  const [path = "", name = ""] = id.split("#");
  const [symbol = "", ...member] = name.split(".");
  return { id, path, symbol, member: member.length === 0 ? null : member.join("."), visibility,
    declarations: signatures.map((signature, index) => ({ kind, signature, lines: lines[index] ?? [1, 1] })) };
}

// The facts of an attempt whose surface inventory has these member IDs for each component, in this order. `signatures` gives
// the signatures of the declarations of a member by its ID: a member that it does not name has one declaration without a
// signature. `lines` gives the lines of the declarations of a member by its ID. `reads` gives the file and the lines of each
// read record of the attempt by its ID (ticket I4). `kinds` gives the kind of the declarations of a member by its ID, else
// function (ticket D2). The facts name no type.
export const interfaceFacts = (members: Record<string, readonly string[]>,
  signatures: Record<string, readonly (string | null)[]> = {}, reads: Record<string, ReadRange> = {},
  lines: Record<string, readonly LineRange[]> = {}, kinds: Record<string, Kind> = {}): InterfacePacketFacts =>
  ({ ...attempt, components: Object.entries(members).map(([id, ids]) => ({ id, members: ids.map((member) =>
    memberOf(member, signatures[member], lines[member], kinds[member])) })), reads: new Map(Object.entries(reads)), types: noTypes });

// The read record of the declaration of each member that the reviewed packet marks public, by the ID of the member.
export const seededReadIds: Record<string, string> = Object.fromEntries(seededPublicMembers.map((member, index) =>
  [member, readId(index + 1)]));
export const seededInterfaceFacts: InterfacePacketFacts = { ...interfaceFacts(seededSurfaceMembers,
  Object.fromEntries(Object.entries(seededSignatures).map(([id, signature]) => [id, [signature]])),
  Object.fromEntries(seededPublicMembers.map((member) => [seededReadIds[member] as string,
    { path: member.split("#")[0] as string, lines: seededDeclarationLines[member] as LineRange }])),
  Object.fromEntries(Object.entries(seededDeclarationLines).map(([id, range]) => [id, [range]])), seededDeclarationKinds),
types: seededTypeFacts };

// A new copy of the reviewed interface packet of the seeded repository.
export function interfacePacket(): InterfacePacket {
  const packet = reviewedInterfacePacket(attempt, seededReadIds);
  return { ...packet, classification: packet.classification.map((entry) => ({ ...entry, members: [...entry.members],
    ...entry.readRefs && { readRefs: [...entry.readRefs] } })),
  interfaces: packet.interfaces.map((item) => ({ ...item, entries: item.entries.map((entry) => ({ ...entry })) })) };
}

// The report of interfaces check on a value, which the test writes as YAML.
export const interfaceReport = (value: unknown, facts: InterfacePacketFacts = seededInterfaceFacts): InterfacePacketReport =>
  new InterfacePacketCheck(facts, (text) => parse(text)).check(stringify(value));

// The problems of a changed copy of the reviewed interface packet.
export const interfaceProblems = (change: (value: InterfacePacket) => unknown): string[] =>
  interfaceReport(change(interfacePacket())).problems;

// The entries of classification of the packet after a change, by their number from 1.
export const withEntries = (change: (entries: InterfacePacketClassification[]) => unknown) =>
  (value: InterfacePacket): unknown => ({ ...value, classification: change(value.classification) });

// The packet after a change to the interface of a component.
export const withInterface = (component: string, change: (item: InterfacePacketInterface) => unknown) =>
  (value: InterfacePacket): unknown =>
    ({ ...value, interfaces: value.interfaces.map((item) => (item.component === component ? change(item) : item)) });

// The packet after a change to the signature of the entry of a member in the interface of a component.
export const withSignature = (component: string, member: string, signature: unknown) => withInterface(component, (item) =>
  ({ ...item, entries: item.entries.map((entry) => (entry.member === member ? { ...entry, signature } : entry)) }));
