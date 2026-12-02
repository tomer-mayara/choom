import { describe, expect, test } from "bun:test";
import { savedMessage } from "../../src/comparison.ts";
import type { SplitCandidate } from "../../src/comparison-splits.ts";
import type { CallGraphEdge, ComparisonSplitEvidence, ComparisonSplitPart } from "../../src/generated/contracts.ts";
import { attemptId, compared, edge } from "../support/comparison-sources.ts";

// The split evidence of the comparison (CR-006, ticket L5) on the small model of
// comparison-sources.ts. Reports is a split candidate with two parts: rendering has
// reports/pdf.ts by its exact path, and mail has the two files below reports/mail by a folder
// selector. reports/shared.ts and the test file reports/pdf.test.ts are in the rest. For each
// part, the record counts the edges between two files of the part, to each other part, to the
// rest and from the rest, and to the part from other components and from files without an
// owner. Each edge whose target file is in a part counts one time, of each kind.

const pdf = "reports/pdf.ts";
const mailFiles = ["reports/mail/queue.ts", "reports/mail/send.ts"];
const rendering = { name: "rendering", paths: [pdf] };
const reports: SplitCandidate = { component: "reports", parts: [rendering, { name: "mail", paths: ["reports/mail/**"] }] };
// A split candidate of Billing. Billing comes before Reports in the component model.
const billing: SplitCandidate = { component: "billing", parts: [{ name: "invoices", paths: ["billing/api.ts"] },
  { name: "storage", paths: ["billing/store.ts"] }] };

// A part with its files, the edges to each other part by its name, in the order of the parts, and the other counts. A count
// that `counts` does not give is 0.
const part = (name: string, files: string[], toParts: Record<string, number>, counts: Partial<ComparisonSplitPart> = {}):
  ComparisonSplitPart => ({ name, files, internalEdges: 0, toParts: Object.entries(toParts).map(([other, edges]) => ({ part: other,
  edges })), toRest: 0, fromRest: 0, users: [], otherUses: 0, unownedUses: 0, ...counts });
// The split evidence of Reports with the counts of each part, and the edges from rendering to mail and from mail to rendering.
const reportsEntry = (renderingCounts: Partial<ComparisonSplitPart> = {}, mailCounts: Partial<ComparisonSplitPart> = {},
  [toMail, toRendering] = [0, 0]): ComparisonSplitEvidence => ({ component: "reports", parts: [part("rendering", [pdf],
  { mail: toMail }, renderingCounts), part("mail", mailFiles, { rendering: toRendering }, mailCounts)], restFiles: 2 });
// The split evidence of the edges with the split candidates, by default Reports.
const evidence = (edges: CallGraphEdge[], splits: SplitCandidate[] = [reports]): ComparisonSplitEvidence[] =>
  compared(edges, { splits }).splitEvidence;

describe("the parts of a split candidate", () => {
  test("have the files of the component that the path selectors of each part select: an exact path, and a folder with /**", () => {
    const [entry] = evidence([]);
    expect(entry).toEqual(reportsEntry());
    expect(Object.keys(entry ?? {})).toEqual(["component", "parts", "restFiles"]);
    expect(Object.keys(entry?.parts[0] ?? {})).toEqual(["name", "files", "internalEdges", "toParts", "toRest", "fromRest", "users",
      "otherUses", "unownedUses"]);
    expect(Object.keys(entry?.parts[0]?.toParts[0] ?? {})).toEqual(["part", "edges"]);
  });

  test("count an edge between two files of one part in internalEdges", () => {
    expect(evidence([edge(1, "reports/mail/send.ts", "reports/mail/queue.ts#enqueue")])).toEqual([reportsEntry({}, { internalEdges: 1 })]);
  });

  test("count an edge from a file of one part to a file of another part in toParts of the caller part, in each direction", () => {
    expect(evidence([edge(1, pdf, "reports/mail/send.ts#send"), edge(2, "reports/mail/queue.ts", `${pdf}#renderPdf`),
      edge(3, "reports/mail/send.ts", `${pdf}#renderPdf`)])).toEqual([reportsEntry({}, {}, [1, 2])]);
  });

  test("list the edges to each other part in the order of the parts, for three parts", () => {
    const three: SplitCandidate = { component: "reports", parts: [{ name: "queue", paths: ["reports/mail/queue.ts"] }, rendering,
      { name: "sending", paths: ["reports/mail/send.ts"] }] };
    const [entry] = evidence([edge(1, "reports/mail/send.ts", "reports/mail/queue.ts#enqueue"), edge(2, "reports/mail/send.ts",
      `${pdf}#renderPdf`), edge(3, "reports/mail/send.ts", `${pdf}#renderPdf`), edge(4, pdf, "reports/mail/queue.ts#enqueue")], [three]);
    expect(entry?.parts.map(({ name, files, toParts }) => [name, files, toParts])).toEqual([
      ["queue", ["reports/mail/queue.ts"], [{ part: "rendering", edges: 0 }, { part: "sending", edges: 0 }]],
      ["rendering", [pdf], [{ part: "queue", edges: 1 }, { part: "sending", edges: 0 }]],
      ["sending", ["reports/mail/send.ts"], [{ part: "queue", edges: 1 }, { part: "rendering", edges: 2 }]],
    ]);
    expect(entry?.restFiles).toBe(2);
  });

  // The test file of Reports is in the rest, and an edge between two files of the rest does not count.
  test("count the edges between a part and the rest in each direction, and restFiles counts the files of the component in no part",
    () => {
      expect(evidence([edge(1, pdf, "reports/shared.ts#format"), edge(2, "reports/shared.ts", "reports/mail/send.ts#send"),
        edge(3, "reports/pdf.test.ts", `${pdf}#renderPdf`), edge(4, "reports/pdf.test.ts", "reports/shared.ts#format")]))
        .toEqual([reportsEntry({ toRest: 1, fromRest: 1 }, { fromRest: 1 })]);
      const whole: SplitCandidate = { component: "reports", parts: [{ name: "pdf", paths: [pdf, "reports/pdf.test.ts",
        "reports/shared.ts"] }, { name: "mail", paths: ["reports/mail/**"] }] };
      expect(evidence([], [whole]).map(({ parts, restFiles }) => [parts.map(({ files }) => files.length), restFiles]))
        .toEqual([[[3, 2], 0]]);
    });
});

describe("the users of a part", () => {
  // An edge from a part to a file of another component does not count.
  test("are the other components whose production files use the part, with their edges, in the order of the component model",
    () => {
      const [entry] = evidence([edge(1, "orders/place.ts", `${pdf}#renderPdf`), edge(2, "billing/store.ts", `${pdf}#renderPdf`),
        edge(3, "orders/refund.ts", `${pdf}#renderPdf`), edge(4, "orders/place.ts", "reports/mail/send.ts#send"),
        edge(5, pdf, "orders/place.ts#place")]);
      expect(entry).toEqual(reportsEntry({ users: [{ component: "billing", edges: 1 }, { component: "orders", edges: 2 }] },
        { users: [{ component: "orders", edges: 1 }] }));
      expect(Object.keys(entry?.parts[0]?.users[0] ?? {})).toEqual(["component", "edges"]);
    });

  // orders/support.ts has the Stage 1 roles source and tests, so it is test code. billing/gen.ts is a generated file.
  test("do not have a component that uses the part only from test code or from other code: otherUses counts those edges", () => {
    expect(evidence([edge(1, "orders/place.test.ts", `${pdf}#renderPdf`), edge(2, "billing/gen.ts", `${pdf}#renderPdf`),
      edge(3, "orders/support.ts", "reports/mail/queue.ts#enqueue")])).toEqual([reportsEntry({ otherUses: 2 }, { otherUses: 1 })]);
  });

  test("do not have a file without an owner: unownedUses counts its edges, also from a file that the component model does not list",
    () => {
      expect(evidence([edge(1, "legacy/export.ts", `${pdf}#renderPdf`), edge(2, "scripts/run.ts", "reports/mail/send.ts#send"),
        edge(3, "scripts/run.ts", `${pdf}#renderPdf`)])).toEqual([reportsEntry({ unownedUses: 2 }, { unownedUses: 1 })]);
    });
});

describe("the edges of the split evidence", () => {
  // An edge from each file to each other file. Only the edges to a file of a part and from a part to the rest count.
  test("count each edge whose target file is in a part one time, in one field of a part", () => {
    const paths = ["billing/api.ts", "billing/gen.ts", "billing/store.ts", "legacy/export.ts", "orders/place.test.ts",
      "orders/place.ts", "orders/refund.ts", "orders/support.ts", ...mailFiles, "reports/pdf.test.ts", pdf, "reports/shared.ts",
      "scripts/run.ts"];
    const edges = paths.flatMap((from) => paths.filter((to) => to !== from).map((to) => [from, to]))
      .map(([from = "", to = ""], index) => edge(index + 1, from, `${to}#run`));
    const [entry] = evidence(edges);
    expect(entry).toEqual(reportsEntry({ toRest: 2, fromRest: 2, users: [{ component: "billing", edges: 2 },
      { component: "orders", edges: 2 }], otherUses: 3, unownedUses: 2 }, { internalEdges: 2, toRest: 4, fromRest: 4,
      users: [{ component: "billing", edges: 4 }, { component: "orders", edges: 4 }], otherUses: 6, unownedUses: 4 }, [2, 2]));
    const counted = (entry?.parts ?? []).reduce((sum, { internalEdges, toParts, fromRest, users, otherUses, unownedUses }) => sum +
      internalEdges + fromRest + otherUses + unownedUses + [...toParts, ...users].reduce((all, item) => all + item.edges, 0), 0);
    expect(counted).toBe(edges.filter(({ to }) => [pdf, ...mailFiles].includes(to.path)).length);
  });

  // The parts of a component can share a type and no code.
  test("count an edge of each kind, also a use in a type", () => {
    const kinds: CallGraphEdge["kind"][] = ["call", "new", "jsx", "type", "value"];
    expect(evidence([...kinds.map((kind, index) => edge(index + 1, "orders/place.ts", `${pdf}#Report`, null, kind)),
      edge(6, "reports/mail/send.ts", `${pdf}#Report`, null, "type")]))
      .toEqual([reportsEntry({ users: [{ component: "orders", edges: 5 }] }, {}, [0, 1])]);
  });
});

describe("the split evidence of the record", () => {
  test("is an empty list for a component model without a split candidate", () => {
    expect(compared([edge(1, "orders/place.ts", `${pdf}#renderPdf`)]).splitEvidence).toEqual([]);
  });

  test("has one entry for each split candidate, in the order of the split candidates of the component model", () => {
    const record = compared([edge(1, "billing/store.ts", `${pdf}#renderPdf`), edge(2, pdf, "billing/store.ts#Opaque")],
      { splits: [reports, billing] });
    expect(record.splitEvidence).toEqual([reportsEntry({ users: [{ component: "billing", edges: 1 }] }),
      { component: "billing", parts: [part("invoices", ["billing/api.ts"], { storage: 0 }), part("storage", ["billing/store.ts"],
        { invoices: 0 }, { users: [{ component: "reports", edges: 1 }] })], restFiles: 1 }]);
  });

  test("gives the same bytes for the same inputs", () => {
    const edges = [edge(1, "orders/place.ts", `${pdf}#renderPdf`), edge(2, "billing/store.ts", "reports/mail/send.ts#send"),
      edge(3, "reports/mail/send.ts", "reports/shared.ts#format")];
    expect(JSON.stringify(compared(edges, { splits: [reports, billing] })))
      .toBe(JSON.stringify(compared(edges, { splits: [reports, billing] })));
  });
});

describe("the fourth line of comparison collect", () => {
  // The edge between two files of the part mail does not go from one part to another part.
  test("names the split candidates, and the candidates whose parts have no edge to another part", () => {
    const record = compared([edge(1, "reports/mail/send.ts", "reports/mail/queue.ts#enqueue"),
      edge(2, "billing/store.ts", "billing/api.ts#make")], { splits: [reports, billing] });
    expect(savedMessage(`evidence/${attemptId}/comparison.json`, record).split("\n").slice(3))
      .toEqual(["Split candidates: 2. Candidates without an edge between their parts: 1."]);
    expect(savedMessage(`evidence/${attemptId}/comparison.json`, compared([])).split("\n").slice(3))
      .toEqual(["Split candidates: 0. Candidates without an edge between their parts: 0."]);
  });
});
