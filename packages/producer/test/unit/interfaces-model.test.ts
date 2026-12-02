import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { InterfaceModelEntry, InterfacePacket, SurfaceDeclaration } from "../../src/generated/contracts.ts";
import { InterfaceModelBuilder, type ModelComponent } from "../../src/interfaces-model.ts";
import { components as fixedComponents } from "../fixtures/passes/fixed-files.ts";
import { interfacePacket, memberOf, seededInterfaceFacts } from "../support/interface-packet-check.ts";

// The interface model of the interface pass (CR-006, ticket I4), which interfaces finish saves
// as interface-model.json: the classification of the checked packet, the class of each member
// of the surface inventory with the entry that gives it, and the interface of each component
// with a public member, with the fields that an interface of the baseline needs. The seeded
// cases use the reviewed interface packet and the surface inventory of the seeded repository.
const modelContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "InterfaceModel.json" });
const refs = { packetRef: "interfaces-001-file@packet.yaml", surfaceRef: "interfaces-001-file@surface.json",
  componentModelRef: "components-001-file@component-model.json" };
const names = new Map(fixedComponents.map(({ id, name }) => [id, name]));
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
type Kind = SurfaceDeclaration["kind"];
type EntryKind = InterfaceModelEntry["kind"];
// The kind of each declaration of the seeded repository without a signature that is not a property.
const typeKinds: Record<string, Kind> = { Item: "interface", Invoice: "interface", Row: "interface", InvoiceStore: "class",
  OrderService: "class" };
// The components of the surface inventory of the seeded repository, with the kind of each declaration.
const seededComponents: ModelComponent[] = seededInterfaceFacts.components.map(({ id, members }) => ({ id,
  members: members.map((member) => ({ ...member, declarations: member.declarations.map(({ signature }) => ({ signature,
    kind: member.member === null ? typeKinds[member.symbol] ?? "function" : signature === null ? "property" : "method" })) })) }));
const build = (packet: InterfacePacket = interfacePacket(), components: ModelComponent[] = seededComponents): InterfaceModelBuilder =>
  new InterfaceModelBuilder({ packet, components, names, refs });

describe("the interface model of the seeded repository", () => {
  test("has the fields of the contract in their order, and the classification of the packet", () => {
    const packet = interfacePacket();
    const model = build(packet).model();
    expect(modelContract(model)).toBe(true);
    expect(Object.keys(model)).toEqual(["formatVersion", "attemptId", "snapshotRef", "packetRef", "surfaceRef", "componentModelRef",
      "classification", "members", "interfaces", "limits"]);
    const { members: _members, interfaces: _interfaces, limits, ...fields } = model;
    expect(fields).toEqual({ formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check", ...refs,
      classification: packet.classification });
    expect(limits.length).toBeGreaterThan(0);
  });

  // The entries of classification are: 1, the public members of billing; 2, its internal members; 3, 4 and 5, the public
  // members of orders, reporting and plugins.
  test("gives each member its class, the entry that gives it, and whether that entry names a member that holds it", () => {
    const rows = build().model().members.map(({ id, component, class: value, entry, inherited }) =>
      [id.replace(/^src\/[a-z]+\//, ""), component, value, entry, inherited]);
    expect(rows).toEqual([
      ["invoice.ts#Item", "billing", "public", 1, false], ["invoice.ts#Item.sku", "billing", "public", 1, true],
      ["invoice.ts#Item.cents", "billing", "public", 1, true], ["invoice.ts#Invoice", "billing", "public", 1, false],
      ["invoice.ts#Invoice.id", "billing", "public", 1, true], ["invoice.ts#Invoice.items", "billing", "public", 1, true],
      ["invoice.ts#Invoice.total", "billing", "public", 1, true], ["invoice.ts#Row", "billing", "internal", 2, false],
      ["invoice.ts#Row.key", "billing", "internal", 2, true], ["invoice.ts#Row.value", "billing", "internal", 2, true],
      ["invoice.ts#createInvoice", "billing", "public", 1, false], ["invoice.ts#formatLine", "billing", "internal", 2, false],
      ["invoice.ts#InvoiceStore", "billing", "public", 1, false], ["invoice.ts#InvoiceStore.save", "billing", "public", 1, false],
      ["invoice.ts#InvoiceStore.rawRows", "billing", "internal", 2, false], ["invoice.ts#loadStore", "billing", "public", 1, false],
      ["orders.ts#OrderService", "orders", "public", 3, false], ["orders.ts#OrderService.place", "orders", "public", 3, false],
      ["orders.ts#OrderService.receipt", "orders", "public", 3, false], ["refunds.ts#refund", "orders", "public", 3, false],
      ["email.ts#sendReport", "reporting", "public", 4, false], ["pdf.ts#renderPdf", "reporting", "public", 4, false],
      ["plugins.ts#register", "plugins", "public", 5, false], ["plugins.ts#run", "plugins", "public", 5, false],
    ]);
  });

  test("gives each component with a public member its interface, in the order of the components of the inventory", () => {
    const packet = interfacePacket();
    const interfaces = build({ ...packet, interfaces: [...packet.interfaces].reverse() }).model().interfaces;
    expect(interfaces.map(({ id, name, component }) => [id, name, component])).toEqual([["billing-api", "Billing interface", "billing"],
      ["orders-api", "Orders interface", "orders"], ["reporting-api", "Reporting interface", "reporting"],
      ["plugins-api", "Plugins interface", "plugins"]]);
    expect(interfaces.map(({ summary }) => summary)).toEqual(fixedComponents.map(({ summary }) => summary));
  });

  test("gives the interface of billing a public access that equals the public members of billing and the members of its entries", () => {
    const model = build().model();
    const billing = model.interfaces[0];
    const declared = model.members.filter(({ component, class: value, inherited }) => component === "billing" && value === "public" &&
      !inherited).map(({ id }) => id);
    expect(billing?.publicAccess).toEqual(billing?.entries.map(({ member }) => member));
    expect([...billing?.publicAccess ?? []].sort()).toEqual([...declared].sort());
    expect(billing?.publicAccess).toEqual(["createInvoice", "loadStore", "InvoiceStore", "InvoiceStore.save", "Invoice", "Item"]
      .map(invoice));
  });

  test("gives each entry its ID, its name, its member, its kind, the description of the packet and its signature", () => {
    const [save, item] = [build().model().interfaces[0]?.entries[3], build().model().interfaces[0]?.entries[5]];
    expect(save).toEqual({ id: "invoice-store-save", name: "InvoiceStore.save", member: invoice("InvoiceStore.save"), kind: "function",
      description: "Keeps the items of an invoice as stored rows.", signature: "save(invoice: Invoice): Promise<void>" });
    expect(item).toEqual({ id: "item", name: "Item", member: invoice("Item"), kind: "type", description: "One item that a customer buys.",
      signature: null });
    expect(build().model().interfaces.flatMap(({ entries }) => entries.map(({ id }) => id))).toEqual(["create-invoice", "load-store",
      "invoice-store", "invoice-store-save", "invoice", "item", "order-service", "order-service-place", "order-service-receipt",
      "refund", "render-pdf", "send-report", "register", "run"]);
  });

  test("gives the same bytes for the same inputs: JSON with two spaces of indent and a final line feed", () => {
    const text = build().text();
    expect(build().text()).toBe(text);
    expect(text).toBe(JSON.stringify(build().model(), null, 2) + "\n");
    expect(text.startsWith('{\n  "formatVersion": 1,\n  "attemptId": "interfaces-001",')).toBe(true);
  });
});

// The component shop with one interface. Each case gives the members, their declarations and the entries of the interface.
describe("the entries of an interface of the model", () => {
  type Declared = [kind: Kind, signature: string | null];
  const shopNames = new Map([["shop", "Shop"]]);
  // The entries of the model of the component shop whose members have these declarations, in this order. One public entry of
  // classification names each member, and the interface has one entry for each member, with the signature of `signatures`.
  const entriesOf = (declared: Record<string, Declared[]>, signatures: Record<string, string> = {}) => {
    const members = Object.keys(declared);
    const packet = { formatVersion: 1, attemptId: "interfaces-001", snapshotRef: "snapshot-check",
      classification: [{ members, class: "public", reason: "The shop.", readRefs: ["interfaces-001-read-001"] }],
      interfaces: [{ component: "shop", summary: "Runs the shop.", entries: members.map((member) => ({ member, description: "A part.",
        ...signatures[member] !== undefined && { signature: signatures[member] } })) }] } as InterfacePacket;
    const components: ModelComponent[] = [{ id: "shop", members: members.map((id) => ({ ...memberOf(id),
      declarations: (declared[id] ?? []).map(([kind, signature]) => ({ kind, signature })) })) }];
    return new InterfaceModelBuilder({ packet, components, names: shopNames, refs }).model().interfaces[0]?.entries ?? [];
  };
  const fn: Declared = ["function", "add(): void"];

  test.each<[string, string, string]>([
    ["a function", "src/shop.ts#addItem", "add-item"], ["a member of a class", "src/shop.ts#ShopStore.saveAll", "shop-store-save-all"],
    ["a member at a depth of two", "src/shop.ts#Shop.inner.run", "shop-inner-run"], ["digits", "src/shop.ts#v2Items", "v2-items"],
    ["capital letters in a row", "src/shop.ts#HTTPServer", "httpserver"], ["a default export", "src/shop.ts#default", "default"],
    ["an export =", "src/shop.ts#export=", "export"], ["an underscore and a dollar sign", "src/shop.ts#_load$Items", "load-items"],
  ])("gives an entry of %s an ID of lowercase letters, digits and hyphens from its name", (_name, member, id) => {
    expect(entriesOf({ [member]: [fn] }).map((entry) => [entry.id, entry.name])).toEqual([[id, member.split("#")[1] ?? ""]]);
  });

  // A case that the rules do not decide: a name without a letter or a digit gives the ID entry.
  test("gives an entry of a name without a letter or a digit the ID entry", () => {
    expect(entriesOf({ "src/shop.ts#$": [fn] }).map(({ id }) => id)).toEqual(["entry"]);
  });

  test("gives the second and each later entry with the same ID a number at the end, from 2", () => {
    const declared = { "src/shop.ts#loadItem": [fn], "src/shop.ts#LoadItem": [fn], "src/shop.ts#load_item": [fn], "src/shop.ts#other": [fn] };
    expect(entriesOf(declared).map(({ id }) => id)).toEqual(["load-item", "load-item-2", "load-item-3", "other"]);
  });

  // A case that the rules do not decide: a number goes to the first free ID, so an entry whose own ID an earlier entry has gets
  // a number too.
  test("gives an entry a number at the end when an earlier entry has its ID with a number", () => {
    const declared = { "src/shop.ts#load": [fn], "src/shop.ts#Load": [fn], "src/shop.ts#load2": [fn], "src/shop.ts#load.2": [fn] };
    expect(entriesOf(declared).map(({ id }) => id)).toEqual(["load", "load-2", "load2", "load-2-2"]);
  });

  test.each<[string, Declared[], EntryKind]>([
    ["a function", [fn], "function"], ["a method", [["method", "add(): void"]], "function"],
    ["an accessor", [["accessor", "get size(): number"]], "function"],
    ["a variable whose value is a function", [["variable", "add = (): void"]], "function"],
    ...(["class", "interface", "type", "enum", "namespace"] as Kind[]).map((kind): [string, Declared[], EntryKind] => [`a ${kind}`,
      [[kind, null]], "type"]),
    ...(["variable", "property", "enum-member", "expression"] as Kind[]).map((kind): [string, Declared[], EntryKind] => [`a ${kind}`,
      [[kind, null]], "data"]),
    // A case that the rules do not decide for two declarations: a signature gives function, and else a declaration of a type gives type.
    ["a function and a namespace", [fn, ["namespace", null]], "function"],
    ["a variable and an interface", [["variable", null], ["interface", null]], "type"],
  ])("gives %s the kind of entry %s", (_name, declared, kind) => {
    expect(entriesOf({ "src/shop.ts#add": declared }).map((entry) => entry.kind)).toEqual([kind]);
  });

  test.each<[string, Declared[], Record<string, string>, string | null]>([
    ["the signature of the packet, as the packet writes it", [fn], { "src/shop.ts#add": "add():  void" }, "add():  void"],
    ["the first signature of the inventory without a signature in the packet", [["variable", null], fn, ["function", "add(x: 1): void"]],
      {}, "add(): void"],
    ["null for a member without a signature", [["class", null]], {}, null],
  ])("gives an entry %s", (_name, declared, signatures, signature) => {
    expect(entriesOf({ "src/shop.ts#add": declared }, signatures).map((entry) => entry.signature)).toEqual([signature]);
  });
});

// Cases that the rules do not decide: finish and verify make the model only from a packet that the check accepted and from the
// inventory of the component model of run.yaml, so these inputs come only from a damaged record. The builder refuses them with
// one sentence.
describe("the inputs that the interface model refuses", () => {
  test("refuses a member without a class, a component without a name, and an entry of a member that the inventory does not have", () => {
    const packet = interfacePacket();
    expect(() => build({ ...packet, classification: packet.classification.slice(1) }).model())
      .toThrow(`The packet gives the member ${invoice("Item")} no class.`);
    expect(() => new InterfaceModelBuilder({ packet, components: seededComponents, names: new Map(), refs }).model())
      .toThrow("The component model has no component billing.");
    const nothing = { ...packet, interfaces: packet.interfaces.map((item) => (item.component === "billing"
      ? { ...item, entries: [...item.entries, { member: invoice("nothing"), description: "None." }] } : item)) };
    expect(() => build(nothing).model()).toThrow(`The surface inventory has no member ${invoice("nothing")}.`);
  });
});
