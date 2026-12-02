import { createHash } from "node:crypto";
import { LeakReviewBuilder } from "../../src/comparison-review.ts";
import type { SplitCandidate } from "../../src/comparison-splits.ts";
import type { CallGraphEdge, Comparison, ComparisonPacketExplanation, ComparisonPacketNotExplained, ComparisonReview,
  ComponentModel, InterfaceModel, InterfaceModelEntry, InterfaceModelMember, InterfacePacketClassification, SurfaceMember }
  from "../../src/generated/contracts.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { compared, files, legacyReason, members, scope } from "./comparison-sources.ts";

// A small pass run for the unit tests of the builders of the save pass (CR-006, ticket S1),
// on the model of comparison-sources.ts: three components, the file legacy/export.ts without an
// owner, and billing/gen.ts with the role other. The builders read no file, so the sources are
// values. The default edges give each kind of access: two leak groups from production code and
// one from test code, use groups from production code, test code and other code, a use of an
// internal member from the file without an owner, and a merged site: two value uses of Row on
// line 12 of orders/place.ts. A test changes the parts that it needs.

export const run: SaveSources["run"] = { runRef: "run-check", snapshotRef: "snapshot-check", attemptId: "save-001",
  baselineId: "baseline-check", projectKey: "project-check" };
const refs: SaveSources["refs"] = { componentModel: "components-001-file@component-model.json",
  interfaceModel: "interfaces-001-file@interface-model.json", callGraph: "call-graph-001-file@call-graph.json",
  comparison: "comparison-001-file@comparison.json", leakReview: "comparison-001-file@leak-review.json" };
// The SHA-256 of a text, such as a stand-in for the bytes of a file of the inventory.
export const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
// The unbound call sites of each reason in the call graph record, in the order of the contract (ticket S4). Together they are
// the 5 unbound call sites of the coverage of comparison-sources.ts.
const unboundCounts: SaveSources["unboundCounts"] = [{ reason: "computed-member", sites: 1 },
  { reason: "computed-callee", sites: 0 }, { reason: "untyped-value", sites: 2 }, { reason: "unresolved-type", sites: 1 },
  { reason: "unknown-member", sites: 0 }, { reason: "unresolved-import", sites: 1 }];

// An edge of the call graph from a line of the caller file to the target, such as billing/api.ts#Store.save.
export function useEdge(number: number, [from, line]: [string, number], target: string, kind: CallGraphEdge["kind"] = "call",
  writtenPath: string | null = null): CallGraphEdge {
  const [path = "", name = ""] = target.split("#");
  const [symbol = "", ...steps] = name.split(".");
  return { id: `call-graph-001-edge-${number}`, group: "compiler-1", kind,
    from: { path: from, symbol: "run", declaration: "run", start: { line, column: 3 }, end: { line, column: 9 } },
    to: { path, symbol, member: steps.length === 0 ? null : steps.join(".") }, writtenPath };
}

export const defaultEdges: CallGraphEdge[] = [
  useEdge(1, ["orders/place.ts", 10], "billing/api.ts#make", "call", "../billing/api.js"),
  useEdge(2, ["orders/place.ts", 11], "billing/api.ts#Row", "type", "../billing/api.js"),
  useEdge(3, ["orders/place.ts", 12], "billing/api.ts#Row.key", "value"),
  useEdge(4, ["orders/place.ts", 12], "billing/api.ts#Row.key", "value"),
  useEdge(5, ["orders/place.test.ts", 5], "billing/api.ts#Store.raw"),
  useEdge(6, ["legacy/export.ts", 3], "billing/api.ts#Row", "type", "../billing/api.js"),
  useEdge(7, ["legacy/export.ts", 4], "billing/api.ts#Row.key", "value"),
  useEdge(8, ["reports/pdf.ts", 7], "billing/api.ts#Store.save"),
  useEdge(9, ["billing/api.ts", 20], "orders/place.ts#helper", "call", "../orders/place.js"),
  useEdge(10, ["orders/place.test.ts", 6], "reports/pdf.ts#render", "new", "../reports/pdf.js"),
  useEdge(11, ["billing/gen.ts", 2], "reports/pdf.ts#render", "jsx", "../reports/pdf.js"),
  useEdge(12, ["orders/place.ts", 14], "billing/api.ts#make", "call", "../billing/api.js"),
];

// The entries of the classification of the interface model, in the order of the entry numbers of members.
export const classification: InterfacePacketClassification[] = [
  { members: ["billing/api.ts#make", "billing/api.ts#Store", "billing/store.ts#Opaque"], class: "public",
    reason: "Another component makes bills with them.", readRefs: ["interfaces-001-read-001"] },
  { members: ["billing/api.ts#Row", "billing/api.ts#Store.raw"], class: "internal", reason: "They show the stored rows." },
  { members: ["billing/api.ts#Maybe"], class: "unknown", reason: "The documents do not say." },
  { members: ["orders/place.ts#place"], class: "public", reason: "Another component places orders.",
    readRefs: ["interfaces-001-read-002", "interfaces-001-read-001"] },
  { members: ["orders/place.ts#helper"], class: "internal", reason: "It is a step of place." },
  { members: ["reports/pdf.ts#render"], class: "public", reason: "Another component renders reports.",
    readRefs: ["interfaces-001-read-003"] },
];

// An entry of an interface of the interface model for a public member. A function has a signature.
export const entry = (member: string, id: string, kind: InterfaceModelEntry["kind"] = "function"): InterfaceModelEntry => {
  const name = member.split("#")[1] ?? member;
  return { id, name, member, kind, description: `What ${name} does.`, signature: kind === "function" ? `${name}(): void` : null };
};

const interfaces: InterfaceModel["interfaces"] = [
  { id: "billing-api", name: "Billing interface", component: "billing", summary: "Makes bills.",
    publicAccess: ["billing/api.ts#make", "billing/api.ts#Store", "billing/store.ts#Opaque"],
    entries: [entry("billing/api.ts#make", "make"), entry("billing/api.ts#Store", "store", "type"),
      entry("billing/store.ts#Opaque", "opaque", "data")] },
  { id: "orders-api", name: "Orders interface", component: "orders", summary: "Places orders.",
    publicAccess: ["orders/place.ts#place"], entries: [entry("orders/place.ts#place", "place")] },
  { id: "reports-api", name: "Reports interface", component: "reports", summary: "Renders reports.",
    publicAccess: ["reports/pdf.ts#render"], entries: [entry("reports/pdf.ts#render", "render")] },
];

// A member of the surface inventory for a member ID, with one declaration on the lines from `first`.
function surfaceMember(id: string, first: number): SurfaceMember {
  const [path = "", name = ""] = id.split("#");
  const [symbol = "", ...steps] = name.split(".");
  return { id, path, symbol, member: steps.length === 0 ? null : steps.join("."), visibility: "public", static: false,
    declarations: [{ kind: "function", lines: [first, first + 2], signature: `${name}(): void` }], exportRoutes: [] };
}

const components: ComponentModel["components"] = [
  { id: "billing", name: "Billing", purpose: "Makes bills.", groupingReason: "The files share the bill rows.", paths: ["billing/**"],
    readRefs: ["components-001-read-001", "components-001-read-004"] },
  { id: "orders", name: "Orders", purpose: "Places orders.", groupingReason: "The files place orders.", paths: ["orders/**"],
    readRefs: ["components-001-read-002"] },
  { id: "reports", name: "Reports", purpose: "Renders reports.", groupingReason: "The files make reports.", paths: ["reports/**"],
    readRefs: ["components-001-read-003"] },
];

const componentModel = (splitCandidates: ComponentModel["splitCandidates"] = []): ComponentModel => ({ formatVersion: 1,
  attemptId: "components-001", snapshotRef: run.snapshotRef, packetRef: "components-001-file@packet.yaml", components,
  files: [...files], fileNotes: [], unknownOwners: [{ paths: ["legacy/**"], reason: legacyReason }], splitCandidates,
  declarations: [], limits: [] });

// The explanations of the leak review of the default edges: Row with the selection leak and the public member make, helper with
// interface-too-narrow, and Store.raw from test code without an explanation.
const explanations: ComparisonPacketExplanation[] = [
  { group: "comparison-001-leak-1", selection: "leak", explanation: "Orders reads the stored rows.",
    publicMember: "billing/api.ts#make", readRefs: ["comparison-001-read-001"] },
  { group: "comparison-001-leak-3", selection: "interface-too-narrow", explanation: "Billing needs the helper of Orders.",
    readRefs: ["comparison-001-read-002"] },
];

// The leak review of a comparison record: the explanations of the packet, and the reason for each other leak group.
function leakReview(comparison: Comparison, given: readonly ComparisonPacketExplanation[] = explanations): ComparisonReview {
  const explained = new Set(given.map(({ group }) => group));
  const notExplained: ComparisonPacketNotExplained[] = comparison.leakGroups.filter(({ id }) => !explained.has(id))
    .map(({ id }) => ({ groups: [id], reason: "The group is from test code." }));
  const groups = comparison.leakGroups.map(({ id, component, member, entry: number, callerComponent, callerRole, sites }) => ({ id,
    component, member, path: member.split("#")[0] ?? member, declarations: [], entry: number, reason: "A reason.", callerComponent,
    callerRole, sites: sites.map(({ from, kind }) => ({ path: from.path, line: from.start.line, declaration: from.declaration, kind })) }));
  return new LeakReviewBuilder({ packet: { formatVersion: 1, attemptId: comparison.attemptId, snapshotRef: run.snapshotRef,
    explanations: [...given], notExplained }, groups, refs: { packetRef: "comparison-001-file@packet.yaml",
    comparisonRef: refs.comparison, listRef: "comparison-001-file@leak-groups.json" } }).review();
}

// The sources of the save pass for the edges, the split candidates and the members of the interface model. The first line of
// the declaration of a member follows its place in the interface model.
export function saveSources(edges: CallGraphEdge[] = defaultEdges, splits: readonly SplitCandidate[] = [],
  model: readonly InterfaceModelMember[] = members): SaveSources {
  const comparison = compared(edges, { splits, model: [...model] });
  const paths = [...new Set([...files.map(({ path }) => path), ...edges.map(({ from }) => from.path), "scripts/run.ts"])];
  return { run, refs, inventory: { sha256: sha("inventory"), files: new Map(paths.map((path) => [path, sha(path)])) },
    stageOne: { questions: [{ id: "s1-question-001", subjectRefs: ["package.json"], text: "Which command starts the application?",
      evidenceRefs: ["inventory-001#/files/0"] }], gaps: [{ id: "s1-gap-001", kind: "missing-input", subjectRefs: [run.snapshotRef],
      reason: "A base configuration is not in the snapshot.", evidenceRefs: ["settings-001#/configs"] }] },
    components: componentModel(splits.map(({ component, parts }) => ({ component, reason: `${component} does two things.`,
      parts: parts.map(({ name, paths: selectors }) => ({ name, paths: [...selectors], readRefs: ["components-001-read-003"] })) }))),
    scope: [...scope], surface: new Map(model.map(({ id }, index) => [id, surfaceMember(id, 10 * index + 1)])),
    interfaces: { classification, members: [...model], interfaces }, edges: new Map(edges.map(({ id, group, to }) => [id, { group, to }])),
    unboundCounts: unboundCounts.map((count) => ({ ...count })), comparison, review: leakReview(comparison),
    reads: new Map([["components-001-file@read-001.json", { path: "billing/api.ts", lines: [1, 40] }],
      ["components-001-file@read-002.json", { path: "orders/place.ts", lines: [1, 30] }],
      ["components-001-file@read-003.json", { path: "reports/pdf.ts", lines: [2, 9] }]]) };
}
