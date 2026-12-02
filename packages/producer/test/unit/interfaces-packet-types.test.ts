import { describe, expect, test } from "bun:test";
import type { InterfacePacket, SurfaceDeclaration, SurfaceMember } from "../../src/generated/contracts.ts";
import type { MemberClass } from "../../src/interfaces-packet-form.ts";
import type { InterfacePacketFacts } from "../../src/interfaces-packet.ts";
import { interfaceProblems as problems, interfaceReport as report, memberOf, readId, withEntries, withInterface }
  from "../support/interface-packet-check.ts";

// Check 10 of interfaces check (CR-006, ticket D2, the type rule B-same): each type that the type
// rule makes public has the class public. The rule starts from each public member that is not a
// type: a function, a value, a class, or a member that a public class or value holds, but not a
// protected member. A type of the same component that such a member names is public, and so is
// each type of that component that a field of such a type names, at each depth. The seeded facts
// have the types of the seeded repository (fixtures/passes/interface-packet.ts). The small facts
// of the components shop and tools give each other case the types that each member names and the
// fields of each type.
type Change = (value: InterfacePacket) => unknown;
type Kind = SurfaceDeclaration["kind"];
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
const shop = (name: string): string => `src/shop.ts#${name}`;
const tools = (name: string): string => `src/tools.ts#${name}`;

// The sentence of check 10 for a type that a start member names in its signature, and for a type that a field of another type
// names: the start member at the root of the nearest chain, the type that it names in its signature (the root of the chain),
// and the nearest type whose field names the type. For a chain of one step, the root and the nearest type are one type.
const named = (type: string, value: string, start: string): string =>
  `The type ${type} has the class ${value}. The type rule makes it public: ${start} names it in its signature.`;
const field = (type: string, value: string, start: string, root: string, holder: string): string => `The type ${type} has the ` +
  `class ${value}. The type rule makes it public: ${start} names ${root} in its signature, and a field of ${holder} names it.`;

// A member of the small facts: its ID, the kind of its declaration, and protected when it is protected.
type Member = [id: string, kind: Kind, visibility?: SurfaceMember["visibility"]];
interface SmallCase {
  // The members of each component, in the order of the inventory.
  members: Record<string, Member[]>;
  // The types that each member names, by its ID.
  names?: Record<string, string[]>;
  // The types of the snapshot with the types that their fields name, by their ID. The path of a type is the text before #.
  fields?: Record<string, string[]>;
  // The class of the members of each entry of classification.
  classes: [MemberClass, string[]][];
}

// The facts of a small case. Each member has its declaration on the line 1, and the read record read-001 of each file holds it.
function smallFacts({ members, names = {}, fields = {} }: SmallCase): InterfacePacketFacts {
  const paths = [...new Set(Object.values(members).flat().map(([id]) => id.split("#")[0] as string))];
  return { attemptId: "interfaces-001", snapshotRef: "snapshot-check",
    components: Object.entries(members).map(([id, items]) => ({ id, members: items.map(([member, kind, visibility]) =>
      memberOf(member, [null], [], kind, visibility)) })),
    reads: new Map(paths.map((path, index) => [readId(index + 1), { path, lines: [1, 1] }])),
    types: { named: new Map(Object.entries(names)),
      types: new Map(Object.entries(fields).map(([id, types]) => [id, { path: id.split("#")[0] as string, fields: types }])) } };
}

// The problems of a small case. An entry with the class public cites each read record, and each component with a public member
// has an interface with an entry for each member of an entry with the class public.
function smallProblems(item: SmallCase): string[] {
  const facts = smallFacts(item);
  const component = (member: string): string | undefined =>
    facts.components.find(({ members }) => members.some(({ id }) => id === member))?.id;
  const open = item.classes.filter(([value]) => value === "public").flatMap(([, members]) => members);
  return report({ formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check",
    classification: item.classes.map(([value, members]) => ({ members, class: value, reason: "The purpose decides it.",
      ...value === "public" && { readRefs: [...facts.reads.keys()] } })),
    interfaces: facts.components.filter(({ id }) => open.some((member) => component(member) === id)).map(({ id }) =>
      ({ component: id, summary: "What another component can do.", entries: open.filter((member) => component(member) === id)
        .map((member) => ({ member, description: "What the member does." })) })) }, facts).problems;
}

// The seeded packet after the move of members from their entry of classification to another entry, and without the entries of
// those members in the interface of billing. Entry 1 has the public members of billing, and entry 2 its internal members.
const moving = (to: number, ...members: string[]): Change => (value) => withInterface("billing", (item) =>
  ({ ...item, entries: item.entries.filter((entry) => !members.includes(entry.member)) }))(withEntries((entries) =>
  entries.map((entry, index) => ({ ...entry, members: [...entry.members.filter((member) => !members.includes(member)),
    ...index === to - 1 ? members : []] })))(value) as InterfacePacket);
// The seeded packet with one more entry of classification with the class unknown for the members.
const unknownOf = (...members: string[]): Change => (value) => withInterface("billing", (item) =>
  ({ ...item, entries: item.entries.filter((entry) => !members.includes(entry.member)) }))({ ...value, classification: [
  ...value.classification.map((entry) => ({ ...entry, members: entry.members.filter((member) => !members.includes(member)) })),
  { members, class: "unknown", reason: "The documents do not decide it." }] });

describe("check 10 on the seeded repository", () => {
  // Row stays internal: the private field rows of InvoiceStore, the internal members formatLine and InvoiceStore.rawRows, and
  // refund of the component orders name it.
  test("accepts the reviewed packet, whose public members name only public types of their component", () => {
    expect(problems((value) => value)).toEqual([]);
  });

  test("names an internal type that a public function returns, with the first start member that names it in its signature", () => {
    expect(problems(moving(2, invoice("Invoice")))).toEqual([named(invoice("Invoice"), "internal", invoice("createInvoice"))]);
  });

  test("names a type with the class unknown that a public function takes, and an internal class that a public function returns",
    () => {
      expect(problems(unknownOf(invoice("Item")))).toEqual([named(invoice("Item"), "unknown", invoice("createInvoice"))]);
      expect(problems(moving(2, invoice("InvoiceStore")))).toEqual([named(invoice("InvoiceStore"), "internal", invoice("loadStore"))]);
    });

  test("gives the problems in the order of the inventory", () => {
    expect(problems(moving(2, invoice("Invoice"), invoice("Item")))).toEqual([named(invoice("Item"), "internal",
      invoice("createInvoice")), named(invoice("Invoice"), "internal", invoice("createInvoice"))]);
  });
});

describe("check 10: the types that the rule makes public", () => {
  // Line is one step from Report, so the sentence names Report two times: as the root of the chain and as the nearest type.
  test("follows the fields of a type at each depth, and names the start member, the root of the chain and the nearest type", () => {
    expect(smallProblems({
      members: { shop: [[shop("report"), "function"], [shop("Report"), "interface"], [shop("Line"), "interface"],
        [shop("Total"), "type"]] },
      names: { [shop("report")]: [shop("Report")] },
      fields: { [shop("Report")]: [shop("Line")], [shop("Line")]: [shop("Total")], [shop("Total")]: [] },
      classes: [["public", [shop("report"), shop("Report")]], ["internal", [shop("Line")]], ["unknown", [shop("Total")]]],
    })).toEqual([field(shop("Line"), "internal", shop("report"), shop("Report"), shop("Report")),
      field(shop("Total"), "unknown", shop("report"), shop("Report"), shop("Line"))]);
  });

  test("goes through a type of the component that is not a member, and names it", () => {
    expect(smallProblems({
      members: { shop: [[shop("report"), "function"], [shop("Row"), "interface"]] },
      names: { [shop("report")]: [shop("Draft")] },
      fields: { [shop("Draft")]: [shop("Row")], [shop("Row")]: [] },
      classes: [["public", [shop("report")]], ["internal", [shop("Row")]]],
    })).toEqual([field(shop("Row"), "internal", shop("report"), shop("Draft"), shop("Draft"))]);
  });

  test("names the first start member in the order of the inventory, and prefers a start member to a field", () => {
    const members: Member[] = [[shop("open"), "function"], [shop("Box"), "interface"], [shop("close"), "function"],
      [shop("Row"), "interface"]];
    const fields = { [shop("Box")]: [shop("Row")], [shop("Row")]: [] };
    const classes: SmallCase["classes"] = [["public", [shop("open"), shop("Box"), shop("close")]], ["internal", [shop("Row")]]];
    expect(smallProblems({ members: { shop: members }, names: { [shop("open")]: [shop("Row")], [shop("close")]: [shop("Row")] },
      fields, classes })).toEqual([named(shop("Row"), "internal", shop("open"))]);
    expect(smallProblems({ members: { shop: members }, names: { [shop("open")]: [shop("Box")], [shop("close")]: [shop("Row")] },
      fields, classes })).toEqual([named(shop("Row"), "internal", shop("close"))]);
  });

  // The first start member, open, reaches Row through First and Middle. The nearest chain starts at close, which comes later in
  // the order of the inventory: close names Second, and a field of Second names Row.
  test("names the nearest type whose field names the type, and the start member at the root of that chain", () => {
    expect(smallProblems({
      members: { shop: [[shop("open"), "function"], [shop("First"), "interface"], [shop("Middle"), "interface"],
        [shop("close"), "function"], [shop("Second"), "interface"], [shop("Row"), "interface"]] },
      names: { [shop("open")]: [shop("First")], [shop("close")]: [shop("Second")] },
      fields: { [shop("First")]: [shop("Middle")], [shop("Middle")]: [shop("Row")], [shop("Second")]: [shop("Row")], [shop("Row")]: [] },
      classes: [["public", [shop("open"), shop("First"), shop("Middle"), shop("close"), shop("Second")]], ["internal", [shop("Row")]]],
    })).toEqual([field(shop("Row"), "internal", shop("close"), shop("Second"), shop("Second"))]);
  });

  test("names a type that a member of a public class or of a public value names, and a type that a public class names", () => {
    expect(smallProblems({
      members: { shop: [[shop("Store"), "class"], [shop("Store.save"), "method"], [shop("api"), "variable"],
        [shop("api.get"), "method"], [shop("Box"), "class"], [shop("Row"), "interface"], [shop("Line"), "interface"],
        [shop("Unit"), "type"]] },
      names: { [shop("Store.save")]: [shop("Row")], [shop("api.get")]: [shop("Line")], [shop("Box")]: [shop("Unit")] },
      fields: { [shop("Row")]: [], [shop("Line")]: [], [shop("Unit")]: [], [shop("Box")]: [] },
      classes: [["public", [shop("Store"), shop("api"), shop("Box")]], ["internal", [shop("Row"), shop("Line"), shop("Unit")]]],
    })).toEqual([named(shop("Row"), "internal", shop("Store.save")), named(shop("Line"), "internal", shop("api.get")),
      named(shop("Unit"), "internal", shop("Box"))]);
  });
});

describe("check 10: the members and the types that the rule does not use", () => {
  test("does not start from an internal member, a protected member, a type or a member that a type holds", () => {
    expect(smallProblems({
      members: { shop: [[shop("helper"), "function"], [shop("Store"), "class"], [shop("Store.load"), "method", "protected"],
        [shop("Payload"), "interface"], [shop("Payload.row"), "property"], [shop("Row"), "interface"]] },
      names: { [shop("helper")]: [shop("Row")], [shop("Store.load")]: [shop("Row")], [shop("Payload")]: [shop("Row")],
        [shop("Payload.row")]: [shop("Row")] },
      fields: { [shop("Payload")]: [shop("Row")], [shop("Row")]: [] },
      classes: [["internal", [shop("helper"), shop("Row")]], ["public", [shop("Store"), shop("Payload")]]],
    })).toEqual([]);
  });

  test("does not make public a type of another component, and does not follow the fields of such a type", () => {
    expect(smallProblems({
      members: { shop: [[shop("report"), "function"], [shop("Report"), "interface"], [shop("Row"), "interface"]],
        tools: [[tools("use"), "function"], [tools("Unit"), "interface"], [tools("Part"), "interface"]] },
      names: { [shop("report")]: [shop("Report"), tools("Part")], [tools("use")]: [shop("Row")] },
      fields: { [shop("Report")]: [tools("Unit")], [tools("Part")]: [shop("Row")], [shop("Row")]: [], [tools("Unit")]: [] },
      classes: [["public", [shop("report"), shop("Report"), tools("use")]], ["internal", [shop("Row"), tools("Unit"), tools("Part")]]],
    })).toEqual([]);
  });

  // Check 3 names a top-level member without a class.
  test("does not name a type without a class, and gives the problems after the problems of the other checks", () => {
    expect(smallProblems({
      members: { shop: [[shop("Row"), "interface"], [shop("report"), "function"], [shop("Line"), "interface"]] },
      names: { [shop("report")]: [shop("Line"), shop("Row")] },
      fields: { [shop("Row")]: [], [shop("Line")]: [] },
      classes: [["public", [shop("report")]], ["internal", [shop("Line")]]],
    })).toEqual([`The member ${shop("Row")} has no classification.`, named(shop("Line"), "internal", shop("report"))]);
  });
});
