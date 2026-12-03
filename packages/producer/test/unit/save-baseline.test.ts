import { describe, expect, test } from "bun:test";
import { baselineSchema } from "@choom/baseline-model";
import type { InterfaceModelMember } from "../../src/generated/contracts.ts";
import { FixedBaselineBuilder } from "../../src/save-baseline.ts";
import { unknownFileRole, unknownScopeRole, type SaveSources } from "../../src/save-sources.ts";
import { legacyReason, members } from "../support/comparison-sources.ts";
import { classification, defaultEdges, entry, run, saveSources, sha, useEdge } from "../support/save-sources.ts";

// The builder of the fixed baseline (CR-006, ticket S1) on the small pass run of
// save-sources.ts: the components and the interfaces of the model, the documentation of each
// interface with its limit of 32 entries, and the boundary review with its identity, its
// component scopes, its units, its operations, its source notes and its limitations.
// save-accesses.test.ts has the accesses and the limits of the shared model. The builder reads
// no file.
const built = (sources: SaveSources = saveSources()) => new FixedBaselineBuilder(sources).build();
const { baseline } = built();
const review = baseline.boundaryReview;
const proposed = <Value>(value: Value, evidenceRefs: string[]) => ({ value, status: "proposed" as const, evidenceRefs });
const location = (path: string, lines: number[]) => ({ snapshotRef: run.snapshotRef, path, sha256: sha(path), lines });
const declaration = (ref: string, name: string, path: string, first: number) => ({ evidenceRef: `declaration-${ref}`,
  description: `The declaration of ${name} in ${path}.`, location: location(path, [first, first + 2]) });

// The interface of Billing with 37 more public members in billing/api.ts, extra1 to extra37, so that it has 40 entries.
// Orders uses extra35, extra36 and extra37 from production code.
function wideSources(): SaveSources {
  const extra = Array.from({ length: 37 }, (_value, index) => `billing/api.ts#extra${index + 1}`);
  const model: InterfaceModelMember[] = [...members, ...extra.map((id) => ({ id, component: "billing", class: "public" as const,
    entry: 1, inherited: false }))];
  const sources = saveSources([...defaultEdges, ...extra.slice(-3).map((target, index) => useEdge(20 + index, ["orders/place.ts", 40 +
    index], target))], [], model);
  const [first, ...entries] = classification;
  const [billing, ...others] = sources.interfaces.interfaces;
  if (first === undefined || billing === undefined) throw new Error("The pass run has no classification or interface.");
  return { ...sources, interfaces: { classification: [{ ...first, members: [...first.members, ...extra] }, ...entries], members: model,
    interfaces: [{ ...billing, publicAccess: [...billing.publicAccess, ...extra],
      entries: [...billing.entries, ...extra.map((id, index) => entry(id, `extra-${index + 1}`))] }, ...others] } };
}

test("the shared model accepts the baseline of format version 6, with the baseline ID of Stage 1 and no parent", () => {
  expect(baselineSchema.safeParse(baseline).error?.issues ?? []).toEqual([]);
  expect(Object.keys(baseline)).toEqual(["formatVersion", "id", "parentId", "components", "interfaces", "resources", "rules",
    "boundaryReview"]);
  expect([baseline.formatVersion, baseline.id, baseline.parentId, baseline.resources, baseline.rules])
    .toEqual([6, "baseline-check", null, [], []]);
});

describe("the components and the interfaces", () => {
  test("each component has its three statements with the read records of the component as their evidence", () => {
    const evidence = ["components-001-file@read-001.json", "components-001-file@read-004.json"];
    expect(baseline.components[0]).toEqual({ id: "billing", name: "Billing", purpose: proposed("Makes bills.", evidence),
      membership: proposed({ paths: ["billing/**"] }, evidence), groupingReason: proposed("The files share the bill rows.", evidence) });
    expect(baseline.components.map(({ id }) => id)).toEqual(["billing", "orders", "reports"]);
  });

  test("a membership has the excludePaths of the component", () => {
    const sources = saveSources();
    const [billing, orders, reports] = sources.components.components;
    if (billing === undefined || orders === undefined || reports === undefined) throw new Error("The model has three components.");
    sources.components.components = [billing, { ...orders, excludePaths: ["orders/support.ts"] }, reports];
    expect(built(sources).baseline.components[1]?.membership.value).toEqual({ paths: ["orders/**"], excludePaths: ["orders/support.ts"] });
  });

  test("an interface has its owner and its public access, and no consumers and no promises", () => {
    const [billing, orders] = baseline.interfaces;
    const evidence = ["interfaces-001-file@read-001.json"];
    expect({ ...billing, documentation: undefined }).toEqual({ id: "billing-api", name: "Billing interface",
      owner: proposed("billing", evidence), publicAccess: proposed(["billing/api.ts#make", "billing/api.ts#Store",
        "billing/store.ts#Opaque"], evidence), allowedConsumers: proposed(null, evidence), promises: proposed(null, evidence),
      documentation: undefined });
    // The evidence is the read records that the entry of the classification of each public member cites: entry 4 for place.
    expect(orders?.owner.evidenceRefs).toEqual(["interfaces-001-file@read-002.json", "interfaces-001-file@read-001.json"]);
  });

  test("the documentation has the summary, an entry for each public member and the declaration note of each entry", () => {
    const documentation = baseline.interfaces[0]?.documentation;
    const make = ["declaration-billing-api-make"];
    expect(documentation?.summary).toEqual(proposed("Makes bills.", ["interfaces-001-file@read-001.json"]));
    expect(documentation?.entries[0]).toEqual({ id: "make", name: "make", accessPoint: "billing/api.ts#make",
      kind: proposed("function", make), description: proposed("What make does.", make), signature: proposed("make(): void", make),
      examples: [] });
    expect(documentation?.entries.map(({ kind, signature }) => [kind.value, signature?.value])).toEqual([["function", "make(): void"],
      ["type", undefined], ["data", undefined]]);
    expect(documentation?.sourceNotes).toEqual([declaration("billing-api-make", "make", "billing/api.ts", 1),
      declaration("billing-api-store", "Store", "billing/api.ts", 31), declaration("billing-api-opaque", "Opaque", "billing/store.ts", 71)]);
  });

  test("an interface with more than 32 entries documents 32: first those with a use from production code, in the model order", () => {
    const wide = built(wideSources()).baseline;
    expect(baselineSchema.safeParse(wide).error?.issues ?? []).toEqual([]);
    const [billing] = wide.interfaces;
    const documented = ["make", "store", "opaque", ...Array.from({ length: 26 }, (_value, index) => `extra-${index + 1}`), "extra-35",
      "extra-36", "extra-37"];
    expect(billing?.documentation?.entries.map(({ id }) => id)).toEqual(documented);
    expect(billing?.publicAccess.value).toHaveLength(40);
    const operations = wide.boundaryReview.operations.filter(({ interfaceId }) => interfaceId === "billing-api");
    expect(operations).toHaveLength(40);
    expect(operations.filter(({ entryId }) => entryId === undefined).map(({ id }) => id))
      .toEqual(Array.from({ length: 8 }, (_value, index) => `billing-api-extra-${index + 27}`));
    // The declaration notes of the operations without an entry follow the scope notes.
    expect(wide.boundaryReview.sourceNotes.slice(3, 5).map(({ evidenceRef }) => evidenceRef))
      .toEqual(["declaration-billing-api-extra-27", "declaration-billing-api-extra-28"]);
    expect(wide.boundaryReview.limitations[5]).toBe("The documentation of an interface has at most 32 entries. This interface has " +
      "more public members: billing-api (40). The interface model interfaces-001-file@interface-model.json has each entry.");
  });
});

describe("the boundary review", () => {
  test("has the identity of the snapshot and no rules, checks, caller searches or matches", () => {
    expect(review.identity).toEqual({ projectKey: "project-check", snapshotRef: "snapshot-check", inventoryDigest: sha("inventory"),
      sourceKind: "snapshot", baseCommit: null, analysisRoots: ["."], mappingRef: "components-001-file@component-model.json" });
    expect([review.status, review.rules, review.checks, review.callerSearches, review.matches]).toEqual(["current", [], [], [], []]);
  });

  test("has a scope for each component with the roles of its files and its scope note", () => {
    expect(review.componentScopes).toEqual([
      { componentId: "billing", name: "Billing", purpose: "Makes bills.", roles: ["production", "unknown"], basis: "observed",
        evidenceRefs: ["components-001-file@read-001.json"], reason: unknownScopeRole },
      { componentId: "orders", name: "Orders", purpose: "Places orders.", roles: ["production", "test"], basis: "observed",
        evidenceRefs: ["components-001-file@read-002.json"] },
      { componentId: "reports", name: "Reports", purpose: "Renders reports.", roles: ["production", "test"], basis: "observed",
        evidenceRefs: ["components-001-file@read-003.json"] },
    ]);
  });

  // The shared model permits a scope with only the role test when a declaration or a complete review supports it. The component
  // pass has neither, so the scope of the component Checks, which owns only reports/pdf.test.ts, also has the role unknown.
  test("gives a component whose files are all test code the roles test and unknown, the basis unknown and a reason", () => {
    const sources = saveSources();
    const { components, files } = sources.components;
    const checks = { id: "checks", name: "Checks", purpose: "Tests the reports.", groupingReason: "The file tests the reports.",
      paths: ["reports/pdf.test.ts"], readRefs: ["components-001-read-005"] };
    sources.components = { ...sources.components, components: [...components.map((component) => (component.id === "reports"
      ? { ...component, excludePaths: ["reports/pdf.test.ts"] } : component)), checks],
    files: files.map((file) => (file.path === "reports/pdf.test.ts" ? { ...file, owner: "checks" } : file)) };
    sources.reads = new Map([...sources.reads, ["components-001-file@read-005.json", { path: "reports/pdf.test.ts", lines: [1, 5] }]]);
    const changed = built(sources).baseline;
    expect(baselineSchema.safeParse(changed).error?.issues ?? []).toEqual([]);
    expect(changed.boundaryReview.componentScopes.map(({ componentId, roles, basis }) => [componentId, roles.join(" "), basis]))
      .toEqual([["billing", "production unknown", "observed"], ["orders", "production test", "observed"],
        ["reports", "production", "observed"], ["checks", "test unknown", "unknown"]]);
    expect(changed.boundaryReview.componentScopes[3]).toEqual({ componentId: "checks", name: "Checks", purpose: "Tests the reports.",
      roles: ["test", "unknown"], basis: "unknown", evidenceRefs: ["components-001-file@read-005.json"],
      reason: "Each file of this component is test code. The component pass makes no complete review of test code." });
  });

  test("has a unit for each file of an operation or an access, in the order of the paths, with the first note on its path", () => {
    expect(review.units.map(({ id, path, ownerId, roles, evidenceRefs, reason }) => [id, path, ownerId, roles.join(" "),
      evidenceRefs.join(" "), reason])).toEqual([
      ["unit-1", "billing/api.ts", "billing", "production", "declaration-billing-api-make", undefined],
      ["unit-2", "billing/gen.ts", "billing", "unknown", "use-comparison-001-use-3-site-1", unknownFileRole],
      ["unit-3", "billing/store.ts", "billing", "production", "declaration-billing-api-opaque", undefined],
      ["unit-4", "legacy/export.ts", null, "production", "use-comparison-001-unowned-1", legacyReason],
      ["unit-5", "orders/place.test.ts", "orders", "test", "use-comparison-001-leak-2-site-1", undefined],
      ["unit-6", "orders/place.ts", "orders", "production", "declaration-orders-api-place", undefined],
      ["unit-7", "reports/pdf.ts", "reports", "production", "declaration-reports-api-render", undefined],
    ]);
    expect(review.units.every(({ unitKind }) => unitKind === "file")).toBe(true);
  });

  test("has a public operation for each entry and then a private operation for each internal member that an access names", () => {
    expect(review.operations.map(({ id, unitId, member, interfaceId, entryId, visibility }) =>
      [id, unitId, member, interfaceId, entryId, visibility])).toEqual([
      ["billing-api-make", "unit-1", "make", "billing-api", "make", "public"],
      ["billing-api-store", "unit-1", "Store", "billing-api", "store", "public"],
      ["billing-api-opaque", "unit-3", "Opaque", "billing-api", "opaque", "public"],
      ["orders-api-place", "unit-6", "place", "orders-api", "place", "public"],
      ["reports-api-render", "unit-7", "render", "reports-api", "render", "public"],
      ["billing-internal-1", "unit-1", "Row", undefined, undefined, "private"],
      ["billing-internal-2", "unit-1", "Store.raw", undefined, undefined, "private"],
      ["orders-internal-1", "unit-6", "helper", undefined, undefined, "private"],
    ]);
    expect(review.operations[6]).toEqual({ id: "billing-internal-2", unitId: "unit-1", member: "Store.raw", name: "Store.raw",
      roles: ["production"], visibility: "private", evidenceRefs: ["declaration-billing-internal-2"],
      reason: "The proposed interface of Billing does not list this member." });
  });

  test("gives an operation of a file with the role unknown the reason of that role after its own reason", () => {
    const gen: InterfaceModelMember = { id: "billing/gen.ts#Gen", component: "billing", class: "internal", entry: 2, inherited: false };
    const sources = saveSources([...defaultEdges, useEdge(30, ["orders/place.ts", 50], gen.id)], [], [...members, gen]);
    const changed = built(sources).baseline;
    expect(baselineSchema.safeParse(changed).error?.issues ?? []).toEqual([]);
    const { operations, accesses } = changed.boundaryReview;
    expect(operations.find(({ member }) => member === "Gen")).toMatchObject({ id: "billing-internal-3", roles: ["unknown"],
      reason: `The proposed interface of Billing does not list this member. ${unknownFileRole}` });
    expect(accesses.find(({ member }) => member === "Gen")).toMatchObject({ callerRole: "production", targetRole: "unknown" });
  });

  test("has the scope notes, the declaration notes of the operations without an entry and the use notes, in this order", () => {
    expect(review.sourceNotes.slice(0, 7)).toEqual([
      { evidenceRef: "components-001-file@read-001.json", description: "A source range of Billing that the worker of the component " +
        "pass read.", location: location("billing/api.ts", [1, 40]) },
      { evidenceRef: "components-001-file@read-002.json", description: "A source range of Orders that the worker of the component " +
        "pass read.", location: location("orders/place.ts", [1, 30]) },
      { evidenceRef: "components-001-file@read-003.json", description: "A source range of Reports that the worker of the component " +
        "pass read.", location: location("reports/pdf.ts", [2, 9]) },
      declaration("billing-internal-1", "Row", "billing/api.ts", 11),
      declaration("billing-internal-2", "Store.raw", "billing/api.ts", 51),
      declaration("orders-internal-1", "helper", "orders/place.ts", 91),
      { evidenceRef: "use-comparison-001-leak-1-site-1", description: "A use of Row in orders/place.ts, of the kind type.",
        location: location("orders/place.ts", [11, 11]) },
    ]);
    // A use note names the target of the edge, and the kind of the call graph.
    expect(review.sourceNotes.slice(7).map(({ description }) => description)).toEqual([
      "A use of Row.key in orders/place.ts, of the kind value.", "A use of helper in billing/api.ts, of the kind call.",
      "A use of Store.raw in orders/place.test.ts, of the kind call.", "A use of make in orders/place.ts, of the kind call.",
      "A use of Store.save in reports/pdf.ts, of the kind call.", "A use of render in orders/place.test.ts, of the kind new.",
      "A use of render in billing/gen.ts, of the kind jsx.", "A use of Row in legacy/export.ts, of the kind type."]);
  });

  test("has the limitations of a review that a tool made from the records of a pass run", () => {
    expect(review.limitations).toEqual([
      "A tool made this review from the records of a pass run: the frozen model, the call graph and the comparison. It has no rules " +
        "and no checks. The findings record of the run has the leak groups, with the result of their review.",
      "A private operation is a member that the proposed interface of its component does not list. A caller of it from another " +
        "component is a leak against that proposed interface. It is not a rule violation.",
      "The review has 9 accesses: 4 of the 5 leak sites, one site for 4 of the 4 groups of uses of a public member, and 1 of the 2 " +
        "uses of an internal member from a file without an owner. The comparison record comparison-001-file@comparison.json has " +
        "each use site.",
      "The kinds new and jsx of the call graph are the kind call here, and the kind value is the kind import.",
      "The review has no caller search. The call graph is static, and it did not bind 5 of 17 call sites, so the list of the " +
        "callers of an operation can be incomplete.",
      "The identity names the snapshot. The Git identity record of Stage 1 has the commit, when Stage 1 found one.",
    ]);
  });
});

describe("the problems of the model", () => {
  test("refuses an interface ID that is also the ID of a component", () => {
    const sources = saveSources();
    const [billing, ...others] = sources.interfaces.interfaces;
    const changed = { ...sources, interfaces: { ...sources.interfaces, interfaces: [{ ...billing, id: "orders" } as never, ...others] } };
    expect(() => built(changed)).toThrow("The interface ID orders of the interface model is also the ID of a component. A baseline " +
      "needs different IDs.");
  });

  test.each(["billing/a#b.ts", "billing/*.ts", "billing/../orders/**"])("refuses the path selector %s of a component", (selector) => {
    const sources = saveSources();
    const [billing, ...others] = sources.components.components;
    sources.components.components = [{ ...billing, paths: ["billing/**", selector] } as never, ...others];
    expect(() => built(sources)).toThrow(`The path selector ${selector} of the component billing cannot be a membership selector ` +
      "of a baseline.");
  });

  test("names a path selector of excludePaths too", () => {
    const sources = saveSources();
    const [billing, ...others] = sources.components.components;
    sources.components.components = [{ ...billing, excludePaths: ["billing/[gen].ts"] } as never, ...others];
    expect(() => built(sources)).toThrow("The path selector billing/[gen].ts of the component billing cannot be a membership " +
      "selector of a baseline.");
  });
});
