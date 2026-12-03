import { describe, expect, test } from "bun:test";
import type { BaselineDecision, BaselineDecisionValue } from "@choom/baseline-model/contracts";
import { checkBaselineDocument, type VersionDecisions } from "../../../src/record-baseline.ts";

// The statements of a baseline in the producer's checks of a baseline document, and
// the statement names in their messages. The checks run the shared baseline rules
// of @choom/baseline-model, so this is an integration suite.
type Fields = Record<string, unknown>;

const proposed = (value: unknown): Fields => ({ value, status: "proposed", evidenceRefs: ["launch"] });
const entryPath = "orders-api.documentation.entries.list-orders";
// Every statement of the fixture, in the order of the baseline.
const statementNames = ["cli.purpose", "cli.membership", "cli.groupingReason", "cli.parent", "http.purpose", "http.membership",
  "http.groupingReason", "orders-api.owner", "orders-api.publicAccess", "orders-api.allowedConsumers", "orders-api.promises",
  "orders-api.documentation.summary", `${entryPath}.kind`, `${entryPath}.description`, `${entryPath}.signature`,
  `${entryPath}.interaction`, `${entryPath}.examples.all.content`, `${entryPath}.examples.empty.content`, "orders.identity",
  "orders.owner", "orders.accessRules", "only-http.subject", "only-http.expected", "only-http.check"];

// A version 2 baseline with a component parent, one documented interface, a resource and a rule.
function documentedBaseline(): Fields {
  const component = (id: string, file: string): Fields => ({ id, name: id.toUpperCase(), purpose: proposed(`Run ${file}.`),
    membership: proposed({ paths: [file] }), groupingReason: proposed("One file.") });
  return {
    formatVersion: 2, id: "base-1", parentId: null,
    components: [{ ...component("cli", "cli.ts"), parent: proposed(null) }, component("http", "http.ts")],
    interfaces: [{ id: "orders-api", name: "Orders API", owner: proposed("http"), publicAccess: proposed(["GET /orders"]),
      allowedConsumers: proposed(["cli"]), promises: proposed({ behavior: "List orders.", data: "Orders.", errors: "Errors.",
        lifecycle: "Active." }),
      documentation: { summary: proposed("Order operations."), sourceNotes: [], entries: [{ id: "list-orders",
        name: "List orders", accessPoint: "GET /orders", kind: proposed("function"), description: proposed("Return the orders."),
        signature: proposed("listOrders(): Order[]"),
        interaction: proposed({ input: "None.", success: "The orders.", failures: "Errors.", effects: "None." }),
        examples: [{ id: "all", name: "All orders", basis: "illustrative", content: proposed({ text: "listOrders()" }) },
          { id: "empty", name: "No orders", basis: "illustrative", content: proposed({ text: "listOrders() // []" }) }] }] } }],
    resources: [{ id: "orders", name: "Orders", identity: proposed("The order table."), owner: proposed("http"),
      accessRules: proposed("Only http writes.") }],
    rules: [{ id: "only-http", name: "Only HTTP", subject: proposed({ component: "http" }), expected: proposed({ writes: "orders" }),
      check: proposed({ method: "review" }) }],
  };
}

// The statement that a name such as orders-api.documentation.entries.list-orders.kind gives.
function statementOf(baseline: Fields, name: string): Fields {
  const [itemId, ...path] = name.split(".");
  let value: unknown = (["components", "interfaces", "resources", "rules"] as const)
    .flatMap((key) => baseline[key] as Fields[]).find((item) => item.id === itemId);
  for (let index = 0; index < path.length; index++) {
    const key = path[index] ?? "";
    const fields = value as Fields;
    if (key !== "entries" && key !== "examples") value = fields[key];
    else {
      const id = path[++index];
      value = (fields[key] as Fields[]).find((item) => item.id === id);
    }
  }
  if (value === undefined) throw new Error(`The fixture has no statement ${name}.`);
  return value as Fields;
}

function accept(baseline: Fields, names: readonly string[]): Fields {
  for (const name of names) Object.assign(statementOf(baseline, name), { status: "accepted", acceptanceRef: "decisions-001" });
  return baseline;
}

// A first version has no parent, and publication accepts no intent in it.
describe("the statuses of a first version", () => {
  test.each(statementNames.map((name, index) => [name, index] as const))(
    "names %s when it and every later statement are accepted", (name, index) => {
      const input = accept(documentedBaseline(), statementNames.slice(index));
      expect(() => checkBaselineDocument(input)).toThrow(new Error(`Only proposed intent is supported: ${name}`));
    });

  test("accepts a baseline whose statements are all proposed", () => {
    expect(() => checkBaselineDocument(documentedBaseline())).not.toThrow();
  });
});

// The producer profile runs before the shared baseline rules, and the display
// limits of the viewer run after them. A message of the shared rules names the
// path and the item that it is in.
const component = (baseline: Fields, id: string): Fields => statementOf(baseline, id);
const firstVersionCases: [string, (baseline: Fields) => void, string][] = [
  ["a baseline with a parent version", (baseline) => { baseline.parentId = "base-0"; }, "Expected a first proposed baseline."],
  ["a baseline with no components", (baseline) => { baseline.components = []; },
    "The baseline has no components. The producer needs at least one component."],
  ["a component with a null purpose", (baseline) => { Object.assign(statementOf(baseline, "cli.purpose"), { value: null }); },
    "Component cli has no purpose. The producer needs a purpose for each component."],
  ["a component with a null grouping reason", (baseline) => {
    Object.assign(statementOf(baseline, "http.groupingReason"), { value: null });
  }, "Component http has no grouping reason. The producer needs a grouping reason for each component."],
  ["a component with no membership paths", (baseline) => { statementOf(baseline, "http.membership").value = { paths: [] }; },
    "Component http has no membership paths. The producer needs at least one path for each component."],
  ["a cycle of component parents", (baseline) => {
    component(baseline, "cli").parent = proposed("http");
    component(baseline, "http").parent = proposed("cli");
  }, "The baseline is invalid at components.0.parent.value (component cli): Component parents must not form a cycle."],
  ["a glob membership selector", (baseline) => { statementOf(baseline, "cli.membership").value = { paths: ["*.ts"] }; },
    "The baseline is invalid at components.0.membership.value.paths.0 (component cli): " +
    "Expected a safe relative path or a subtree ending in '/**'."],
  ["a documentation entry with an access point that the interface does not record", (baseline) => {
    statementOf(baseline, entryPath).accessPoint = "POST /orders";
  }, "The baseline is invalid at interfaces.0.documentation.entries.0.accessPoint (interface orders-api): " +
    "Entry access must match this interface's recorded access."],
  ["more than 500 architecture records", (baseline) => {
    (baseline.rules as Fields[]).push(...Array.from({ length: 496 }, (_, index) => ({ id: `rule-${index}`, name: "Rule",
      subject: proposed(null), expected: proposed(null), check: proposed(null) })));
  }, "Baseline exceeds the 500-record display limit."],
  ["more than 16 component levels", (baseline) => {
    (baseline.components as Fields[]).push(...Array.from({ length: 17 }, (_, index) => ({ id: `level-${index}`, name: "Level",
      purpose: proposed("Group the level."), membership: proposed({ paths: [`level-${index}/**`] }),
      groupingReason: proposed("One level."), ...(index > 0 ? { parent: proposed(`level-${index - 1}`) } : {}) })));
  }, "Baseline exceeds the 16-parent-level display limit."],
];

describe("the producer profile, the shared rules and the display limits of a first version", () => {
  test.each(firstVersionCases)("refuse %s", (_name, change, message) => {
    const input = documentedBaseline();
    change(input);
    expect(() => checkBaselineDocument(input)).toThrow(new Error(message));
  });
});

// A next version is made from a saved decision record of the run. Its accepted
// statements name that record, and the record decides each of them.
describe("the statuses of a next version", () => {
  const recordPath = "decisions/decisions-001.yaml";
  const recordSha256 = "0123456789abcdef".repeat(4);
  const acceptAll = statementNames.map((name): BaselineDecision => {
    const [itemId = "", ...field] = name.split(".");
    return { action: "accept", itemId, field: field.join(".") };
  });

  // The documented baseline as the next version of base-1, with the named statements accepted.
  function nextVersion(names: readonly string[], change: Fields = {}): Fields {
    return { ...accept(documentedBaseline(), names), id: "base-1-decisions-001", parentId: "base-1", ...change };
  }

  // The decision record that the version record links, and the record that the run holds.
  function decisionRecord(entries: BaselineDecision[], savedSha256 = recordSha256): VersionDecisions {
    return { link: { id: "decisions-001", path: recordPath, sha256: recordSha256 }, saved: { sha256: savedSha256, decisions: {
      formatVersion: 1, id: "decisions-001", baselineRef: "base-1", baselineDigest: "f".repeat(64),
      decider: { name: "Ada Example", kind: "human" }, decidedAt: "2026-11-15T10:30:00Z", entries } } };
  }

  test("accepts accepted statements that the decision record accepts, and keeps the others proposed", () => {
    const decided = statementNames.filter((_name, index) => index % 2 === 0);
    const version = checkBaselineDocument(nextVersion(decided), decisionRecord(acceptAll.filter((_entry, index) => index % 2 === 0)));
    expect(statementNames.map((name) => statementOf(version as unknown as Fields, name).status))
      .toEqual(statementNames.map((name) => (decided.includes(name) ? "accepted" : "proposed")));
  });

  test("accepts a corrected statement that has the new value of its correction, and refuses another value", () => {
    const corrected = (newValue: BaselineDecisionValue): BaselineDecision[] =>
      [{ action: "correct", itemId: "http", field: "purpose", oldValue: "Run the server.", newValue }];
    const input = nextVersion(["http.purpose"]);
    expect(() => checkBaselineDocument(input, decisionRecord(corrected("Run http.ts.")))).not.toThrow();
    expect(() => checkBaselineDocument(input, decisionRecord(corrected("Run the server.")))).toThrow(new Error(
      `http.purpose is accepted, but its value is not the new value of its correction in ${recordPath}.`));
  });

  test("refuses an accepted statement that names another decision record", () => {
    const input = nextVersion(["cli.purpose"]);
    Object.assign(statementOf(input, "cli.purpose"), { acceptanceRef: "decisions-002" });
    expect(() => checkBaselineDocument(input, decisionRecord(acceptAll))).toThrow(new Error(
      `cli.purpose is accepted with the acceptanceRef decisions-002, but the version is made from the decision record ${recordPath}.`));
  });

  test("refuses an accepted statement that the decision record does not decide", () => {
    const input = nextVersion(["cli.purpose", "orders.owner"]);
    expect(() => checkBaselineDocument(input, decisionRecord(acceptAll.slice(0, 1)))).toThrow(new Error(
      `orders.owner is accepted, but the decision record ${recordPath} has no entry for it.`));
  });

  test("refuses a saved decision record whose SHA-256 is not the one that the version record gives", () => {
    const changed = "f".repeat(64);
    expect(() => checkBaselineDocument(nextVersion(["cli.purpose"]), decisionRecord(acceptAll, changed))).toThrow(new Error(
      `The decision record ${recordPath} changed after the version was made: its SHA-256 is ${changed}, ` +
      `but the version record gives ${recordSha256}.`));
  });

  test.each([["another baseline", "base-0"], ["no baseline", null]])(
    "refuses a version whose parent is %s, not the baseline of its decision record", (_name, parentId) => {
      expect(() => checkBaselineDocument(nextVersion(["cli.purpose"], { parentId }), decisionRecord(acceptAll))).toThrow(new Error(
        `The next version names ${JSON.stringify(parentId)} as its parent, but the decision record ${recordPath} is for ` +
        "the baseline base-1."));
    });

  test("refuses a version whose ID is the ID of an item, because the baseline ID is reserved", () => {
    const input = nextVersion(["cli.purpose"], { id: "orders-api" });
    expect(() => checkBaselineDocument(input, decisionRecord(acceptAll))).toThrow(new Error(
      "The ID orders-api of the version is also the ID of the interface orders-api. The baseline ID is reserved. " +
      "Use another decision record ID."));
  });
});
