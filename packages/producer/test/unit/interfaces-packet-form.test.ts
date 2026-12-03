import { describe, expect, test } from "bun:test";
import { parse } from "yaml";
import type { InterfacePacket } from "../../src/generated/contracts.ts";
import { InterfacePacketCheck } from "../../src/interfaces-packet.ts";
import { interfacePacket, interfaceProblems as problems, seededInterfaceFacts, withEntries, withInterface }
  from "../support/interface-packet-check.ts";

// Check 1 of interfaces check (CR-006, tickets I2 to I4): the interface packet is a YAML
// mapping with the fields and the limits of docs/design/app-a/pass-records.md, and its
// attemptId and snapshotRef are those of the attempt. The problems have the sentences of the
// component packet. A value that breaks the form takes no part in checks 2 to 9. The second
// entry of classification of the reviewed packet names the internal members of billing, so a
// change to its class or its reason gives no problem in checks 5 and 6. The first entry of the
// interface of billing is the entry of createInvoice.
type Change = (value: InterfacePacket) => unknown;
const textCheck = (text: string): string[] =>
  new InterfacePacketCheck(seededInterfaceFacts, (source) => parse(source)).check(text).problems;
// The packet after a change to the entry of classification with the number `number` from 1.
const entry = (number: number, change: (fields: Record<string, unknown>) => unknown): Change => withEntries((entries) =>
  entries.map((item, index) => (index === number - 1 ? change({ ...item }) : item)));
// The packet with other fields in the interface of billing, or in the first entry of that interface.
const billing = (fields: Record<string, unknown>): Change => withInterface("billing", (item) => ({ ...item, ...fields }));
const billingEntry = (fields: Record<string, unknown>): Change => withInterface("billing", (item) =>
  ({ ...item, entries: [{ ...item.entries[0], ...fields }, ...item.entries.slice(1)] }));
const membersOfCount = (count: number): string[] => Array.from({ length: count }, (_, number) => `src/billing/invoice.ts#m${number}`);
const notMember = (problem: string): boolean => problem.endsWith(", which is not a member of the surface inventory.");
// The public members of billing, in the order of the inventory.
const billingPublic = ["Item", "Invoice", "createInvoice", "InvoiceStore", "InvoiceStore.save", "loadStore"]
  .map((name) => `src/billing/invoice.ts#${name}`);

describe("the YAML and the header of the interface packet", () => {
  test.each([["a text that is not YAML", "classification: [\n", /^The packet is not YAML: .+\.$/],
    ["a list", "- classification\n", /^The packet is not a YAML mapping\.$/]])("is one problem for %s", (_name, text, problem) => {
    expect(textCheck(text)).toEqual([expect.stringMatching(problem) as unknown as string]);
  });

  test.each<[string, Change, string[]]>([
    ["another attempt ID", (value) => ({ ...value, attemptId: "interfaces-002" }),
      ["The field attemptId of the packet must be interfaces-001, the ID of the attempt."]],
    ["another snapshot ID", (value) => ({ ...value, snapshotRef: "snapshot-other" }),
      ["The field snapshotRef of the packet must be snapshot-check, the snapshot ID of the attempt."]],
    ["another format version", (value) => ({ ...value, formatVersion: 2 }), ["The field formatVersion of the packet must be 1."]],
    ["a field that the form does not have", (value) => ({ ...value, publicAccess: [] }),
      ["The packet has the field publicAccess, which the form does not have."]],
    ["interfaces that are not a list", (value) => ({ ...value, interfaces: {} }), ["The field interfaces of the packet must be a list.",
      ...["billing", "orders", "reporting", "plugins"].map((id) => `The component ${id} has a public member and no interface.`)]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // The members of a classification that the packet does not have take no part in check 3, which names each top-level member.
  test("names a packet without a classification, and then each top-level member without a classification", () => {
    const found = problems(({ classification: _entries, ...value }) => value);
    expect(found.slice(0, 2)).toEqual(["The packet needs the field classification.",
      "The member src/billing/invoice.ts#Item has no classification."]);
    expect(found.filter((problem) => problem.endsWith(" has no classification."))).toHaveLength(13);
  });
});

describe("the fields of an entry of classification", () => {
  const reason = "The field reason of the entry 2 of classification must be a text of 1 to 2,000 characters.";
  const memberList = "The field members of the entry 1 of classification must be a list of 1 to 1,000 texts of 1 to 2,000 characters.";

  test.each<[string, Change, string[]]>([
    ["a class that is not public, internal or unknown", entry(2, (item) => ({ ...item, class: "private" })),
      ["The field class of the entry 2 of classification must be public, internal or unknown."]],
    ["a reason that is too long", entry(2, (item) => ({ ...item, reason: "r".repeat(2350) })), [`${reason} It has 2,350 characters.`]],
    ["a reason that is not a text", entry(2, (item) => ({ ...item, reason: 7 })), [reason]],
    ["an entry without a class", entry(2, ({ class: _class, ...item }) => item), ["The entry 2 of classification needs the field class."]],
    ["an entry with a field that the form does not have", entry(2, (item) => ({ ...item, component: "billing" })),
      ["The entry 2 of classification has the field component, which the form does not have."]],
    ["an entry that is not a mapping", withEntries((entries) => [...entries, "src/billing/invoice.ts#Row"]),
      ["The entry 6 of classification must be a mapping."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test("accepts 1,000 members in an entry, and names an entry with 1,001", () => {
    const accepted = problems(withEntries((entries) => [...entries, { members: membersOfCount(1000), class: "unknown", reason: "Many." }]));
    expect({ count: accepted.length, notMembers: accepted.filter(notMember).length }).toEqual({ count: 1000, notMembers: 1000 });
    expect(problems(entry(1, (item) => ({ ...item, members: membersOfCount(1001) })))[0]).toBe(`${memberList} It has 1,001 texts.`);
  });

  // The members of an entry whose list breaks the form take no part in checks 2 and 3: check 3 then names the first top-level
  // member of the inventory, which the first entry names.
  test.each<[string, unknown, string]>([
    ["an empty list", [], `${memberList} It has 0 texts.`],
    ["a list with a value that is not a text", ["src/billing/invoice.ts#createInvoice", 3], `${memberList} Text 2 is not a text.`],
  ])("names %s of members, and then the top-level members of the entry", (_name, value, expected) => {
    expect(problems(entry(1, (item) => ({ ...item, members: value }))).slice(0, 2)).toEqual([expected,
      "The member src/billing/invoice.ts#Item has no classification."]);
  });
});

describe("the fields of an interface and of its entries", () => {
  test.each<[string, Change, string[]]>([
    ["an interface without a summary", withInterface("billing", ({ summary: _summary, ...item }) => item),
      ["The interface of billing needs the field summary."]],
    ["an interface with a field that the form does not have", billing({ publicAccess: [] }),
      ["The interface of billing has the field publicAccess, which the form does not have."]],
    ["an entry without a description", billingEntry({ description: undefined }),
      ["The entry 1 of the interface of billing needs the field description."]],
    ["an entry with a description that is too long", billingEntry({ description: "d".repeat(2001) }),
      ["The field description of the entry 1 of the interface of billing must be a text of 1 to 2,000 characters. It has 2,001 " +
        "characters."]],
    // The entry takes no part in check 6, so each public member of billing has no entry.
    ["an entry that is not a mapping", billing({ entries: ["src/billing/invoice.ts#createInvoice"] }),
      ["The entry 1 of the interface of billing must be a mapping.",
        ...billingPublic.map((member) => `The interface of billing has no entry for the public member ${member}.`)]],
    ["an empty list of entries", withInterface("plugins", (item) => ({ ...item, entries: [] })), [
      "The field entries of the interface of plugins must be a list of one or more entries.",
      "The interface of plugins has no entry for the public member src/plugins/plugins.ts#register.",
      "The interface of plugins has no entry for the public member src/plugins/plugins.ts#run."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // An interface without a text in component has the label with its number. It takes no part in checks 4 to 6, so the
  // component of the interface has a public member and no interface.
  test("names an interface without a component text by its number, and its entries by the number of the interface", () => {
    expect(problems(withInterface("reporting", ({ component: _component, entries, ...item }) => ({ ...item,
      entries: [{ ...entries[0], description: "" }, ...entries.slice(1)] })))).toEqual([
      "The interface number 3 needs the field component.",
      "The field description of the entry 1 of the interface number 3 must be a text of 1 to 2,000 characters. It has 0 characters.",
      "The component reporting has a public member and no interface."]);
  });

  test("shows a component text with a control character in JSON quotes", () => {
    expect(problems((value) => ({ ...value, interfaces: [...value.interfaces, { component: "le\ngacy", summary: "Old.",
      entries: [{ member: "src/billing/invoice.ts#formatLine", description: "Formats a row." }] }] }))).toEqual([
      'The interface number 5 names the component "le\\ngacy", which the surface inventory does not have.']);
  });

  test("accepts the reviewed packet, which has one interface for each component", () => {
    expect(problems((value) => value)).toEqual([]);
    expect(interfacePacket().interfaces.map(({ component }) => component)).toEqual(["billing", "orders", "reporting", "plugins"]);
  });
});

// Ticket I4: an entry of classification can have the field readRefs, a list of one or more texts. A value that breaks the form
// takes no part in checks 8 and 9, so a public entry with such a value has the problem of its form only.
describe("the read references of an entry of classification", () => {
  const refs = (number: number): string => `The field readRefs of the entry ${number} of classification must be a list of one or ` +
    "more texts of 1 to 2,000 characters.";

  test("are optional in an entry with another class than public", () => {
    expect(interfacePacket().classification.map((item) => [item.class, item.readRefs === undefined]))
      .toEqual([["public", false], ["internal", true], ["public", false], ["public", false], ["public", false]]);
    expect(problems((value) => value)).toEqual([]);
  });

  test.each<[string, unknown, string]>([
    ["an empty list", [], `${refs(1)} It has 0 texts.`],
    ["a list with a value that is not a text", ["interfaces-001-read-001", 3], `${refs(1)} Text 2 is not a text.`],
    ["a list with a text of 2,001 characters", ["r".repeat(2001)], `${refs(1)} Text 1 has 2,001 characters.`],
    ["a text", "interfaces-001-read-001", refs(1)],
    ["null", null, refs(1)],
  ])("name %s as the read references of a public entry, which has no other problem", (_name, value, expected) => {
    expect(problems(entry(1, (item) => ({ ...item, readRefs: value })))).toEqual([expected]);
  });
});

// Ticket I3: an entry of an interface can have the field signature, a text of 1 to 2,000 characters. The field is optional.
describe("the signature of an entry of an interface", () => {
  const signature = "The field signature of the entry 1 of the interface of billing must be a text of 1 to 2,000 characters.";

  test("is optional, and a signature of the inventory has its form", () => {
    expect(problems(billingEntry({ signature: "createInvoice(id: string, items: Item[]): Invoice" }))).toEqual([]);
  });

  // A text of 2,000 characters has its form, so the form gives no problem, and check 7 compares the text with the inventory.
  test("accepts a signature of 2,000 characters in the form, and then check 7 compares it with the inventory", () => {
    const long = "s".repeat(2000);
    expect(problems(billingEntry({ signature: long }))).toEqual(["The entry of src/billing/invoice.ts#createInvoice in the " +
      `interface of billing has the signature "${long}". The inventory has "createInvoice(id: string, items: Item[]): Invoice".`]);
  });

  // A value that breaks the form takes no part in check 7: the entry has the problem of its form only.
  test.each<[string, unknown, string]>([
    ["an empty text", "", `${signature} It has 0 characters.`],
    ["a text of 2,001 characters", "s".repeat(2001), `${signature} It has 2,001 characters.`],
    ["a number", 7, signature],
    ["null", null, signature],
    ["a list", ["createInvoice(id: string, items: Item[]): Invoice"], signature],
  ])("names %s as the signature, and leaves the entry out of check 7", (_name, value, expected) => {
    expect(problems(billingEntry({ signature: value }))).toEqual([expected]);
  });
});
