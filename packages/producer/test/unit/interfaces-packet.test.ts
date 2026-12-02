import { describe, expect, test } from "bun:test";
import type { InterfacePacket, InterfacePacketClassification } from "../../src/generated/contracts.ts";
import { InterfacePacketCheck } from "../../src/interfaces-packet.ts";
import { interfaceFacts, interfacePacket, interfaceProblems as problems, interfaceReport as report, readId, withEntries,
  withInterface, withSignature } from "../support/interface-packet-check.ts";

// Checks 2 to 7 of interfaces check (CR-006, tickets I2 and I3) on changed copies of the
// reviewed interface packet of the seeded repository, the class of a member that another
// member holds, the order of the problems, and the line of a packet without a problem. The
// entries of classification of the reviewed packet are: 1, the public members of billing; 2,
// its internal members; 3, 4 and 5, the public members of orders, reporting and plugins.
// Ticket I4: a public entry cites the read records of the declarations of its members, so a
// public member that a change moves to another public entry gets the problem of check 9.
// interfaces-packet-reads.test.ts has checks 8 and 9.
type Change = (value: InterfacePacket) => unknown;
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
const description = "What the member does for its user.";
// The problem of check 9 for a member of the file of billing whose declaration the read records of a public entry do not hold.
const notHeld = (entry: number, name: string, lines: string): string => `The entry ${entry} of classification marks ` +
  `${invoice(name)} public, and its read records do not hold the lines ${lines} of src/billing/invoice.ts.`;
// The read record interfaces-001-read-001 of the first line of the file at `path`, which holds each declaration of the small facts.
const firstLine = (path: string) => ({ [readId(1)]: { path, lines: [1, 1] as [number, number] } });
// The entries of classification with more member IDs in the entries with these numbers from 1.
const adding = (added: Record<number, string[]>): Change => withEntries((entries) =>
  entries.map((entry, index) => ({ ...entry, members: [...entry.members, ...added[index + 1] ?? []] })));
// The interface of billing with one more entry for each member ID.
const billingEntries = (...members: string[]): Change => withInterface("billing", (item) =>
  ({ ...item, entries: [...item.entries, ...members.map((member) => ({ member, description }))] }));
// The interface of a component without the entries of these member IDs.
const withoutEntries = (component: string, ...members: string[]): Change => withInterface(component, (item) =>
  ({ ...item, entries: item.entries.filter((entry) => !members.includes(entry.member)) }));
// A new interface at the end of the list.
const addedInterface = (component: string, member: string): Change => (value) => ({ ...value,
  interfaces: [...value.interfaces, { component, summary: "What another component can do.", entries: [{ member, description }] }] });

describe("a packet without a problem", () => {
  test("gives the number of members of each class, and the numbers of interfaces and of their entries", () => {
    const result = report(interfacePacket());
    expect(result).toEqual({ problems: [], counts: { public: 19, internal: 5, unknown: 0, interfaces: 4, entries: 14 } });
    expect(InterfacePacketCheck.output(result)).toBe("The packet has no problem: 19 public, 5 internal and 0 unknown members, " +
      "and 4 interfaces with 14 entries.");
    expect(InterfacePacketCheck.output(result, true)).toBe(InterfacePacketCheck.output(result));
  });

  test("counts a member that has an entry of its own with its own class, not with the class of the member that holds it", () => {
    const unknown = { members: [invoice("Item.sku")], class: "unknown", reason: "The documents do not say who reads a SKU." };
    expect(report({ ...interfacePacket(), classification: [...interfacePacket().classification, unknown] }).counts)
      .toEqual({ public: 18, internal: 5, unknown: 1, interfaces: 4, entries: 14 });
  });

  // A.b.c is held by A.b and by A. The nearest member that holds it and that is in an entry gives its class.
  test.each<[string, InterfacePacketClassification[], string]>([
    ["the nearest member that holds it", [{ members: ["src/a.ts#A"], class: "public", reason: "The shop.", readRefs: [readId(1)] },
      { members: ["src/a.ts#A.b"], class: "internal", reason: "A detail." }], "2 public, 2 internal and 0 unknown members"],
    ["a member further up when the nearest one has no entry",
      [{ members: ["src/a.ts#A"], class: "public", reason: "The shop.", readRefs: [readId(1)] }],
      "4 public, 0 internal and 0 unknown members"],
  ])("gives a member without an entry the class of %s, and uses the singular for one interface and one entry",
    (_name, classification, classes) => {
      const facts = interfaceFacts({ shop: ["src/a.ts#A", "src/a.ts#A.b", "src/a.ts#A.b.c", "src/a.ts#A.d"] }, {},
        firstLine("src/a.ts"));
      const value = { formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check", classification,
        interfaces: [{ component: "shop", summary: "Runs the shop.", entries: [{ member: "src/a.ts#A", description: "The shop." }] }] };
      expect(InterfacePacketCheck.output(report(value, facts))).toBe(`The packet has no problem: ${classes}, and 1 interface with ` +
        "1 entry.");
    });

  // A case that the rules do not decide: the numbers of the line have no group separator, as in the line of components check.
  test("gives large numbers without a group separator, and zero interfaces and entries", () => {
    const ids = Array.from({ length: 1234 }, (_, number) => `src/big.ts#b${number}`);
    const classification = [ids.slice(0, 1000), ids.slice(1000)].map((members) => ({ members, class: "internal", reason: "Detail." }));
    const value = { formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check", classification, interfaces: [] };
    expect(InterfacePacketCheck.output(report(value, interfaceFacts({ big: ids })))).toBe("The packet has no problem: 0 public, " +
      "1234 internal and 0 unknown members, and 0 interfaces with 0 entries.");
  });

  test("accepts a packet whose classification names members of two components in one entry", () => {
    const [first, second, ...others] = interfacePacket().classification as [InterfacePacketClassification,
      InterfacePacketClassification, ...InterfacePacketClassification[]];
    const merged = { ...first, members: [...first.members, ...others[0]?.members ?? []],
      readRefs: [...first.readRefs ?? [], ...others[0]?.readRefs ?? []] };
    expect(report({ ...interfacePacket(), classification: [merged, second, ...others.slice(1)] }).problems).toEqual([]);
  });
});

describe("check 2: the members of the entries of classification", () => {
  test.each<[string, Change, string[]]>([
    ["a member that the surface inventory does not have", adding({ 2: [invoice("nothing")] }),
      [`The entry 2 of classification names ${invoice("nothing")}, which is not a member of the surface inventory.`]],
    ["a member in two entries", adding({ 3: [invoice("createInvoice")] }),
      [`The member ${invoice("createInvoice")} is in two entries of classification: 1 and 3.`,
        notHeld(3, "createInvoice", "21 to 23")]],
    ["a member in three entries", adding({ 3: [invoice("createInvoice")], 5: [invoice("createInvoice")] }),
      [`The member ${invoice("createInvoice")} is in 3 entries of classification: 1, 3 and 5.`,
        notHeld(3, "createInvoice", "21 to 23"), notHeld(5, "createInvoice", "21 to 23")]],
    ["a member two times in one entry", adding({ 1: [invoice("createInvoice")] }),
      [`The entry 1 of classification names ${invoice("createInvoice")} two times.`]],
    ["a member three times in one entry", adding({ 1: [invoice("loadStore"), invoice("loadStore")] }),
      [`The entry 1 of classification names ${invoice("loadStore")} 3 times.`]],
    // The first entry has the class public, so Row.key is a public member, which needs an entry in the interface of billing.
    ["a member that another member holds in two entries", adding({ 1: [invoice("Row.key")], 2: [invoice("Row.key")] }),
      [`The member ${invoice("Row.key")} is in two entries of classification: 1 and 2.`,
        `The interface of billing has no entry for the public member ${invoice("Row.key")}.`, notHeld(1, "Row.key", "16 to 16")]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test("names a member that the inventory does not have one time for each entry, also when an entry names it two times", () => {
    expect(problems(adding({ 1: ["src/x.ts#y", "src/x.ts#y"], 4: ["src/x.ts#y"] }))).toEqual([
      "The entry 1 of classification names src/x.ts#y, which is not a member of the surface inventory.",
      "The entry 4 of classification names src/x.ts#y, which is not a member of the surface inventory."]);
  });

  // A member that an entry with the class public names is public, so its entry in the interface is correct. The public entry
  // does not cite the read record of its declaration (ticket I4). The first entry gives the class public, so check 10 names the
  // internal type Row, which formatLine takes (ticket D2).
  test("gives the problem of two entries, and no problem of the interface, for a member in an internal and a public entry", () => {
    expect(problems((value) => billingEntries(invoice("formatLine"))(adding({ 1: [invoice("formatLine")] })(value) as
      InterfacePacket))).toEqual([`The member ${invoice("formatLine")} is in two entries of classification: 1 and 2.`,
      notHeld(1, "formatLine", "26 to 28"), `The type ${invoice("Row")} has the class internal. The type rule makes it public: ` +
        `${invoice("formatLine")} names it in its signature.`]);
  });
});

describe("check 3: the classification of each top-level member", () => {
  test("names a top-level member that no entry names", () => {
    const change: Change = (value) => withoutEntries("billing", invoice("loadStore"))(withEntries((entries) => entries.map((entry) =>
      ({ ...entry, members: entry.members.filter((member) => member !== invoice("loadStore")) })))(value) as InterfacePacket);
    expect(problems(change)).toEqual([`The member ${invoice("loadStore")} has no classification.`]);
  });

  // The fourth entry names renderPdf before sendReport, and the inventory has email.ts before pdf.ts.
  test("names the members without a classification in the order of the inventory", () => {
    const change: Change = (value) => ({ ...value, classification: value.classification.filter((_entry, index) => index !== 3),
      interfaces: value.interfaces.filter(({ component }) => component !== "reporting") });
    expect(problems(change)).toEqual(["The member src/reporting/email.ts#sendReport has no classification.",
      "The member src/reporting/pdf.ts#renderPdf has no classification."]);
  });
});

describe("check 4: the component of each interface", () => {
  test("names an interface of a component that the inventory does not have, and checks 5 and 6 leave it out", () => {
    expect(problems(addedInterface("legacy", invoice("formatLine"))))
      .toEqual(["The interface number 5 names the component legacy, which the surface inventory does not have."]);
  });

  test.each<[number, string]>([[1, "two interfaces"], [2, "3 interfaces"]])(
    "names a component with %p more interfaces, and checks 5 and 6 use the first", (more, interfaces) => {
      const change: Change = (value) => ({ ...value, interfaces: [...value.interfaces, ...Array.from({ length: more }, () =>
        ({ component: "billing", summary: "Another interface.", entries: [{ member: invoice("formatLine"), description }] }))] });
      expect(problems(change)).toEqual([`The packet has ${interfaces} of billing.`]);
    });

  // A case that the rules do not decide: two interfaces of a component that the inventory does not have get the sentence
  // of that component each, and no sentence of two interfaces.
  test("names each interface of a component that the inventory does not have, and no repeat of that component", () => {
    const change: Change = (value) => addedInterface("legacy", invoice("Row"))(addedInterface("legacy", invoice("formatLine"))(value) as
      InterfacePacket);
    expect(problems(change)).toEqual([5, 6].map((number) =>
      `The interface number ${number} names the component legacy, which the surface inventory does not have.`));
  });
});

describe("check 5: the interface of each component with a public member", () => {
  test("names a component with a public member and no interface", () => {
    expect(problems((value) => ({ ...value, interfaces: value.interfaces.filter(({ component }) => component !== "orders") })))
      .toEqual(["The component orders has a public member and no interface."]);
  });

  test("names a component without a public member that has an interface, and then the entries of that interface", () => {
    const internal = withEntries((entries) => entries.map((entry, index) => (index === 4 ? { ...entry, class: "internal" } : entry)));
    expect(problems(internal)).toEqual(["The component plugins has no public member, and the packet has an interface of it.",
      "The interface of plugins has an entry for src/plugins/plugins.ts#register, which no entry of classification marks public.",
      "The interface of plugins has an entry for src/plugins/plugins.ts#run, which no entry of classification marks public."]);
  });

  // A case that the rules do not decide: the problems of check 5 are in the order of the components of the inventory, also
  // when the packet has the interface of a later component first.
  test("names the components in the order of the inventory, not in the order of the interfaces", () => {
    const change: Change = (value) => {
      const plugins = value.interfaces.filter(({ component }) => component === "plugins");
      return { ...value, classification: value.classification.map((entry, index) => (index === 4 ? { ...entry, class: "unknown" } : entry)),
        interfaces: [...plugins, ...value.interfaces.filter(({ component }) => component !== "plugins" && component !== "orders")] };
    };
    expect(problems(change).slice(0, 2)).toEqual(["The component orders has a public member and no interface.",
      "The component plugins has no public member, and the packet has an interface of it."]);
  });
});

describe("check 6: the entries of each interface", () => {
  test.each<[string, Change, string[]]>([
    ["an entry of a member of another component", billingEntries("src/orders/orders.ts#OrderService"),
      ["The interface of billing has an entry for src/orders/orders.ts#OrderService, which is not a member of billing."]],
    ["an entry of a member that the inventory does not have", billingEntries(invoice("nothing")),
      [`The interface of billing has an entry for ${invoice("nothing")}, which is not a member of billing.`]],
    ["an entry of an internal member", billingEntries(invoice("formatLine")),
      [`The interface of billing has an entry for ${invoice("formatLine")}, which no entry of classification marks public.`]],
    ["an entry of a member that is public only from the member that holds it", billingEntries(invoice("Item.sku")),
      [`The interface of billing has an entry for ${invoice("Item.sku")}, which no entry of classification marks public.`]],
    ["two entries of one member", billingEntries(invoice("createInvoice")),
      [`The interface of billing has two entries for ${invoice("createInvoice")}.`]],
    ["three entries of one member", billingEntries(invoice("loadStore"), invoice("loadStore")),
      [`The interface of billing has 3 entries for ${invoice("loadStore")}.`]],
    ["a public member without an entry", withoutEntries("billing", invoice("createInvoice")),
      [`The interface of billing has no entry for the public member ${invoice("createInvoice")}.`]],
    ["a member with a public entry of its own that another member holds, without an entry",
      withoutEntries("billing", invoice("InvoiceStore.save")),
      [`The interface of billing has no entry for the public member ${invoice("InvoiceStore.save")}.`]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // A case that the rules do not decide: an entry of a member that is not a public member of the component is a problem
  // each time, and the sentence of two entries is only for a public member of the component.
  test("names each entry of a member that no entry of classification marks public, and no sentence of two entries", () => {
    const sentence = `The interface of billing has an entry for ${invoice("formatLine")}, which no entry of classification marks public.`;
    expect(problems(billingEntries(invoice("formatLine"), invoice("formatLine")))).toEqual([sentence, sentence]);
  });

  test("names the public members without an entry in the order of the inventory, after the problems of the entries", () => {
    const change: Change = (value) => billingEntries(invoice("formatLine"))(withoutEntries("billing", invoice("createInvoice"),
      invoice("Item"))(value) as InterfacePacket);
    expect(problems(change)).toEqual([
      `The interface of billing has an entry for ${invoice("formatLine")}, which no entry of classification marks public.`,
      `The interface of billing has no entry for the public member ${invoice("Item")}.`,
      `The interface of billing has no entry for the public member ${invoice("createInvoice")}.`]);
  });
});

describe("the order of the problems", () => {
  test("gives the problems in the order of the checks, and in the order of the packet in a check", () => {
    const change: Change = (value) => {
      const changed = billingEntries(invoice("formatLine"))(withoutEntries("orders", "src/orders/refunds.ts#refund")(value) as
        InterfacePacket) as InterfacePacket;
      return { ...changed, extra: true, interfaces: [...changed.interfaces.filter(({ component }) => component !== "plugins"),
        { component: "legacy", summary: "", entries: [] }],
      classification: [...changed.classification.slice(0, 4), { members: ["src/x.ts#y"], class: "public", reason: "None." }] };
    };
    expect(problems(change)).toEqual([
      "The packet has the field extra, which the form does not have.",
      "The field summary of the interface of legacy must be a text of 1 to 2,000 characters. It has 0 characters.",
      "The field entries of the interface of legacy must be a list of one or more entries.",
      "The entry 5 of classification names src/x.ts#y, which is not a member of the surface inventory.",
      "The member src/plugins/plugins.ts#register has no classification.",
      "The member src/plugins/plugins.ts#run has no classification.",
      "The interface number 4 names the component legacy, which the surface inventory does not have.",
      `The interface of billing has an entry for ${invoice("formatLine")}, which no entry of classification marks public.`,
      "The interface of orders has no entry for the public member src/orders/refunds.ts#refund.",
      "The entry 5 of classification has the class public and cites no read record.",
    ]);
  });

  test("prints 20 problems and the number of the other problems, or each problem with the option all", () => {
    const missing = Array.from({ length: 23 }, (_, number) => `src/missing.ts#m${number + 1}`);
    const result = report(adding({ 2: missing })(interfacePacket()));
    const lines = missing.map((member) => `The entry 2 of classification names ${member}, which is not a member of the surface ` +
      "inventory.");
    expect(InterfacePacketCheck.output(result).split("\n")).toEqual([...lines.slice(0, 20), "The packet has 3 more problems."]);
    expect(InterfacePacketCheck.output(result, true).split("\n")).toEqual(lines);
  });
});

// Ticket I3: check 7. The facts of the seeded repository give the signature of each function and method, and no signature to a
// class, a type or a field. The reviewed packet has no signature in an entry. A text in a sentence is as the packet has it.
describe("check 7: the signature of an entry", () => {
  const save = invoice("InvoiceStore.save");
  const saved = "save(invoice: Invoice): Promise<void>";
  const add = "src/shop.ts#add";
  // The end of the sentence of check 7 for a member that has one signature in the inventory.
  const listed = (signature: string): string => `The inventory has "${signature}".`;
  // The problem of an entry that has a signature that the inventory does not have, and the end of its sentence.
  const wrong = (member: string, component: string, signature: string, inventory: string): string =>
    `The entry of ${member} in the interface of ${component} has the signature "${signature}". ${inventory}`;
  const noSignature = (member: string, component = "billing"): string =>
    `The entry of ${member} in the interface of ${component} has a signature, and the inventory has no signature for that member.`;
  const apply = (...changes: Change[]): Change => (value) => changes.reduce<unknown>((current, change) =>
    change(current as InterfacePacket), value);
  // The problems of a packet of the component shop with one public function add, whose entry has the signature. The inventory has one
  // declaration of add for each item of `declared`: null is a declaration without a signature.
  const shopProblems = (signature: string, declared: readonly (string | null)[]): string[] => report({ formatVersion: 1,
    attemptId: "interfaces-001", snapshotRef: "snapshot-check",
    classification: [{ members: [add], class: "public", reason: "The shop.", readRefs: [readId(1)] }],
    interfaces: [{ component: "shop", summary: "Runs the shop.", entries: [{ member: add, description, signature }] }] },
  interfaceFacts({ shop: [add] }, { [add]: declared }, firstLine("src/shop.ts"))).problems;

  test("gives no problem for an entry without a signature, also when the inventory has a signature for its member", () => {
    const entries = interfacePacket().interfaces.flatMap((item) => item.entries);
    expect(entries.some((entry) => "signature" in entry)).toBe(false);
    expect(problems((value) => value)).toEqual([]);
  });

  test.each([
    ["an equal text", saved],
    ["an equal text with other white space", "  save(invoice:\n    Invoice):\t  Promise<void>\n"],
    ["an equal text with a no-break space", "save(invoice:\u00a0Invoice): Promise<void>"],
  ])("accepts %s", (_name, signature) => {
    expect(problems(withSignature("billing", save, signature))).toEqual([]);
  });

  test("names a changed text with the text of the packet and the signature of the inventory", () => {
    const signature = "save(invoice: Invoice): Promise<number>";
    expect(problems(withSignature("billing", save, signature))).toEqual([wrong(save, "billing", signature, listed(saved))]);
  });

  // The check ignores the white space at the start and at the end, and the length of a run of white space. It ignores nothing else.
  test.each([["a word before the name", `async ${saved}`],
    ["a space where the signature has none", "save(invoice : Invoice): Promise<void>"],
    ["another case", "Save(invoice: Invoice): Promise<void>"]])("names a text with %s", (_name, signature) => {
    expect(problems(withSignature("billing", save, signature))).toEqual([wrong(save, "billing", signature, listed(saved))]);
  });

  // The sentence shows the text of the packet as the packet has it, with the white space that the check ignores.
  test("shows the text of the packet with its white space, and in JSON quotes when it has a control character", () => {
    const spaced = "  save(invoice:  Invoice):  Promise<number> ";
    expect(problems(withSignature("billing", save, spaced))).toEqual([wrong(save, "billing", spaced, listed(saved))]);
    const lines = "save(invoice: Invoice):\n  Promise<number>\n";
    expect(problems(withSignature("billing", save, lines))).toEqual([
      `The entry of ${save} in the interface of billing has the signature ${JSON.stringify(lines)}. ${listed(saved)}`]);
  });

  // A text of only white space has the form of a text, and equals no signature.
  test("names a signature of only white space as a changed text", () => {
    expect(problems(withSignature("billing", save, "   "))).toEqual([wrong(save, "billing", "   ", listed(saved))]);
  });

  test.each([["an interface", "Invoice"], ["a class", "InvoiceStore"]])("names a signature of %s, which has no signature in the inventory",
    (_name, symbol) => {
      expect(problems(withSignature("billing", invoice(symbol), "x(): void"))).toEqual([noSignature(invoice(symbol))]);
    });

  test.each<[string, readonly (string | null)[]]>([["without a signature", [null]], ["without a declaration", []]])(
    "names a signature of a member %s in the inventory", (_name, declared) => {
      expect(shopProblems("add(): void", declared)).toEqual([noSignature(add, "shop")]);
    });

  // add has the signatures of three overloads. The sentence names each of them in the order of the declarations.
  describe("a member with more than one signature", () => {
    const [first, second, third] = ["add(item: Item): void", "add(items: Item[]): void", "add(): void"] as [string, string, string];
    const changed = "add(): number";

    test.each([["the first", first], ["the second", second], ["the last", third]])("accepts a text that equals %s signature",
      (_name, signature) => {
        expect(shopProblems(signature, [first, second, third])).toEqual([]);
      });

    test.each<[string, string[], string]>([
      ["two signatures", [first, second], `The inventory has "${first}" and "${second}".`],
      ["three signatures", [first, second, third], `The inventory has "${first}", "${second}" and "${third}".`],
      ["signatures in another order", [third, first], `The inventory has "${third}" and "${first}".`],
    ])("names %s", (_name, declared, inventory) => {
      expect(shopProblems(changed, declared)).toEqual([wrong(add, "shop", changed, inventory)]);
    });

    // Cases that the rules do not decide: a declaration without a signature is not a signature, and a text that two declarations
    // have is one signature.
    test("names only the declarations that have a signature, each text one time", () => {
      expect(shopProblems(changed, [null, first, null])).toEqual([wrong(add, "shop", changed, listed(first))]);
      expect(shopProblems(changed, [first, first])).toEqual([wrong(add, "shop", changed, listed(first))]);
      expect(shopProblems(first, [null, first])).toEqual([]);
    });
  });

  // The rules give check 7 only the entry whose member is a member of the component of its interface: the other entries have the
  // problem of check 6 only. An entry of a member that no entry of classification marks public still has its signature checked.
  describe("an entry that is not an entry of a member of its component", () => {
    const entry = (member: string, signature: string): Change => withInterface("billing", (item) =>
      ({ ...item, entries: [...item.entries, { member, description, signature }] }));
    const place = "src/orders/orders.ts#OrderService.place";

    test.each([["a member of another component", place, "place(): void"], ["a member that the inventory does not have",
      invoice("nothing"), "nothing(): void"]])("leaves out an entry of %s", (_name, member, signature) => {
      expect(problems(entry(member, signature))).toEqual([
        `The interface of billing has an entry for ${member}, which is not a member of billing.`]);
    });

    test("leaves out an entry of an interface of a component that the inventory does not have", () => {
      const change: Change = (value) => ({ ...value, interfaces: [...value.interfaces, { component: "legacy", summary: "Old.",
        entries: [{ member: invoice("formatLine"), description, signature: "formatLine(): void" }] }] });
      expect(problems(change)).toEqual(["The interface number 5 names the component legacy, which the surface inventory does not have."]);
    });

    // An interface without a component has no component to compare: its entry of a member that the inventory does not have is no
    // entry of a member of that component.
    test("leaves out an entry of an interface without a component", () => {
      const change: Change = (value) => ({ ...value, interfaces: [...value.interfaces, { summary: "Old.",
        entries: [{ member: "src/x.ts#y", description, signature: "y(): void" }] }] });
      expect(problems(change)).toEqual(["The interface number 5 needs the field component."]);
    });

    test("compares the signature of an entry of an internal member, after the problem of check 6", () => {
      const line = invoice("formatLine");
      expect(problems(entry(line, "formatLine(row: Row): string"))).toEqual([
        `The interface of billing has an entry for ${line}, which no entry of classification marks public.`]);
      expect(problems(entry(line, "formatLine(): void"))).toEqual([
        `The interface of billing has an entry for ${line}, which no entry of classification marks public.`,
        wrong(line, "billing", "formatLine(): void", listed("formatLine(row: Row): string"))]);
    });

    test("compares the signature of each of two entries of one member, after the problem of check 6", () => {
      const create = invoice("createInvoice");
      expect(problems(apply(entry(create, "createInvoice(): void"), entry(create, "createInvoice(): number")))).toEqual([
        `The interface of billing has 3 entries for ${create}.`,
        wrong(create, "billing", "createInvoice(): void", listed("createInvoice(id: string, items: Item[]): Invoice")),
        wrong(create, "billing", "createInvoice(): number", listed("createInvoice(id: string, items: Item[]): Invoice"))]);
    });

    // A case that the rules do not decide: check 4 names the second interface of a component, and check 7 still reads its entries.
    test("compares the entries of a second interface of a component", () => {
      const change: Change = (value) => ({ ...value, interfaces: [...value.interfaces, { component: "billing", summary: "Again.",
        entries: [{ member: save, description, signature: "save(): void" }] }] });
      expect(problems(change)).toEqual(["The packet has two interfaces of billing.",
        wrong(save, "billing", "save(): void", listed(saved))]);
    });
  });

  // The problems of check 7 follow those of check 6, in the order of the interfaces of the packet and then of their entries.
  describe("the order of the problems", () => {
    const place = "src/orders/orders.ts#OrderService.place";
    const signed = apply(withSignature("orders", place, "place(): void"), withSignature("billing", save, "save(): void"),
      withSignature("billing", invoice("createInvoice"), "createInvoice(): void"));
    const checkSix = "The interface of plugins has no entry for the public member src/plugins/plugins.ts#run.";
    // The entries of billing are in the order of the packet: createInvoice, and then InvoiceStore.save.
    const create = wrong(invoice("createInvoice"), "billing", "createInvoice(): void",
      listed("createInvoice(id: string, items: Item[]): Invoice"));
    const saveProblem = wrong(save, "billing", "save(): void", listed(saved));
    const placeProblem = wrong(place, "orders", "place(): void",
      listed("place(id: string, sku: string, cents: number): Promise<Uint8Array>"));

    test("gives the problems of check 6 of a later interface before the problems of check 7 of an earlier interface", () => {
      expect(problems(apply(withInterface("plugins", (item) => ({ ...item, entries: item.entries.filter(({ member }) =>
        !member.endsWith("#run")) })), signed))).toEqual([checkSix, create, saveProblem, placeProblem]);
    });

    test("gives the problems of the interfaces in the order of the packet, and of the entries in the order of the interface", () => {
      const reversed: Change = (value) => ({ ...value, interfaces: [...value.interfaces].reverse() });
      expect(problems(apply(signed, reversed))).toEqual([placeProblem, create, saveProblem]);
    });
  });
});
