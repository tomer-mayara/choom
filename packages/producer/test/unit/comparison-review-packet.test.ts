import { describe, expect, test } from "bun:test";
import { LeakReviewPacketCheck } from "../../src/comparison-review-packet.ts";
import type { ComparisonPacketExplanation, ComparisonReviewGroup, ComparisonReviewPacket } from "../../src/generated/contracts.ts";
import { seededLeakGroups } from "../fixtures/passes/leak-review-packet.ts";
import { leakPacket, reviewFacts, reviewProblems as problems, reviewReadId as readId, reviewReport as report, reviewSearchId as searchId,
  seededClasses, seededReviewFacts, withExplanation, withoutPublicMember } from "../support/leak-review-check.ts";

// Checks 2 to 10 of comparison check (CR-006, pass 5, tickets L6 and L7) on changed copies of
// the reviewed leak review packet of the seeded repository, the rules of the cases that the
// checks leave open, the order of the problems and the line of a packet without a problem. The
// reviewed packet explains comparison-001-leak-1 (Row) in its entry 1 of explanations, with
// the public member Item, and comparison-001-leak-2 (formatLine) in its entry 2, with the search
// record comparison-001-search-001. Its entry 1 of notExplained names comparison-001-leak-3.
// The read records 001, 002 and 003 hold the whole files of Billing, refunds.ts and orders.ts.
// comparison-review-form.test.ts has check 1.
type Change = (value: ComparisonReviewPacket) => unknown;
const group = (number: number): string => `comparison-001-leak-${number}`;
const row = "src/billing/invoice.ts#Row";
const formatLine = "src/billing/invoice.ts#formatLine";
// The packet with the entries of notExplained after a change.
const withNotExplained = (change: (entries: NonNullable<ComparisonReviewPacket["notExplained"]>) => unknown): Change =>
  (value) => ({ ...value, notExplained: change(value.notExplained ?? []) });
// The packet with more entries of explanations at the end.
const addingExplanations = (...entries: object[]): Change => (value) => ({ ...value, explanations: [...value.explanations, ...entries] });
// The problem of check 3 for a leak group of the review list.
const unnamed = (number: number): string => `The leak group ${group(number)} has no explanation, and no entry of notExplained names it.`;
// The problem of check 7 for an entry of explanations and its group.
const noSite = (entry: number, number: number): string => `The entry ${entry} of explanations explains ${group(number)}, and its ` +
  "read records hold no site of the group.";
// A fourth leak group of the member Row, from production code of Reporting, with one site on the line 3 of pdf.ts.
const reportingRow: ComparisonReviewGroup = { ...seededLeakGroups[0] as ComparisonReviewGroup, id: group(4), callerComponent: "reporting",
  sites: [{ path: "src/reporting/pdf.ts", line: 3, declaration: "renderPdf", kind: "value" }] };
// The facts of the seeded attempt with the fourth leak group, and the read record 004 of the whole file pdf.ts.
const fourGroups = reviewFacts([...seededLeakGroups, reportingRow], { ...Object.fromEntries(seededReviewFacts.reads),
  [readId(4)]: { path: "src/reporting/pdf.ts", lines: [1, 4] } });
// An explanation of the fourth leak group with the selection.
const reportingEntry = (selection: string): object => ({ group: group(4), selection, explanation: "Reporting reads a stored row.",
  readRefs: [readId(1), readId(4)] });

describe("a packet without a problem", () => {
  test("gives the number of leak groups of each selection in one line", () => {
    const result = report(leakPacket());
    expect(result).toEqual({ problems: [], groups: 3,
      counts: { leak: 1, interfaceTooNarrow: 1, wrongOwner: 0, unclear: 0, notExplained: 1 } });
    expect(LeakReviewPacketCheck.output(result)).toBe("The packet has no problem: 3 leak groups with 1 leak, 1 interface too " +
      "narrow, 0 wrong owner, 0 unclear and 1 not explained.");
    expect(LeakReviewPacketCheck.output(result, true)).toBe(LeakReviewPacketCheck.output(result));
  });

  test("counts the selections wrong-owner and unclear, and uses the singular for one leak group", () => {
    const changed = withExplanation(1, (entry) => ({ ...entry, selection: "wrong-owner", owner: "member" }))(leakPacket());
    expect(report(changed).counts).toEqual({ leak: 0, interfaceTooNarrow: 1, wrongOwner: 1, unclear: 0, notExplained: 1 });
    const facts = reviewFacts([seededLeakGroups[1] as ComparisonReviewGroup], Object.fromEntries(seededReviewFacts.reads));
    const one = { ...leakPacket(), explanations: [{ ...leakPacket().explanations[1], selection: "unclear" }], notExplained: undefined };
    expect(LeakReviewPacketCheck.output(report(one, facts))).toBe("The packet has no problem: 1 leak group with 0 leak, 0 interface " +
      "too narrow, 0 wrong owner, 1 unclear and 0 not explained.");
  });

  test("accepts an empty list of explanations and no notExplained when the review list has no leak group", () => {
    const empty = { formatVersion: 1, attemptId: "comparison-001", snapshotRef: "snapshot-check", explanations: [] };
    expect(LeakReviewPacketCheck.output(report(empty, reviewFacts([], {})))).toBe("The packet has no problem: 0 leak groups with " +
      "0 leak, 0 interface too narrow, 0 wrong owner, 0 unclear and 0 not explained.");
  });

  // The rule that each group from production code gets an explanation is a rule of the prompt, and not of the check.
  test("accepts a group from production code in notExplained, and an entry of notExplained with two groups", () => {
    const changed = { ...leakPacket(), explanations: leakPacket().explanations.slice(1),
      notExplained: [{ groups: [group(1), group(3)], reason: "The manager asked for the group of formatLine only." }] };
    expect(report(changed)).toEqual({ problems: [], groups: 3,
      counts: { leak: 0, interfaceTooNarrow: 1, wrongOwner: 0, unclear: 0, notExplained: 2 } });
  });
});

describe("check 2: each group that the packet names is a leak group, in one entry at most and one time", () => {
  test.each<[string, Change, string[]]>([
    ["an explanation of a group that the review list does not have", withExplanation(2, (entry) => ({ ...entry, group: group(9) })),
      [`The entry 2 of explanations names ${group(9)}, which is not a leak group of this attempt.`, unnamed(2)]],
    ["an entry of notExplained with a group that the review list does not have",
      withNotExplained(([entry]) => [{ ...entry, groups: [group(3), group(9)] }]),
      [`The entry 1 of notExplained names ${group(9)}, which is not a leak group of this attempt.`]],
    ["a group in an explanation and in an entry of notExplained", withNotExplained(([entry]) => [{ ...entry,
      groups: [group(3), group(2)] }]), [`The leak group ${group(2)} is in two entries of the packet: the entry 2 of explanations ` +
      "and the entry 1 of notExplained."]],
    ["a group that one entry of notExplained names two times", withNotExplained(([entry]) => [{ ...entry,
      groups: [group(3), group(3)] }]), [`The entry 1 of notExplained names ${group(3)} two times.`]],
    ["a group that one entry of notExplained names three times", withNotExplained(([entry]) => [{ ...entry,
      groups: [group(3), group(3), group(3)] }]), [`The entry 1 of notExplained names ${group(3)} 3 times.`]],
  ])("refuses %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // The open case of three or more entries: one sentence names each entry, and the problem belongs to the second entry.
  test("gives a group in three entries one sentence that names each entry, which belongs to the second entry", () => {
    const changed = (value: ComparisonReviewPacket): unknown => ({ ...value,
      explanations: [{ ...value.explanations[0], group: group(9) }, value.explanations[1], value.explanations[1],
        { ...value.explanations[0], group: group(8) }],
      notExplained: [{ groups: [group(2), group(3)], reason: "None." }] });
    expect(problems(changed)).toEqual([
      `The entry 1 of explanations names ${group(9)}, which is not a leak group of this attempt.`,
      `The leak group ${group(2)} is in 3 entries of the packet: the entry 2 of explanations, the entry 3 of explanations and ` +
        "the entry 1 of notExplained.",
      `The entry 4 of explanations names ${group(8)}, which is not a leak group of this attempt.`,
      unnamed(1),
    ]);
  });

  test("names a repeated group of an entry after the problem of its entries, and puts notExplained after explanations", () => {
    const changed = withNotExplained(([entry]) => [{ ...entry, groups: [group(1), group(1), group(3)] },
      { groups: [group(7)], reason: "None." }]);
    expect(problems(changed)).toEqual([
      `The leak group ${group(1)} is in two entries of the packet: the entry 1 of explanations and the entry 1 of notExplained.`,
      `The entry 1 of notExplained names ${group(1)} two times.`,
      `The entry 2 of notExplained names ${group(7)}, which is not a leak group of this attempt.`,
    ]);
  });
});

describe("check 3: each leak group of the review list is in an entry", () => {
  test("names each leak group without an entry, in the order of the review list", () => {
    expect(problems((value) => ({ ...value, explanations: [], notExplained: [] }))).toEqual([unnamed(1), unnamed(2), unnamed(3)]);
  });

  test("names the group of formatLine when the packet names each other group", () => {
    expect(problems((value) => ({ ...value, explanations: value.explanations.slice(0, 1) }))).toEqual([unnamed(2)]);
  });

  test("takes a group in two entries as a group in an entry", () => {
    const changed = withNotExplained(([entry]) => [{ ...entry, groups: [group(3)] }, { groups: [group(3)], reason: "Again." }]);
    expect(problems(changed)).toEqual([`The leak group ${group(3)} is in two entries of the packet: the entry 1 of notExplained ` +
      "and the entry 2 of notExplained."]);
  });
});

describe("check 4: the owner of an explanation", () => {
  test.each<[string, Change, string[]]>([
    ["wrong-owner without an owner", withExplanation(1, (entry) => ({ ...withoutPublicMember(entry), selection: "wrong-owner" })),
      ["The entry 1 of explanations has the selection wrong-owner and no owner."]],
    ["interface-too-narrow with an owner", withExplanation(2, (entry) => ({ ...entry, owner: "caller" })),
      ["The entry 2 of explanations has the selection interface-too-narrow, and it has an owner."]],
    ["leak with an owner", withExplanation(1, (entry) => ({ ...entry, owner: "member" })),
      ["The entry 1 of explanations has the selection leak, and it has an owner."]],
    ["unclear with an owner", withExplanation(1, (entry) => ({ ...withoutPublicMember(entry), selection: "unclear", owner: "member" })),
      ["The entry 1 of explanations has the selection unclear, and it has an owner."]],
  ])("refuses %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test.each(["caller", "member"])("accepts wrong-owner with the owner %s", (owner) => {
    expect(problems(withExplanation(1, (entry) => ({ ...withoutPublicMember(entry), selection: "wrong-owner", owner })))).toEqual([]);
  });

  // A case that the rules do not decide: check 4 reads whether the entry has the field owner, also with a value that breaks
  // the form, as check 9 of the interface packet reads whether an entry has readRefs. An entry whose selection breaks the
  // form takes no part in check 4.
  test("reads an owner with a value that breaks the form as an owner, and skips an entry whose selection breaks the form", () => {
    expect(problems(withExplanation(1, (entry) => ({ ...withoutPublicMember(entry), selection: "wrong-owner", owner: "both" }))))
      .toEqual(["The field owner of the entry 1 of explanations must be caller or member."]);
    expect(problems(withExplanation(1, (entry) => ({ ...entry, owner: "both" })))).toEqual([
      "The field owner of the entry 1 of explanations must be caller or member.",
      "The entry 1 of explanations has the selection leak, and it has an owner."]);
    expect(problems(withExplanation(1, (entry) => ({ ...entry, selection: "public", owner: "caller" })))).toEqual([
      "The field selection of the entry 1 of explanations must be leak, interface-too-narrow, wrong-owner or unclear."]);
  });
});

describe("check 5: each read reference names a read record of the attempt", () => {
  test("names each read reference that is not a read record, one time for each entry, in the order of the list", () => {
    const changed = withExplanation(1, (entry) => ({ ...entry, readRefs: [...entry.readRefs, readId(9), readId(9), "other-read-001"] }));
    expect(problems(changed)).toEqual([
      `The entry 1 of explanations cites ${readId(9)}, which is not a read record of this attempt.`,
      "The entry 1 of explanations cites other-read-001, which is not a read record of this attempt."]);
  });

  // For checks 6 and 7, a read reference that is a problem of check 5 holds no line.
  test("gives a read reference that is not a read record no line for checks 6 and 7", () => {
    const changed = withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(1), readId(9)] }));
    expect(problems(changed)).toEqual([`The entry 2 of explanations cites ${readId(9)}, which is not a read record of this attempt.`,
      noSite(2, 2)]);
  });
});

describe("check 6: the read records of an explanation hold each line of each declaration of the member", () => {
  test("names the lines of the declaration of formatLine for an explanation that cites only a read of the use site", () => {
    expect(problems(withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(3)] })))).toEqual(["The entry 2 of explanations " +
      `explains ${group(2)}, and its read records do not hold the lines 26 to 28 of src/billing/invoice.ts.`]);
  });

  test("accepts two read records of the file of the member that hold the lines of the declaration together", () => {
    const facts = reviewFacts(seededLeakGroups, { ...Object.fromEntries(seededReviewFacts.reads),
      [readId(4)]: { path: "src/billing/invoice.ts", lines: [20, 26] }, [readId(5)]: { path: "src/billing/invoice.ts", lines: [27, 30] } });
    const changed = withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(5), readId(3), readId(4)] }))(leakPacket());
    expect(report(changed, facts).problems).toEqual([]);
    const gap = withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(5), readId(3)] }))(leakPacket());
    expect(report(gap, facts).problems).toEqual([`The entry 2 of explanations explains ${group(2)}, and its read records do not ` +
      "hold the lines 26 to 28 of src/billing/invoice.ts."]);
  });

  test("names each declaration of a member that the read records do not hold, and reads only the read records of its file", () => {
    const overloads: ComparisonReviewGroup = { ...seededLeakGroups[1] as ComparisonReviewGroup, declarations: [
      { kind: "function", lines: [26, 26], signature: "formatLine(row: Row): string" },
      { kind: "function", lines: [27, 28], signature: "formatLine(row: Row, wide: boolean): string" }] };
    const facts = reviewFacts([seededLeakGroups[0] as ComparisonReviewGroup, overloads, seededLeakGroups[2] as ComparisonReviewGroup],
      { ...Object.fromEntries(seededReviewFacts.reads), [readId(4)]: { path: "src/billing/invoice.ts", lines: [26, 26] },
        [readId(5)]: { path: "src/orders/refunds.ts", lines: [1, 30] } });
    const changed = withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(4), readId(5), readId(3)] }))(leakPacket());
    expect(report(changed, facts).problems).toEqual([`The entry 2 of explanations explains ${group(2)}, and its read records do not ` +
      "hold the lines 27 to 28 of src/billing/invoice.ts."]);
  });
});

describe("check 7: the read records of an explanation hold the line of one or more sites of its group", () => {
  test("refuses an explanation of formatLine that cites only a read of the declaration", () => {
    expect(problems(withExplanation(2, (entry) => ({ ...entry, readRefs: [readId(1)] })))).toEqual([noSite(2, 2)]);
  });

  test("accepts one site of a group with three sites, and refuses a read of the file of the sites without their lines", () => {
    const facts = reviewFacts(seededLeakGroups, { ...Object.fromEntries(seededReviewFacts.reads),
      [readId(4)]: { path: "src/orders/refunds.ts", lines: [6, 6] }, [readId(5)]: { path: "src/orders/refunds.ts", lines: [1, 4] },
      [readId(6)]: { path: "src/orders/orders.ts", lines: [5, 6] } });
    const cited = (refs: string[]) => withExplanation(1, (entry) => ({ ...entry, readRefs: [readId(1), ...refs] }))(leakPacket());
    expect(report(cited([readId(4)]), facts).problems).toEqual([]);
    expect(report(cited([readId(5), readId(6)]), facts).problems).toEqual([noSite(1, 1)]);
  });

  test("gives an explanation the problems of checks 6 and 7 together when it cites no read of the two files", () => {
    expect(problems(withExplanation(1, (entry) => ({ ...entry, readRefs: [readId(3)] })))).toEqual([`The entry 1 of explanations ` +
      `explains ${group(1)}, and its read records do not hold the lines 15 to 18 of src/billing/invoice.ts.`, noSite(1, 1)]);
  });
});

describe("check 8: the groups of one member do not have both the selection leak and interface-too-narrow", () => {
  test("names the member, the first entry with the selection leak and the first entry with interface-too-narrow", () => {
    const changed = addingExplanations(reportingEntry("interface-too-narrow"), reportingEntry("interface-too-narrow"))(leakPacket());
    expect(report(changed, fourGroups).problems).toEqual([`The leak group ${group(4)} is in two entries of the packet: the entry 3 ` +
      "of explanations and the entry 4 of explanations.", `The member ${row} has the selection leak in the entry 1 of explanations ` +
      "and the selection interface-too-narrow in the entry 3 of explanations."]);
  });

  test("gives the problem to the later of the two entries, also when the entry with interface-too-narrow comes first", () => {
    const changed = (value: ComparisonReviewPacket): unknown => ({ ...value,
      explanations: [reportingEntry("leak"), value.explanations[1], { ...withoutPublicMember(value.explanations[0] as
        ComparisonPacketExplanation), selection: "interface-too-narrow" }] });
    expect(report(changed(leakPacket()), fourGroups).problems).toEqual([`The member ${row} has the selection leak in the entry 1 of ` +
      "explanations and the selection interface-too-narrow in the entry 3 of explanations."]);
  });

  test.each(["leak", "unclear", "wrong-owner"])("accepts the selection %s for the other group of a member with the selection leak",
    (selection) => {
      const changed = addingExplanations({ ...reportingEntry(selection), ...selection === "wrong-owner" && { owner: "caller" } });
      expect(report(changed(leakPacket()), fourGroups).problems).toEqual([]);
    });

  // Checks 6, 7 and 8 do not read an entry whose group is not a leak group of the review list. Check 5 reads it.
  test("does not read an entry whose group is not a leak group of the review list in checks 6, 7 and 8", () => {
    const changed = addingExplanations({ ...reportingEntry("interface-too-narrow"), readRefs: [readId(9)] })(leakPacket());
    expect(report(changed, seededReviewFacts).problems).toEqual([
      `The entry 3 of explanations names ${group(4)}, which is not a leak group of this attempt.`,
      `The entry 3 of explanations cites ${readId(9)}, which is not a read record of this attempt.`,
    ]);
  });
});

describe("check 9: only an entry with the selection leak has a publicMember, and it names a public member", () => {
  test.each<[string, Change, string[]]>([
    ["interface-too-narrow with a public member", withExplanation(2, (entry) => ({ ...entry, publicMember: row })),
      ["The entry 2 of explanations has the selection interface-too-narrow, and it has a publicMember."]],
    ["wrong-owner with a public member", withExplanation(1, (entry) => ({ ...entry, selection: "wrong-owner", owner: "caller" })),
      ["The entry 1 of explanations has the selection wrong-owner, and it has a publicMember."]],
    ["unclear with a public member", withExplanation(1, (entry) => ({ ...entry, selection: "unclear" })),
      ["The entry 1 of explanations has the selection unclear, and it has a publicMember."]],
    ["a public member that the interface model does not have", withExplanation(1, (entry) => ({ ...entry,
      publicMember: "src/billing/invoice.ts#nothing" })), ["The entry 1 of explanations names the public member " +
      "src/billing/invoice.ts#nothing, which is not a member of the interface model."]],
    ["a public member with the class internal", withExplanation(1, (entry) => ({ ...entry, publicMember: formatLine })),
      [`The entry 1 of explanations names the public member ${formatLine}, which has the class internal.`]],
  ])("refuses %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // The public member can be in each component, also in a third component, and the check asks for no read record of it.
  test("accepts a public member of another component, which no read record of the entry holds", () => {
    expect(problems(withExplanation(1, (entry) => ({ ...entry, publicMember: "src/orders/orders.ts#OrderService" })))).toEqual([]);
  });

  // A member with the class unknown gets the sentence with that class.
  test("names a public member with the class unknown with that class", () => {
    const facts = { ...seededReviewFacts, classes: new Map([...seededClasses, ["src/billing/invoice.ts#Item", "unknown" as const]]) };
    expect(report(leakPacket(), facts).problems).toEqual(["The entry 1 of explanations names the public member " +
      "src/billing/invoice.ts#Item, which has the class unknown."]);
  });

  // An entry has a publicMember when it has the field, also with a value that breaks the form. An entry whose selection breaks
  // the form takes no part in the first rule, and the check reads the class only for an entry with the selection leak whose
  // value has its form.
  test("reads a public member that breaks the form as a public member, and reads the class only of a value with its form", () => {
    expect(problems(withExplanation(2, (entry) => ({ ...entry, publicMember: 7 })))).toEqual([
      "The field publicMember of the entry 2 of explanations must be a text of 1 to 2,000 characters.",
      "The entry 2 of explanations has the selection interface-too-narrow, and it has a publicMember."]);
    expect(problems(withExplanation(1, (entry) => ({ ...entry, publicMember: "" })))).toEqual([
      "The field publicMember of the entry 1 of explanations must be a text of 1 to 2,000 characters. It has 0 characters."]);
    expect(problems(withExplanation(1, (entry) => ({ ...entry, selection: "public", publicMember: formatLine })))).toEqual([
      "The field selection of the entry 1 of explanations must be leak, interface-too-narrow, wrong-owner or unclear."]);
  });

  // Checks 6, 7 and 8 do not read an entry whose group is not a leak group of the review list, but check 9 reads it.
  test("reads an entry whose group is not a leak group of the review list, and gives each problem to its entry", () => {
    const changed = addingExplanations({ ...reportingEntry("leak"), publicMember: formatLine },
      { ...reportingEntry("interface-too-narrow"), group: group(9), publicMember: row });
    expect(report(changed(leakPacket()), fourGroups).problems).toEqual([
      `The entry 4 of explanations names ${group(9)}, which is not a leak group of this attempt.`,
      `The entry 3 of explanations names the public member ${formatLine}, which has the class internal.`,
      "The entry 4 of explanations has the selection interface-too-narrow, and it has a publicMember."]);
  });
});

describe("check 10: each search reference names a search record of the attempt", () => {
  test("names each search reference that is not a search record, one time for each entry, in the order of the list", () => {
    const changed = withExplanation(2, (entry) => ({ ...entry, searchRefs: [searchId(9), searchId(1), searchId(9), "other-search-001"] }));
    expect(problems(changed)).toEqual([
      `The entry 2 of explanations cites ${searchId(9)}, which is not a search record of this attempt.`,
      "The entry 2 of explanations cites other-search-001, which is not a search record of this attempt."]);
  });

  test("refuses a read record as a search reference, and a search record as a read reference", () => {
    const changed = withExplanation(2, (entry) => ({ ...entry, readRefs: [...entry.readRefs, searchId(1)], searchRefs: [readId(1)] }));
    expect(problems(changed)).toEqual([
      `The entry 2 of explanations cites ${searchId(1)}, which is not a read record of this attempt.`,
      `The entry 2 of explanations cites ${readId(1)}, which is not a search record of this attempt.`]);
  });

  test("refuses each search reference of an attempt without a search record", () => {
    const facts = { ...seededReviewFacts, searches: new Set<string>() };
    expect(report(leakPacket(), facts).problems).toEqual([`The entry 2 of explanations cites ${searchId(1)}, which is not a search ` +
      "record of this attempt."]);
  });
});

describe("the order of the problems", () => {
  test("puts the problems in the order of the checks, and in the order of the packet in a check", () => {
    const changed = (value: ComparisonReviewPacket): unknown => ({ ...value,
      explanations: [{ ...value.explanations[0], selection: "wrong-owner", readRefs: [readId(3), readId(7)] },
        { ...value.explanations[1], group: group(9), explanation: "", searchRefs: [searchId(2)] }],
      notExplained: [{ groups: [group(3), group(6)], reason: "Tests." }] });
    expect(problems(changed)).toEqual([
      "The field explanation of the entry 2 of explanations must be a text of 1 to 2,000 characters. It has 0 characters.",
      `The entry 2 of explanations names ${group(9)}, which is not a leak group of this attempt.`,
      `The entry 1 of notExplained names ${group(6)}, which is not a leak group of this attempt.`,
      unnamed(2),
      "The entry 1 of explanations has the selection wrong-owner and no owner.",
      `The entry 1 of explanations cites ${readId(7)}, which is not a read record of this attempt.`,
      `The entry 1 of explanations explains ${group(1)}, and its read records do not hold the lines 15 to 18 of ` +
        "src/billing/invoice.ts.",
      noSite(1, 1),
      "The entry 1 of explanations has the selection wrong-owner, and it has a publicMember.",
      `The entry 2 of explanations cites ${searchId(2)}, which is not a search record of this attempt.`,
    ]);
  });

  test("prints 20 problems and the number of the others, or each problem with the option --all", () => {
    const changed = withNotExplained(([entry]) => [{ ...entry, groups: [group(3), ...Array.from({ length: 23 }, (_, index) =>
      `missing-${index + 1}`)] }]);
    const result = report(changed(leakPacket()));
    const lines = Array.from({ length: 23 }, (_, index) => `The entry 1 of notExplained names missing-${index + 1}, which is not ` +
      "a leak group of this attempt.");
    expect(LeakReviewPacketCheck.output(result)).toBe([...lines.slice(0, 20), "The packet has 3 more problems."].join("\n"));
    expect(LeakReviewPacketCheck.output(result, true)).toBe(lines.join("\n"));
  });
});
