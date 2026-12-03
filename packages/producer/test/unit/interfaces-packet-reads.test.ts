import { describe, expect, test } from "bun:test";
import type { InterfacePacket } from "../../src/generated/contracts.ts";
import type { InterfacePacketFacts } from "../../src/interfaces-packet.ts";
import type { LineRange, ReadRange } from "../../src/pass-reads.ts";
import { interfaceFacts, interfacePacket, interfaceProblems as problems, interfaceReport as report, readId, seededReadIds,
  withEntries, withSignature } from "../support/interface-packet-check.ts";

// Checks 8 and 9 of interfaces check (CR-006, ticket I4): each read reference of an entry of
// classification names a read record of the attempt, and an entry with the class public cites
// read records that hold each line of each declaration of each of its members. The seeded facts
// have a read record of the declaration of each member that the reviewed packet marks public. The
// small facts of the component shop give each case its declarations and its read records.
type Change = (value: InterfacePacket) => unknown;
type Entry = Record<string, unknown>;
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
const shopFile = "src/shop.ts";
const add = `${shopFile}#add`;
const shop = `${shopFile}#Shop`;
const method = `${shopFile}#Shop.add`;
const [first, second] = [readId(1), readId(2)];
// The sentence of check 9 for a declaration that the read records of an entry do not hold.
const notHeld = (entry: number, member: string, [from, to]: LineRange, path = shopFile): string =>
  `The entry ${entry} of classification marks ${member} public, and its read records do not hold the lines ${from} to ${to} of ${path}.`;
const notRecord = (entry: number, ref: string): string =>
  `The entry ${entry} of classification cites ${ref}, which is not a read record of this attempt.`;
const noRead = (entry: number): string => `The entry ${entry} of classification has the class public and cites no read record.`;
// An entry of classification with these members, the read references when they are given, and the class.
const entry = (members: string[], readRefs?: unknown, value = "public"): Entry =>
  ({ members, class: value, reason: "The shop.", ...readRefs !== undefined && { readRefs } });
// The read records of the attempt from their lines, read-001 and so on, each of src/shop.ts unless it gives its path.
const readsOf = (...ranges: (LineRange | ReadRange)[]): Record<string, ReadRange> => Object.fromEntries(ranges.map((range, index) =>
  [readId(index + 1), Array.isArray(range) ? { path: shopFile, lines: range } : range]));
// The facts of the component shop with these members, the lines of their declarations and the read records. Each declaration
// of a member has no signature.
const shopFacts = (lines: Record<string, LineRange[]>, reads: Record<string, ReadRange>): InterfacePacketFacts =>
  interfaceFacts({ shop: Object.keys(lines) }, Object.fromEntries(Object.entries(lines).map(([id, ranges]) =>
    [id, ranges.map(() => null)])), reads, lines);
// The problems of a packet of the component shop with these entries of classification. The interface of shop has one entry for
// each member of an entry with the class public.
function shopProblems(classification: Entry[], facts: InterfacePacketFacts): string[] {
  const open = classification.filter((item) => item.class === "public").flatMap((item) => item.members as string[]);
  return report({ formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check", classification,
    interfaces: open.length === 0 ? [] : [{ component: "shop", summary: "Runs the shop.",
      entries: open.map((member) => ({ member, description: "Does a part of the shop." })) }] }, facts).problems;
}
// The entries of classification of the seeded packet after a change to the entry with this number from 1.
const changingEntry = (number: number, change: (item: Entry) => Entry): Change => withEntries((entries) =>
  entries.map((item, index) => (index === number - 1 ? change(item as unknown as Entry) : item)));
// The seeded packet without the read record of the declaration of a member in the entry that names it.
const withoutReadOf = (number: number, member: string): Change => changingEntry(number, (item) =>
  ({ ...item, readRefs: (item.readRefs as string[]).filter((ref) => ref !== seededReadIds[member]) }));

describe("check 9: the read records of the declarations of the public members", () => {
  test("accepts the reviewed packet, which cites the read record of the declaration of each member that it marks public", () => {
    expect(problems((value) => value)).toEqual([]);
  });

  test("names the member and the lines of its declaration when an entry does not cite the read record of that declaration", () => {
    expect(problems(withoutReadOf(1, invoice("createInvoice")))).toEqual([notHeld(1, invoice("createInvoice"), [21, 23],
      "src/billing/invoice.ts")]);
  });

  test.each<[string, string, LineRange]>([["a function", add, [3, 5]], ["a method", method, [4, 6]]])(
    "accepts %s whose declaration a read record holds, and names it when the read record holds other lines", (_name, member, lines) => {
      const classification = [entry([member], [first]), ...member === method ? [entry([shop], undefined, "internal")] : []];
      const declared = { ...member === method && { [shop]: [[2, 8] as LineRange] }, [member]: [lines] };
      expect(shopProblems(classification, shopFacts(declared, readsOf(lines)))).toEqual([]);
      expect(shopProblems(classification, shopFacts(declared, readsOf([lines[0] + 1, 20])))).toEqual([notHeld(1, member, lines)]);
    });

  test.each<[string, LineRange[], string[]]>([
    ["two read records in the order of the lines", [[1, 5], [6, 9]], [first, second]],
    ["two read records in another order", [[6, 9], [1, 5]], [first, second]],
    ["two read records with common lines", [[1, 6], [4, 9]], [second, first]],
  ])("accepts a declaration that %s hold together", (_name, ranges, refs) => {
    expect(shopProblems([entry([add], refs)], shopFacts({ [add]: [[3, 8]] }, readsOf(...ranges)))).toEqual([]);
  });

  test.each<[string, LineRange[]]>([
    ["the first lines", [[1, 5]]], ["the last lines", [[5, 9]]], ["two parts with a line between them", [[1, 4], [6, 9]]],
  ])("names a declaration whose read records hold only %s", (_name, ranges) => {
    const refs = ranges.map((_range, index) => readId(index + 1));
    expect(shopProblems([entry([add], refs)], shopFacts({ [add]: [[3, 8]] }, readsOf(...ranges)))).toEqual([notHeld(1, add, [3, 8])]);
  });

  test("names a declaration that only a read record of another file holds", () => {
    const facts = shopFacts({ [add]: [[3, 5]] }, readsOf({ path: "src/other.ts", lines: [1, 9] }));
    expect(shopProblems([entry([add], [first])], facts)).toEqual([notHeld(1, add, [3, 5])]);
  });

  test("names each declaration of a member that the read records do not hold, with its own lines", () => {
    const declared = { [add]: [[3, 3], [4, 4], [10, 12]] as LineRange[] };
    expect(shopProblems([entry([add], [first])], shopFacts(declared, readsOf([1, 3])))).toEqual([notHeld(1, add, [4, 4]),
      notHeld(1, add, [10, 12])]);
    expect(shopProblems([entry([add], [first, second])], shopFacts(declared, readsOf([1, 4], [10, 12])))).toEqual([]);
  });

  test("names a public entry without a read reference one time, and none of its members", () => {
    expect(shopProblems([entry([add, shop])], shopFacts({ [add]: [[3, 5]], [shop]: [[7, 9]] }, readsOf([1, 9])))).toEqual([noRead(1)]);
  });

  test.each(["internal", "unknown"])("gives no problem of check 9 to an entry with the class %s, with or without read records",
    (value) => {
      const facts = shopFacts({ [add]: [[3, 5]] }, readsOf([7, 9]));
      expect(shopProblems([entry([add], undefined, value)], facts)).toEqual([]);
      expect(shopProblems([entry([add], [first], value)], facts)).toEqual([]);
    });

  // The declaration of Shop holds Shop.add, so the read record of Shop is the read of Shop.add. The lines of Shop.add in the
  // facts are outside that read record, to show that the check reads only the members that the entry names.
  test("needs no read record for a member that is public only from the member that holds it", () => {
    const declared = { [shop]: [[2, 8]] as LineRange[], [method]: [[20, 22]] as LineRange[] };
    expect(shopProblems([entry([shop], [first])], shopFacts(declared, readsOf([2, 8])))).toEqual([]);
    expect(shopProblems([entry([shop, method], [first])], shopFacts(declared, readsOf([2, 8]))))
      .toEqual([notHeld(1, method, [20, 22])]);
  });

  test("checks a member that an entry names two times one time, and leaves out a member that the inventory does not have", () => {
    const facts = shopFacts({ [add]: [[3, 5]] }, readsOf([7, 9]));
    expect(shopProblems([entry([add, add, `${shopFile}#nothing`], [first])], facts)).toEqual([
      `The entry 1 of classification names ${add} two times.`,
      `The entry 1 of classification names ${shopFile}#nothing, which is not a member of the surface inventory.`,
      `The interface of shop has two entries for ${add}.`,
      `The interface of shop has an entry for ${shopFile}#nothing, which is not a member of shop.`,
      notHeld(1, add, [3, 5])]);
  });
});

describe("check 8: the read references of the entries of classification", () => {
  test("names a read reference of an internal entry that is not a read record of the attempt", () => {
    expect(problems(changingEntry(2, (item) => ({ ...item, readRefs: [readId(99)] })))).toEqual([notRecord(2, readId(99))]);
  });

  // A case that the rules do not decide: as check 2 names a member one time for each entry, check 8 names a read reference one
  // time for each entry.
  test("names a read reference one time for each entry, also when the entry cites it two times", () => {
    const wrong = "interfaces-002-read-001";
    expect(problems(withEntries((entries) => entries.map((item, index) => (index === 1 || index === 2
      ? { ...item, readRefs: [...item.readRefs ?? [], wrong, wrong] } : item))))).toEqual([notRecord(2, wrong), notRecord(3, wrong)]);
  });

  test("gives a read reference that is not a read record of the attempt no line", () => {
    const facts = shopFacts({ [add]: [[3, 5]] }, readsOf([1, 9]));
    expect(shopProblems([entry([add], [second])], facts)).toEqual([notRecord(1, second), notHeld(1, add, [3, 5])]);
    expect(shopProblems([entry([add], [second, first])], facts)).toEqual([notRecord(1, second)]);
  });
});

describe("the order of the problems of checks 8 and 9", () => {
  // The problems of check 8 of each entry come before the problems of check 9, after the problems of check 7.
  test("gives the problems in the order of the checks, and in the order of the entries in a check", () => {
    const change: Change = (value) => [withoutReadOf(1, invoice("loadStore")), changingEntry(4, (item) => ({ ...item,
      readRefs: [readId(98), ...item.readRefs as string[]] })), changingEntry(3, ({ readRefs: _refs, ...item }) => item),
    changingEntry(2, (item) => ({ ...item, readRefs: [readId(97)] })),
    withSignature("billing", invoice("InvoiceStore.save"), "save(): void")].reduce<unknown>((current, next) =>
      next(current as InterfacePacket), value);
    expect(problems(change)).toEqual([
      `The entry of ${invoice("InvoiceStore.save")} in the interface of billing has the signature "save(): void". The inventory has ` +
        "\"save(invoice: Invoice): Promise<void>\".",
      notRecord(2, readId(97)),
      notRecord(4, readId(98)),
      notHeld(1, invoice("loadStore"), [49, 51], "src/billing/invoice.ts"),
      noRead(3),
    ]);
  });

  test("counts the members of each class of a packet with the problems of checks 8 and 9", () => {
    expect(report(withoutReadOf(1, invoice("Item"))(interfacePacket())).counts)
      .toEqual({ public: 19, internal: 5, unknown: 0, interfaces: 4, entries: 14 });
  });
});
