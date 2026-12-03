import { createHash } from "node:crypto";
import { stringify } from "yaml";
import type {
  Baseline, Findings, FindingsCount, FindingsLeakGroup, FindingsPartUser, FindingsRole, FindingsRoleCounts, FindingsSelections,
  FindingsSite, FindingsSplitPart, FindingsUnboundReason,
} from "@choom/baseline-model/contracts";
import { fixtureItem, proposed } from "./baseline-fixtures.ts";

const invoice = "src/billing/invoice.ts";
const refunds = "src/orders/refunds.ts";
// The reason of the class internal of the members of Billing in the interface model.
const classReason = "These members show the format of a stored row, which the invoice store hides.";

// The four components of the seeded repository of the producer tests (CR-006).
const seededComponents = [
  { id: "billing", name: "Billing", purpose: "Makes invoices and stores them.", paths: ["src/billing/**"] },
  { id: "orders", name: "Orders", purpose: "Places orders and makes refunds.", paths: ["src/orders/**", "test/orders.test.ts"] },
  { id: "reporting", name: "Reporting", purpose: "Renders PDF reports and sends reports by email.", paths: ["src/reporting/**"] },
  { id: "plugins", name: "Plugins", purpose: "Runs named handlers.", paths: ["src/plugins/**"] },
];

// The groups, the sites and the type sites of one caller role.
const groups = (count = 0, sites = 0, typeSites = 0): FindingsCount => ({ groups: count, sites, typeSites });
// The counts of each caller role: production code and test code. No count is from other code.
const roles = (production = groups(), test = groups()): FindingsRoleCounts => ({ production, test, other: groups() });
// The number of leak groups of each selection for one caller role.
const selections = (values: Partial<FindingsSelections> = {}): FindingsSelections =>
  ({ leak: 0, interfaceTooNarrow: 0, wrongOwner: 0, unclear: 0, notExplained: 0, ...values });

/** The six reasons of an unbound call site, in the order of the findings contract (ticket S4). */
export const unboundReasons: readonly FindingsUnboundReason[] = ["computed-member", "computed-callee", "untyped-value",
  "unresolved-type", "unknown-member", "unresolved-import"];

// A part of the split candidate of Reporting: one file, and no edge to the other part or to the rest.
const part = (name: string, path: string, other: string, users: FindingsPartUser[]): FindingsSplitPart => ({
  name, paths: [path], files: 1, internalEdges: 0, toParts: [{ part: other, edges: 0 }], toRest: 0, fromRest: 0, users,
  otherUses: 0, unownedUses: 0 });

// A leak group of a member of Billing that Orders uses. The sites give the site count and the type sites.
const leakGroup = (number: number, member: string, callerRole: FindingsRole, sites: FindingsSite[],
  review: Pick<FindingsLeakGroup, "selection" | "explanation" | "publicMember">): FindingsLeakGroup => ({
  id: `comparison-001-leak-${number}`, componentId: "billing", member: `${invoice}#${member}`, classReason,
  callerComponentId: "orders", callerRole, siteCount: sites.length, typeSites: sites.filter(({ kind }) => kind === "type").length,
  sites, owner: null, ...review });

/**
 * A small saved baseline file of the seeded repository, with its four components and
 * no other item, and a findings record of format version 1 for its exact bytes,
 * written by hand in the shape of CR-006 ticket S1. Orders uses three internal
 * members of Billing: Row and formatLine from production code, and
 * InvoiceStore.rawRows from test code. The review names the public member Item for
 * Row and selects interface-too-narrow for formatLine, so the record has a
 * use-public and a make-public proposal. Reporting is a split candidate with two
 * parts, and Orders is the one user of the part PDF rendering. Billing is the one
 * leaky component. The one unbound call site has the reason computed-member.
 */
export function findingsFixture() {
  const baseline: Baseline = {
    formatVersion: 1, id: "baseline-001", parentId: null,
    components: seededComponents.map(({ id, name, purpose, paths }) => ({ id, name, purpose: proposed(purpose),
      membership: proposed({ paths }), groupingReason: proposed(`The files of ${name} change together.`) })),
    interfaces: [], resources: [], rules: [],
  };
  const baselineText = stringify(baseline);
  const sha256 = createHash("sha256").update(baselineText).digest("hex");
  const findings: Findings = {
    formatVersion: 1, kind: "architecture-findings", runRef: "run-001", baselineRef: baseline.id, baselineDigest: sha256,
    records: { componentModel: "components-001-file@component-model.json", interfaceModel: "interfaces-001-file@interface-model.json",
      callGraph: "call-graph-001-file@call-graph.json", comparison: "comparison-001-file@comparison.json",
      leakReview: "comparison-001-file@leak-review.json" },
    coverage: { callSites: { total: 30, unbound: 1 },
      unboundReasons: unboundReasons.map((reason) => ({ reason, sites: reason === "computed-member" ? 1 : 0 })),
      edges: { total: 16, sameOwner: 2, publicUses: 8, leaks: 5, unclassified: 0, unowned: 1, omitted: 0 },
      files: { total: 9, withoutOwner: 1 }, members: { public: 14, internal: 3, unknown: 0 } },
    components: [
      { componentId: "billing", leaky: true, leaksIn: roles(groups(2, 4, 1), groups(1, 1)), leaksOut: roles(),
        usesIn: roles(groups(4, 6), groups(1, 1)), publicMembers: 6, unusedPublicMembers: [`${invoice}#Item`, `${invoice}#Invoice`],
        callSites: { total: 7, unbound: 0 } },
      { componentId: "orders", leaky: false, leaksIn: roles(), leaksOut: roles(groups(2, 4, 1), groups(1, 1)), usesIn: roles(),
        publicMembers: 4, unusedPublicMembers: ["src/orders/orders.ts#OrderService", "src/orders/orders.ts#OrderService.place",
          "src/orders/orders.ts#OrderService.receipt", `${refunds}#refund`], callSites: { total: 14, unbound: 0 } },
      { componentId: "reporting", leaky: false, leaksIn: roles(), leaksOut: roles(), usesIn: roles(groups(1, 1)), publicMembers: 2,
        unusedPublicMembers: ["src/reporting/email.ts#sendReport"], callSites: { total: 3, unbound: 0 } },
      { componentId: "plugins", leaky: false, leaksIn: roles(), leaksOut: roles(), usesIn: roles(), publicMembers: 2,
        unusedPublicMembers: ["src/plugins/plugins.ts#register", "src/plugins/plugins.ts#run"], callSites: { total: 3, unbound: 1 } },
    ],
    splitCandidates: [{ componentId: "reporting", restFiles: 0,
      reason: "PDF rendering and email delivery change for different reasons: the PDF format and the mail service.",
      parts: [part("PDF rendering", "src/reporting/pdf.ts", "email delivery", [{ componentId: "orders", edges: 1 }]),
        part("email delivery", "src/reporting/email.ts", "PDF rendering", [])] }],
    leakGroups: [
      leakGroup(1, "Row", "production", [{ path: refunds, line: 5, kind: "type" }, { path: refunds, line: 6, kind: "value" },
        { path: refunds, line: 6, kind: "value" }], { selection: "leak", publicMember: `${invoice}#Item`,
        explanation: "The refund reads the key and the value of a stored row. The public type Item gives the same items." }),
      leakGroup(2, "formatLine", "production", [{ path: "src/orders/orders.ts", line: 8, kind: "call" }], {
        selection: "interface-too-narrow", publicMember: null,
        explanation: "Orders needs the text of one line for a receipt, and Billing owns the format of that text." }),
      leakGroup(3, "InvoiceStore.rawRows", "test", [{ path: "test/orders.test.ts", line: 9, kind: "call" }], {
        selection: "not-explained", publicMember: null,
        explanation: "The group is from test code. A test of Orders reads the stored rows to check the store." }),
    ],
    proposals: [
      { id: "comparison-001-proposal-1", kind: "use-public", groupRefs: ["comparison-001-leak-1"], member: `${invoice}#Row`,
        publicMember: `${invoice}#Item`, paths: [], from: null, to: null },
      { id: "comparison-001-proposal-2", kind: "make-public", groupRefs: ["comparison-001-leak-2"], member: `${invoice}#formatLine`,
        publicMember: null, paths: [], from: null, to: null },
    ],
    counts: { production: selections({ leak: 1, interfaceTooNarrow: 1 }), test: selections({ notExplained: 1 }), other: selections() },
    limits: ["The call graph did not bind 1 of 30 call sites. A leak through an unbound call site is not in the findings.",
      "No component owns src/legacy/exporter.ts, so its use of formatLine is in no leak group."],
  };
  return { baseline, baselineText, sha256, findings };
}

/**
 * Changes the record as a review that selects wrong-owner for the group of Row: the
 * file refunds.ts does the work of Billing. The first proposal then moves that file
 * from Orders to Billing, and the counts follow the selection.
 */
export function selectWrongOwner(findings: Findings): void {
  Object.assign(fixtureItem(findings.leakGroups), { selection: "wrong-owner", owner: "caller", publicMember: null,
    explanation: "The file refunds.ts makes an invoice from the stored rows of an order, which is the work of Billing." });
  Object.assign(fixtureItem(findings.proposals), { kind: "change-owner", member: null, publicMember: null, paths: [refunds],
    from: "orders", to: "billing" });
  findings.counts.production = selections({ wrongOwner: 1, interfaceTooNarrow: 1 });
}

/** Copies of one record of the fixture. Each copy has its own lists. */
export function copies<Item>(item: Item, count: number): Item[] {
  return Array.from({ length: count }, () => structuredClone(item));
}

/** The UTF-8 bytes of all string values of a value, and no keys, as the text budget of a fixed record counts them. */
export function stringBytes(value: unknown): number {
  const encoder = new TextEncoder();
  let bytes = 0;
  JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "string") bytes += encoder.encode(item).byteLength;
    return item;
  });
  return bytes;
}
