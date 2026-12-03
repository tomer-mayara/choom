import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { baselineSchema } from "@choom/baseline-model";
import type { BaselineV6, BoundaryRole } from "@choom/baseline-model/contracts";
import { validateDiscoveryResult } from "@choom/baseline-model/discovery-result";
import { baselineStatements } from "@choom/baseline-model/item-statements";
import { BoundaryInventory } from "../../../../../src/lib/boundary-inventory.ts";
import { fixedFiles } from "../../fixtures/passes/fixed-files.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";

// The shared model, the discovery check and the component view model of the
// viewer read the bytes of the fixed files of the seeded repository (CR-006,
// ticket W2): a version 6 baseline with no rules and no checks, and a version 2
// discovery result that names it by the SHA-256 of its bytes.
const files = fixedFiles();
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
// The name of a member in its class: InvoiceStore.save gives save.
const shortName = (member: string): string => member.split(".").at(-1) ?? member;

function decodedBaseline(text = files.baselineText): BaselineV6 {
  const parsed = baselineSchema.safeParse(parse(text));
  if (!parsed.success) throw new Error("The shared model refuses the fixed baseline: " + JSON.stringify(parsed.error.issues[0]));
  const baseline = parsed.data;
  if (baseline.formatVersion !== 6) throw new Error("The fixed baseline must have format version 6.");
  return baseline;
}

test("the shared model accepts the fixed baseline in format version 6", () => {
  const parsed = baselineSchema.safeParse(parse(files.baselineText));
  expect(parsed.error?.issues ?? []).toEqual([]);
  expect(parsed.data?.formatVersion).toBe(6);
  expect(files.baselineSha256).toBe(sha256(files.baselineText));
});

test("the discovery result is valid for the exact baseline bytes and refused for other bytes", () => {
  const baseline = decodedBaseline();
  const result: unknown = parse(files.discoveryText);
  const checked = validateDiscoveryResult(result, { baseline, sha256: files.baselineSha256 });
  if (checked.status !== "valid") throw new Error(checked.message);
  const { mappingRef } = baseline.boundaryReview.identity;
  expect(checked.result).toMatchObject({ formatVersion: 2, baselineRef: baseline.id, dependenciesRef: "call-graph-001",
    entryAnalysisRef: "not-assessed-001", resourceAccessRef: "not-assessed-001", codeMappingRef: mappingRef, inspectedPaths: [] });
  expect(checked.result.questions.map(({ subjectRefs }) => subjectRefs)).toEqual([["billing"], ["reporting"]]);
  expect(checked.result.gaps.map(({ kind, evidenceRefs }) => [kind, evidenceRefs[0]])).toEqual([["not-assessed", "not-assessed-001"],
    ["not-assessed", "not-assessed-001"], ["unknown-owner", mappingRef], ["call-graph-limit", "call-graph-001"]]);
  // One more comment line changes the bytes of the file and not the baseline.
  const changed = files.baselineText + "# One more line.\n";
  expect(decodedBaseline(changed)).toEqual(baseline);
  expect(validateDiscoveryResult(result, { baseline, sha256: sha256(changed) }))
    .toMatchObject({ status: "invalid", code: "baseline-mismatch" });
});

describe("the fixed baseline has the planned form", () => {
  const baseline = decodedBaseline();
  const review = baseline.boundaryReview;
  const unitPaths = new Map(review.units.map(({ id, path }) => [id, path]));

  test("the review has no rules, no checks and no caller searches, and the baseline has no other assessment", () => {
    expect([review.rules, review.checks, review.callerSearches, review.matches, baseline.rules]).toEqual([[], [], [], [], []]);
    expect([baseline.sourceUsage, baseline.systemEntryPoints]).toEqual([undefined, undefined]);
  });

  test("formatLine, Row and InvoiceStore.rawRows are private operations, and each other operation is public", () => {
    const members = (visibility: string) => review.operations.filter((op) => op.visibility === visibility).map(({ member }) => member);
    expect(members("private").sort()).toEqual(["InvoiceStore.rawRows", "Row", "formatLine"]);
    expect(members("public").length + 3).toBe(review.operations.length);
  });

  test("publicAccess of each interface is the list of its public operations as <file>#<member>", () => {
    const access = (path: string, members: string[]) => members.map((member) => `${path}#${member}`);
    expect(Object.fromEntries(baseline.interfaces.map(({ id, publicAccess }) => [id, publicAccess.value]))).toEqual({
      "billing-api": access("src/billing/invoice.ts", ["createInvoice", "loadStore", "InvoiceStore", "InvoiceStore.save", "Invoice", "Item"]),
      "orders-api": [...access("src/orders/orders.ts", ["OrderService", "OrderService.place", "OrderService.receipt"]),
        "src/orders/refunds.ts#refund"],
      "reporting-api": ["src/reporting/pdf.ts#renderPdf", "src/reporting/email.ts#sendReport"],
      "plugins-api": access("src/plugins/plugins.ts", ["register", "run"]),
    });
    for (const item of baseline.interfaces) {
      const operations = review.operations.filter(({ interfaceId, visibility }) => interfaceId === item.id && visibility === "public");
      expect(operations.map(({ unitId, member }) => `${unitPaths.get(unitId)}#${member}`)).toEqual(item.publicAccess.value ?? []);
    }
  });

  test("each public member has one entry, and a function or a method has its literal declaration as its signature", () => {
    const entries = baseline.interfaces.flatMap((item) => item.documentation?.entries ?? []);
    expect(entries.map(({ accessPoint }) => accessPoint)).toEqual(baseline.interfaces.flatMap(({ publicAccess }) => publicAccess.value ?? []));
    expect(entries.filter(({ kind }) => kind.value === "type").map(({ name }) => name)).toEqual(["InvoiceStore", "Invoice", "Item", "OrderService"]);
    for (const { accessPoint, kind, signature } of entries) {
      const [path = "", member = ""] = accessPoint.split("#");
      if (kind.value !== "function") {
        expect(signature).toBeUndefined();
        continue;
      }
      const declaration = signature?.value + " {";
      expect(seededRepository[path]?.split("\n").filter((line) => line.trim() === declaration)).toHaveLength(1);
      expect(declaration).toContain(shortName(member) + "(");
    }
  });

  test("each evidence reference of the baseline has a located source note of the review", () => {
    const noted = new Set(review.sourceNotes.map(({ evidenceRef }) => evidenceRef));
    const cited = [...baselineStatements(baseline).flatMap(({ statement }) => statement.evidenceRefs),
      ...[...review.componentScopes, ...review.units, ...review.operations, ...review.accesses].flatMap(({ evidenceRefs }) => evidenceRefs)];
    expect(cited.filter((ref) => !noted.has(ref))).toEqual([]);
  });

  test("each source note has the SHA-256 of its seeded file, and its lines show the member, the call or the component", () => {
    const words = new Map<string, Set<string>>();
    const show = (ref: string, word: string) => words.set(ref, (words.get(ref) ?? new Set<string>()).add(word));
    for (const { member, evidenceRefs } of review.operations) for (const ref of evidenceRefs) show(ref, shortName(member));
    for (const { member, callerRef } of review.accesses) show(callerRef, shortName(member ?? ""));
    for (const { name, evidenceRefs } of review.componentScopes) for (const ref of evidenceRefs) show(ref, name);
    const fileNotes = new Set([...review.units.flatMap(({ evidenceRefs }) => evidenceRefs),
      ...baseline.components.flatMap(({ membership }) => membership.evidenceRefs)]);
    for (const { evidenceRef, location } of review.sourceNotes) {
      const text = seededRepository[location.path] ?? "";
      const lines = text.split("\n").slice(0, -1);
      const [first = 0, last = 0] = location.lines;
      expect({ evidenceRef, sha256: location.sha256, inFile: first >= 1 && last <= lines.length })
        .toEqual({ evidenceRef, sha256: sha256(text), inFile: true });
      const expected = [...words.get(evidenceRef) ?? []];
      // A note that no operation, use or component scope cites is the note of a unit or of a membership: the whole file.
      if (expected.length === 0) expect({ evidenceRef, file: fileNotes.has(evidenceRef), lines: location.lines })
        .toEqual({ evidenceRef, file: true, lines: [1, lines.length] });
      for (const word of expected) expect(lines.slice(first - 1, last).join("\n")).toContain(word);
    }
  });
});

describe("the component view with all scopes shows each use of the fixed baseline", () => {
  const view = new BoundaryInventory(decodedBaseline(), true);
  const callers = (name: string, role: BoundaryRole) =>
    [...view.operations.values()].find((operation) => operation.name === name)?.callers.get(role)?.map((group) => group.name);

  test("InvoiceStore.rawRows has the test caller Orders", () => {
    expect(callers("InvoiceStore.rawRows", "test")).toEqual(["Orders"]);
  });

  test("createInvoice has the production caller Orders", () => {
    expect(callers("createInvoice", "production")).toEqual(["Orders"]);
  });

  test("the use from the file with no owner is in the unresolved list", () => {
    expect(view.unresolved.map(({ caller, member, location }) => [caller, member, location?.split(",")[0]]))
      .toEqual([["Caller unknown", "formatLine", "src/legacy/exporter.ts"]]);
  });
});
