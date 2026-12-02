import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewBuilder } from "../../src/comparison-review.ts";
import type { ComparisonPacketExplanation, ComparisonProposal, ComparisonReview, ComparisonReviewedGroup, ComparisonReviewGroup,
  ComparisonReviewPacket } from "../../src/generated/contracts.ts";
import { leakReviewPaths, leakReviewTexts, reviewedLeakPacket, rowPublicMember, seededLeakGroups, wrongOwnerLeakPacket }
  from "../fixtures/passes/leak-review-packet.ts";

// The leak review that comparison finish saves as leak-review.json (CR-006, pass 5, tickets L6
// and L7), from a packet that comparison check accepted and the review list of the attempt: the
// group of each leak group with its selection, the proposals that the tool makes from the
// selections, and the counts of each caller role. The groups of the review list of the seeded
// repository are comparison-001-leak-1 (Row), comparison-001-leak-2 (formatLine), both from
// production code of Orders, and comparison-001-leak-3 (InvoiceStore.rawRows) from the test file
// of Orders. Ticket L7 adds the public member and the search references of each group, and the
// use-public proposal of a leak with a public member.
const attempt = { attemptId: "comparison-001", snapshotRef: "snapshot-check" };
const records = { reads: Object.fromEntries(leakReviewPaths.map((path, index) => [path, `comparison-001-read-00${index + 1}`])),
  search: "comparison-001-search-001" };
const refs = { packetRef: "comparison-001-file@packet.yaml", comparisonRef: "comparison-001-file@comparison.json",
  listRef: "comparison-001-file@leak-groups.json" };
const reviewContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComparisonReview.json" });
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
const group = (number: number): string => `comparison-001-leak-${number}`;
const noCounts = { leak: 0, interfaceTooNarrow: 0, wrongOwner: 0, unclear: 0, notExplained: 0 };

// The leak review of a packet with the groups of a review list, by default those of the seeded repository.
const reviewOf = (packet: ComparisonReviewPacket, groups: readonly ComparisonReviewGroup[] = seededLeakGroups): ComparisonReview =>
  new LeakReviewBuilder({ packet, groups, refs }).review();
// A packet with these explanations, and no notExplained.
const packetWith = (...explanations: ComparisonPacketExplanation[]): ComparisonReviewPacket =>
  ({ formatVersion: 1, ...attempt, explanations });
// An explanation of a group with the selection, and with the owner of the selection wrong-owner.
const explained = (number: number, selection: ComparisonPacketExplanation["selection"], owner?: "caller" | "member"):
  ComparisonPacketExplanation => ({ group: group(number), selection, explanation: `The explanation of group ${number}.`,
  ...owner && { owner }, readRefs: ["comparison-001-read-001"] });
// An explanation of a group with the selection leak and the public member with the name (ticket L7).
const leakWith = (number: number, publicMember: string): ComparisonPacketExplanation =>
  ({ ...explained(number, "leak"), publicMember: invoice(publicMember) });
// A group of a review list: a copy of a group of the seeded repository with the number, the member, the components, the role
// and the caller files of its sites.
const listGroup = (number: number, member: string, [component, callerComponent]: [string, string],
  callerRole: ComparisonReviewGroup["callerRole"] = "production", callers: string[] = ["src/orders/orders.ts"]): ComparisonReviewGroup =>
  ({ ...seededLeakGroups[1] as ComparisonReviewGroup, id: group(number), member: invoice(member), component, callerComponent,
    callerRole, sites: callers.map((path, index) => ({ path, line: index + 1, declaration: null, kind: "call" })) });
// A proposal in a short form: its ID, its kind, its groups by number, and its member, its member and its public member, or its
// files and components.
const short = ({ id, kind, groupRefs, member, publicMember, paths, from, to }: ComparisonProposal): unknown[] =>
  [id.replace("comparison-001-proposal-", ""), kind, groupRefs.map((ref) => Number(ref.replace("comparison-001-leak-", ""))),
    ...{ "make-public": [member], "use-public": [member, publicMember], "change-owner": [paths, from, to] }[kind]];

describe("the leak review of the reviewed packet of the seeded repository", () => {
  test("has each leak group with its selection, the proposals to use Item in place of Row and to make formatLine public, and " +
    "the counts of each caller role", () => {
    const review = reviewOf(reviewedLeakPacket(attempt, records));
    expect(reviewContract(review)).toBe(true);
    const { limits, ...fields } = review;
    const reviewed = (number: number, member: string, [callerRole, sites]: [ComparisonReviewGroup["callerRole"], number],
      [selection, explanation]: [ComparisonReviewedGroup["selection"], string],
      [publicMember, readRefs, searchRefs]: [string | null, string[], string[]]): ComparisonReviewedGroup => ({ group: group(number),
      component: "billing", member: invoice(member), callerComponent: "orders", callerRole, sites, selection, explanation, owner: null,
      publicMember, readRefs, searchRefs });
    expect(fields).toEqual({ formatVersion: 1, ...attempt, ...refs,
      groups: [
        reviewed(1, "Row", ["production", 3], ["leak", leakReviewTexts.rowLeak],
          [rowPublicMember, ["comparison-001-read-001", "comparison-001-read-002"], []]),
        reviewed(2, "formatLine", ["production", 1], ["interface-too-narrow", leakReviewTexts.formatLine],
          [null, ["comparison-001-read-001", "comparison-001-read-003"], ["comparison-001-search-001"]]),
        reviewed(3, "InvoiceStore.rawRows", ["test", 1], ["not-explained", leakReviewTexts.testGroup], [null, [], []]),
      ],
      proposals: [
        { id: "comparison-001-proposal-1", kind: "use-public", groupRefs: [group(1)], member: invoice("Row"),
          publicMember: invoice("Item"), paths: [], from: null, to: null },
        { id: "comparison-001-proposal-2", kind: "make-public", groupRefs: [group(2)], member: invoice("formatLine"),
          publicMember: null, paths: [], from: null, to: null }],
      counts: { production: { ...noCounts, leak: 1, interfaceTooNarrow: 1 }, test: { ...noCounts, notExplained: 1 },
        other: noCounts } });
    // Ticket L7 adds the second and the fourth sentence.
    expect(limits).toEqual([
      "A selection and an explanation are statements of the worker that reviewed the leak groups. No tool checked them.",
      "A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different " +
        "results. Thus the number of groups of each selection is not a measurement.",
      "The check of the packet shows that the read records of an explanation hold each line of each declaration of the member " +
        "and the line of one use site. It does not show that the worker read each use site.",
      "The check shows that a public member of an explanation is a member with the class public. It does not show that the " +
        "public member gives the caller the same thing.",
      "A group with the selection not-explained has the reason of the worker and no explanation.",
      "A proposal changes no record. The frozen model of the run is the model before the review: a member with a proposal still " +
        "has the class internal, and a file with a proposal still has its owner.",
      "A leak group is a use against the interface that one worker proposed. Another run of the interface pass can propose " +
        "another interface, and then the leak groups are different.",
      "The review explains the leak groups of the comparison record. It does not look for a leak that the leak list does not " +
        "have, such as a use through an unbound call site or a use from a file without an owner.",
    ]);
  });

  test("gives the bytes of the record as JSON with two spaces of indent and a final line feed, with the fields of the contract " +
    "in their order", () => {
    const builder = new LeakReviewBuilder({ packet: wrongOwnerLeakPacket(attempt, records), groups: seededLeakGroups, refs });
    const review = builder.review();
    expect(builder.text()).toBe(JSON.stringify(review, null, 2) + "\n");
    expect(Object.keys(review)).toEqual(["formatVersion", "attemptId", "snapshotRef", "packetRef", "comparisonRef", "listRef", "groups",
      "proposals", "counts", "limits"]);
    expect(review.groups.map((item) => Object.keys(item))).toEqual([0, 1, 2].map(() => ["group", "component", "member",
      "callerComponent", "callerRole", "sites", "selection", "explanation", "owner", "publicMember", "readRefs", "searchRefs"]));
    const useReview = reviewOf(reviewedLeakPacket(attempt, records));
    expect([...review.proposals, ...useReview.proposals].map((proposal) => Object.keys(proposal))).toEqual([0, 1, 2, 3].map(() =>
      ["id", "kind", "groupRefs", "member", "publicMember", "paths", "from", "to"]));
    expect(Object.keys(review.counts.production)).toEqual(["leak", "interfaceTooNarrow", "wrongOwner", "unclear", "notExplained"]);
  });

  test("has a change-owner proposal for the packet of the wrong owner, before the proposal of formatLine", () => {
    const review = reviewOf(wrongOwnerLeakPacket(attempt, records));
    expect(review.groups[0]).toMatchObject({ selection: "wrong-owner", owner: "caller", explanation: leakReviewTexts.rowOwner,
      publicMember: null });
    expect(review.proposals).toEqual([
      { id: "comparison-001-proposal-1", kind: "change-owner", groupRefs: [group(1)], member: null, publicMember: null,
        paths: ["src/orders/refunds.ts"], from: "orders", to: "billing" },
      { id: "comparison-001-proposal-2", kind: "make-public", groupRefs: [group(2)], member: invoice("formatLine"), publicMember: null,
        paths: [], from: null, to: null }]);
    expect(review.counts.production).toEqual({ ...noCounts, wrongOwner: 1, interfaceTooNarrow: 1 });
  });
});

describe("the proposals of a leak review", () => {
  test("makes one make-public proposal for a member with two groups with the selection interface-too-narrow", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"]), listGroup(2, "formatLine", ["billing", "orders"]),
      listGroup(3, "Row", ["billing", "reporting"])];
    const review = reviewOf(packetWith(explained(1, "interface-too-narrow"), explained(2, "leak"), explained(3, "interface-too-narrow")),
      groups);
    expect(review.proposals.map(short)).toEqual([["1", "make-public", [1, 3], invoice("Row")]]);
  });

  test("makes a change-owner proposal in each direction: the caller files with the owner caller, the member file with member", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"], "production", ["src/orders/refunds.ts", "src/orders/b.ts"]),
      listGroup(2, "formatLine", ["billing", "orders"])];
    const review = reviewOf(packetWith(explained(1, "wrong-owner", "caller"), explained(2, "wrong-owner", "member")), groups);
    expect(review.proposals.map(short)).toEqual([
      ["1", "change-owner", [1], ["src/orders/b.ts", "src/orders/refunds.ts"], "orders", "billing"],
      ["2", "change-owner", [2], ["src/billing/invoice.ts"], "billing", "orders"]]);
    expect(review.groups.map(({ owner }) => owner)).toEqual(["caller", "member"]);
  });

  test("makes one change-owner proposal for two groups that give one pair of components, with each file one time", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"], "production", ["src/orders/z.ts", "src/orders/a.ts", "src/orders/z.ts"]),
      listGroup(2, "formatLine", ["billing", "plugins"]), listGroup(3, "loadStore", ["billing", "orders"], "test", ["test/a.test.ts"]),
      listGroup(4, "Item", ["orders", "billing"])];
    const review = reviewOf(packetWith(explained(1, "wrong-owner", "caller"), explained(2, "unclear"), explained(3, "wrong-owner", "caller"),
      explained(4, "wrong-owner", "member")), groups);
    expect(review.proposals.map(short)).toEqual([
      ["1", "change-owner", [1, 3, 4], ["src/billing/invoice.ts", "src/orders/a.ts", "src/orders/z.ts", "test/a.test.ts"], "orders",
        "billing"]]);
  });

  test("puts the proposals in the order of their first group, and gives each its ID in that order", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"]), listGroup(2, "formatLine", ["billing", "orders"]),
      listGroup(3, "Row", ["billing", "plugins"]), listGroup(4, "loadStore", ["billing", "plugins"])];
    const review = reviewOf(packetWith(explained(1, "leak"), explained(2, "wrong-owner", "caller"), explained(3, "interface-too-narrow"),
      explained(4, "wrong-owner", "member")), groups);
    expect(review.proposals.map(short)).toEqual([
      ["1", "change-owner", [2], ["src/orders/orders.ts"], "orders", "billing"],
      ["2", "make-public", [3], invoice("Row")],
      ["3", "change-owner", [4], ["src/billing/invoice.ts"], "billing", "plugins"]]);
  });

  test("makes no proposal for the selection leak without a public member, for unclear, and for a group without an explanation", () => {
    const review = reviewOf({ ...packetWith(explained(1, "leak"), explained(2, "unclear")),
      notExplained: [{ groups: [group(3)], reason: "Tests." }] });
    expect(review.proposals).toEqual([]);
  });

  // Ticket L7: a use-public proposal is a proposal for the code of the callers of the groups.
  test("makes one use-public proposal for two groups of one internal member with one public member", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"]), listGroup(2, "formatLine", ["billing", "orders"]),
      listGroup(3, "Row", ["billing", "reporting"])];
    const review = reviewOf(packetWith(leakWith(1, "Item"), explained(2, "leak"), leakWith(3, "Item")), groups);
    expect(review.proposals).toEqual([{ id: "comparison-001-proposal-1", kind: "use-public", groupRefs: [group(1), group(3)],
      member: invoice("Row"), publicMember: invoice("Item"), paths: [], from: null, to: null }]);
  });

  test("makes one use-public proposal for each public member of one internal member", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"]), listGroup(2, "Row", ["billing", "reporting"]),
      listGroup(3, "Row", ["billing", "plugins"])];
    const review = reviewOf(packetWith(leakWith(1, "Item"), leakWith(2, "Invoice"), leakWith(3, "Item")), groups);
    expect(review.proposals.map(short)).toEqual([["1", "use-public", [1, 3], invoice("Row"), invoice("Item")],
      ["2", "use-public", [2], invoice("Row"), invoice("Invoice")]]);
  });

  test("puts the proposals of the three kinds in the order of their first group", () => {
    const groups = [listGroup(1, "formatLine", ["billing", "orders"]), listGroup(2, "Row", ["billing", "orders"]),
      listGroup(3, "loadStore", ["billing", "plugins"]), listGroup(4, "Row", ["billing", "plugins"]),
      listGroup(5, "formatLine", ["billing", "plugins"])];
    const review = reviewOf(packetWith(explained(1, "wrong-owner", "caller"), leakWith(2, "Item"), explained(3, "interface-too-narrow"),
      leakWith(4, "Item"), explained(5, "wrong-owner", "member")), groups);
    expect(review.proposals.map(short)).toEqual([
      ["1", "change-owner", [1], ["src/orders/orders.ts"], "orders", "billing"],
      ["2", "use-public", [2, 4], invoice("Row"), invoice("Item")],
      ["3", "make-public", [3], invoice("loadStore")],
      ["4", "change-owner", [5], ["src/billing/invoice.ts"], "billing", "plugins"]]);
  });
});

describe("the public member and the search references of a group of a leak review", () => {
  // Ticket L7: each group has the two fields, also a group without an explanation.
  test("keeps the public member and the search references of the packet, and null and an empty list without them", () => {
    const review = reviewOf({ ...packetWith({ ...leakWith(1, "Item"), searchRefs: ["comparison-001-search-002", "comparison-001-search-001"] },
      explained(2, "interface-too-narrow")), notExplained: [{ groups: [group(3)], reason: "Tests." }] });
    expect(review.groups.map(({ publicMember, searchRefs }) => [publicMember, searchRefs])).toEqual([
      [invoice("Item"), ["comparison-001-search-002", "comparison-001-search-001"]], [null, []], [null, []]]);
  });
});

describe("the counts of a leak review", () => {
  test("counts the groups of each selection for each caller role", () => {
    const groups = [listGroup(1, "Row", ["billing", "orders"]), listGroup(2, "formatLine", ["billing", "orders"]),
      listGroup(3, "Row", ["billing", "orders"], "test"), listGroup(4, "Item", ["billing", "orders"], "other"),
      listGroup(5, "loadStore", ["billing", "orders"], "other"), listGroup(6, "Invoice", ["billing", "orders"], "production")];
    const review = reviewOf({ ...packetWith(explained(1, "unclear"), explained(2, "wrong-owner", "caller"), explained(4, "leak")),
      notExplained: [{ groups: [group(3), group(5), group(6)], reason: "Not read." }] }, groups);
    expect(review.counts).toEqual({ production: { ...noCounts, unclear: 1, wrongOwner: 1, notExplained: 1 },
      test: { ...noCounts, notExplained: 1 }, other: { ...noCounts, leak: 1, notExplained: 1 } });
    expect(review.groups.map(({ selection }) => selection)).toEqual(["unclear", "wrong-owner", "not-explained", "leak", "not-explained",
      "not-explained"]);
  });

  test("gives a packet with an empty list of explanations a review without groups and proposals when there is no leak group", () => {
    const review = reviewOf(packetWith(), []);
    expect(reviewContract(review)).toBe(true);
    expect({ groups: review.groups, proposals: review.proposals, counts: review.counts }).toEqual({ groups: [], proposals: [],
      counts: { production: noCounts, test: noCounts, other: noCounts } });
  });
});
