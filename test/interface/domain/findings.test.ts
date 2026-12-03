import { expect, expectTypeOf, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import type { z } from "zod";
import contracts from "../../../cookbook/interfaces/generated/contracts.schema.json";
import { findingsSchema } from "@choom/baseline-model/findings";
import type { Findings } from "@choom/baseline-model/contracts";
import { fixtureItem as item } from "../../support/baseline-fixtures.ts";
import { copies, findingsFixture, selectWrongOwner, unboundReasons } from "../../support/findings-fixtures.ts";

// The findings contract (CR-006, ticket S1): the generated structural schema and
// the runtime schema of @choom/baseline-model accept and refuse the same shapes.
// The runtime schema also owns the UTF-8 byte limits and the 4 MiB text budget.
// The rules of the references need the baseline, so validateFindings checks them
// after the schema, and neither schema here checks them.
const structure = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }))
  .compile({ $ref: "Findings.json" });
type Change = (findings: Findings) => void;

function changed(change: Change): unknown {
  const input = structuredClone(findingsFixture().findings);
  change(input);
  return input;
}

const group = (findings: Findings) => item(findings.leakGroups);
const part = (findings: Findings) => item(item(findings.splitCandidates).parts);

test("the runtime schema returns the generated findings contract", () => {
  expectTypeOf<z.output<typeof findingsSchema>>().toEqualTypeOf<Findings>();
});

test.each<[string, Change]>([
  ["without a change", () => {}],
  ["with a change-owner proposal", selectWrongOwner],
  ["with empty lists", (value) => {
    Object.assign(value, { components: [], splitCandidates: [], leakGroups: [], proposals: [], limits: [] });
  }],
  ["with each caller role, site kind and selection", (value) => {
    Object.assign(group(value), { callerRole: "other", selection: "unclear", publicMember: null, sites: ["call", "new", "jsx", "type",
      "value"].map((kind, line) => ({ path: "src/orders/orders.ts", line: line + 1, kind })), siteCount: 5 });
  }],
  ["with 100 sites and exact UTF-8 limits", (value) => {
    Object.assign(group(value), { siteCount: 100, sites: copies(item(group(value).sites), 100), explanation: "é".repeat(8192),
      member: "é".repeat(2048) });
  }],
  ["with the largest safe count", (value) => { value.coverage.edges.omitted = Number.MAX_SAFE_INTEGER; }],
  ["with unbound call sites of each reason", (value) => {
    value.coverage.unboundReasons = unboundReasons.map((reason, index) => ({ reason, sites: index }));
  }],
])("a findings record conforms at both boundaries %s", (_name, change) => {
  const input = changed(change);
  expect(structure(input)).toBe(true);
  expect<unknown>(findingsSchema.parse(input)).toEqual(input);
});

test.each<[string, Change]>([
  ["format version 2", (value) => { Object.assign(value, { formatVersion: 2 }); }],
  ["another kind", (value) => { Object.assign(value, { kind: "architecture-discovery" }); }],
  ["a baseline reference that is not an ID", (value) => { value.baselineRef = "Baseline 1"; }],
  ["a digest with capital letters", (value) => { value.baselineDigest = "0123456789ABCDEF".repeat(4); }],
  ["no digest", (value) => { Reflect.deleteProperty(value, "baselineDigest"); }],
  ["an unknown top-level field", (value) => { Object.assign(value, { notes: [] }); }],
  ["a leak group with another field", (value) => { Object.assign(group(value), { reviewer: "worker-1" }); }],
  ["a blank explanation", (value) => { group(value).explanation = " \n"; }],
  ["a reference of 4,097 characters", (value) => { group(value).member = "m".repeat(4097); }],
  ["a text of 16,385 characters", (value) => { group(value).explanation = "x".repeat(16_385); }],
  ["a site count of 0", (value) => { group(value).siteCount = 0; }],
  ["a line of 0", (value) => { item(group(value).sites).line = 0; }],
  ["a negative count", (value) => { value.coverage.files.withoutOwner = -1; }],
  ["a count that is not a whole number", (value) => { value.coverage.members.public = 1.5; }],
  ["a count above the safe integer range", (value) => { value.coverage.edges.omitted = 2 ** 53; }],
  ["a leak group without a site", (value) => { group(value).sites = []; }],
  ["a leak group with 101 sites", (value) => { group(value).sites = copies(item(group(value).sites), 101); }],
  ["a split candidate with one part", (value) => { item(value.splitCandidates).parts.pop(); }],
  ["a part without a path", (value) => { part(value).paths = []; }],
  ["a proposal without a leak group", (value) => { item(value.proposals).groupRefs = []; }],
  ["a proposal of another kind", (value) => { Object.assign(item(value.proposals), { kind: "split" }); }],
  ["an owner that is not caller or member", (value) => { Object.assign(group(value), { owner: "nobody" }); }],
  ["a site of another kind", (value) => { Object.assign(item(group(value).sites), { kind: "import" }); }],
  ["a caller role tests", (value) => { Object.assign(group(value), { callerRole: "tests" }); }],
  ["5,001 leak groups", (value) => { value.leakGroups = copies(group(value), 5_001); }],
  ["101 limit texts", (value) => { value.limits = Array.from({ length: 101 }, (_, index) => `Limit ${index}.`); }],
  // Ticket S4: exactly one entry for each of the six reasons of an unbound call site.
  ["no unboundReasons", (value) => { Reflect.deleteProperty(value.coverage, "unboundReasons"); }],
  ["five entries in unboundReasons", (value) => { value.coverage.unboundReasons.pop(); }],
  ["seven entries in unboundReasons", (value) => { value.coverage.unboundReasons.push({ reason: "computed-member", sites: 0 }); }],
  ["a reason that the call graph does not give", (value) => { Object.assign(item(value.coverage.unboundReasons), { reason: "eval" }); }],
  ["a negative number of unbound call sites of a reason", (value) => { item(value.coverage.unboundReasons).sites = -1; }],
  ["an entry of unboundReasons with another field", (value) => { Object.assign(item(value.coverage.unboundReasons), { saved: 1 }); }],
])("both boundaries refuse %s", (_name, change) => {
  const input = changed(change);
  expect(structure(input)).toBe(false);
  expect(findingsSchema.safeParse(input).success).toBe(false);
});

test.each<[string, Change]>([
  ["a reference of 4,098 UTF-8 bytes in 2,049 characters", (value) => { item(group(value).sites).path = "é".repeat(2049); }],
  ["a text of 16,386 UTF-8 bytes in 8,193 characters", (value) => { item(value.splitCandidates).reason = "é".repeat(8193); }],
  ["more than 4 MiB of text values", (value) => {
    value.leakGroups = copies(group(value), 263).map((copy) => ({ ...copy, explanation: "x".repeat(16_000) }));
  }],
])("the runtime boundary owns the limit: it refuses %s", (_name, change) => {
  const input = changed(change);
  expect(structure(input)).toBe(true);
  expect(findingsSchema.safeParse(input).success).toBe(false);
});
