import type { ComparisonPacketExplanation, ComparisonReviewGroup, ComparisonReviewPacket } from "../../../src/generated/contracts.ts";
import type { PacketAttempt } from "./component-packet.ts";

// The leak review of the seeded repository (CR-006, pass 5, tickets L6 and L7). The Stage 1
// review gives the folder test the role tests, so the comparison has three leak groups: Row and
// formatLine from production code of Orders, and InvoiceStore.rawRows from the test file of
// Orders. seededLeakGroups is the review list that comparison collect saves for them. The
// worker reads three whole files with comparison read, in this order: the file of the members,
// src/orders/refunds.ts and src/orders/orders.ts. Then it searches the text formatLine with
// comparison search (ticket L7). The reviewed packet explains the two groups from production
// code: Row with the selection leak and the public member Item (ticket L7), and formatLine with
// the selection interface-too-narrow and the search record. It puts the group from test code in
// notExplained with the reason. The packet of the wrong owner selects wrong-owner with the owner
// caller for the group of Row, and so it names no public member.

const invoice = "src/billing/invoice.ts";
const refunds = "src/orders/refunds.ts";
const orders = "src/orders/orders.ts";
// The reason of the entry 2 of the reviewed interface packet, which gives the internal members of Billing their class.
const internalReason = "These members show the format of a stored row, which the invoice store hides.";

// The files that the worker reads with comparison read, in the order of the reads: read 001, 002 and 003.
export const leakReviewPaths = [invoice, refunds, orders];
// The text that the worker searches with comparison search after the reads: search 001 (ticket L7).
export const leakReviewSearch = "formatLine";
// The public member that the reviewed explanation of the group of Row names: the type Item of Billing (ticket L7).
export const rowPublicMember = `${invoice}#Item`;
// The IDs of the records of the worker in an attempt: the read record of each file of leakReviewPaths by path, such as
// comparison-001-read-002, and the search record of leakReviewSearch, such as comparison-001-search-001 (ticket L7).
export interface LeakReviewRecords { reads: Readonly<Record<string, string>>; search: string }

// A group of the review list of the seeded repository, of the component billing and of the caller component orders, with
// the entry 2 of the classification.
const listGroup = (number: number, member: string, declaration: ComparisonReviewGroup["declarations"][number],
  callerRole: ComparisonReviewGroup["callerRole"], sites: ComparisonReviewGroup["sites"]): ComparisonReviewGroup =>
  ({ id: `comparison-001-leak-${number}`, component: "billing", member: `${invoice}#${member}`, path: invoice,
    declarations: [declaration], entry: 2, reason: internalReason, callerComponent: "orders", callerRole, sites });

// The groups of the review list of the seeded repository, in the order of the leak groups of the comparison record.
export const seededLeakGroups: ComparisonReviewGroup[] = [
  listGroup(1, "Row", { kind: "interface", lines: [15, 18], signature: null }, "production", [
    { path: refunds, line: 5, declaration: "refund", kind: "type" }, { path: refunds, line: 6, declaration: "refund", kind: "value" },
    { path: refunds, line: 6, declaration: "refund", kind: "value" }]),
  listGroup(2, "formatLine", { kind: "function", lines: [26, 28], signature: "formatLine(row: Row): string" }, "production",
    [{ path: orders, line: 8, declaration: "OrderService.place", kind: "call" }]),
  listGroup(3, "InvoiceStore.rawRows", { kind: "method", lines: [39, 41], signature: "rawRows(id: string): Row[]" }, "test",
    [{ path: "test/orders.test.ts", line: 9, declaration: null, kind: "call" }]),
];

// The texts of the reviewed packet: the explanations of the groups of Row and formatLine, the explanation of the group of
// Row in the packet of the wrong owner, and the reason of the group from test code.
export const leakReviewTexts = {
  rowLeak: "The function refund reads the fields key and value of a stored row. The row is the storage format of the invoice " +
    "store. Orders needs the items of a saved invoice, and the public type Item gives them.",
  formatLine: "Orders needs the text of one line for a receipt, and Billing owns the format of that text. The member belongs in " +
    "the public list, with a parameter that does not name the stored row.",
  rowOwner: "The file refunds.ts makes an invoice from the stored rows of an order. That is the work of Billing, so the file " +
    "belongs to Billing.",
  testGroup: "The group is from test code. A test of Orders reads the stored rows to check the store.",
};

// The read record of a file of leakReviewPaths.
function readOf(reads: LeakReviewRecords["reads"], path: string): string {
  const read = reads[path];
  if (read === undefined) throw new Error(`The packet cites a read record of ${path}, but no read record of that file is given.`);
  return read;
}

// The reviewed leak review packet of the attempt, which cites the read records and the search record of `records`. `row`
// replaces the explanation of the group of Row.
export function reviewedLeakPacket({ attemptId, snapshotRef }: PacketAttempt, { reads, search }: LeakReviewRecords,
  row: Omit<ComparisonPacketExplanation, "group" | "readRefs"> = { selection: "leak", explanation: leakReviewTexts.rowLeak,
    publicMember: rowPublicMember }): ComparisonReviewPacket {
  return { formatVersion: 1, attemptId, snapshotRef,
    explanations: [
      { group: `${attemptId}-leak-1`, ...row, readRefs: [readOf(reads, invoice), readOf(reads, refunds)] },
      { group: `${attemptId}-leak-2`, selection: "interface-too-narrow", explanation: leakReviewTexts.formatLine,
        readRefs: [readOf(reads, invoice), readOf(reads, orders)], searchRefs: [search] },
    ],
    notExplained: [{ groups: [`${attemptId}-leak-3`], reason: leakReviewTexts.testGroup }] };
}

// The packet of the wrong owner: the reviewed packet whose explanation of the group of Row has the selection wrong-owner with
// the owner caller, and no public member.
export const wrongOwnerLeakPacket = (attempt: PacketAttempt, records: LeakReviewRecords): ComparisonReviewPacket =>
  reviewedLeakPacket(attempt, records, { selection: "wrong-owner", owner: "caller", explanation: leakReviewTexts.rowOwner });
