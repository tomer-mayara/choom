import { describe, expect, test } from "bun:test";
import { validateDiscoveryResult } from "@choom/baseline-model/discovery-result";
import type { InterfaceModelMember } from "../../src/generated/contracts.ts";
import { FixedDiscoveryBuilder } from "../../src/save-discovery.ts";
import { FindingsQuestions } from "../../src/save-questions.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { legacyReason, members } from "../support/comparison-sources.ts";
import { defaultEdges, saveSources } from "../support/save-sources.ts";

// The builder of the fixed discovery result (CR-006, ticket S1) on the small pass run of
// save-sources.ts: a discovery result of format version 2 that names the candidate of the
// baseline by its ID and its SHA-256. It keeps the questions and the gaps of Stage 1. Then it
// has the questions of the findings (ticket S2, save-questions.test.ts), and the gaps that the
// save pass makes: two for the facts that the pass workflow does not assess, one for the limit
// of the call graph, one for each entry of unknownOwners, and one for each component with a
// member of the class unknown. The builder reads no file.
const baseline = { id: "baseline-check", sha256: "a".repeat(64) };
const built = (sources: SaveSources = saveSources()) => new FixedDiscoveryBuilder(sources).build(baseline);
const { discovery, numbers } = built();
const notAssessed = "save-001-file@not-assessed.json";

test("names the baseline candidate, the records of the run and the not-assessed record, and has no inspected path", () => {
  expect({ ...discovery, overview: undefined, questions: undefined, gaps: undefined }).toEqual({ formatVersion: 2,
    kind: "architecture-discovery", runRef: "run-check", entryAnalysisRef: `${notAssessed}#/entryAnalysis`,
    codeMappingRef: "components-001-file@component-model.json", dependenciesRef: "call-graph-001-file@call-graph.json",
    resourceAccessRef: `${notAssessed}#/resourceAccess`, overview: undefined, inspectedPaths: [], questions: undefined, gaps: undefined,
    baselineRef: "baseline-check", baselineDigest: "a".repeat(64) });
  expect(Object.keys(discovery)).toEqual(["formatVersion", "kind", "runRef", "entryAnalysisRef", "codeMappingRef", "dependenciesRef",
    "resourceAccessRef", "overview", "inspectedPaths", "questions", "gaps", "baselineRef", "baselineDigest"]);
  expect(validateDiscoveryResult(discovery, { baseline: { id: baseline.id }, sha256: baseline.sha256 })).toMatchObject({ status: "valid" });
});

test("has the overview of the model and of the comparison, which names the fixed findings record", () => {
  expect(discovery.overview).toEqual({ text: "The pass workflow found 3 components and 3 interfaces with 5 public members. The " +
    "comparison of the call graph with this model has 3 leak groups, 2 of them from production code, in 2 leaky components, and " +
    "0 split candidates. save-001-findings has the findings.", evidenceRefs: ["components-001-file@component-model.json",
    "interfaces-001-file@interface-model.json", "call-graph-001-file@call-graph.json", "comparison-001-file@leak-review.json"] });
});

test("uses the singular for a count of one in the overview", () => {
  const edges = defaultEdges.filter(({ id }) => !["call-graph-001-edge-5", "call-graph-001-edge-9"].includes(id));
  const sources = saveSources(edges, [{ component: "reports", parts: [{ name: "PDF", paths: ["reports/pdf.ts"] },
    { name: "mail", paths: ["reports/mail/**"] }] }]);
  const [billing] = sources.interfaces.interfaces;
  const changed = { ...sources, components: { ...sources.components, components: sources.components.components.slice(0, 1) },
    interfaces: { ...sources.interfaces, interfaces: billing === undefined ? [] : [{ ...billing, entries: billing.entries.slice(0, 1) }] } };
  expect((built(changed).discovery.overview as { text: string }).text).toBe("The pass workflow found 1 component and 1 interface with " +
    "1 public member. The comparison of the call graph with this model has 1 leak group, 1 of them from production code, in 1 leaky " +
    "component, and 1 split candidate. save-001-findings has the findings.");
});

describe("the questions and the gaps", () => {
  test("keep each question and each gap of Stage 1 in their order, and then the questions and the gaps of the save pass", () => {
    const sources = saveSources();
    expect(discovery.questions).toEqual([...sources.stageOne.questions, ...new FindingsQuestions(sources).build()]);
    expect(discovery.questions.map(({ id, subjectRefs }) => [id, subjectRefs.join(" ")])).toEqual([["s1-question-001", "package.json"],
      ["save-001-question-1", "billing orders"], ["save-001-question-2", "billing orders"], ["save-001-question-3", "orders billing"]]);
    expect(discovery.gaps.map(({ id, kind }) => [id, kind])).toEqual([["s1-gap-001", "missing-input"],
      ["save-001-gap-1", "not-assessed"], ["save-001-gap-2", "not-assessed"], ["save-001-gap-3", "call-graph-limit"],
      ["save-001-gap-4", "unknown-owner"], ["save-001-gap-5", "unknown-class"]]);
    expect(numbers).toEqual({ questions: 4, gaps: 6, madeQuestions: 3, madeGaps: 5 });
  });

  test("have a question for each leak group and then for each split candidate, which save.json counts", () => {
    const sources = saveSources(defaultEdges, [{ component: "reports", parts: [{ name: "PDF", paths: ["reports/pdf.ts"] },
      { name: "mail", paths: ["reports/mail/**"] }] }]);
    const changed = built(sources);
    expect(changed.discovery.questions.slice(1).map(({ id, evidenceRefs }) => [id, evidenceRefs[0]])).toEqual([
      ["save-001-question-1", "save-001-findings#/leakGroups/0"], ["save-001-question-2", "save-001-findings#/leakGroups/1"],
      ["save-001-question-3", "save-001-findings#/leakGroups/2"], ["save-001-question-4", "save-001-findings#/splitCandidates/0"]]);
    expect(changed.numbers).toEqual({ questions: 5, gaps: 6, madeQuestions: 4, madeGaps: 5 });
    expect(validateDiscoveryResult(changed.discovery, { baseline: { id: baseline.id }, sha256: baseline.sha256 }))
      .toMatchObject({ status: "valid" });
  });

  test("have a gap for the entry analysis and one for the resource access, which the pass workflow does not assess", () => {
    expect(discovery.gaps.slice(1, 3)).toEqual([
      { id: "save-001-gap-1", kind: "not-assessed", subjectRefs: ["snapshot-check"], reason: "The pass workflow has no entry " +
        "analysis. No entry point of the snapshot is assessed.", evidenceRefs: [`${notAssessed}#/entryAnalysis`] },
      { id: "save-001-gap-2", kind: "not-assessed", subjectRefs: ["snapshot-check"], reason: "The pass workflow has no resource " +
        "access record. No resource of the snapshot is assessed.", evidenceRefs: [`${notAssessed}#/resourceAccess`] },
    ]);
  });

  test("have a gap for the call sites that the call graph did not bind", () => {
    expect(discovery.gaps[3]).toEqual({ id: "save-001-gap-3", kind: "call-graph-limit", subjectRefs: ["snapshot-check"],
      reason: "The call graph did not bind 5 of 17 call sites. It has no edge for a call through an untyped value, a computed " +
        "member, a callback registry or a message channel. A leak through such a call is not in the findings.",
      evidenceRefs: ["call-graph-001-file@call-graph.json"] });
  });

  test("have a gap for each entry of unknownOwners, with its reason and its first 100 path selectors", () => {
    const sources = saveSources();
    const selectors = Array.from({ length: 150 }, (_value, index) => `legacy/file-${index + 1}.ts`);
    sources.components.unknownOwners = [{ paths: ["legacy/**"], reason: legacyReason }, { paths: selectors, reason: "Many old files." }];
    const gaps = built(sources).discovery.gaps.filter(({ kind }) => kind === "unknown-owner");
    expect(gaps.map(({ id, subjectRefs, reason, evidenceRefs }) => [id, subjectRefs.length, subjectRefs.at(-1), reason, evidenceRefs]))
      .toEqual([["save-001-gap-4", 1, "legacy/**", legacyReason, ["components-001-file@component-model.json#/unknownOwners/0"]],
        ["save-001-gap-5", 100, "legacy/file-100.ts", "Many old files.", ["components-001-file@component-model.json#/unknownOwners/1"]]]);
  });

  test("have a gap for each component with a member of the class unknown, with the IDs of the first five", () => {
    const unknown: InterfaceModelMember[] = Array.from({ length: 7 }, (_value, index) => ({ id: `orders/place.ts#u${index + 1}`,
      component: "orders", class: "unknown", entry: 3, inherited: index > 0 }));
    const gaps = built(saveSources(defaultEdges, [], [...members, ...unknown])).discovery.gaps.filter(({ kind }) => kind === "unknown-class");
    expect(gaps).toEqual([
      { id: "save-001-gap-5", kind: "unknown-class", subjectRefs: ["billing"], reason: "The interface pass gave 1 member of this " +
        "component the class unknown: billing/api.ts#Maybe. A use of such a member is not a leak.",
      evidenceRefs: ["interfaces-001-file@interface-model.json"] },
      { id: "save-001-gap-6", kind: "unknown-class", subjectRefs: ["orders"], reason: "The interface pass gave 7 members of this " +
        "component the class unknown: orders/place.ts#u1, orders/place.ts#u2, orders/place.ts#u3, orders/place.ts#u4, " +
        "orders/place.ts#u5. A use of such a member is not a leak.", evidenceRefs: ["interfaces-001-file@interface-model.json"] },
    ]);
  });
});
