import { describe, expect, test } from "bun:test";
import { ComparisonBuilder, savedMessage } from "../../src/comparison.ts";
import type { Comparison, ComparisonEdgeCounts, ComparisonGroup, InterfaceModelMember } from "../../src/generated/contracts.ts";
import { attemptId, compared, components, counts, edge, edgesFrom, header, members, roleCounts, short }
  from "../support/comparison-sources.ts";

// The builder of the comparison (CR-006, pass 5, tickets L1 to L5) on the small model of
// comparison-sources.ts. The builder reads no file. It puts each edge of the call graph in one
// class, names the member of the classification of each use between two components, groups
// the leaks and the uses of public members by the caller component and the caller role, lists
// the leaky components, and makes the summary of each component. comparison-lists.test.ts has
// the roles, the unclassified uses and the unowned uses, and comparison-splits.test.ts has the
// split evidence.
type EdgeClass = Exclude<keyof ComparisonEdgeCounts, "total" | "omitted">;

describe("the class of an edge", () => {
  test.each<[string, string, string, EdgeClass]>([
    ["a caller file without an owner, also to an internal member", "legacy/export.ts", "billing/api.ts#Row", "unowned"],
    ["a caller file that the component model does not list", "scripts/run.ts", "billing/api.ts#make", "unowned"],
    ["a target file without an owner", "orders/place.ts", "legacy/export.ts#exportRow", "unowned"],
    ["two files without an owner: an end without an owner comes first", "legacy/export.ts", "scripts/run.ts#main", "unowned"],
    ["two files of one component, also to an internal member", "billing/store.ts", "billing/api.ts#Row", "sameOwner"],
    ["a public member of another component", "orders/place.ts", "billing/api.ts#make", "publicUses"],
    ["an internal member of another component", "orders/place.ts", "billing/api.ts#Row", "leaks"],
    ["a member with the class unknown", "orders/place.ts", "billing/api.ts#Maybe", "unclassified"],
    ["a declaration that no member of the interface model is or holds", "orders/place.ts", "billing/api.ts#local", "unclassified"],
    ["a member of a declaration that no member of the interface model is or holds", "orders/place.ts", "billing/api.ts#local.run",
      "unclassified"],
  ])("puts an edge with %s in one class", (_name, from, target, expected) => {
    const record = compared([edge(1, from, target)]);
    expect(record.edges).toEqual(counts({ [expected]: 1 }));
    expect([record.leakGroups.length, record.useGroups.length, record.unclassifiedGroups.length, record.unownedSites.length])
      .toEqual(["leaks", "publicUses", "unclassified", "unowned"].map((name) => Number(name === expected)));
  });

  test("gives an edge no named member when each member of the interface model that is or holds its target takes its class from a holder",
    () => {
      const model = members.filter(({ id }) => id !== "billing/api.ts#Row");
      expect(compared([edge(1, "orders/place.ts", "billing/api.ts#Row.key")], { model }).edges).toEqual(counts({ unclassified: 1 }));
    });
});

describe("the named member of a use between two components", () => {
  test.each<[string, string, "leakGroups" | "useGroups", string, number]>([
    ["the target when an entry names it", "billing/api.ts#Row", "leakGroups", "billing/api.ts#Row", 2],
    ["the target when an entry names it, also when a public member holds it", "billing/api.ts#Store.raw", "leakGroups",
      "billing/api.ts#Store.raw", 2],
    ["the member that gives the target its class", "billing/api.ts#Row.key", "leakGroups", "billing/api.ts#Row", 2],
    ["the member that gives a public target its class", "billing/api.ts#Store.save", "useGroups", "billing/api.ts#Store", 1],
    ["the nearest member that holds a target outside the interface model", "billing/api.ts#Store.cache.get", "useGroups",
      "billing/api.ts#Store", 1],
    ["the member that gives its class to the nearest member that holds the target", "billing/api.ts#Row.key.size", "leakGroups",
      "billing/api.ts#Row", 2],
  ])("is %s", (_name, target, list, named, entry) => {
    const record = compared([edge(1, "orders/place.ts", target)]);
    expect(record[list].map(short)).toEqual([[`${attemptId}-${list === "leakGroups" ? "leak" : "use"}-1`, "billing", named, entry,
      "orders", "production", "1"]]);
    // The site keeps the target of its edge.
    expect(record[list][0]?.sites.map((site) => site.target)).toEqual([target]);
  });
});

describe("the groups and the leaky components", () => {
  test("groups the leaks by the target component, the named member, the caller component and the caller role", () => {
    const record = compared([edge(1, "reports/pdf.ts", "billing/api.ts#Row"), edge(2, "orders/place.ts", "billing/api.ts#Store.raw"),
      edge(3, "orders/place.test.ts", "billing/api.ts#Row"), edge(4, "billing/store.ts", "orders/place.ts#helper"),
      edge(5, "orders/place.ts", "billing/api.ts#Row.key"), edge(6, "reports/pdf.ts", "orders/place.ts#helper"),
      edge(7, "orders/support.ts", "billing/api.ts#Row"), edge(8, "orders/place.ts", "billing/api.ts#Row")]);
    // The test file and the file with the roles source and tests are test code of Orders, so their leaks are one group apart.
    expect(record.leakGroups.map(short)).toEqual([
      [`${attemptId}-leak-1`, "billing", "billing/api.ts#Row", 2, "orders", "production", "5 8"],
      [`${attemptId}-leak-2`, "billing", "billing/api.ts#Row", 2, "orders", "test", "3 7"],
      [`${attemptId}-leak-3`, "billing", "billing/api.ts#Row", 2, "reports", "production", "1"],
      [`${attemptId}-leak-4`, "billing", "billing/api.ts#Store.raw", 2, "orders", "production", "2"],
      [`${attemptId}-leak-5`, "orders", "orders/place.ts#helper", 5, "billing", "production", "4"],
      [`${attemptId}-leak-6`, "orders", "orders/place.ts#helper", 5, "reports", "production", "6"],
    ]);
    expect(record.leakyComponents).toEqual(["billing", "orders"]);
  });

  test("groups the uses of public members with the same rules and the IDs of the use groups", () => {
    const record = compared([edge(1, "reports/pdf.ts", "orders/place.ts#place"), edge(2, "orders/place.test.ts", "billing/api.ts#make"),
      edge(3, "reports/pdf.ts", "billing/api.ts#make"), edge(4, "orders/refund.ts", "billing/api.ts#make"),
      edge(5, "billing/gen.ts", "orders/place.ts#place")]);
    expect(record.useGroups.map(short)).toEqual([
      [`${attemptId}-use-1`, "billing", "billing/api.ts#make", 1, "orders", "production", "4"],
      [`${attemptId}-use-2`, "billing", "billing/api.ts#make", 1, "orders", "test", "2"],
      [`${attemptId}-use-3`, "billing", "billing/api.ts#make", 1, "reports", "production", "3"],
      [`${attemptId}-use-4`, "orders", "orders/place.ts#place", 4, "billing", "other", "5"],
      [`${attemptId}-use-5`, "orders", "orders/place.ts#place", 4, "reports", "production", "1"],
    ]);
    expect({ leakGroups: record.leakGroups, leakyComponents: record.leakyComponents }).toEqual({ leakGroups: [], leakyComponents: [] });
  });

  test("makes a component leaky only with a leak group from production code", () => {
    const record = compared([edge(1, "orders/place.test.ts", "billing/api.ts#Row"), edge(2, "billing/gen.ts", "orders/place.ts#helper"),
      edge(3, "reports/pdf.ts", "orders/place.ts#helper")]);
    expect(record.leakGroups.map(({ component, callerRole }) => [component, callerRole]))
      .toEqual([["billing", "test"], ["orders", "other"], ["orders", "production"]]);
    expect(record.leakyComponents).toEqual(["orders"]);
    expect(compared([edge(1, "orders/place.test.ts", "billing/api.ts#Row"), edge(2, "billing/gen.ts", "orders/place.ts#helper")])
      .leakyComponents).toEqual([]);
  });

  test("gives a site the ID, the kind and the use site of its edge, its target and its written path", () => {
    const used = edge(7, "orders/place.ts", "billing/api.ts#Row.key", null, "value");
    const [group] = compared([used]).leakGroups;
    expect(group).toEqual({ id: `${attemptId}-leak-1`, component: "billing", member: "billing/api.ts#Row", entry: 2,
      callerComponent: "orders", callerRole: "production", sites: [{ edgeRef: "call-graph-001-edge-7", kind: "value", from: used.from,
        target: "billing/api.ts#Row.key", writtenPath: null }] });
    expect(Object.keys(group ?? {})).toEqual(["id", "component", "member", "entry", "callerComponent", "callerRole", "sites"]);
    expect(Object.keys(group?.sites[0] ?? {})).toEqual(["edgeRef", "kind", "from", "target", "writtenPath"]);
  });

  // Ticket L2: a use of a public member through an implementation file is not a leak. A member of a value has no written path.
  test("puts the barrel route and the direct route to one public member in one use group, each site with its written path", () => {
    const record = compared([edge(1, "orders/place.ts", "billing/api.ts#make", "../billing/index.js"),
      edge(2, "orders/place.ts", "billing/api.ts#Store.save"), edge(3, "orders/refund.ts", "billing/api.ts#make", "../billing/api.js")]);
    expect(record.useGroups.map(({ member: named, sites }) => [named, sites.map(({ edgeRef, writtenPath }) => [edgeRef, writtenPath])]))
      .toEqual([
        ["billing/api.ts#make", [["call-graph-001-edge-1", "../billing/index.js"], ["call-graph-001-edge-3", "../billing/api.js"]]],
        ["billing/api.ts#Store", [["call-graph-001-edge-2", null]]],
      ]);
    expect({ edges: record.edges, leakGroups: record.leakGroups }).toEqual({ edges: counts({ publicUses: 3 }, 3), leakGroups: [] });
  });

  // Ticket L3: a leak of the kind type is a leak. The counts give the sites with the kind type apart, and the group is one group.
  test("counts the sites with the kind type of a group with sites of several kinds", () => {
    const record = compared([edge(1, "orders/place.ts", "billing/api.ts#Row", null, "type"),
      edge(2, "orders/place.ts", "billing/api.ts#Row.key", null, "value"), edge(3, "orders/refund.ts", "billing/api.ts#Row", null, "type"),
      edge(4, "orders/place.ts", "billing/api.ts#Row"), edge(5, "orders/place.test.ts", "billing/api.ts#Row", null, "type")]);
    expect(record.leakGroups.map(short)).toEqual([[`${attemptId}-leak-1`, "billing", "billing/api.ts#Row", 2, "orders", "production",
      "1 2 3 4"], [`${attemptId}-leak-2`, "billing", "billing/api.ts#Row", 2, "orders", "test", "5"]]);
    expect(record.leaks).toEqual(roleCounts({ production: [1, 4, 2], test: [1, 1, 1] }));
    expect(record.components.map(({ id, leaksIn, leaksOut }) => [id, leaksIn, leaksOut])).toEqual([
      ["billing", roleCounts({ production: [1, 4, 2], test: [1, 1, 1] }), roleCounts()],
      ["orders", roleCounts(), roleCounts({ production: [1, 4, 2], test: [1, 1, 1] })],
      ["reports", roleCounts(), roleCounts()],
    ]);
    expect(record.leakyComponents).toEqual(["billing"]);
  });
});

describe("the summary of each component", () => {
  test("counts the leak groups that come in and that go out and the use groups of each component, by caller role", () => {
    const record = compared([edge(1, "orders/place.ts", "billing/api.ts#Row"), edge(2, "orders/refund.ts", "billing/api.ts#Row.key"),
      edge(3, "reports/pdf.ts", "billing/api.ts#Store.raw"), edge(4, "billing/api.ts", "orders/place.ts#helper"),
      edge(5, "orders/place.ts", "billing/api.ts#make"), edge(6, "reports/pdf.ts", "billing/api.ts#Store"),
      edge(7, "reports/pdf.ts", "billing/api.ts#Store.save"), edge(8, "orders/place.test.ts", "billing/api.ts#make"),
      edge(9, "billing/gen.ts", "orders/place.ts#helper")]);
    expect(record.components.map(({ id, leaksIn, leaksOut, usesIn, publicMembers }) => ({ id, leaksIn, leaksOut, usesIn, publicMembers })))
      .toEqual([
        { id: "billing", leaksIn: roleCounts({ production: [2, 3] }), leaksOut: roleCounts({ production: [1, 1], other: [1, 1] }),
          usesIn: roleCounts({ production: [2, 3], test: [1, 1] }), publicMembers: 3 },
        { id: "orders", leaksIn: roleCounts({ production: [1, 1], other: [1, 1] }), leaksOut: roleCounts({ production: [1, 2] }),
          usesIn: roleCounts(), publicMembers: 1 },
        { id: "reports", leaksIn: roleCounts(), leaksOut: roleCounts({ production: [1, 1] }), usesIn: roleCounts(), publicMembers: 1 },
      ]);
    expect({ leaks: record.leaks, uses: record.uses }).toEqual({ leaks: roleCounts({ production: [3, 4], other: [1, 1] }),
      uses: roleCounts({ production: [2, 3], test: [1, 1] }) });
  });

  test("lists each public member without a use: a use in the component, from a file without an owner and a leak do not count",
    () => {
      const record = compared([edge(1, "orders/place.ts", "billing/api.ts#Store.raw"), edge(2, "billing/store.ts", "billing/api.ts#make"),
        edge(3, "legacy/export.ts", "billing/api.ts#make"), edge(4, "orders/refund.ts", "orders/place.ts#place")]);
      expect(record.components.map(({ id, unusedPublicMembers }) => [id, unusedPublicMembers])).toEqual([
        ["billing", ["billing/api.ts#make", "billing/api.ts#Store", "billing/store.ts#Opaque"]],
        ["orders", ["orders/place.ts#place"]],
        ["reports", ["reports/pdf.ts#render"]],
      ]);
    });

  // Ticket L3: only a site of a use group with the caller role production uses a member.
  test("gives a public member a use when a production site of a use group goes to the member or to a member that it holds", () => {
    const record = compared([edge(1, "orders/place.ts", "billing/api.ts#Store.save"), edge(2, "reports/pdf.ts", "billing/api.ts#make"),
      edge(3, "billing/store.ts", "reports/pdf.ts#render"), edge(4, "orders/place.test.ts", "billing/store.ts#Opaque"),
      edge(5, "billing/gen.ts", "orders/place.ts#place")]);
    expect(record.components.map(({ id, unusedPublicMembers }) => [id, unusedPublicMembers])).toEqual([
      ["billing", ["billing/store.ts#Opaque"]], ["orders", ["orders/place.ts#place"]], ["reports", []],
    ]);
    expect(record.useGroups.map(({ member: named, callerRole }) => [named, callerRole])).toEqual(expect.arrayContaining([
      ["billing/store.ts#Opaque", "test"], ["orders/place.ts#place", "other"]]));
  });

  // Ticket L4: the call sites of a file without an owner, and of a file that the component model does not list, are only in the total.
  test("counts the call sites of the files of each component, and each call site of the call graph record in the total", () => {
    const record = compared([]);
    expect(record.callSites).toEqual({ total: 17, unbound: 5 });
    expect(record.components.map(({ id, callSites }) => [id, callSites])).toEqual([["billing", { total: 6, unbound: 1 }],
      ["orders", { total: 5, unbound: 1 }], ["reports", { total: 1, unbound: 0 }]]);
  });
});

describe("the comparison record", () => {
  test("has the fields of the contract in their order, the attempt, the snapshot and a copy of the five inputs", () => {
    const record = compared([]);
    expect(Object.keys(record)).toEqual(["formatVersion", "attemptId", "snapshotRef", "inputs", "edges", "callSites", "leaks", "uses",
      "leakGroups", "useGroups", "unclassifiedGroups", "unownedSites", "unownedFiles", "leakyComponents", "components", "splitEvidence",
      "limits"]);
    expect({ formatVersion: record.formatVersion, attemptId: record.attemptId, snapshotRef: record.snapshotRef, inputs: record.inputs })
      .toEqual({ formatVersion: 1, ...header });
    expect(record.inputs).not.toBe(header.inputs);
    expect(Object.keys(record.edges)).toEqual(["total", "sameOwner", "publicUses", "leaks", "unclassified", "unowned", "omitted"]);
    expect(Object.keys(record.components[0] ?? {})).toEqual(["id", "leaksIn", "leaksOut", "usesIn", "publicMembers",
      "unusedPublicMembers", "callSites"]);
    expect(Object.keys(record.leaks)).toEqual(["production", "test", "other"]);
    expect(Object.keys(record.leaks.production)).toEqual(["groups", "sites", "typeSites"]);
  });

  test("gives each edge of the record one class, and the number of the edges that the call graph record omits", () => {
    const record = compared(edgesFrom("orders/place.ts", "billing/api.ts#make", "billing/api.ts#Row", "billing/api.ts#Maybe",
      "orders/refund.ts#refund", "legacy/export.ts#exportRow", "billing/api.ts#Row.key", "billing/api.ts#local"), { omittedEdges: 12 });
    expect(record.edges).toEqual(counts({ sameOwner: 1, publicUses: 1, leaks: 2, unclassified: 2, unowned: 1 }, 7, 12));
  });

  test("gives the same bytes for the same inputs", () => {
    const edges = edgesFrom("orders/place.ts", "billing/api.ts#make", "billing/api.ts#Row", "billing/api.ts#Store.save",
      "legacy/export.ts#run", "billing/api.ts#Maybe");
    expect(JSON.stringify(compared(edges))).toBe(JSON.stringify(compared(edges)));
  });

  test("says what the comparison shows and does not show", () => {
    const text = compared([]).limits.join("\n");
    for (const fact of [/puts each edge of the call graph record in one class/, /leak against the proposed interface of a worker, and not a rule violation/,
      /A file with the Stage 1 role tests has the role test/, /production source file of the scope list has the role production/,
      /Each other file has the role other/, /Each group has one caller component and one caller role/,
      /Only a leak group with the caller role production makes its component leaky/, /A leak of the kind type is a leak/,
      /counts .* sites with the kind type apart/,
      /leak list has only the uses that the call graph bound, whose two files have an owner and whose named member is internal/,
      /record lists each edge that is not a use in one component/, /cannot compare a call site that the call graph did not bind/,
      /call graph is static/, /leak list is a lower limit/, /use through an inferred type has no edge/,
      /public member has a use when a site of a use group goes to the member or to a member that it holds/,
      /Only a use group with the caller role production counts/, /keeps the written path of its edge/,
      /split evidence counts the edges of the call graph for each split candidate/, /does not decide that a split is useful/,
      // Ticket L6 adds the limit of the split evidence of ticket L5: a part of files that other code starts only as commands.
      /call graph has no edge for the start of a process/, /that is not evidence that the part needs no other part/])
      expect(text).toMatch(fact);
  });

  // Each component calls each member of the next component 20 times: 2,500 public members and 2,500 internal members. Each
  // component is a split candidate, and the target file of each edge is in a part.
  test("compares 100,000 edges with 5,000 members of 50 components and 50 split candidates in a short time", () => {
    const owners = Array.from({ length: 50 }, (_item, index) => `part-${index}`);
    const model = owners.flatMap((owner) => Array.from({ length: 100 }, (_item, index) =>
      ({ id: `${owner}/code.ts#member${index}`, component: owner, class: index % 2 === 0 ? "public" : "internal", entry: index % 2 + 1,
        inherited: false } satisfies InterfaceModelMember)));
    const edges = Array.from({ length: 100_000 }, (_item, index) => edge(index + 1, `${owners[index % 50] as string}/code.ts`,
      `${owners[(index + 1) % 50] as string}/code.ts#member${Math.floor(index / 50) % 100}.run`));
    const paths = owners.map((owner) => `${owner}/code.ts`);
    const began = performance.now();
    const record = new ComparisonBuilder({ header, components: owners, files: owners.map((owner, index) =>
      ({ path: paths[index] as string, owner, reason: null })), scope: paths.map((path) => ({ path, roles: [], noteRequired: true })),
    members: model, graph: { edges, omittedEdges: 0, coverage: [] }, splitCandidates: owners.map((owner) => ({ component: owner,
      parts: [{ name: "code", paths: [`${owner}/code.ts`] }, { name: "other", paths: [`${owner}/other.ts`] }] })) }).record();
    expect(performance.now() - began).toBeLessThan(3_000);
    expect(record.edges).toEqual(counts({ publicUses: 50_000, leaks: 50_000 }, 100_000));
    expect([record.leakGroups.length, record.useGroups.length, record.leakyComponents.length]).toEqual([2_500, 2_500, 50]);
    expect([record.splitEvidence.length, record.splitEvidence[1]?.parts[0]?.users]).toEqual([50, [{ component: "part-0", edges: 2_000 }]]);
  });
});

describe("the message of comparison collect", () => {
  const path = `evidence/${attemptId}/comparison.json`;
  // A record with the counts of the edges, the call sites, the leaks, the leak groups, the use groups and the leaky components.
  const numbered = (fields: Partial<Comparison>, groups: [leakGroups: number, useGroups: number]): Comparison => ({ ...compared([]),
    ...fields, leakGroups: Array.from({ length: groups[0] }) as ComparisonGroup[],
    useGroups: Array.from({ length: groups[1] }) as ComparisonGroup[] });

  // comparison-splits.test.ts has the numbers of the fourth line.
  test("prints four lines: the edges in each class, the leaks by caller role with the leaky components, what it did not compare, " +
    "and the split candidates", () => {
    expect(savedMessage(path, numbered({ edges: counts({ sameOwner: 2, publicUses: 8, leaks: 5, unowned: 1 }, 16),
      callSites: { total: 30, unbound: 1 }, leaks: roleCounts({ production: [2, 4, 1], test: [1, 1] }), leakyComponents: ["billing"] },
    [3, 6]))).toBe([`Saved ${path} with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members in 6 use groups, 2 uses in one ` +
      "component, 0 unclassified uses and 1 unowned use.",
    "Leaks by caller role: production 4, test 1, other 0. Leaks of the kind type: 1. Leaky components: 1 of 3.",
    "Not compared: 1 of 30 call sites that the call graph did not bind, and 0 edges that the call graph record omits.",
    "Split candidates: 0. Candidates without an edge between their parts: 0."].join("\n"));
  });

  test("adds the type sites of each caller role, and names one call site and one edge in the singular", () => {
    expect(savedMessage(path, numbered({ edges: counts({ sameOwner: 1, publicUses: 1, leaks: 3, unclassified: 1, unowned: 1 }, 7, 1),
      callSites: { total: 1, unbound: 0 }, leaks: roleCounts({ production: [1, 1, 1], test: [1, 1, 1], other: [1, 1, 1] }),
      leakyComponents: components.slice(0, 2) }, [1, 1]))).toBe([`Saved ${path} with 7 edges: 3 leaks in 1 leak group, 1 use of public ` +
      "members in 1 use group, 1 use in one component, 1 unclassified use and 1 unowned use.",
    "Leaks by caller role: production 1, test 1, other 1. Leaks of the kind type: 3. Leaky components: 2 of 3.",
    "Not compared: 0 of 1 call site that the call graph did not bind, and 1 edge that the call graph record omits.",
    "Split candidates: 0. Candidates without an edge between their parts: 0."].join("\n"));
  });
});
