import { describe, expect, test } from "bun:test";
import { validateFindings } from "@choom/baseline-model/findings";
import { FixedFindingsBuilder } from "../../src/save-findings.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { defaultEdges, saveSources, useEdge } from "../support/save-sources.ts";

// The builder of the fixed findings record (CR-006, ticket S1) on the small pass run of
// save-sources.ts: the records of the run, the coverage, the summary of each component, the
// split candidates with their evidence, the leak groups with the result of their review and
// their first 100 sites, the proposals, the counts and the limits. The record names the
// candidate of the baseline by its ID and its SHA-256. The builder reads no file.
const baseline = { id: "baseline-check", sha256: "b".repeat(64) };
const built = (sources: SaveSources = saveSources()) => new FixedFindingsBuilder(sources).build(baseline);
const { findings, numbers } = built();
const savedBaseline = { baseline: { id: baseline.id, components: [{ id: "billing" }, { id: "orders" }, { id: "reports" }] },
  sha256: baseline.sha256 };

test("validateFindings of the shared model accepts the record for the baseline that it names", () => {
  expect(validateFindings(findings, savedBaseline)).toMatchObject({ status: "valid" });
  expect(Object.keys(findings)).toEqual(["formatVersion", "kind", "runRef", "baselineRef", "baselineDigest", "records", "coverage",
    "components", "splitCandidates", "leakGroups", "proposals", "counts", "limits"]);
  expect([findings.formatVersion, findings.kind, findings.runRef, findings.baselineRef, findings.baselineDigest])
    .toEqual([1, "architecture-findings", "run-check", "baseline-check", "b".repeat(64)]);
  expect(numbers).toEqual({ leakGroups: 3, splitCandidates: 0, proposals: 2 });
});

test("names the records of the run and has the coverage of the comparison, of the call graph, of the files and of the members", () => {
  expect(findings.records).toEqual({ componentModel: "components-001-file@component-model.json",
    interfaceModel: "interfaces-001-file@interface-model.json", callGraph: "call-graph-001-file@call-graph.json",
    comparison: "comparison-001-file@comparison.json", leakReview: "comparison-001-file@leak-review.json" });
  expect(findings.coverage).toEqual({ callSites: { total: 17, unbound: 5 }, unboundReasons: [{ reason: "computed-member", sites: 1 },
    { reason: "computed-callee", sites: 0 }, { reason: "untyped-value", sites: 2 }, { reason: "unresolved-type", sites: 1 },
    { reason: "unknown-member", sites: 0 }, { reason: "unresolved-import", sites: 1 }],
  edges: { total: 12, sameOwner: 0, publicUses: 5, leaks: 5, unclassified: 0, unowned: 2, omitted: 0 },
  files: { total: 13, withoutOwner: 1 }, members: { public: 6, internal: 4, unknown: 1 } });
  expect(Object.keys(findings.coverage)).toEqual(["callSites", "unboundReasons", "edges", "files", "members"]);
});

// Ticket S4: the unbound call sites of each reason come from unboundCounts of the call graph record, in its order. An entry of
// the call graph record also has the number of its saved sites, which the findings record does not have.
test("has the unbound call sites of each reason of the call graph record, with the fields of the findings contract", () => {
  const sources = saveSources();
  sources.unboundCounts = sources.unboundCounts.map(({ reason, sites }) => ({ reason, sites: reason === "unresolved-type" ? sites + 7 :
    sites, saved: sites }));
  sources.comparison = { ...sources.comparison, callSites: { total: 24, unbound: 12 } };
  const changed = built(sources).findings;
  expect(changed.coverage.unboundReasons.map(({ reason, sites }) => `${reason} ${sites}`)).toEqual(["computed-member 1",
    "computed-callee 0", "untyped-value 2", "unresolved-type 8", "unknown-member 0", "unresolved-import 1"]);
  expect(changed.coverage.unboundReasons.every((entry) => Object.keys(entry).join(" ") === "reason sites")).toBe(true);
  expect(validateFindings(changed, savedBaseline)).toMatchObject({ status: "valid" });
});

test("has the summary of each component of the comparison, and a leaky component has leaky: true", () => {
  const { comparison } = saveSources();
  expect(findings.components.map(({ componentId, leaky }) => [componentId, leaky])).toEqual([["billing", true], ["orders", true],
    ["reports", false]]);
  const [billing] = comparison.components;
  if (billing === undefined) throw new Error("The comparison has no summary of billing.");
  expect(findings.components[0]).toEqual({ componentId: "billing", leaky: true, leaksIn: billing.leaksIn, leaksOut: billing.leaksOut,
    usesIn: billing.usesIn, publicMembers: billing.publicMembers, unusedPublicMembers: billing.unusedPublicMembers,
    callSites: billing.callSites });
});

test("has each split candidate with its reason, the path selectors of its parts and the split evidence of the comparison", () => {
  const edges = [...defaultEdges, useEdge(40, ["orders/place.ts", 60], "reports/pdf.ts#render")];
  const sources = saveSources(edges, [{ component: "reports", parts: [{ name: "PDF", paths: ["reports/pdf.ts"] },
    { name: "mail", paths: ["reports/mail/**"] }] }]);
  const changed = built(sources);
  expect(changed.findings.splitCandidates).toEqual([{ componentId: "reports", reason: "reports does two things.", parts: [
    { name: "PDF", paths: ["reports/pdf.ts"], files: 1, internalEdges: 0, toParts: [{ part: "mail", edges: 0 }], toRest: 0, fromRest: 0,
      users: [{ componentId: "orders", edges: 1 }], otherUses: 2, unownedUses: 0 },
    { name: "mail", paths: ["reports/mail/**"], files: 2, internalEdges: 0, toParts: [{ part: "PDF", edges: 0 }], toRest: 0, fromRest: 0,
      users: [], otherUses: 0, unownedUses: 0 }], restFiles: 2 }]);
  expect(changed.numbers.splitCandidates).toBe(1);
});

describe("the leak groups", () => {
  test("have the fields of the group, the reason of the class of the member, the counts of the sites and the review", () => {
    expect(findings.leakGroups[0]).toEqual({ id: "comparison-001-leak-1", componentId: "billing", member: "billing/api.ts#Row",
      classReason: "They show the stored rows.", callerComponentId: "orders", callerRole: "production", siteCount: 3, typeSites: 1,
      sites: [{ path: "orders/place.ts", line: 11, kind: "type" }, { path: "orders/place.ts", line: 12, kind: "value" },
        { path: "orders/place.ts", line: 12, kind: "value" }],
      selection: "leak", explanation: "Orders reads the stored rows.", owner: null, publicMember: "billing/api.ts#make" });
    expect(findings.leakGroups.map(({ id, selection, explanation }) => [id, selection, explanation])).toEqual([
      ["comparison-001-leak-1", "leak", "Orders reads the stored rows."],
      ["comparison-001-leak-2", "not-explained", "The group is from test code."],
      ["comparison-001-leak-3", "interface-too-narrow", "Billing needs the helper of Orders."]]);
  });

  test("have the first 100 sites of a group with more sites, and the number of all its sites", () => {
    const edges = [...defaultEdges, ...Array.from({ length: 120 }, (_value, index) => useEdge(100 + index, ["orders/place.ts",
      100 + index], "billing/api.ts#Row", "type"))];
    const [row] = built(saveSources(edges)).findings.leakGroups;
    expect([row?.siteCount, row?.typeSites, row?.sites.length, row?.sites.at(-1)]).toEqual([123, 121, 100,
      { path: "orders/place.ts", line: 196, kind: "type" }]);
  });
});

test("has the proposals and the counts of the leak review", () => {
  expect(findings.proposals).toEqual([
    { id: "comparison-001-proposal-1", kind: "use-public", groupRefs: ["comparison-001-leak-1"], member: "billing/api.ts#Row",
      publicMember: "billing/api.ts#make", paths: [], from: null, to: null },
    { id: "comparison-001-proposal-2", kind: "make-public", groupRefs: ["comparison-001-leak-3"], member: "orders/place.ts#helper",
      publicMember: null, paths: [], from: null, to: null }]);
  expect(findings.counts).toEqual(saveSources().review.counts);
  expect(findings.counts.production).toEqual({ leak: 1, interfaceTooNarrow: 1, wrongOwner: 0, unclear: 0, notExplained: 0 });
});

test("has the limits that a reader of the findings needs", () => {
  expect(findings.limits).toEqual([
    "A leak is a use of a member with the class internal from a file of another component. It is a leak against the interface " +
      "that one worker proposed, and not a rule violation.",
    "A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different results. " +
      "Thus the number of groups of each selection is not a measurement.",
    "A proposal changes no record. The baseline has the model before the review: a member with a proposal is still not in the " +
      "public list, and a file with a proposal still has its owner.",
    "The call graph is static. It did not bind 5 of 17 call sites, and it has no edge for a call through an untyped value, a " +
      "computed member, a callback registry or a message channel. Thus the leak groups are a lower limit.",
    "A use from or to a file without an owner is not a leak, and a use of a member with the class unknown is not a leak. The " +
      "coverage counts them.",
    "A leak group has its first 100 use sites. The comparison record comparison-001-file@comparison.json has each site.",
    "The numbers of a split candidate are evidence. They do not decide that a split is useful. A part whose files other code " +
      "starts only as commands can have no edge.",
  ]);
});
