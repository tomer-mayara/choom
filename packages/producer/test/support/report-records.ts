import type { BaselineComponentV5, BaselineInterface, BaselineV6, DiscoveryResult, Findings, FindingsComponent, FindingsCount,
  FindingsLeakGroup, FindingsRoleCounts, FindingsSelections, FindingsSplitPart, FindingsUnboundCount, FindingsUnboundReason }
  from "@choom/baseline-model/contracts";
import type { ReportRecords } from "../../src/save-report.ts";

// The three fixed records of the seeded repository of the tests, written by hand for the unit
// tests of the report (CR-006, tickets S3 and S4): the fixed baseline, the fixed discovery result
// and the fixed findings record, with the values that fixed-report.md shows. The report reads no
// other field, so the other fields have short values. Each call gives new values, so that a
// test can change them.

// The SHA-256 of the baseline file and the inventory digest. fixed-report.md has <baseline SHA-256> and <inventory digest> in
// their place, because they change with each run.
export const digests = { baseline: "b".repeat(64), inventory: "c".repeat(64) };
export const invoice = "src/billing/invoice.ts";
const orderService = "src/orders/orders.ts#OrderService";

// A proposed statement with one evidence reference.
const proposed = <Value>(value: Value) => ({ value, status: "proposed" as const, evidenceRefs: ["components-001-file@read-001.json"] });

// A component of the baseline with its purpose, its reason for the grouping and the path selectors of its membership.
function component(id: string, name: string, [purpose, reason]: [string, string], paths: string[]): BaselineComponentV5 {
  return { id, name, purpose: proposed(purpose), membership: proposed({ paths }), groupingReason: proposed(reason) };
}

// An interface of the baseline with its owner, the summary of its documentation and the member IDs of publicAccess.
export function baselineInterface(id: string, name: string, owner: string, summary: string, members: string[]): BaselineInterface {
  return { id, name, owner: proposed(owner), publicAccess: proposed(members), allowedConsumers: proposed(null),
    promises: proposed(null), documentation: { summary: proposed(summary), entries: [], sourceNotes: [] } };
}

export const count = (groups = 0, sites = 0, typeSites = 0): FindingsCount => ({ groups, sites, typeSites });
export const roleCounts = ({ production = count(), test = count(), other = count() }: Partial<FindingsRoleCounts> = {}):
  FindingsRoleCounts => ({ production, test, other });
const selections = (counts: Partial<FindingsSelections> = {}): FindingsSelections =>
  ({ leak: 0, interfaceTooNarrow: 0, wrongOwner: 0, unclear: 0, notExplained: 0, ...counts });
// The unbound call sites of each of the six reasons, in the order of the findings contract (ticket S4). A reason that `sites`
// does not name has no site.
export const unboundReasons = (sites: Partial<Record<FindingsUnboundReason, number>> = {}): FindingsUnboundCount[] =>
  (["computed-member", "computed-callee", "untyped-value", "unresolved-type", "unknown-member", "unresolved-import"] as const)
    .map((reason) => ({ reason, sites: sites[reason] ?? 0 }));

// The summary of a component in the findings record: its public members, the IDs of those without a use, its call sites as
// [total, unbound], and the other fields that `fields` gives.
function summary(componentId: string, [publicMembers, unusedPublicMembers]: [number, string[]], [total, unbound]: [number, number],
  fields: Partial<FindingsComponent> = {}): FindingsComponent {
  return { componentId, leaky: false, leaksIn: roleCounts(), leaksOut: roleCounts(), usesIn: roleCounts(), publicMembers,
    unusedPublicMembers, callSites: { total, unbound }, ...fields };
}

// A leak group of a member of Billing that production code of Orders uses at one site, with the other fields that `fields`
// gives.
export function leakGroup(number: number, member: string, fields: Partial<FindingsLeakGroup> = {}): FindingsLeakGroup {
  return { id: `comparison-001-leak-${number}`, componentId: "billing", member,
    classReason: "These members show the format of a stored row, which the invoice store hides.", callerComponentId: "orders",
    callerRole: "production", siteCount: 1, typeSites: 0, sites: [{ path: "src/orders/orders.ts", line: 8, kind: "call" }],
    selection: "leak", explanation: "A text of the worker.", owner: null, publicMember: null, ...fields };
}

// A part of a split candidate with one file, no edge to the other part, and the users `users`.
export function part(name: string, path: string, other: string, users: string[]): FindingsSplitPart {
  return { name, paths: [path], files: 1, internalEdges: 0, toParts: [{ part: other, edges: 0 }], toRest: 0, fromRest: 0,
    users: users.map((componentId) => ({ componentId, edges: 1 })), otherUses: 0, unownedUses: 0 };
}

function seededBaseline(): BaselineV6 {
  const components = [
    component("billing", "Billing", ["Makes invoices and stores them.", "The invoice functions and the invoice store share the " +
      "invoice types and the format of the stored rows."], ["src/billing/**"]),
    component("orders", "Orders", ["Places orders and makes refunds.", "The order service and the refund function make the " +
      "invoices of orders. The test checks the order service."], ["src/orders/**", "test/orders.test.ts"]),
    component("reporting", "Reporting", ["Renders PDF reports and sends reports by email.", "Both files change the text of a " +
      "report into output: the bytes of a PDF file or an email."], ["src/reporting/**"]),
    component("plugins", "Plugins", ["Runs named handlers.", "The two functions share one table of named handlers."],
      ["src/plugins/**"]),
  ];
  const interfaces = [
    baselineInterface("billing-api", "Billing interface", "billing", "Makes invoices, opens the invoice store and saves invoices " +
      "in it.", ["createInvoice", "loadStore", "InvoiceStore", "InvoiceStore.save", "Invoice", "Item"].map((name) => `${invoice}#${name}`)),
    baselineInterface("orders-api", "Orders interface", "orders", "Places an order and makes the invoice of a refund.",
      [orderService, `${orderService}.place`, `${orderService}.receipt`, "src/orders/refunds.ts#refund"]),
    baselineInterface("reporting-api", "Reporting interface", "reporting", "Renders a report as a PDF file and sends a report by " +
      "email.", ["src/reporting/pdf.ts#renderPdf", "src/reporting/email.ts#sendReport"]),
    baselineInterface("plugins-api", "Plugins interface", "plugins", "Adds a named handler and runs a handler by its name.",
      ["src/plugins/plugins.ts#register", "src/plugins/plugins.ts#run"]),
  ];
  return { formatVersion: 6, id: "baseline-check", parentId: null, components, interfaces, resources: [], rules: [],
    boundaryReview: { status: "current", identity: { projectKey: "project-check", snapshotRef: "snapshot-check",
      inventoryDigest: digests.inventory, sourceKind: "snapshot", baseCommit: null, analysisRoots: ["."],
      mappingRef: "components-001-file@component-model.json" }, componentScopes: [], units: [], operations: [], accesses: [],
    rules: [], checks: [], callerSearches: [], sourceNotes: [], matches: [], limitations: [] } };
}

// The discovery result with five questions and six gaps.
function seededDiscovery(): DiscoveryResult {
  return { formatVersion: 2, kind: "architecture-discovery", runRef: "run-check",
    entryAnalysisRef: "save-001-file@not-assessed.json#/entryAnalysis", codeMappingRef: "components-001-file@component-model.json",
    dependenciesRef: "call-graph-001-file@call-graph.json", resourceAccessRef: "save-001-file@not-assessed.json#/resourceAccess",
    overview: { text: "The pass workflow found 4 components.", evidenceRefs: ["components-001-file@component-model.json"] },
    inspectedPaths: [], questions: Array.from({ length: 5 }, (_value, index) => ({ id: `save-001-question-${index + 1}`,
      subjectRefs: ["billing"], text: "A question.", evidenceRefs: [`save-001-findings#/leakGroups/${index}`] })),
    gaps: Array.from({ length: 6 }, (_value, index) => ({ id: `save-001-gap-${index + 1}`, kind: "not-assessed",
      subjectRefs: ["snapshot-check"], reason: "A reason.", evidenceRefs: ["save-001-file@not-assessed.json#/entryAnalysis"] })),
    baselineRef: "baseline-check", baselineDigest: digests.baseline };
}

const leakGroups = (): FindingsLeakGroup[] => [
  leakGroup(1, `${invoice}#Row`, { siteCount: 3, typeSites: 1, sites: [{ path: "src/orders/refunds.ts", line: 5, kind: "type" },
    { path: "src/orders/refunds.ts", line: 6, kind: "value" }, { path: "src/orders/refunds.ts", line: 7, kind: "value" }],
  explanation: "The function refund reads the fields key and value of a stored row. The row is the storage format of the invoice " +
    "store. Orders needs the items of a saved invoice, and the public type Item gives them.", publicMember: `${invoice}#Item` }),
  leakGroup(2, `${invoice}#formatLine`, { selection: "interface-too-narrow", explanation: "Orders needs the text of one line for a " +
    "receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter that does not " +
    "name the stored row." }),
  leakGroup(3, `${invoice}#InvoiceStore.rawRows`, { callerRole: "test", sites: [{ path: "test/orders.test.ts", line: 9,
    kind: "call" }], selection: "not-explained", explanation: "The group is from test code. A test of Orders reads the stored rows " +
    "to check the store." }),
];

const limits = [
  "A leak is a use of a member with the class internal from a file of another component. It is a leak against the interface that " +
    "one worker proposed, and not a rule violation.",
  "A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different results. " +
    "Thus the number of groups of each selection is not a measurement.",
  "A proposal changes no record. The baseline has the model before the review: a member with a proposal is still not in the " +
    "public list, and a file with a proposal still has its owner.",
  "The call graph is static. It did not bind 1 of 30 call sites, and it has no edge for a call through an untyped value, a " +
    "computed member, a callback registry or a message channel. Thus the leak groups are a lower limit.",
  "A use from or to a file without an owner is not a leak, and a use of a member with the class unknown is not a leak. The " +
    "coverage counts them.",
  "A leak group has its first 100 use sites. The comparison record comparison-001-file@comparison.json has each site.",
  "The numbers of a split candidate are evidence. They do not decide that a split is useful. A part whose files other code " +
    "starts only as commands can have no edge.",
];

function seededFindings(): Findings {
  const leaks = roleCounts({ production: count(2, 4, 1), test: count(1, 1) });
  return { formatVersion: 1, kind: "architecture-findings", runRef: "run-check", baselineRef: "baseline-check",
    baselineDigest: digests.baseline, records: { componentModel: "components-001-file@component-model.json",
      interfaceModel: "interfaces-001-file@interface-model.json", callGraph: "call-graph-001-file@call-graph.json",
      comparison: "comparison-001-file@comparison.json", leakReview: "comparison-001-file@leak-review.json" },
    coverage: { callSites: { total: 30, unbound: 1 }, unboundReasons: unboundReasons({ "computed-member": 1 }),
      edges: { total: 16, sameOwner: 2, publicUses: 8, leaks: 5, unclassified: 0, unowned: 1, omitted: 0 },
      files: { total: 9, withoutOwner: 1 }, members: { public: 19, internal: 5, unknown: 0 } },
    components: [summary("billing", [6, [`${invoice}#Item`, `${invoice}#Invoice`]], [7, 0], { leaky: true, leaksIn: leaks }),
      summary("orders", [4, [orderService, `${orderService}.place`, `${orderService}.receipt`, "src/orders/refunds.ts#refund"]],
        [17, 0], { leaksOut: leaks }),
      summary("reporting", [2, ["src/reporting/email.ts#sendReport"]], [4, 0]),
      summary("plugins", [2, ["src/plugins/plugins.ts#register", "src/plugins/plugins.ts#run"]], [1, 1])],
    splitCandidates: [{ componentId: "reporting", reason: "PDF rendering and email delivery change for different reasons: the PDF " +
      "format and the mail service.", parts: [part("PDF rendering", "src/reporting/pdf.ts", "email delivery", ["orders"]),
      part("email delivery", "src/reporting/email.ts", "PDF rendering", [])], restFiles: 0 }],
    leakGroups: leakGroups(),
    proposals: [{ id: "comparison-001-proposal-1", kind: "use-public", groupRefs: ["comparison-001-leak-1"], member: `${invoice}#Row`,
      publicMember: `${invoice}#Item`, paths: [], from: null, to: null },
    { id: "comparison-001-proposal-2", kind: "make-public", groupRefs: ["comparison-001-leak-2"], member: `${invoice}#formatLine`,
      publicMember: null, paths: [], from: null, to: null }],
    counts: { production: selections({ leak: 1, interfaceTooNarrow: 1 }), test: selections({ notExplained: 1 }), other: selections() },
    limits: [...limits] };
}

// New records of the seeded repository.
export const seededRecords = (): ReportRecords => ({ baseline: seededBaseline(), discovery: seededDiscovery(),
  findings: seededFindings() });

// New records of the seeded repository after `change`, which changes them in place.
export function changed(change: (records: ReportRecords) => void): ReportRecords {
  const records = seededRecords();
  change(records);
  return records;
}
