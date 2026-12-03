import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { type ListMember, ReviewListBuilder, type ReviewListSources, savedListMessage, savedReviewList }
  from "../../src/comparison-review-list.ts";
import type { Comparison, ComparisonReviewList } from "../../src/generated/contracts.ts";
import { compared, edge } from "../support/comparison-sources.ts";

// The review list of the leak review (CR-006, pass 5, ticket L6) from comparisons of the small
// model of comparison-sources.ts: the members Row and Store.raw of billing/api.ts and the member
// helper of orders/place.ts are internal. Each group of the list copies its leak group, the file
// and the declarations of the member from the surface inventory, the reason of the entry of the
// interface model, and the path, the line, the declaration and the kind of each site. The
// builder refuses a surface inventory without the member, and comparison check reads the saved
// list with its form.
const listContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComparisonReviewList.json" });
const refs = { surface: "interfaces-001-file@surface.json", interfaceModel: "interfaces-001-file@interface-model.json",
  componentModel: "components-001-file@component-model.json" };
const notSurface = `The record ${refs.surface} is not the surface inventory of the interface model ${refs.interfaceModel}.`;
const notModel = `The record ${refs.interfaceModel} is not an interface model of the component model ${refs.componentModel}.`;
// The reason of each entry of the classification of the small model, from 1.
const reasons = ["Makes things.", "Shows the stored rows.", "Not decided.", "Places orders.", "Helps place.", "Renders."];
const classification = reasons.map((reason, index) => ({ members: [`entry-${index + 1}`], class: "public", reason }));
// The members of the surface inventory with internal classes, with the lines and the signatures of their declarations.
const members = new Map<string, ListMember>([
  ["billing/api.ts#Row", { path: "billing/api.ts", declarations: [{ kind: "interface", lines: [3, 6], signature: null }] }],
  ["billing/api.ts#Store.raw", { path: "billing/api.ts", declarations: [
    { kind: "method", lines: [12, 12], signature: "raw(): Row[]" }, { kind: "method", lines: [13, 15], signature: "raw(id: string): Row[]" }] }],
  ["orders/place.ts#helper", { path: "orders/place.ts", declarations: [{ kind: "variable", lines: [20, 22], signature: "helper()" }] }],
]);
const sources: ReviewListSources = { members, classification, refs };
// Three leak groups: Row and Store.raw from production code of orders, and Row from the test file of orders.
const comparison: Comparison = compared([edge(1, "orders/place.ts", "billing/api.ts#Row.key", null, "value"),
  edge(2, "orders/place.ts", "billing/api.ts#Store.raw"), edge(3, "orders/place.test.ts", "billing/api.ts#Row", "../billing/api.js", "type"),
  edge(4, "orders/place.ts", "billing/api.ts#Row", "../billing/api.js", "type")]);
const listOf = (changed: Partial<ReviewListSources> = {}, record: Comparison = comparison): ComparisonReviewList =>
  new ReviewListBuilder({ ...sources, ...changed }).list(record);

describe("the review list", () => {
  test("has each leak group of the comparison record in its order, with the declarations, the reason and the sites", () => {
    const list = listOf();
    expect(listContract(list)).toBe(true);
    expect(comparison.leakGroups.map(({ id, member, callerRole }) => [id, member, callerRole])).toEqual([
      ["comparison-001-leak-1", "billing/api.ts#Row", "production"], ["comparison-001-leak-2", "billing/api.ts#Row", "test"],
      ["comparison-001-leak-3", "billing/api.ts#Store.raw", "production"]]);
    expect(list).toEqual({ formatVersion: 1, attemptId: "comparison-001", snapshotRef: "snapshot-check", groups: [
      { id: "comparison-001-leak-1", component: "billing", member: "billing/api.ts#Row", path: "billing/api.ts",
        declarations: [{ kind: "interface", lines: [3, 6], signature: null }], entry: 2, reason: "Shows the stored rows.",
        callerComponent: "orders", callerRole: "production", sites: [{ path: "orders/place.ts", line: 1, declaration: "run", kind: "value" },
          { path: "orders/place.ts", line: 4, declaration: "run", kind: "type" }] },
      { id: "comparison-001-leak-2", component: "billing", member: "billing/api.ts#Row", path: "billing/api.ts",
        declarations: [{ kind: "interface", lines: [3, 6], signature: null }], entry: 2, reason: "Shows the stored rows.",
        callerComponent: "orders", callerRole: "test", sites: [{ path: "orders/place.test.ts", line: 3, declaration: "run", kind: "type" }] },
      { id: "comparison-001-leak-3", component: "billing", member: "billing/api.ts#Store.raw", path: "billing/api.ts",
        declarations: [{ kind: "method", lines: [12, 12], signature: "raw(): Row[]" },
          { kind: "method", lines: [13, 15], signature: "raw(id: string): Row[]" }], entry: 2, reason: "Shows the stored rows.",
        callerComponent: "orders", callerRole: "production", sites: [{ path: "orders/place.ts", line: 2, declaration: "run", kind: "call" }] },
    ], limits: [
      "The list has each leak group of comparison.json of this attempt, in its order.",
      "The declarations of a member come from the surface inventory of the frozen model. The reason comes from the entry of the " +
        "interface model that gives the member the class internal.",
      "A site has the line where the use starts. comparison.json has the columns and the edge of each site.",
      "The list has no use that the leak list does not have. comparison.json has the unowned uses, the unclassified uses and the " +
        "number of the call sites that the call graph did not bind.",
    ] });
  });

  test("gives each group the fields of the contract in their order, and a site without a declaration the declaration null", () => {
    const site = edge(5, "billing/api.ts", "orders/place.ts#helper");
    const list = listOf({}, compared([{ ...site, from: { ...site.from, symbol: null, declaration: null } }]));
    expect(Object.keys(list.groups[0] ?? {})).toEqual(["id", "component", "member", "path", "declarations", "entry", "reason",
      "callerComponent", "callerRole", "sites"]);
    expect(list.groups.map(({ member, entry, reason, sites }) => ({ member, entry, reason, sites }))).toEqual([{
      member: "orders/place.ts#helper", entry: 5, reason: "Helps place.",
      sites: [{ path: "billing/api.ts", line: 5, declaration: null, kind: "call" }] }]);
  });

  test("has no group when the comparison record has no leak group", () => {
    expect(listOf({}, compared([edge(1, "orders/place.ts", "billing/api.ts#make")])).groups).toEqual([]);
  });

  test.each<[string, Partial<ReviewListSources>, string]>([
    ["a surface inventory without the member", { members: new Map([...members].filter(([id]) => id !== "billing/api.ts#Store.raw")) },
      notSurface],
    ["a member without a declaration", { members: new Map([...members, ["billing/api.ts#Row", { path: "billing/api.ts", declarations: [] }]]) },
      notSurface],
    ["a declaration without a kind", { members: new Map([...members, ["billing/api.ts#Row", { path: "billing/api.ts",
      declarations: [{ lines: [3, 6], signature: null }] }]]) }, notSurface],
    ["an entry of the classification without a reason", { classification: classification.map(({ reason: _reason, ...entry }) => entry) },
      notModel],
    ["a classification without the entry of the member", { classification: classification.slice(0, 1) }, notModel],
  ])("refuses %s", (_name, changed, message) => {
    expect(() => listOf(changed)).toThrow(message);
  });
});

describe("the saved review list that comparison check reads", () => {
  const ids = { attemptId: "comparison-001", snapshotRef: "snapshot-check" };
  const saved = (): Record<string, unknown> => JSON.parse(JSON.stringify(listOf())) as Record<string, unknown>;
  const withGroup = (change: (group: Record<string, unknown>) => unknown) => (list: Record<string, unknown>): unknown =>
    ({ ...list, groups: (list.groups as Record<string, unknown>[]).map((group, index) => (index === 0 ? change(group) : group)) });

  test("reads the review list of the attempt", () => {
    expect(savedReviewList(saved(), ids)).toEqual(listOf());
  });

  test.each<[string, (list: Record<string, unknown>) => unknown]>([
    ["of another attempt", (list) => ({ ...list, attemptId: "comparison-002" })],
    ["of another snapshot", (list) => ({ ...list, snapshotRef: "snapshot-other" })],
    ["with another field", (list) => ({ ...list, proposals: [] })],
    ["without limits", ({ limits: _limits, ...list }) => list],
    ["with two groups with one ID", (list) => ({ ...list, groups: [(list.groups as unknown[])[0], (list.groups as unknown[])[0]] })],
    ["with a group without a site", withGroup((group) => ({ ...group, sites: [] }))],
    ["with a group without a declaration", withGroup((group) => ({ ...group, declarations: [] }))],
    ["with a declaration whose first line is after its last line", withGroup((group) => ({ ...group,
      declarations: [{ kind: "interface", lines: [6, 3], signature: null }] }))],
    ["with a site of another kind", withGroup((group) => ({ ...group, sites: [{ path: "a.ts", line: 1, declaration: null, kind: "read" }] }))],
    ["with a group of another caller role", withGroup((group) => ({ ...group, callerRole: "tests" }))],
    ["that is not a mapping", () => [saved()]],
  ])("refuses a list %s", (_name, change) => {
    expect(savedReviewList(change(saved()), ids)).toBeUndefined();
  });
});

describe("the line of comparison collect for the review list", () => {
  test("names the file and the number of leak groups for each caller role", () => {
    expect(savedListMessage("evidence/comparison-001/leak-groups.json", listOf())).toBe("Saved evidence/comparison-001/" +
      "leak-groups.json with 3 leak groups: 2 from production code, 1 from test code and 0 from other code.");
  });

  test("has the singular for one leak group, and the plural for no leak group", () => {
    const one = listOf({}, compared([edge(1, "billing/gen.ts", "orders/place.ts#helper")]));
    expect(savedListMessage("leak-groups.json", one)).toBe("Saved leak-groups.json with 1 leak group: 0 from production code, 0 from " +
      "test code and 1 from other code.");
    expect(savedListMessage("leak-groups.json", { ...one, groups: [] })).toBe("Saved leak-groups.json with 0 leak groups: 0 from " +
      "production code, 0 from test code and 0 from other code.");
  });
});
