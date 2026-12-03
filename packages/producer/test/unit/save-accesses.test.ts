import { describe, expect, test } from "bun:test";
import { baselineSchema } from "@choom/baseline-model";
import type { BoundaryAccess, BoundaryAccessKind } from "@choom/baseline-model/contracts";
import type { CallGraphEdge } from "../../src/generated/contracts.ts";
import { accessKind, sharedLimits } from "../../src/save-accesses.ts";
import { FixedBaselineBuilder } from "../../src/save-baseline.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { defaultEdges, saveSources, useEdge } from "../support/save-sources.ts";

// The accesses of the fixed baseline (CR-006, ticket S1) on the small pass run of
// save-sources.ts: each site of each leak group, the first site of each use group and the first
// site of each pair of a file without an owner and an internal member, in the order of the
// caller roles. A site with the caller file, the line, the kind, the member and the written path
// of an earlier access is a merged site. The limits of the shared model stop the list: the
// accesses, the source notes and the size of the review. The tests give small limits.
const built = (sources: SaveSources = saveSources(), limits = sharedLimits) => new FixedBaselineBuilder(sources, limits).build();
const { baseline, numbers } = built();
const short = ({ id, callerUnitId, targetUnitId, member, operationId, kind, writtenPath, callerRole }: BoundaryAccess) =>
  [id.replace("comparison-001-", ""), callerUnitId, targetUnitId, member, operationId, kind, writtenPath, callerRole];
const ids = ({ boundaryReview }: typeof baseline) => boundaryReview.accesses.map(({ id }) => id.replace("comparison-001-", ""));

describe("the selection of the accesses", () => {
  test("has the sites of the leak groups, the first site of each use group and the unowned pairs, each in the order of the roles", () => {
    expect(baseline.boundaryReview.accesses.map(short)).toEqual([
      ["leak-1-site-1", "unit-6", "unit-1", "Row", "billing-internal-1", "type", "../billing/api.js", "production"],
      ["leak-1-site-2", "unit-6", "unit-1", "Row", "billing-internal-1", "import", "billing/api.ts", "production"],
      ["leak-3-site-1", "unit-1", "unit-6", "helper", "orders-internal-1", "call", "../orders/place.js", "production"],
      ["leak-2-site-1", "unit-5", "unit-1", "Store.raw", "billing-internal-2", "call", "billing/api.ts", "test"],
      ["use-1-site-1", "unit-6", "unit-1", "make", "billing-api-make", "call", "../billing/api.js", "production"],
      ["use-2-site-1", "unit-7", "unit-1", "Store", "billing-api-store", "call", "billing/api.ts", "production"],
      ["use-4-site-1", "unit-5", "unit-7", "render", "reports-api-render", "call", "../reports/pdf.js", "test"],
      ["use-3-site-1", "unit-2", "unit-7", "render", "reports-api-render", "call", "../reports/pdf.js", "unknown"],
      ["unowned-1", "unit-4", "unit-1", "Row", "billing-internal-1", "type", "../billing/api.js", "production"],
    ]);
  });

  test("gives an access the compiler group, the use note, the declaration note and the roles, and a use without an owner its reason",
    () => {
      const accesses = baseline.boundaryReview.accesses;
      expect(accesses[0]).toEqual({ id: "comparison-001-leak-1-site-1", callerUnitId: "unit-6", writtenPath: "../billing/api.js",
        targetUnitId: "unit-1", member: "Row", operationId: "billing-internal-1", kind: "type", context: "compiler-1",
        callerRole: "production", targetRole: "production", callerRef: "use-comparison-001-leak-1-site-1",
        evidenceRefs: ["use-comparison-001-leak-1-site-1", "declaration-billing-internal-1"] });
      expect(accesses.at(-1)).toMatchObject({ id: "comparison-001-unowned-1", reason: "No component owns the caller file." });
      expect(accesses.filter(({ reason }) => reason !== undefined)).toHaveLength(1);
    });

  test("counts the merged site, the kept and the total sites of each kind, and an unowned use of the same pair as a total", () => {
    expect(numbers.accesses).toEqual({ leakSites: { kept: 4, total: 5 }, useGroups: { kept: 4, total: 4 },
      unownedUses: { kept: 1, total: 2 }, mergedSites: 1 });
  });

  test("keeps a site on the line of an earlier access when its kind in the baseline differs", () => {
    const edges = [...defaultEdges, useEdge(13, ["orders/place.ts", 11], "billing/api.ts#Row.key", "value", "../billing/api.js")];
    // The value use on line 11 has the kind import, and the earlier access on line 11 has the kind type: two accesses.
    expect(ids(built(saveSources(edges)).baseline).slice(0, 4)).toEqual(["leak-1-site-1", "leak-1-site-2", "leak-1-site-4",
      "leak-3-site-1"]);
  });

  test.each<[CallGraphEdge["kind"], BoundaryAccessKind]>([["call", "call"], ["new", "call"], ["jsx", "call"], ["type", "type"],
    ["value", "import"]])("gives an edge of the kind %s the kind %s", (kind, expected) => {
    expect(accessKind(kind)).toBe(expected);
  });
});

describe("the limits of the shared model", () => {
  test("stop the list at the access limit, and the numbers give the kept sites and the merged sites before that point", () => {
    const limited = built(saveSources(), { ...sharedLimits, accesses: 3 });
    expect(ids(limited.baseline)).toEqual(["leak-1-site-1", "leak-1-site-2", "leak-3-site-1"]);
    expect(limited.numbers.accesses).toEqual({ leakSites: { kept: 3, total: 5 }, useGroups: { kept: 0, total: 4 },
      unownedUses: { kept: 0, total: 2 }, mergedSites: 1 });
    expect(limited.baseline.boundaryReview.operations.filter(({ visibility }) => visibility === "private").map(({ member }) => member))
      .toEqual(["Row", "helper"]);
    expect(limited.baseline.boundaryReview.limitations[2]).toBe("The review has 3 accesses: 3 of the 5 leak sites, one site for 0 of " +
      "the 4 groups of uses of a public member, and 0 of the 2 uses of an internal member from a file without an owner. The " +
      "comparison record comparison-001-file@comparison.json has each use site.");
  });

  test("stop the list at the source note limit, which counts the declaration note of each private operation", () => {
    // Three scope notes, two private operations and three use notes are eight notes. The next access needs two more.
    const limited = built(saveSources(), { ...sharedLimits, notes: 8 });
    expect(ids(limited.baseline)).toEqual(["leak-1-site-1", "leak-1-site-2", "leak-3-site-1"]);
    expect(limited.numbers.sourceNotes).toBe(8);
    expect(built(saveSources(), { ...sharedLimits, notes: 9 }).numbers.sourceNotes).toBe(8);
  });

  test("stop the list at the size of the review, as compact JSON in UTF-8 bytes", () => {
    const four = built(saveSources(), { ...sharedLimits, accesses: 4 }).numbers.reviewBytes;
    const fits = built(saveSources(), { ...sharedLimits, reviewBytes: four });
    expect([ids(fits.baseline).length, fits.numbers.reviewBytes]).toEqual([4, four]);
    expect(Buffer.byteLength(JSON.stringify(fits.baseline.boundaryReview))).toBe(four);
    expect(ids(built(saveSources(), { ...sharedLimits, reviewBytes: four - 1 }).baseline)).toHaveLength(3);
    expect(baselineSchema.safeParse(fits.baseline).success).toBe(true);
  });

  test("refuse a review that is larger than the size limit without an access", () => {
    const empty = built(saveSources(), { ...sharedLimits, accesses: 0 }).numbers.reviewBytes;
    expect(() => built(saveSources(), { ...sharedLimits, reviewBytes: empty - 1 })).toThrow("The boundary review of the baseline " +
      `candidate is larger than ${empty - 1} bytes as compact JSON without an access: it has ${empty} bytes.`);
  });
});
