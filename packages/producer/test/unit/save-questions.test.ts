import { describe, expect, test } from "bun:test";
import type { CallGraphEdge, ComparisonReviewedGroup } from "../../src/generated/contracts.ts";
import { FindingsQuestions } from "../../src/save-questions.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { defaultEdges, saveSources, useEdge } from "../support/save-sources.ts";

// The recorded questions of the findings (CR-006, ticket S2) on the small pass run of
// save-sources.ts: one question for each leak group, in the order of the findings record, and
// then one for each split candidate, with the IDs <save attempt>-question-<number> from 1. The
// question of a leak group has two subjects: the component that owns the member, and then the
// caller component (ticket S5). The question of a split candidate has one subject: its
// component. The evidence is the entry of the fixed findings record and the entry of the
// comparison record or of the component model. The text has the facts, the result of the leak
// review and one question. The default run has three leak groups: Row from production code of
// Orders with the selection leak and the public member make, Store.raw from test code of Orders
// without an explanation, and helper of Orders from production code of Billing with the
// selection interface-too-narrow. The builder reads no file.
type Part = { name: string; paths: string[] };

const built = (sources: SaveSources = saveSources()) => new FindingsQuestions(sources).build();
const texts = (sources?: SaveSources): string[] => built(sources).map(({ text }) => text);
// The text of a question of a leak group before the sentence of the model: the use.
const use = (text: string): string => text.slice(0, text.indexOf(" The proposed interface of "));

// The sources with another review of the leak group number `group`, such as another selection.
function reviewed(group: number, change: Partial<ComparisonReviewedGroup>): SaveSources {
  const sources = saveSources();
  return { ...sources, review: { ...sources.review, groups: sources.review.groups.map((item) =>
    (item.group === `comparison-001-leak-${group}` ? { ...item, ...change } : item)) } };
}

// The split candidate of Reports with the parts PDF and mail, or with `parts`, on the default edges and the edges `edges`.
const pdf: Part = { name: "PDF", paths: ["reports/pdf.ts"] };
const mail: Part = { name: "mail", paths: ["reports/mail/**"] };
const split = (edges: CallGraphEdge[] = [], parts: Part[] = [pdf, mail]): SaveSources =>
  saveSources([...defaultEdges, ...edges], [{ component: "reports", parts }]);
// The text of the question of the first split candidate, which comes after the three leak groups.
const splitText = (sources: SaveSources): string => texts(sources)[3] ?? "";
// A use of the PDF part from production code of Orders.
const ordersUse = useEdge(40, ["orders/place.ts", 60], "reports/pdf.ts#render");
// The IDs user-1 to user-<count> in this order. The component model has no such component. The text names each one by its ID.
const userIds = (count: number): string[] => Array.from({ length: count }, (_, index) => `user-${index + 1}`);
// The split candidate of Reports where the split evidence of the comparison gives the part PDF the users user-1 to user-<count>.
function usedBy(count: number): SaveSources {
  const sources = split();
  const users = userIds(count).map((component) => ({ component, edges: 1 }));
  const splitEvidence = sources.comparison.splitEvidence.map((evidence) => ({ ...evidence,
    parts: evidence.parts.map((part) => (part.name === "PDF" ? { ...part, users } : part)) }));
  return { ...sources, comparison: { ...sources.comparison, splitEvidence } };
}
// The text of the question of the split candidate of Reports on the default edges, with `users` as the users in sentence 4.
const questionWith = (users: string): string => ["Reports is a split candidate with 2 parts: PDF and mail.",
  "reports does two things.", "The call graph has no edge between the parts.",
  `Other components that use a part from production code: ${users}.`, "Must Reports be more than one component?"].join(" ");

describe("the question of a leak group", () => {
  test("names the sites of a group with more sites and the public member of the review, on the component of the member and the " +
    "caller component", () => {
    expect(built()[0]).toEqual({ id: "save-001-question-1", subjectRefs: ["billing", "orders"],
      text: "Orders uses Row of Billing from production code at 3 sites. The first is in orders/place.ts at line 11. The " +
        "proposed interface of Billing does not list Row. The leak review selected \"leak\": Orders reads the stored rows. The " +
        "review names the public member billing/api.ts#make for the caller. Must Orders stop this use?",
      evidenceRefs: ["save-001-findings#/leakGroups/0", "comparison-001-file@comparison.json#/leakGroups/0"] });
  });

  // The group is from test code. Orders owns the test file, so Orders is the caller component.
  test("names the one site of a group with one site, a member with its member path, and the reason of a group without an " +
    "explanation", () => {
    expect(built()[1]).toEqual({ id: "save-001-question-2", subjectRefs: ["billing", "orders"],
      text: "Orders uses Store.raw of Billing from test code, in orders/place.test.ts at line 5. The proposed interface of " +
        "Billing does not list Store.raw. The leak review has no explanation for this group: The group is from test code. Is " +
        "Store.raw a part of the interface of Billing, or does Orders use an internal detail?",
      evidenceRefs: ["save-001-findings#/leakGroups/1", "comparison-001-file@comparison.json#/leakGroups/1"] });
  });

  // Orders owns helper, and Billing is the caller component (ticket S5).
  test("has the component of the member and then the caller component as its subjects", () => {
    expect(built()[2]).toEqual({ id: "save-001-question-3", subjectRefs: ["orders", "billing"],
      text: "Billing uses helper of Orders from production code, in billing/api.ts at line 20. The proposed interface of Orders " +
        "does not list helper. The leak review selected \"interface too narrow\": Billing needs the helper of Orders. Is helper a " +
        "part of the interface of Orders?",
      evidenceRefs: ["save-001-findings#/leakGroups/2", "comparison-001-file@comparison.json#/leakGroups/2"] });
  });

  // The group of Row: the caller Orders, the member Row of Billing in billing/api.ts.
  test.each<[string, Partial<ComparisonReviewedGroup>, string]>([
    ["leak without a public member", { selection: "leak", publicMember: null },
      "The leak review selected \"leak\": A text of the worker. Must Orders stop this use?"],
    ["interface-too-narrow", { selection: "interface-too-narrow", publicMember: null },
      "The leak review selected \"interface too narrow\": A text of the worker. Is Row a part of the interface of Billing?"],
    ["wrong-owner with the owner caller", { selection: "wrong-owner", owner: "caller", publicMember: null },
      "The leak review selected \"wrong owner\": A text of the worker. Do the caller files belong to Billing?"],
    ["wrong-owner with the owner member", { selection: "wrong-owner", owner: "member", publicMember: null },
      "The leak review selected \"wrong owner\": A text of the worker. Does billing/api.ts belong to Orders?"],
    ["unclear", { selection: "unclear", publicMember: null },
      "The leak review selected \"unclear\": A text of the worker. Is this use a leak, or is the interface of Billing too narrow?"],
    ["not-explained", { selection: "not-explained", publicMember: null },
      "The leak review has no explanation for this group: A text of the worker. Is Row a part of the interface of Billing, or " +
        "does Orders use an internal detail?"],
  ])("gives the result of the review and the question of the selection %s", (_name, change, review) => {
    expect(texts(reviewed(1, { ...change, explanation: "A text of the worker." }))[0]).toBe("Orders uses Row of Billing from " +
      "production code at 3 sites. The first is in orders/place.ts at line 11. The proposed interface of Billing does not list " +
      `Row. ${review}`);
  });

  test("names each role of the caller code: production, test and other", () => {
    const other = useEdge(30, ["billing/gen.ts", 4], "orders/place.ts#helper");
    expect(texts(saveSources([...defaultEdges, other])).map(use)).toEqual([
      "Orders uses Row of Billing from production code at 3 sites. The first is in orders/place.ts at line 11.",
      "Orders uses Store.raw of Billing from test code, in orders/place.test.ts at line 5.",
      "Billing uses helper of Orders from production code, in billing/api.ts at line 20.",
      "Billing uses helper of Orders from other code, in billing/gen.ts at line 4."]);
  });

  test("keeps the explanation of the worker without a change", () => {
    const explanation = "Orders reads the rows\nof the store, and the text has no full stop";
    expect(texts(reviewed(1, { selection: "unclear", explanation, publicMember: null }))[0])
      .toContain(`The leak review selected "unclear": ${explanation} Is this use a leak,`);
  });
});

describe("the question of a split candidate", () => {
  test("has the component as its only subject, the entries of the findings record and of the component model, and five sentences", () => {
    expect(built(split([ordersUse])).at(-1)).toEqual({ id: "save-001-question-4", subjectRefs: ["reports"],
      text: "Reports is a split candidate with 2 parts: PDF and mail. reports does two things. The call graph has no edge between " +
        "the parts. Other components that use a part from production code: PDF: Orders; mail: none. Must Reports be more than " +
        "one component?",
      evidenceRefs: ["save-001-findings#/splitCandidates/0", "components-001-file@component-model.json#/splitCandidates/0"] });
  });

  // An edge in one part, an edge to the rest of the component and an edge from another component are not between the parts.
  test.each<[string, CallGraphEdge[], string]>([
    ["no edge", [useEdge(41, ["reports/mail/queue.ts", 4], "reports/mail/send.ts#send"),
      useEdge(42, ["reports/pdf.ts", 30], "reports/shared.ts#format"), ordersUse], "The call graph has no edge between the parts."],
    ["one edge", [useEdge(41, ["reports/pdf.ts", 31], "reports/mail/send.ts#send"),
      useEdge(42, ["reports/mail/queue.ts", 5], "reports/mail/send.ts#send")], "The call graph has 1 edge between the parts."],
    ["more edges", [useEdge(41, ["reports/pdf.ts", 31], "reports/mail/send.ts#send"),
      useEdge(42, ["reports/mail/queue.ts", 6], "reports/pdf.ts#render"), useEdge(43, ["reports/pdf.ts", 32], "reports/mail/queue.ts#push")],
    "The call graph has 3 edges between the parts."],
  ])("counts the edges between the parts: %s", (_name, edges, sentence) => {
    expect(splitText(split(edges))).toContain(` reports does two things. ${sentence} Other components `);
  });

  // The test file of Orders and the generated file of Billing also use the PDF part: they are not production code.
  test("names the users of each part from production code in the order of the component model, and none for a part without a user",
    () => {
      const billingUse = useEdge(41, ["billing/api.ts", 61], "reports/pdf.ts#render");
      expect(splitText(split([ordersUse, billingUse]))).toContain(" Other components that use a part from production code: PDF: " +
        "Billing and Orders; mail: none. Must Reports be more than one component?");
      expect(splitText(split())).toContain(" Other components that use a part from production code: PDF: none; mail: none. ");
    });

  // Sentence 4 names at most 20 users of a part. The fixed findings record has each user.
  test("names the first 20 users of a part with 21 users in their order, and then the number of the other users", () => {
    expect(splitText(usedBy(21))).toBe(questionWith(`PDF: ${userIds(20).join(", ")} and 1 more; mail: none`));
  });

  test("names each user of a part with 20 users, with no number of other users", () => {
    expect(splitText(usedBy(20))).toBe(questionWith(`PDF: ${userIds(19).join(", ")} and user-20; mail: none`));
  });

  test("names three parts in the order of the candidate", () => {
    const text = splitText(split([ordersUse], [pdf, mail, { name: "shared code", paths: ["reports/shared.ts"] }]));
    expect(text).toStartWith("Reports is a split candidate with 3 parts: PDF, mail and shared code. ");
    expect(text).toContain(" Other components that use a part from production code: PDF: Orders; mail: none; shared code: none. ");
  });
});

test("the questions are the leak groups in the order of the findings record and then the split candidates, with IDs from 1", () => {
  const orders = { component: "orders", parts: [{ name: "placing", paths: ["orders/place.ts"] }, { name: "refunds",
    paths: ["orders/refund.ts"] }] };
  const questions = built(saveSources(defaultEdges, [{ component: "reports", parts: [pdf, mail] }, orders]));
  expect(questions.map(({ id, subjectRefs, evidenceRefs }) => [id, subjectRefs.join(" "), evidenceRefs[0]])).toEqual([
    ["save-001-question-1", "billing orders", "save-001-findings#/leakGroups/0"],
    ["save-001-question-2", "billing orders", "save-001-findings#/leakGroups/1"],
    ["save-001-question-3", "orders billing", "save-001-findings#/leakGroups/2"],
    ["save-001-question-4", "reports", "save-001-findings#/splitCandidates/0"],
    ["save-001-question-5", "orders", "save-001-findings#/splitCandidates/1"]]);
  expect(questions[4]?.evidenceRefs[1]).toBe("components-001-file@component-model.json#/splitCandidates/1");
  expect(questions[4]?.text).toStartWith("Orders is a split candidate with 2 parts: placing and refunds. orders does two things. ");
});

test("a leak review that does not review a leak group stops the builder with the sentence of the leak review", () => {
  const sources = saveSources();
  sources.review = { ...sources.review, groups: sources.review.groups.slice(1) };
  expect(() => built(sources)).toThrow("The leak review comparison-001-file@leak-review.json does not review the leak groups of the " +
    "comparison record comparison-001-file@comparison.json.");
});
