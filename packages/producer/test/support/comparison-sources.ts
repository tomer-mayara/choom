import { ComparisonBuilder, type ComparisonSources } from "../../src/comparison.ts";
import type { SplitCandidate } from "../../src/comparison-splits.ts";
import type { CallGraphEdge, CallGraphFileCoverage, Comparison, ComparisonCount, ComparisonEdgeCounts, ComparisonGroup,
  ComparisonRoleCounts, InterfaceModelMember } from "../../src/generated/contracts.ts";

// A small model for the unit tests of the builder of the comparison (CR-006, tickets L1 to L5):
// three components, whose folders have their IDs, the file legacy/export.ts without an owner,
// and the file scripts/run.ts, which neither the component model nor the scope list has. The
// scope list gives the roles: orders/place.test.ts and reports/pdf.test.ts have the Stage 1
// role tests, orders/support.ts has the roles source and tests, billing/gen.ts is generated,
// and each other file is a production source file. Reports has files in the folder
// reports/mail, for the split candidates of ticket L5. The builder reads no file.
type EdgeClass = Exclude<keyof ComparisonEdgeCounts, "total" | "omitted">;

export const attemptId = "comparison-001";
export const header: ComparisonSources["header"] = { attemptId, snapshotRef: "snapshot-check", inputs: [
  { kind: "model-freeze", ref: "interfaces-001-file@freeze.json", sha256: "1".repeat(64) },
  { kind: "component-model", ref: "components-001-file@component-model.json", sha256: "2".repeat(64) },
  { kind: "interface-model", ref: "interfaces-001-file@interface-model.json", sha256: "3".repeat(64) },
  { kind: "call-graph", ref: "call-graph-001-file@call-graph.json", sha256: "4".repeat(64) },
  { kind: "scope-list", ref: "components-001-file@scope.json", sha256: "5".repeat(64) },
] };
export const components = ["billing", "orders", "reports"];
export const legacyReason = "Old code that no component owns.";
// The files of the component model, with their owners and the reason of a file without an owner. The save pass (ticket S1)
// reads them too.
export const files: ComparisonSources["files"] = ([["billing/api.ts", "billing"], ["billing/gen.ts", "billing"], ["billing/store.ts", "billing"],
  ["legacy/export.ts", null], ["orders/place.test.ts", "orders"], ["orders/place.ts", "orders"], ["orders/refund.ts", "orders"],
  ["orders/support.ts", "orders"], ["reports/mail/queue.ts", "reports"], ["reports/mail/send.ts", "reports"],
  ["reports/pdf.test.ts", "reports"], ["reports/pdf.ts", "reports"], ["reports/shared.ts", "reports"]] as [string, string | null][])
  .map(([path, owner]) => ({ path, owner, reason: owner === null ? legacyReason : null }));
// The scope list: the Stage 1 roles of each file, and whether it is a production source file.
export const scope: ComparisonSources["scope"] = ([["billing/api.ts", [], true], ["billing/gen.ts", ["generated"], false],
  ["billing/store.ts", ["source"], true], ["legacy/export.ts", [], true], ["orders/place.test.ts", ["tests"], false],
  ["orders/place.ts", [], true], ["orders/refund.ts", ["unknown"], true], ["orders/support.ts", ["source", "tests"], false],
  ["reports/mail/queue.ts", [], true], ["reports/mail/send.ts", [], true], ["reports/pdf.test.ts", ["tests"], false],
  ["reports/pdf.ts", [], true], ["reports/shared.ts", [], true]] as [string, string[], boolean][])
  .map(([path, roles, noteRequired]) => ({ path, roles, noteRequired }));
// A member of the interface model. The folder of its file is its component.
const member = (id: string, value: InterfaceModelMember["class"], entry: number, inherited = false): InterfaceModelMember =>
  ({ id, component: id.split("/")[0] as string, class: value, entry, inherited });
// The members of the interface model, in its order. Row.key and Store.save take the class of the member that holds them.
export const members: InterfaceModelMember[] = [
  member("billing/api.ts#make", "public", 1), member("billing/api.ts#Row", "internal", 2),
  member("billing/api.ts#Row.key", "internal", 2, true), member("billing/api.ts#Store", "public", 1),
  member("billing/api.ts#Store.save", "public", 1, true), member("billing/api.ts#Store.raw", "internal", 2),
  member("billing/api.ts#Maybe", "unknown", 3), member("billing/store.ts#Opaque", "public", 1),
  member("orders/place.ts#place", "public", 4), member("orders/place.ts#helper", "internal", 5),
  member("reports/pdf.ts#render", "public", 6),
];
// The call sites of each file of the call graph record: the path, the number of call sites and the unbound call sites.
const coverage: CallGraphFileCoverage[] =([["billing/api.ts", 4, 1], ["billing/store.ts", 2, 0], ["legacy/export.ts", 3, 2],
  ["orders/place.ts", 5, 1], ["reports/pdf.ts", 1, 0], ["scripts/run.ts", 2, 1]] as [string, number, number][])
  .map(([path, callSites, unbound]) => ({ path, callSites, bound: callSites - unbound, outside: 0, unbound }));

// An edge of the call graph number `number` from the caller file to the target, such as billing/api.ts#Store.save.
export function edge(number: number, from: string, target: string, writtenPath: string | null = null,
  kind: CallGraphEdge["kind"] = "call"): CallGraphEdge {
  const [path = "", name = ""] = target.split("#");
  const [symbol = "", ...steps] = name.split(".");
  return { id: `call-graph-001-edge-${number}`, group: "compiler-1", kind,
    from: { path: from, symbol: "run", declaration: "run", start: { line: number, column: 3 }, end: { line: number, column: 9 } },
    to: { path, symbol, member: steps.length === 0 ? null : steps.join(".") }, writtenPath };
}

// Edges from the caller file to the targets, numbered from 1.
export const edgesFrom = (from: string, ...targets: string[]): CallGraphEdge[] =>
  targets.map((target, index) => edge(index + 1, from, target));

// The comparison of the edges with the model, with the call sites of `coverage` and the split candidates `splits`, by default none.
export const compared = (edges: CallGraphEdge[], { omittedEdges = 0, model = members, sites = coverage,
  splits = [] as readonly SplitCandidate[] } = {}): Comparison => new ComparisonBuilder({ header, components, files, scope,
  members: model, graph: { edges, omittedEdges, coverage: sites }, splitCandidates: splits }).record();

// The number of an edge in the call graph.
export const edgeNumber = (edgeRef: string): string => edgeRef.replace("call-graph-001-edge-", "");
// A group in a short form: its ID, its component, its member, its entry, its caller component, its caller role and the numbers
// of its edges.
export const short = ({ id, component, member: named, entry, callerComponent, callerRole, sites }: ComparisonGroup): (string | number)[] =>
  [id, component, named, entry, callerComponent, callerRole, sites.map(({ edgeRef }) => edgeNumber(edgeRef)).join(" ")];
// The counts of the edges of a record with `total` edges, with the number of edges of each class that `classes` names.
export const counts = (classes: Partial<Record<EdgeClass, number>> = {}, total = 1, omitted = 0): ComparisonEdgeCounts =>
  ({ total, sameOwner: 0, publicUses: 0, leaks: 0, unclassified: 0, unowned: 0, omitted, ...classes });
// The counts of each caller role, each as [groups, sites, typeSites]. A role without counts has none.
type Numbers = [groups: number, sites: number, typeSites?: number];
const count = ([groups, sites, typeSites = 0]: Numbers): ComparisonCount => ({ groups, sites, typeSites });
export const roleCounts = ({ production = [0, 0], test = [0, 0], other = [0, 0] }: Partial<Record<keyof ComparisonRoleCounts, Numbers>> =
  {}): ComparisonRoleCounts => ({ production: count(production), test: count(test), other: count(other) });
