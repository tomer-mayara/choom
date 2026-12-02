import { createHash } from "node:crypto";
import { stringify } from "yaml";
import type {
  BaselineComponentV5, BaselineDocumentedEntry, BaselineInterface, BaselineV6, BoundaryAccess, BoundaryComponentScope,
  BoundaryOperation, BoundaryRole, BoundarySourceNote, BoundaryUnit, DiscoveryResult,
} from "@choom/baseline-model/contracts";
import { seededRepository } from "./seeded-repository.ts";

// The fixed baseline (format version 6) and the fixed discovery result (format
// version 2) of the seeded repository, written by hand in the planned form of
// CR-006 ticket W2. The builder finds each declaration and each use site by its
// text in the seeded files, so that the digests and the line ranges stay in step
// with the seeded files.

const refs = { baseline: "baseline-001", run: "run-001", snapshot: "snapshot-001", mapping: "code-mapping-001",
  callGraph: "call-graph-001", notAssessed: "not-assessed-001" };
// One compiler group of the future call graph.
const context = "compiler-1";
const readme = "README.md";
const invoice = "src/billing/invoice.ts";
const orders = "src/orders/orders.ts";
const refunds = "src/orders/refunds.ts";
const pdf = "src/reporting/pdf.ts";
const email = "src/reporting/email.ts";
const plugins = "src/plugins/plugins.ts";
const exporter = "src/legacy/exporter.ts";
const ordersTest = "test/orders.test.ts";

interface ComponentPlan {
  id: string;
  name: string;
  paths: string[];
  purpose: string;
  groupingReason: string;
  // The summary of the interface of the component.
  summary: string;
}

// A member that outside code can name. `head` is the start of its declaration line, after the indent.
interface Declared { member: string; path: string; head: string }
interface PublicMember extends Declared { kind: "function" | "type"; description: string }

// One use site between two units with different owners. `text` occurs on the site line only.
interface UsePlan {
  id: string;
  caller: string;
  text: string;
  member: string;
  writtenPath: string;
  kind: "call" | "type";
  description: string;
}

// The components of the pass workflow. The reviewed component packet (component-packet.ts) uses them too.
export const components: ComponentPlan[] = [
  { id: "billing", name: "Billing", paths: ["src/billing/**"], purpose: "Makes invoices and stores them.",
    groupingReason: "The invoice functions and the invoice store share the invoice types and the format of the stored rows.",
    summary: "Makes invoices, opens the invoice store and saves invoices in it." },
  { id: "orders", name: "Orders", paths: ["src/orders/**", ordersTest], purpose: "Places orders and makes refunds.",
    groupingReason: "The order service and the refund function make the invoices of orders. The test checks the order service.",
    summary: "Places an order and makes the invoice of a refund." },
  { id: "reporting", name: "Reporting", paths: ["src/reporting/**"], purpose: "Renders PDF reports and sends reports by email.",
    groupingReason: "Both files change the text of a report into output: the bytes of a PDF file or an email.",
    summary: "Renders a report as a PDF file and sends a report by email." },
  { id: "plugins", name: "Plugins", paths: ["src/plugins/**"], purpose: "Runs named handlers.",
    groupingReason: "The two functions share one table of named handlers.",
    summary: "Adds a named handler and runs a handler by its name." },
];

// The members of the proposed interfaces. The reviewed interface packet (interface-packet.ts) marks them public.
export const publicMembers: PublicMember[] = [
  { member: "createInvoice", path: invoice, head: "export function createInvoice(", kind: "function",
    description: "Makes the invoice of an order from its items." },
  { member: "loadStore", path: invoice, head: "export async function loadStore(", kind: "function",
    description: "Opens the invoice store." },
  { member: "InvoiceStore", path: invoice, head: "export class InvoiceStore", kind: "type",
    description: "Keeps the rows of each saved invoice." },
  { member: "InvoiceStore.save", path: invoice, head: "async save(", kind: "function",
    description: "Keeps the items of an invoice as stored rows." },
  { member: "Invoice", path: invoice, head: "export interface Invoice", kind: "type", description: "An invoice for one order." },
  { member: "Item", path: invoice, head: "export interface Item", kind: "type", description: "One item that a customer buys." },
  { member: "OrderService", path: orders, head: "export class OrderService", kind: "type", description: "Places orders." },
  { member: "OrderService.place", path: orders, head: "async place(", kind: "function",
    description: "Makes the invoice of an order, saves it in the invoice store and returns a PDF receipt." },
  { member: "OrderService.receipt", path: orders, head: "receipt(", kind: "function",
    description: "Gives the receipt text of an order." },
  { member: "refund", path: refunds, head: "export function refund(", kind: "function",
    description: "Makes the invoice of a refund from the stored rows of an order." },
  { member: "renderPdf", path: pdf, head: "export function renderPdf(", kind: "function",
    description: "Renders the text of a report as the bytes of a PDF file." },
  { member: "sendReport", path: email, head: "export async function sendReport(", kind: "function",
    description: "Sends a report to one address." },
  { member: "register", path: plugins, head: "export function register(", kind: "function", description: "Adds a named handler." },
  { member: "run", path: plugins, head: "export function run(", kind: "function", description: "Runs the handler with the given name." },
];

// The members that the proposed interface does not list. The reviewed interface packet marks them internal.
export const internalMembers: Declared[] = [
  { member: "formatLine", path: invoice, head: "export function formatLine(" },
  { member: "Row", path: invoice, head: "export interface Row" },
  { member: "InvoiceStore.rawRows", path: invoice, head: "rawRows(" },
];

const billingBarrel = "../billing/index.js";
const uses: UsePlan[] = [
  { id: "orders-create-invoice", caller: orders, text: "createInvoice(id,", member: "createInvoice", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place calls createInvoice through the Billing barrel." },
  { id: "orders-format-line", caller: orders, text: "formatLine({", member: "formatLine", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place calls formatLine through the Billing barrel." },
  { id: "orders-new-invoice-store", caller: orders, text: "new InvoiceStore()", member: "InvoiceStore", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place makes an InvoiceStore." },
  { id: "orders-store-save", caller: orders, text: "store.save(invoice)", member: "InvoiceStore.save", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place saves the invoice in the new store." },
  { id: "orders-load-store", caller: orders, text: "loadStore()", member: "loadStore", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place opens the invoice store with loadStore." },
  { id: "orders-loaded-save", caller: orders, text: "loaded.save(invoice)", member: "InvoiceStore.save", writtenPath: billingBarrel,
    kind: "call", description: "OrderService.place saves the invoice in the opened store." },
  { id: "orders-render-pdf", caller: orders, text: "renderPdf(", member: "renderPdf", writtenPath: "../reporting/pdf.js",
    kind: "call", description: "OrderService.place renders the receipt with renderPdf." },
  { id: "refunds-row", caller: refunds, text: "rows: Row[]", member: "Row", writtenPath: "../billing/invoice.js",
    kind: "type", description: "refund uses the type Row for its rows parameter." },
  { id: "refunds-create-invoice", caller: refunds, text: "createInvoice('refund-'", member: "createInvoice",
    writtenPath: "../billing/invoice.js", kind: "call", description: "refund calls createInvoice through the invoice file of Billing." },
  { id: "test-new-invoice-store", caller: ordersTest, text: "new InvoiceStore()", member: "InvoiceStore",
    writtenPath: "../src/billing/index.js", kind: "call", description: "The Orders test makes an InvoiceStore." },
  { id: "test-raw-rows", caller: ordersTest, text: ".rawRows(", member: "InvoiceStore.rawRows", writtenPath: "../src/billing/index.js",
    kind: "call", description: "The Orders test reads the stored rows with rawRows." },
  { id: "exporter-format-line", caller: exporter, text: "formatLine({", member: "formatLine", writtenPath: "../billing/invoice.js",
    kind: "call", description: "exportRow calls formatLine." },
];

const digest = (text: string): string => createHash("sha256").update(text).digest("hex");
const proposed = <Value>(value: Value, evidenceRefs: readonly string[]) =>
  ({ value, status: "proposed" as const, evidenceRefs: [...evidenceRefs] });
// A local ID from a member name: InvoiceStore.save gives invoice-store-save.
const localId = (member: string): string => member.replace(/\./g, "-").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const unitId = (path: string): string => path.replace(/\.ts$/, "").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
const declarationRef = (member: string): string => "declaration-" + localId(member);
const fileRef = (path: string): string => "file-" + unitId(path);
// The source files under the analysis roots, which the component pass reads in full.
const sourceFiles = Object.keys(seededRepository).filter((path) => path.startsWith("src/") || path.startsWith("test/"));
// The roles of the Stage 1 role review: the files under test/ are tests, the other source files are production code.
const roleOf = (path: string): BoundaryRole => path.startsWith("test/") ? "test" : "production";
// The YAML writer of the producer records: no aliases, which the viewer refuses.
const yamlText = (value: unknown): string => stringify(value, { aliasDuplicateObjects: false });

export function ownerOf(path: string): ComponentPlan | undefined {
  return components.find(({ paths }) => paths.some((selector) =>
    selector.endsWith("/**") ? path.startsWith(selector.slice(0, -2)) : path === selector));
}

interface Declaration { lines: [number, number]; signature: string }

/** The seeded files, and the lines of a declaration or of a use site in them. */
class SeededSource {
  private readonly files: Readonly<Record<string, string>>;

  constructor(files: Readonly<Record<string, string>>) {
    this.files = files;
  }

  sha256(path: string): string {
    return digest(this.text(path));
  }

  /** The lines of the whole file. */
  wholeFile(path: string): [number, number] {
    return [1, this.text(path).replace(/\n$/, "").split("\n").length];
  }

  /** The number of the one line of the file that contains the text. */
  line(path: string, text: string): number {
    return this.only(path, text, (line) => line.includes(text)) + 1;
  }

  /**
   * The lines of the declaration whose line starts with the head, from a one-line
   * doc comment above it to the brace that closes its body, and its declaration
   * text without the body.
   */
  declaration(path: string, head: string): Declaration {
    const lines = this.lines(path);
    const start = this.only(path, head, (line) => line.trimStart().startsWith(head));
    const first = lines[start] ?? "";
    if (!first.includes("{")) throw new Error(`The declaration ${head} in ${path} must open its body on its first line.`);
    let depth = 0;
    let end = start;
    do {
      const line = lines[end] ?? "";
      depth += line.split("{").length - line.split("}").length;
      end += 1;
    } while (depth > 0 && end < lines.length);
    const above = (lines[start - 1] ?? "").trim();
    const top = above.startsWith("/**") && above.endsWith("*/") ? start : start + 1;
    return { lines: [top, end], signature: first.trim().replace(/\s*\{$/, "") };
  }

  private text(path: string): string {
    const text = this.files[path];
    if (text === undefined) throw new Error(`The seeded repository has no file ${path}.`);
    return text;
  }

  private lines(path: string): string[] {
    return this.text(path).split("\n");
  }

  // The index of the one line that matches.
  private only(path: string, text: string, matches: (line: string) => boolean): number {
    const found = this.lines(path).flatMap((line, index) => matches(line) ? [index] : []);
    if (found.length !== 1 || found[0] === undefined) throw new Error(`${path} has ${found.length} lines for ${text}, not one.`);
    return found[0];
  }
}

/** The records of the fixed baseline, made from the plans above and the seeded source. */
class FixedBaseline {
  private readonly source: SeededSource;
  private readonly declarations: Map<string, Declaration & Declared>;
  private readonly notes: BoundarySourceNote[];
  private readonly units: BoundaryUnit[];

  constructor(source: SeededSource) {
    this.source = source;
    this.declarations = new Map([...publicMembers, ...internalMembers].map((item) =>
      [item.member, { ...item, ...source.declaration(item.path, item.head) }]));
    this.notes = [
      ...sourceFiles.map((path) => this.note(fileRef(path), "The whole file, as the component pass read it.", path,
        source.wholeFile(path))),
      ...[...this.declarations.values()].map((item) => this.note(declarationRef(item.member), "The declaration of " +
        item.member + ".", item.path, item.lines)),
      ...uses.map((use) => this.note("use-" + use.id, use.description, use.caller, this.siteLines(use.caller, use.text))),
      ...components.map((item) => this.note("readme-" + item.id, `The README describes ${item.name}.`, readme,
        this.siteLines(readme, `- ${item.name} `))),
    ];
    const paths = [...new Set([...this.declarations.values()].map((item) => item.path).concat(uses.map((use) => use.caller)))];
    this.units = paths.map((path) => this.unit(path));
  }

  baseline(): BaselineV6 {
    return {
      formatVersion: 6, id: refs.baseline, parentId: null, components: components.map((item) => this.component(item)),
      interfaces: components.map((item) => this.interface(item)), resources: [], rules: [],
      boundaryReview: {
        status: "current",
        identity: { projectKey: "seeded-shop", snapshotRef: refs.snapshot, inventoryDigest: this.inventoryDigest(),
          sourceKind: "snapshot", baseCommit: null, analysisRoots: ["src", "test"], mappingRef: refs.mapping },
        componentScopes: components.map((item) => this.scope(item)), units: this.units,
        operations: [...this.declarations.values()].map((item) => this.operation(item)),
        accesses: uses.map((use) => this.access(use)), rules: [], checks: [], callerSearches: [], sourceNotes: this.notes,
        matches: [], limitations: ["This review has no rules and no checks. The findings record of the pass workflow reports the leaks."],
      },
    };
  }

  // A stand-in for the digest of the Stage 1 inventory: the path and the SHA-256 of each seeded file.
  private inventoryDigest(): string {
    return digest(JSON.stringify(Object.keys(seededRepository).sort().map((path) => ({ path, sha256: this.source.sha256(path) }))));
  }

  private siteLines(path: string, text: string): [number, number] {
    const line = this.source.line(path, text);
    return [line, line];
  }

  private note(evidenceRef: string, description: string, path: string, lines: [number, number]): BoundarySourceNote {
    return { evidenceRef, description, location: { snapshotRef: refs.snapshot, path, sha256: this.source.sha256(path), lines } };
  }

  private unit(path: string): BoundaryUnit {
    const owner = ownerOf(path);
    return { id: unitId(path), path, unitKind: "file", ownerId: owner?.id ?? null, roles: [roleOf(path)],
      evidenceRefs: [fileRef(path)], ...(owner ? {} : { reason: "No component owns this file." }) };
  }

  private component(item: ComponentPlan): BaselineComponentV5 {
    const evidence = sourceFiles.filter((path) => ownerOf(path) === item).map(fileRef);
    return { id: item.id, name: item.name, purpose: proposed(item.purpose, ["readme-" + item.id]),
      membership: proposed({ paths: item.paths }, evidence), groupingReason: proposed(item.groupingReason, evidence) };
  }

  private scope(item: ComponentPlan): BoundaryComponentScope {
    const files = sourceFiles.filter((path) => ownerOf(path) === item);
    const roles = (["production", "test"] as const).filter((role) => files.some((path) => roleOf(path) === role));
    return { componentId: item.id, name: item.name, purpose: item.purpose, roles, basis: "observed", evidenceRefs: ["readme-" + item.id] };
  }

  private interface(item: ComponentPlan): BaselineInterface {
    const members = publicMembers.filter(({ path }) => ownerOf(path) === item);
    const evidence = members.map(({ member }) => declarationRef(member));
    return {
      id: item.id + "-api", name: item.name + " interface", owner: proposed(item.id, evidence),
      publicAccess: proposed(members.map(({ path, member }) => `${path}#${member}`), evidence),
      allowedConsumers: proposed(null, evidence), promises: proposed(null, evidence),
      documentation: { summary: proposed(item.summary, evidence), entries: members.map((member) => this.entry(member)), sourceNotes: [] },
    };
  }

  private entry({ member, path, kind, description }: PublicMember): BaselineDocumentedEntry {
    const evidence = [declarationRef(member)];
    const signature = this.declarations.get(member)?.signature ?? null;
    return { id: localId(member), name: member, accessPoint: `${path}#${member}`, kind: proposed(kind, evidence),
      description: proposed(description, evidence), ...(kind === "function" ? { signature: proposed(signature, evidence) } : {}),
      examples: [] };
  }

  private operation({ member, path }: Declared): BoundaryOperation {
    const owner = ownerOf(path);
    if (!owner) throw new Error(`No component owns the member ${member}.`);
    const listed = publicMembers.some((item) => item.member === member);
    return {
      id: localId(member), unitId: unitId(path), member, name: member, roles: [roleOf(path)],
      visibility: listed ? "public" : "private",
      ...(listed ? { interfaceId: owner.id + "-api", entryId: localId(member) } : {}),
      evidenceRefs: [declarationRef(member)],
      ...(listed ? {} : { reason: `The proposed interface of ${owner.name} does not list this member.` }),
    };
  }

  private access(use: UsePlan): BoundaryAccess {
    const target = this.declarations.get(use.member);
    if (!target) throw new Error(`The seeded repository declares no member ${use.member}.`);
    const callerRef = "use-" + use.id;
    return {
      id: use.id, callerUnitId: unitId(use.caller), writtenPath: use.writtenPath, targetUnitId: unitId(target.path),
      member: use.member, operationId: localId(use.member), kind: use.kind, context, callerRole: roleOf(use.caller),
      targetRole: roleOf(target.path), callerRef, evidenceRefs: [callerRef, declarationRef(use.member)],
      ...(ownerOf(use.caller) ? {} : { reason: "No component owns the caller file." }),
    };
  }
}

function discovery(baselineSha256: string): DiscoveryResult {
  return {
    formatVersion: 2, kind: "architecture-discovery", runRef: refs.run, entryAnalysisRef: refs.notAssessed,
    codeMappingRef: refs.mapping, dependenciesRef: refs.callGraph, resourceAccessRef: refs.notAssessed,
    overview: { text: "The pass workflow found four components: Billing, Orders, Reporting and Plugins.",
      evidenceRefs: [refs.mapping, refs.callGraph] },
    inspectedPaths: [],
    questions: [
      { id: "question-001", subjectRefs: ["billing"], text: `Orders calls formatLine in ${orders}, but the proposed ` +
        "interface of Billing does not list formatLine. Is formatLine a part of the Billing interface, or does Orders use " +
        "an internal detail of Billing?", evidenceRefs: ["use-orders-format-line", declarationRef("formatLine")] },
      { id: "question-002", subjectRefs: ["reporting"], text: `Reporting has two parts that do not call each other: PDF ` +
        `rendering in ${pdf} and email delivery in ${email}. Orders uses only PDF rendering. Must Reporting be two components?`,
      evidenceRefs: [declarationRef("renderPdf"), declarationRef("sendReport"), "use-orders-render-pdf"] },
    ],
    gaps: [
      { id: "gap-001", kind: "not-assessed", subjectRefs: [refs.snapshot], reason: "The pass workflow does not run the " +
        "entry analysis. No entry point of the snapshot is assessed.", evidenceRefs: [refs.notAssessed] },
      { id: "gap-002", kind: "not-assessed", subjectRefs: [refs.snapshot], reason: "The pass workflow does not assess " +
        "resource access. No resource of the snapshot is assessed.", evidenceRefs: [refs.notAssessed] },
      { id: "gap-003", kind: "unknown-owner", subjectRefs: [exporter], reason: `No component owns ${exporter}. Its call ` +
        "of formatLine is an unowned use.", evidenceRefs: [refs.mapping, "use-exporter-format-line"] },
      { id: "gap-004", kind: "call-graph-limit", subjectRefs: [plugins], reason: "The call graph cannot bind the " +
        `computed call handlers[name]() in ${plugins}. A call through a registered handler is not in the call graph.`,
      evidenceRefs: [refs.callGraph] },
    ],
    baselineRef: refs.baseline, baselineDigest: baselineSha256,
  };
}

/** The fixed files as a run saves them: YAML text, and the SHA-256 of the baseline bytes that the discovery result names. */
export interface FixedFiles {
  baselineText: string;
  baselineSha256: string;
  discoveryText: string;
}

/** The fixed baseline and the fixed discovery result of the seeded repository. */
export function fixedFiles(): FixedFiles {
  const baselineText = yamlText(new FixedBaseline(new SeededSource(seededRepository)).baseline());
  const baselineSha256 = digest(baselineText);
  return { baselineText, baselineSha256, discoveryText: yamlText(discovery(baselineSha256)) };
}
