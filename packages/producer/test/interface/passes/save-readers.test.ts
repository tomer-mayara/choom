import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { baselineSchema } from "@choom/baseline-model";
import type { BaselineV6, BoundaryRole, DiscoveryResult, Findings } from "@choom/baseline-model/contracts";
import { validateDiscoveryResult } from "@choom/baseline-model/discovery-result";
import { validateFindings } from "@choom/baseline-model/findings";
import { baselineCodec } from "../../../../../src/lib/baseline-yaml.ts";
import { BoundaryInventory } from "../../../../../src/lib/boundary-inventory.ts";
import { discoveryResultCodec } from "../../../../../src/lib/discovery-result-yaml.ts";
import type { CallGraph } from "../../../src/generated/contracts.ts";
import { seededQuestions } from "../../fixtures/passes/fixed-questions.ts";
import { SavePassRun } from "../../support/save-pass-run.ts";

// The candidates that save collect (CR-006, ticket S1) makes for the seeded repository, in the
// validators of the shared model and in the readers and the component view model of the viewer,
// as the files of ticket W2 that were written by hand. The tool-made baseline has its own IDs,
// its own source notes and one access for each use group, as pass-records.md gives them. The
// discovery result has the questions of the findings (ticket S2).
const runs = new SavePassRun("save collected");
const timeout = 60_000;
// The bytes of the three candidates of the collected run of the file, read before the first case.
const files = { baseline: "", discovery: "", findings: "" };
let bytes = Buffer.alloc(0);

const candidate = (name: keyof typeof files): string => {
  if (files[name] === "") {
    const run = runs.copy("save collected");
    for (const key of Object.keys(files) as (keyof typeof files)[])
      files[key] = readFileSync(join(run.work, "evidence/save-001", `${key}.candidate.yaml`), "utf8");
    bytes = Buffer.from(files.baseline);
  }
  return files[name];
};
const sha256 = (data: Buffer | string): string => createHash("sha256").update(data).digest("hex");
const baseline = (): BaselineV6 => parse(candidate("baseline")) as BaselineV6;

describe("the validators of the shared model and the readers of the viewer", () => {
  test("accept the baseline candidate of format version 6", () => {
    expect(baselineSchema.safeParse(baseline()).error?.issues ?? []).toEqual([]);
    const decoded = baselineCodec.decode(candidate("baseline"));
    expect(decoded.status === "success" && decoded.baseline.formatVersion).toBe(6);
  }, timeout);

  test("accept the discovery candidate for the bytes of the baseline candidate, and refuse it for other bytes", () => {
    const decoded = baselineCodec.decode(candidate("baseline"));
    if (decoded.status !== "success") throw new Error(decoded.message);
    const result: unknown = parse(candidate("discovery"));
    expect(validateDiscoveryResult(result, { baseline: decoded.baseline, sha256: sha256(bytes) })).toMatchObject({ status: "valid" });
    expect(discoveryResultCodec.decode(candidate("discovery"), decoded.baseline, sha256(bytes))).toMatchObject({ status: "success" });
    expect(validateDiscoveryResult(result, { baseline: decoded.baseline, sha256: sha256(bytes + "# One more line.\n") }))
      .toMatchObject({ status: "invalid", code: "baseline-mismatch" });
  }, timeout);

  test("accept the findings candidate for the baseline candidate", () => {
    const { id, components } = baseline();
    expect(validateFindings(parse(candidate("findings")), { baseline: { id, components }, sha256: sha256(bytes) }))
      .toMatchObject({ status: "valid" });
  }, timeout);
});

describe("the baseline candidate of the seeded repository", () => {
  test("has 14 public operations and the private operations Row, formatLine and InvoiceStore.rawRows", () => {
    const { operations, units } = baseline().boundaryReview;
    expect(operations.filter(({ visibility }) => visibility === "public")).toHaveLength(14);
    expect(operations.filter(({ visibility }) => visibility === "private").map(({ id, member }) => [id, member])).toEqual([
      ["billing-internal-1", "Row"], ["billing-internal-2", "formatLine"], ["billing-internal-3", "InvoiceStore.rawRows"]]);
    expect(units).toHaveLength(8);
    expect(baseline().interfaces.flatMap(({ documentation }) => documentation?.entries ?? [])).toHaveLength(14);
  }, timeout);

  test("has 11 accesses: the leak sites, one site for each use group and the use from the file without an owner", () => {
    const { accesses, units, sourceNotes } = baseline().boundaryReview;
    const paths = new Map(units.map(({ id, path }) => [id, path]));
    const lines = new Map(sourceNotes.map(({ evidenceRef, location }) => [evidenceRef, location.lines[0]]));
    expect(accesses.map(({ id, callerUnitId, callerRef, kind, member, reason }) => [id.replace("comparison-001-", ""),
      paths.get(callerUnitId), lines.get(callerRef), kind, member, reason])).toEqual([
      ["leak-1-site-1", "src/orders/refunds.ts", 5, "type", "Row", undefined],
      ["leak-1-site-2", "src/orders/refunds.ts", 6, "import", "Row", undefined],
      ["leak-2-site-1", "src/orders/orders.ts", 8, "call", "formatLine", undefined],
      ["leak-3-site-1", "test/orders.test.ts", 9, "call", "InvoiceStore.rawRows", undefined],
      ["use-1-site-1", "src/orders/orders.ts", 7, "call", "createInvoice", undefined],
      ["use-2-site-1", "src/orders/orders.ts", 9, "call", "InvoiceStore", undefined],
      ["use-4-site-1", "src/orders/orders.ts", 10, "call", "InvoiceStore.save", undefined],
      ["use-5-site-1", "src/orders/orders.ts", 11, "call", "loadStore", undefined],
      ["use-6-site-1", "src/orders/orders.ts", 13, "call", "renderPdf", undefined],
      ["use-3-site-1", "test/orders.test.ts", 9, "call", "InvoiceStore", undefined],
      ["unowned-1", "src/legacy/exporter.ts", 5, "call", "formatLine", "No component owns the caller file."],
    ]);
  }, timeout);

  test("has 18 source notes in the review: 4 scope notes, 3 declaration notes and 11 use notes", () => {
    const refs = baseline().boundaryReview.sourceNotes.map(({ evidenceRef }) => evidenceRef);
    expect(refs.slice(0, 7)).toEqual(["components-001-file@read-001.json", "components-001-file@read-004.json",
      "components-001-file@read-007.json", "components-001-file@read-006.json", "declaration-billing-internal-1",
      "declaration-billing-internal-2", "declaration-billing-internal-3"]);
    expect(refs.slice(7).every((ref) => ref.startsWith("use-comparison-001-"))).toBe(true);
    expect(refs).toHaveLength(18);
  }, timeout);
});

describe("the component view with all scopes", () => {
  const view = (): BoundaryInventory => new BoundaryInventory(baseline(), true);
  const callers = (name: string, role: BoundaryRole) =>
    [...view().operations.values()].find((operation) => operation.name === name)?.callers.get(role)?.map((group) => group.name);

  test("shows formatLine as a private operation of Billing with the production caller Orders", () => {
    const formatLine = [...view().operations.values()].find(({ name }) => name === "formatLine");
    expect({ owner: formatLine?.ownerName, visibility: formatLine?.visibility }).toEqual({ owner: "Billing", visibility: "private" });
    expect(callers("formatLine", "production")).toEqual(["Orders"]);
  }, timeout);

  test("shows the test caller Orders of InvoiceStore.rawRows and the production caller Orders of createInvoice", () => {
    expect(callers("InvoiceStore.rawRows", "test")).toEqual(["Orders"]);
    expect(callers("createInvoice", "production")).toEqual(["Orders"]);
  }, timeout);

  test("has the use from the file with no owner in the unresolved list", () => {
    expect(view().unresolved.map(({ caller, member, location }) => [caller, member, location?.split(",")[0]]))
      .toEqual([["Caller unknown", "formatLine", "src/legacy/exporter.ts"]]);
  }, timeout);
});

describe("the discovery and the findings candidates of the seeded repository", () => {
  test("the discovery result keeps the question and the gaps of Stage 1, and adds four questions and four gaps", () => {
    const { questions, gaps } = parse(candidate("discovery")) as DiscoveryResult;
    expect(questions.map(({ id }) => id)).toEqual(["s1-question-001", "save-001-question-1", "save-001-question-2",
      "save-001-question-3", "save-001-question-4"]);
    expect(gaps.map(({ id, kind, subjectRefs }) => [id, kind, subjectRefs.join(" ")])).toEqual([
      ["s1-gap-001", "missing-input", "snapshot-check"], ["s1-git-identity-gap-001", "git-unavailable", "snapshot-check"],
      ["save-001-gap-1", "not-assessed", "snapshot-check"], ["save-001-gap-2", "not-assessed", "snapshot-check"],
      ["save-001-gap-3", "call-graph-limit", "snapshot-check"], ["save-001-gap-4", "unknown-owner", "src/legacy/**"]]);
  }, timeout);

  // The questions of the three leak groups are on Billing, which owns the members, and then on Orders, the caller component
  // (ticket S5). The question of the split candidate is on Reporting (ticket S2). The evidence is the entry of the fixed findings
  // record and the entry of the comparison record or of the component model.
  test("the discovery result has a question for each leak group and for the split candidate, with its subjects, evidence and text",
    () => {
      const { questions } = parse(candidate("discovery")) as DiscoveryResult;
      const group = (index: number): string[] => [`save-001-findings#/leakGroups/${index}`,
        `comparison-001-file@comparison.json#/leakGroups/${index}`];
      expect(questions.slice(1)).toEqual([
        { id: "save-001-question-1", subjectRefs: ["billing", "orders"], text: seededQuestions.row, evidenceRefs: group(0) },
        { id: "save-001-question-2", subjectRefs: ["billing", "orders"], text: seededQuestions.formatLine, evidenceRefs: group(1) },
        { id: "save-001-question-3", subjectRefs: ["billing", "orders"], text: seededQuestions.rawRows, evidenceRefs: group(2) },
        { id: "save-001-question-4", subjectRefs: ["reporting"], text: seededQuestions.reporting,
          evidenceRefs: ["save-001-findings#/splitCandidates/0", "components-001-file@component-model.json#/splitCandidates/0"] }]);
    }, timeout);

  // Ticket S4: the seeded repository has one unbound call site, handlers[name] in src/plugins/plugins.ts.
  test("the findings record has the unbound call sites of each reason in unboundCounts of the call graph record", () => {
    const run = runs.copy("save collected");
    const read = (path: string): string => readFileSync(join(run.work, path), "utf8");
    const { unboundCounts } = JSON.parse(read("evidence/call-graph-001/call-graph.json")) as CallGraph;
    const { coverage } = parse(read("evidence/save-001/findings.candidate.yaml")) as Findings;
    expect(coverage.unboundReasons).toEqual(unboundCounts.map(({ reason, sites }) => ({ reason, sites })));
    expect(coverage.unboundReasons.filter(({ sites }) => sites > 0)).toEqual([{ reason: "computed-member", sites: 1 }]);
    expect(coverage.callSites.unbound).toBe(1);
  }, timeout);

  test("the findings record has three leak groups, the split candidate Reporting, two proposals and Billing as leaky", () => {
    const findings = parse(candidate("findings")) as Findings;
    expect(findings.leakGroups.map(({ member, callerRole, selection }) => [member.split("#")[1], callerRole, selection])).toEqual([
      ["Row", "production", "leak"], ["formatLine", "production", "interface-too-narrow"],
      ["InvoiceStore.rawRows", "test", "not-explained"]]);
    expect(findings.splitCandidates.map(({ componentId, parts }) => [componentId, parts.map(({ name }) => name)]))
      .toEqual([["reporting", ["PDF rendering", "email delivery"]]]);
    expect(findings.proposals.map(({ kind }) => kind)).toEqual(["use-public", "make-public"]);
    expect(findings.components.filter(({ leaky }) => leaky).map(({ componentId }) => componentId)).toEqual(["billing"]);
  }, timeout);
});
