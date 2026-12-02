import type { InterfacePacket, InterfacePacketClassification, SurfaceDeclaration } from "../../../src/generated/contracts.ts";
import type { DeclaredType, TypeFacts } from "../../../src/interfaces-types.ts";
import type { PacketAttempt } from "./component-packet.ts";
import { components, internalMembers, ownerOf, publicMembers } from "./fixed-files.ts";

// The reviewed interface packet of the seeded repository (CR-006, ticket I2): the result of a
// worker of the interface pass. The public members are the members of the proposed interfaces
// of the fixed files (fixed-files.ts), and the internal members are the members that those
// interfaces do not list. Each component has one entry of classification for its public
// members, and Billing has one more for its internal members. Each component has an interface
// with the summary of the fixed files, and one entry for each public member, with the
// description of the fixed files. The fields of the types Item, Invoice and Row have no entry
// of classification: each takes the class of its type. Ticket I3 adds the signatures of the
// surface inventory (seededSignatures). The reviewed packet has no signature in an entry,
// because the worker does not have to write one. Ticket I4 adds the lines of each declaration
// (seededDeclarationLines): the worker reads the declaration of each member that the packet
// marks public (seededPublicMembers), and each entry with the class public cites the read
// records of the declarations of its members.

// The members of each component of the surface inventory of the seeded repository, by ID, in the order of the record.
export const seededSurfaceMembers: Record<string, string[]> = {
  billing: ["Item", "Item.sku", "Item.cents", "Invoice", "Invoice.id", "Invoice.items", "Invoice.total", "Row", "Row.key",
    "Row.value", "createInvoice", "formatLine", "InvoiceStore", "InvoiceStore.save", "InvoiceStore.rawRows", "loadStore"]
    .map((name) => `src/billing/invoice.ts#${name}`),
  orders: ["src/orders/orders.ts#OrderService", "src/orders/orders.ts#OrderService.place", "src/orders/orders.ts#OrderService.receipt",
    "src/orders/refunds.ts#refund"],
  reporting: ["src/reporting/email.ts#sendReport", "src/reporting/pdf.ts#renderPdf"],
  plugins: ["src/plugins/plugins.ts#register", "src/plugins/plugins.ts#run"],
};

// The signature of each member of the surface inventory of the seeded repository that has one (ticket I3), by the ID of the
// member: the text from the name of a function or a method to the end of its return type. Each other member has no signature.
export const seededSignatures: Record<string, string> = {
  "src/billing/invoice.ts#createInvoice": "createInvoice(id: string, items: Item[]): Invoice",
  "src/billing/invoice.ts#formatLine": "formatLine(row: Row): string",
  "src/billing/invoice.ts#InvoiceStore.save": "save(invoice: Invoice): Promise<void>",
  "src/billing/invoice.ts#InvoiceStore.rawRows": "rawRows(id: string): Row[]",
  "src/billing/invoice.ts#loadStore": "loadStore(): Promise<InvoiceStore>",
  "src/orders/orders.ts#OrderService.place": "place(id: string, sku: string, cents: number): Promise<Uint8Array>",
  "src/orders/orders.ts#OrderService.receipt": "receipt(id: string): string",
  "src/orders/refunds.ts#refund": "refund(id: string, rows: Row[])",
  "src/reporting/email.ts#sendReport": "sendReport(to: string, body: string): Promise<void>",
  "src/reporting/pdf.ts#renderPdf": "renderPdf(text: string): Uint8Array",
  "src/plugins/plugins.ts#register": "register(name: string, handler: Handler): void",
  "src/plugins/plugins.ts#run": "run(name: string): void",
};

// The first and the last line of the one declaration of each member of the surface inventory of the seeded repository (ticket
// I4), by the ID of the member, without the comment above the declaration.
export const seededDeclarationLines: Record<string, [first: number, last: number]> = {
  "src/billing/invoice.ts#Item": [2, 5], "src/billing/invoice.ts#Item.sku": [3, 3], "src/billing/invoice.ts#Item.cents": [4, 4],
  "src/billing/invoice.ts#Invoice": [8, 12], "src/billing/invoice.ts#Invoice.id": [9, 9],
  "src/billing/invoice.ts#Invoice.items": [10, 10], "src/billing/invoice.ts#Invoice.total": [11, 11],
  "src/billing/invoice.ts#Row": [15, 18], "src/billing/invoice.ts#Row.key": [16, 16], "src/billing/invoice.ts#Row.value": [17, 17],
  "src/billing/invoice.ts#createInvoice": [21, 23], "src/billing/invoice.ts#formatLine": [26, 28],
  "src/billing/invoice.ts#InvoiceStore": [31, 46], "src/billing/invoice.ts#InvoiceStore.save": [34, 37],
  "src/billing/invoice.ts#InvoiceStore.rawRows": [39, 41], "src/billing/invoice.ts#loadStore": [49, 51],
  "src/orders/orders.ts#OrderService": [5, 19], "src/orders/orders.ts#OrderService.place": [6, 14],
  "src/orders/orders.ts#OrderService.receipt": [16, 18], "src/orders/refunds.ts#refund": [5, 7],
  "src/reporting/email.ts#sendReport": [2, 4], "src/reporting/pdf.ts#renderPdf": [2, 4],
  "src/plugins/plugins.ts#register": [6, 8], "src/plugins/plugins.ts#run": [11, 13],
};

// The kind of the one declaration of each member of the surface inventory of the seeded repository (ticket D2), by the ID of
// the member. Each member of that inventory is public and not static.
const invoiceMember = (name: string): string => `src/billing/invoice.ts#${name}`;
const kindsOf = (kind: SurfaceDeclaration["kind"], ...ids: string[]) => ids.map((id) => [id, kind] as const);
export const seededDeclarationKinds: Record<string, SurfaceDeclaration["kind"]> = Object.fromEntries([
  ...kindsOf("interface", ...["Item", "Invoice", "Row"].map(invoiceMember)),
  ...kindsOf("property", ...["Item.sku", "Item.cents", "Invoice.id", "Invoice.items", "Invoice.total", "Row.key", "Row.value"]
    .map(invoiceMember)),
  ...kindsOf("function", ...["createInvoice", "formatLine", "loadStore"].map(invoiceMember), "src/orders/refunds.ts#refund",
    "src/reporting/email.ts#sendReport", "src/reporting/pdf.ts#renderPdf", "src/plugins/plugins.ts#register",
    "src/plugins/plugins.ts#run"),
  ...kindsOf("class", invoiceMember("InvoiceStore"), "src/orders/orders.ts#OrderService"),
  ...kindsOf("method", invoiceMember("InvoiceStore.save"), invoiceMember("InvoiceStore.rawRows"), "src/orders/orders.ts#OrderService.place",
    "src/orders/orders.ts#OrderService.receipt"),
]);

// The types that the members and the types of the seeded repository name (ticket D2), as check 10 of interfaces check reads
// them with the type checker of the surface inventory: `named` has each member whose declaration names a type of the
// snapshot, and `types` has each type of the files that the inventory read, with the types that its fields name. A type of
// the standard library, such as Promise, is not a type of the snapshot. The private field rows of InvoiceStore is not a field,
// and the type Handler of plugins.ts is a function type, which names no type. Row is internal: only the private field rows,
// the internal members formatLine and InvoiceStore.rawRows, and refund of another component name it.
export const seededTypeFacts: TypeFacts = {
  named: new Map([
    [invoiceMember("Invoice.items"), [invoiceMember("Item")]],
    [invoiceMember("createInvoice"), [invoiceMember("Item"), invoiceMember("Invoice")]],
    [invoiceMember("formatLine"), [invoiceMember("Row")]],
    [invoiceMember("InvoiceStore.save"), [invoiceMember("Invoice")]],
    [invoiceMember("InvoiceStore.rawRows"), [invoiceMember("Row")]],
    [invoiceMember("loadStore"), [invoiceMember("InvoiceStore")]],
    ["src/orders/refunds.ts#refund", [invoiceMember("Row")]],
    ["src/plugins/plugins.ts#register", ["src/plugins/plugins.ts#Handler"]],
  ]),
  types: new Map<string, DeclaredType>([
    ...["Item", "Invoice", "Row", "InvoiceStore"].map((name): [string, DeclaredType] => [invoiceMember(name),
      { path: "src/billing/invoice.ts", fields: name === "Invoice" ? [invoiceMember("Item")] : [] }]),
    ["src/orders/orders.ts#OrderService", { path: "src/orders/orders.ts", fields: [] }],
    ["src/plugins/plugins.ts#Handler", { path: "src/plugins/plugins.ts", fields: [] }],
  ]),
};

// The ID of the read record of the declaration of each member that the packet marks public, by the ID of the member.
export type DeclarationReads = Readonly<Record<string, string>>;

// Why another component needs the public members of each component: the reasons come from the purposes, not from callers.
const publicReasons: Record<string, string> = {
  billing: "Billing makes invoices and stores them. Another component needs these functions, the invoice store and the types " +
    "of an invoice to use that behavior.",
  orders: "Orders places orders and makes refunds. Another component needs the order service and the refund function to use " +
    "that behavior.",
  reporting: "Reporting renders PDF reports and sends reports by email. Another component needs the two functions to use that " +
    "behavior.",
  plugins: "Plugins runs named handlers. Another component needs the two functions to add and to run a handler.",
};
const internalReason = "These members show the format of a stored row, which the invoice store hides.";

// The member ID of a member of the fixed files.
const memberId = ({ path, member }: { path: string; member: string }): string => `${path}#${member}`;
// The IDs of the public members of a component of the fixed files.
const publicOf = (id: string): string[] => publicMembers.filter(({ path }) => ownerOf(path)?.id === id).map(memberId);

// The members that the reviewed packet marks public, in the order of its entries of classification (ticket I4).
export const seededPublicMembers: string[] = components.flatMap(({ id }) => publicOf(id));

// The read record of the declaration of a member that the packet marks public.
function readOf(reads: DeclarationReads, member: string): string {
  const read = reads[member];
  if (read === undefined) throw new Error(`The packet cites a read record of ${member}, but no read record of that member is given.`);
  return read;
}

// The reviewed interface packet of the attempt, which cites the read records `reads`.
export function reviewedInterfacePacket({ attemptId, snapshotRef }: PacketAttempt, reads: DeclarationReads): InterfacePacket {
  const classification: InterfacePacketClassification[] = components.flatMap(({ id }) => [
    { members: publicOf(id), class: "public" as const, reason: publicReasons[id] ?? "",
      readRefs: publicOf(id).map((member) => readOf(reads, member)) },
    ...id === "billing" ? [{ members: internalMembers.map(memberId), class: "internal" as const, reason: internalReason }] : [],
  ]);
  return {
    formatVersion: 1, attemptId, snapshotRef, classification,
    interfaces: components.map(({ id, summary }) => ({ component: id, summary,
      entries: publicMembers.filter(({ path }) => ownerOf(path)?.id === id)
        .map((member) => ({ member: memberId(member), description: member.description })) })),
  };
}
