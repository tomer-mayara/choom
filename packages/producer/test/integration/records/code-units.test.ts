import { describe, expect, test } from "bun:test";
import { checkBaselineDocument } from "../../../src/record-baseline.ts";

// The producer profile of a version 5 baseline, whose symbol selectors divide a
// file. The checks run the shared baseline rules of @choom/baseline-model, so this
// is an integration suite.
type Fields = Record<string, unknown>;
interface Membership { paths: string[]; symbols?: { path: string; symbol: string }[] }

const proposed = (value: unknown): Fields => ({ value, status: "proposed", evidenceRefs: ["launch"] });
const component = (id: string, membership: Membership): Fields => ({ id, name: id, purpose: proposed(`Own the ${id} code.`),
  membership: proposed(membership), groupingReason: proposed("Reviewed source.") });
const computePrice = { path: "src/billing.ts", symbol: "computePrice" };

// A version 5 baseline: billing owns src/billing.ts by its path, and pricing names computePrice in it.
function baseline(pricing: Membership = { paths: [], symbols: [computePrice] }, billingSymbols: Membership["symbols"] = []): Fields {
  return { formatVersion: 5, id: "base-1", parentId: null, interfaces: [], resources: [], rules: [],
    components: [component("billing", { paths: ["src/billing.ts"], symbols: billingSymbols }), component("pricing", pricing)] };
}

describe("the producer profile of a version 5 baseline", () => {
  test("accepts a component that owns only symbols", () => {
    expect(checkBaselineDocument(baseline()).components.map((item) => item.id)).toEqual(["billing", "pricing"]);
  });

  test("accepts one symbol name in two files with two owners", () => {
    const pricing = { paths: [], symbols: [{ path: "src/pricing.ts", symbol: "computePrice" }] };
    expect(() => checkBaselineDocument(baseline(pricing, [computePrice]))).not.toThrow();
  });

  test.each<[string, Fields, string]>([
    ["a component with no paths and no symbols", baseline({ paths: [], symbols: [] }),
      "Component pricing has no membership paths or symbols. The producer needs at least one path or symbol for each component."],
    ["two components that name one symbol", baseline(undefined, [computePrice]),
      "The symbol computePrice of src/billing.ts has two owners: billing and pricing. A symbol has one direct owner."],
    ["a version 7 baseline", { ...baseline(), formatVersion: 7 }, "The producer writes baseline formatVersion 1, 2, 3, 4, 5 or 6, not 7."],
  ])("refuses %s", (_name, value, message) => {
    expect(() => checkBaselineDocument(value)).toThrow(new Error(message));
  });
});
