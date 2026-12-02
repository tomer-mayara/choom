import { describe, expect, test } from "bun:test";
import type { ComparisonRole, ComparisonUnclassifiedGroup, ComparisonUnownedSite } from "../../src/generated/contracts.ts";
import { attemptId, compared, edge, edgeNumber, legacyReason } from "../support/comparison-sources.ts";

// The roles of the files and the lists of what the leak list does not have (CR-006, tickets L3
// and L4), on the small model of comparison-sources.ts: the unclassified groups with their
// reasons, the unowned sites with the class of their targets, and the files without an owner.
// The record lists each edge that is not a use in one component, one time.

describe("the role of a file", () => {
  test.each<[string, string, string, ComparisonRole]>([
    ["is production for a file without a Stage 1 role", "orders/place.ts", "billing/api.ts#make", "production"],
    ["is production for a file with the Stage 1 role source", "billing/store.ts", "orders/place.ts#place", "production"],
    ["is production for a file with only the Stage 1 role unknown", "orders/refund.ts", "billing/api.ts#make", "production"],
    ["is test for a file with the Stage 1 role tests", "orders/place.test.ts", "billing/api.ts#make", "test"],
    ["is test for a file with the Stage 1 role tests and another role", "orders/support.ts", "billing/api.ts#make", "test"],
    ["is other for a generated file", "billing/gen.ts", "orders/place.ts#place", "other"],
  ])("%s, as the caller role of its group", (_name, from, target, role) => {
    expect(compared([edge(1, from, target)]).useGroups.map(({ callerRole }) => callerRole)).toEqual([role]);
  });

  test("is other for a file that the scope list does not have, and an unowned site has the role of each end", () => {
    const record = compared([edge(1, "scripts/run.ts", "billing/api.ts#make"), edge(2, "legacy/export.ts", "orders/place.test.ts#helper"),
      edge(3, "billing/gen.ts", "scripts/run.ts#main")]);
    expect(record.unownedSites.map(({ callerRole, targetRole }) => [callerRole, targetRole]))
      .toEqual([["other", "production"], ["production", "test"], ["other", "other"]]);
  });
});

describe("the unclassified groups", () => {
  // The reason, the member and the entry of the group of a use from orders/place.ts.
  test.each<[string, string, ComparisonUnclassifiedGroup["reason"], string, number | null]>([
    ["a member with the class unknown", "billing/api.ts#Maybe", "unknown-class", "billing/api.ts#Maybe", 3],
    ["a member that a member with the class unknown holds", "billing/api.ts#Maybe.size", "unknown-class", "billing/api.ts#Maybe", 3],
    ["a declaration of a generated file, which has the role other", "billing/gen.ts#make", "no-member", "billing/gen.ts#make", null],
    ["a declaration without a member", "billing/api.ts#local", "no-member", "billing/api.ts#local", null],
    ["a member of a declaration without a member", "billing/api.ts#local.run.inner", "no-member", "billing/api.ts#local", null],
  ])("give a use of %s its reason, its member and its entry", (_name, target, reason, member, entry) => {
    const [group] = compared([edge(1, "orders/place.ts", target)]).unclassifiedGroups;
    expect(group).toEqual({ id: `${attemptId}-unclassified-1`, component: target.split("/")[0] as string, reason, member, entry,
      callerComponent: "orders", callerRole: "production", sites: [{ edgeRef: "call-graph-001-edge-1", kind: "call",
        from: edge(1, "orders/place.ts", target).from, target, writtenPath: null }] });
  });

  // A test file has no member, because the surface inventory does not read it. The reason test-file comes before no-member.
  test("give a use of a declaration in a test file of another component the reason test-file, before the reason no-member", () => {
    const [group] = compared([edge(1, "billing/api.ts", "orders/place.test.ts#fakeStore.open")]).unclassifiedGroups;
    expect([group?.reason, group?.member, group?.entry]).toEqual(["test-file", "orders/place.test.ts#fakeStore", null]);
  });

  test("are in the order of the target components, of the member IDs as text, of the caller components and of the caller roles", () => {
    const record = compared([edge(1, "reports/pdf.ts", "billing/api.ts#local"), edge(2, "orders/place.ts", "orders/support.ts#x"),
      edge(3, "orders/place.test.ts", "billing/api.ts#Maybe"), edge(4, "orders/place.ts", "billing/api.ts#local.run"),
      edge(5, "reports/pdf.ts", "orders/support.ts#x"), edge(6, "billing/gen.ts", "orders/place.test.ts#a"),
      edge(7, "orders/place.ts", "billing/api.ts#Maybe"), edge(8, "billing/api.ts", "orders/place.test.ts#a")]);
    expect(record.unclassifiedGroups.map(({ id, component, reason, member, callerComponent, callerRole, sites }) => [id, component,
      reason, member, callerComponent, callerRole, sites.map(({ edgeRef }) => edgeNumber(edgeRef)).join(" ")])).toEqual([
      [`${attemptId}-unclassified-1`, "billing", "unknown-class", "billing/api.ts#Maybe", "orders", "production", "7"],
      [`${attemptId}-unclassified-2`, "billing", "unknown-class", "billing/api.ts#Maybe", "orders", "test", "3"],
      [`${attemptId}-unclassified-3`, "billing", "no-member", "billing/api.ts#local", "orders", "production", "4"],
      [`${attemptId}-unclassified-4`, "billing", "no-member", "billing/api.ts#local", "reports", "production", "1"],
      [`${attemptId}-unclassified-5`, "orders", "test-file", "orders/place.test.ts#a", "billing", "production", "8"],
      [`${attemptId}-unclassified-6`, "orders", "test-file", "orders/place.test.ts#a", "billing", "other", "6"],
      [`${attemptId}-unclassified-7`, "orders", "test-file", "orders/support.ts#x", "reports", "production", "5"],
    ]);
    expect(record.edges.unclassified).toBe(7);
    expect(record.edges.sameOwner).toBe(1);
  });
});

describe("the unowned sites", () => {
  // The fields of the unowned site of one edge, after the fields of a site.
  const unowned = (from: string, target: string): Omit<ComparisonUnownedSite, "edgeRef" | "kind" | "from" | "target" | "writtenPath"> => {
    const [site] = compared([edge(1, from, target)]).unownedSites;
    const { callerComponent = null, callerRole = "other", component = null, targetRole = "other", class: value = null } = site ?? {};
    return { callerComponent, callerRole, component, targetRole, class: value };
  };

  test.each<[string, string, string, ComparisonUnownedSite["class"]]>([
    ["a public member", "legacy/export.ts", "billing/api.ts#make", "public"],
    ["an internal member", "legacy/export.ts", "billing/api.ts#Row.key", "internal"],
    ["a member with the class unknown", "legacy/export.ts", "billing/api.ts#Maybe", "unknown"],
    ["a declaration without a member", "legacy/export.ts", "billing/api.ts#local", null],
  ])("give the class of %s of a target file with an owner", (_name, from, target, value) => {
    expect(unowned(from, target)).toEqual({ callerComponent: null, callerRole: "production", component: "billing",
      targetRole: "production", class: value });
  });

  test("give the class null to a target file without an owner, and the owner of the caller file", () => {
    expect(unowned("orders/place.test.ts", "legacy/export.ts#exportRow")).toEqual({ callerComponent: "orders", callerRole: "test",
      component: null, targetRole: "production", class: null });
  });

  test("have the fields of a site and the fields of the two ends, one site for each unowned use in the order of the edges", () => {
    const first = edge(1, "legacy/export.ts", "billing/api.ts#Row", "../billing/api.js", "type");
    const record = compared([first, edge(2, "orders/place.ts", "billing/api.ts#make"), edge(3, "reports/pdf.ts", "legacy/export.ts#run")]);
    expect(record.unownedSites[0]).toEqual({ edgeRef: "call-graph-001-edge-1", kind: "type", from: first.from,
      target: "billing/api.ts#Row", writtenPath: "../billing/api.js", callerComponent: null, callerRole: "production",
      component: "billing", targetRole: "production", class: "internal" });
    expect(Object.keys(record.unownedSites[0] ?? {})).toEqual(["edgeRef", "kind", "from", "target", "writtenPath", "callerComponent",
      "callerRole", "component", "targetRole", "class"]);
    expect(record.unownedSites.map(({ edgeRef }) => edgeNumber(edgeRef))).toEqual(["1", "3"]);
  });
});

describe("the unowned files", () => {
  test("list each file without an owner at an end of an unowned use, in the order of the paths, with its uses", () => {
    const record = compared([edge(1, "scripts/run.ts", "billing/api.ts#make"), edge(2, "legacy/export.ts", "billing/api.ts#Row"),
      edge(3, "orders/place.ts", "legacy/export.ts#exportRow"), edge(4, "reports/pdf.ts", "legacy/export.ts#exportRow"),
      edge(5, "legacy/export.ts", "billing/api.ts#Store.raw"), edge(6, "legacy/export.ts", "billing/api.ts#make"),
      edge(7, "orders/refund.ts", "legacy/export.ts#run")]);
    expect(record.unownedFiles).toEqual([
      { path: "legacy/export.ts", reason: legacyReason, role: "production", usesOut: 3, internalUsesOut: 2, usesIn: 3,
        callerComponents: ["orders", "reports"] },
      { path: "scripts/run.ts", reason: null, role: "other", usesOut: 1, internalUsesOut: 0, usesIn: 0, callerComponents: [] },
    ]);
    expect(Object.keys(record.unownedFiles[0] ?? {})).toEqual(["path", "reason", "role", "usesOut", "internalUsesOut", "usesIn",
      "callerComponents"]);
  });

  test("count an edge between two files without an owner as one unowned site, in the entry of each file", () => {
    const record = compared([edge(1, "legacy/export.ts", "scripts/run.ts#main")]);
    expect(record.unownedSites.map(({ callerComponent, component, class: value }) => [callerComponent, component, value]))
      .toEqual([[null, null, null]]);
    expect(record.unownedFiles.map(({ path, usesOut, internalUsesOut, usesIn, callerComponents }) => [path, usesOut, internalUsesOut,
      usesIn, callerComponents])).toEqual([["legacy/export.ts", 1, 0, 0, []], ["scripts/run.ts", 0, 0, 1, []]]);
    expect(record.edges.unowned).toBe(1);
  });
});

describe("the lists of the record", () => {
  test("have each edge that is not a use in one component as exactly one site of the four lists", () => {
    const targets = ["billing/api.ts#make", "billing/api.ts#Row", "billing/api.ts#Maybe", "billing/api.ts#local", "legacy/export.ts#run",
      "orders/place.ts#place", "orders/place.test.ts#helper", "scripts/run.ts#main", "billing/api.ts#Row.key", "billing/store.ts#Opaque"];
    const callers = ["billing/api.ts", "billing/gen.ts", "legacy/export.ts", "orders/place.test.ts", "orders/place.ts", "reports/pdf.ts",
      "scripts/run.ts"];
    const edges = callers.flatMap((from) => targets.map((target) => ({ from, target }))).map(({ from, target }, index) =>
      edge(index + 1, from, target));
    const record = compared(edges);
    const refs = [...record.leakGroups, ...record.useGroups, ...record.unclassifiedGroups].flatMap(({ sites }) => sites)
      .concat(record.unownedSites).map(({ edgeRef }) => edgeRef);
    const sameOwner = edges.filter(({ from, to }) => from.path.split("/")[0] === to.path.split("/")[0] &&
      !["legacy", "scripts"].includes(from.path.split("/")[0] as string)).map(({ id }) => id);
    expect(refs.length).toBe(new Set(refs).size);
    expect([...refs, ...sameOwner].sort()).toEqual(edges.map(({ id }) => id).sort());
    expect(record.edges.sameOwner).toBe(sameOwner.length);
  });
});
