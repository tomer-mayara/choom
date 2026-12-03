import { parse, stringify } from "yaml";
import { LeakReviewPacketCheck, type LeakReviewFacts, type LeakReviewReport } from "../../src/comparison-review-packet.ts";
import type { ComparisonPacketExplanation, ComparisonReviewGroup, ComparisonReviewPacket } from "../../src/generated/contracts.ts";
import type { ReadRange } from "../../src/pass-reads.ts";
import { leakReviewPaths, reviewedLeakPacket, seededLeakGroups } from "../fixtures/passes/leak-review-packet.ts";

// The facts of the unit tests of comparison check (CR-006, pass 5, tickets L6 and L7): an
// attempt of the seeded repository whose review list has the three leak groups of
// seededLeakGroups, whose read records comparison-001-read-001 to comparison-001-read-003 hold
// the whole files of leakReviewPaths, whose search record is comparison-001-search-001, and
// whose frozen interface model gives the members of seededClasses their class. The tests use
// changed copies of the reviewed leak review packet. Each copy has its own lists.
const attempt = { attemptId: "comparison-001", snapshotRef: "snapshot-check" };
// The number of lines of each file of leakReviewPaths in the seeded repository.
const lineCounts = [51, 7, 19];

// The ID of the read record NNN of the attempt, such as comparison-001-read-003.
export const reviewReadId = (number: number): string => `${attempt.attemptId}-read-${String(number).padStart(3, "0")}`;
// The ID of the search record NNN of the attempt, such as comparison-001-search-001 (ticket L7).
export const reviewSearchId = (number: number): string => `${attempt.attemptId}-search-${String(number).padStart(3, "0")}`;
// The class of some members of the interface model of the seeded repository, by ID (ticket L7): public members of Billing
// and of Orders, and the internal members of the leak groups.
export const seededClasses: LeakReviewFacts["classes"] = new Map([["src/billing/invoice.ts#Item", "public"],
  ["src/billing/invoice.ts#createInvoice", "public"], ["src/orders/orders.ts#OrderService", "public"],
  ["src/billing/invoice.ts#Row", "internal"], ["src/billing/invoice.ts#formatLine", "internal"],
  ["src/billing/invoice.ts#InvoiceStore.rawRows", "internal"]]);

// The facts of an attempt whose review list has the groups, and whose read records are `reads`, by ID. The search records and
// the classes are by default those of the seeded attempt.
export const reviewFacts = (groups: readonly ComparisonReviewGroup[], reads: Record<string, ReadRange>,
  more: Partial<Pick<LeakReviewFacts, "searches" | "classes">> = {}): LeakReviewFacts =>
  ({ ...attempt, groups, reads: new Map(Object.entries(reads)), searches: new Set([reviewSearchId(1)]), classes: seededClasses, ...more });

// The facts of the seeded attempt: the read record of each whole file of leakReviewPaths, in their order.
export const seededReviewFacts = reviewFacts(seededLeakGroups, Object.fromEntries(leakReviewPaths.map((path, index) =>
  [reviewReadId(index + 1), { path, lines: [1, lineCounts[index] as number] }])));

// A new copy of the reviewed leak review packet of the seeded repository.
export function leakPacket(): ComparisonReviewPacket {
  const packet = reviewedLeakPacket(attempt, { reads: Object.fromEntries(leakReviewPaths.map((path, index) =>
    [path, reviewReadId(index + 1)])), search: reviewSearchId(1) });
  return { ...packet, explanations: packet.explanations.map(({ searchRefs, ...entry }) => ({ ...entry, readRefs: [...entry.readRefs],
    ...searchRefs && { searchRefs: [...searchRefs] } })),
    notExplained: packet.notExplained?.map((entry) => ({ ...entry, groups: [...entry.groups] })) };
}

// The report of comparison check on a value, which the test writes as YAML.
export const reviewReport = (value: unknown, facts: LeakReviewFacts = seededReviewFacts): LeakReviewReport =>
  new LeakReviewPacketCheck(facts, (text) => parse(text)).check(stringify(value));

// The problems of a changed copy of the reviewed leak review packet.
export const reviewProblems = (change: (value: ComparisonReviewPacket) => unknown): string[] =>
  reviewReport(change(leakPacket())).problems;

// The packet after a change to the entry of explanations with the number from 1.
export const withExplanation = (number: number, change: (entry: ComparisonPacketExplanation) => unknown) =>
  (value: ComparisonReviewPacket): unknown => ({ ...value, explanations: value.explanations.map((entry, index) =>
    (index === number - 1 ? change(entry) : entry)) });

// An entry of explanations without its public member, such as the entry of Row before a change of its selection (ticket L7).
export const withoutPublicMember = ({ publicMember: _publicMember, ...entry }: ComparisonPacketExplanation):
  Omit<ComparisonPacketExplanation, "publicMember"> => entry;
