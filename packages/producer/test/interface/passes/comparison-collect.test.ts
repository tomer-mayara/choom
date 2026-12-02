import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewPrompt } from "../../../src/comparison-review-prompt.ts";
import type { CallGraph, CallGraphSite, Comparison, ComparisonCallSites, ComparisonComponent, ComparisonCount, ComparisonGroup,
  ComparisonReviewList, ComparisonRoleCounts, ComparisonSite, PassAttemptStart } from "../../../src/generated/contracts.ts";
import { reviewedPacket, seededSources } from "../../fixtures/passes/component-packet.ts";
import { ownerOf } from "../../fixtures/passes/fixed-files.ts";
import { seededLeakGroups } from "../../fixtures/passes/leak-review-packet.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { ComparisonPassRun } from "../../support/comparison-pass-run.ts";
import { editArtifact, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// comparison collect (CR-006, tickets L1 to L5) on copies of one pass run of the seeded
// repository after comparison start, with a frozen model and a published call graph. The
// Stage 1 review gives the folder test the role tests, so the test file of Orders has the
// caller role test. collect saves comparison.json with the comparison of the seeded
// repository, which the contract accepts, and prints four lines. The expected record comes
// from the seeded files, the reviewed packets of the fixtures and the 16 edges of the call
// graph of call-graph.test.ts. The numbers of call sites are copies of the coverage of the
// saved call graph. A refusal prints one sentence and saves no file. Ticket L6: collect also
// saves the review list leak-groups.json and the prompt review-prompt.md, and prints six lines.
type Json = Record<string, unknown>;

const runs = new ComparisonPassRun("comparison started");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const comparisonContract = schemas.compile({ $ref: "Comparison.json" });
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const collect = (run: StageOneRun) => () => runs.comparison(run, "collect");
const recordPath = (run: StageOneRun, ref: string): string => join(run.work, "evidence", ...ref.split("-file@"));
const savedRecord = (run: StageOneRun): Comparison =>
  JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "comparison.json"), "utf8")) as Comparison;
const refs = { freeze: "interfaces-001-file@freeze.json", components: "components-001-file@component-model.json",
  interfaces: "interfaces-001-file@interface-model.json", callGraph: "call-graph-001-file@call-graph.json",
  scope: "components-001-file@scope.json", surface: "interfaces-001-file@surface.json" };
const invoice = "src/billing/invoice.ts";
const orders = "src/orders/orders.ts";
const refunds = "src/orders/refunds.ts";
const exporter = "src/legacy/exporter.ts";
const ordersTest = "test/orders.test.ts";
const notInterfaceModel = `The record ${refs.interfaces} is not an interface model of the component model ${refs.components}.`;
const notComponentModel = `The record ${refs.components} is not a component model of the snapshot snapshot-check.`;
const notCallGraph = `The record ${refs.callGraph} is not a call graph of the snapshot snapshot-check.`;
const noCallGraph = "Run call-graph finish before comparison collect: run.yaml names no published call graph.";

// The use site of the name in the one line of the seeded file that holds the text `at`, in the declarations of the caller.
function from(path: string, at: string, name: string): CallGraphSite {
  const lines = (seededRepository[path] ?? "").split("\n");
  const index = lines.findIndex((text) => text.includes(at));
  if (index < 0 || !at.includes(name)) throw new Error(`The seeded ${path} must hold ${at} with ${name}.`);
  const column = (lines[index] ?? "").indexOf(at) + at.indexOf(name) + 1;
  const holders: Record<string, [string, string]> = { [orders]: ["OrderService", "OrderService.place"], [refunds]: ["refund", "refund"],
    [exporter]: ["exportRow", "exportRow"] };
  const [symbol = null, declaration = null] = holders[path] ?? [];
  return { path, symbol, declaration, start: { line: index + 1, column }, end: { line: index + 1, column: column + name.length } };
}

// The site of the edge `number` of the call graph to the member of invoice.ts, or to another target.
const site = (number: number, kind: ComparisonSite["kind"], use: CallGraphSite, member: string, writtenPath: string | null):
  ComparisonSite => ({ edgeRef: `call-graph-001-edge-${number}`, kind, from: use,
  target: member.includes("#") ? member : `${invoice}#${member}`, writtenPath });
// A group of the caller component orders with the ID <attempt ID>-<id>, such as comparison-001-leak-1.
const group = (id: string, [component, member, entry]: [string, string, number], callerRole: ComparisonGroup["callerRole"],
  sites: ComparisonSite[]): ComparisonGroup => ({ id: `${attemptId}-${id}`, component,
  member: member.includes("#") ? member : `${invoice}#${member}`, entry, callerComponent: "orders", callerRole, sites });
// The counts of each caller role, each as [groups, sites, typeSites].
type Numbers = [groups: number, sites: number, typeSites?: number];
const count = ([groups, sites, typeSites = 0]: Numbers): ComparisonCount => ({ groups, sites, typeSites });
const roles = ({ production = [0, 0], test = [0, 0] }: { production?: Numbers; test?: Numbers } = {}): ComparisonRoleCounts =>
  ({ production: count(production), test: count(test), other: count([0, 0]) });
// The summary of a component without its call sites.
const summary = (id: string, [leaksIn, leaksOut, usesIn]: ComparisonRoleCounts[], publicMembers: number, unused: string[]):
  Omit<ComparisonComponent, "callSites"> => ({ id, leaksIn: leaksIn ?? roles(), leaksOut: leaksOut ?? roles(),
  usesIn: usesIn ?? roles(), publicMembers, unusedPublicMembers: unused });

// The comparison of the seeded repository without the inputs, the call sites and the limits. The reviewed interface packet
// gives the class public in the entries 1, 3, 4 and 5, and the class internal in the entry 2. No component owns
// src/legacy/exporter.ts, and the test of Orders uses OrderService and OrderService.place in its own component.
const expected: Omit<Comparison, "inputs" | "callSites" | "limits" | "components"> &
  { components: Omit<ComparisonComponent, "callSites">[] } = {
  formatVersion: 1, attemptId, snapshotRef: "snapshot-check",
  edges: { total: 16, sameOwner: 2, publicUses: 8, leaks: 5, unclassified: 0, unowned: 1, omitted: 0 },
  leaks: roles({ production: [2, 4, 1], test: [1, 1] }), uses: roles({ production: [5, 7], test: [1, 1] }),
  leakGroups: [
    group("leak-1", ["billing", "Row", 2], "production", [site(9, "type", from(refunds, "rows: Row[]", "Row"), "Row",
      "../billing/invoice.js"), site(11, "value", from(refunds, "row.key", "key"), "Row.key", null),
    site(12, "value", from(refunds, "row.value", "value"), "Row.value", null)]),
    group("leak-2", ["billing", "formatLine", 2], "production", [site(3, "call", from(orders, "formatLine({", "formatLine"),
      "formatLine", "../billing/index.js")]),
    group("leak-3", ["billing", "InvoiceStore.rawRows", 2], "test", [site(16, "call", from(ordersTest, ".rawRows(", "rawRows"),
      "InvoiceStore.rawRows", null)]),
  ],
  useGroups: [
    group("use-1", ["billing", "createInvoice", 1], "production", [site(2, "call", from(orders, "= createInvoice(", "createInvoice"),
      "createInvoice", "../billing/index.js"), site(10, "call", from(refunds, "createInvoice('refund-'", "createInvoice"),
      "createInvoice", "../billing/invoice.js")]),
    group("use-2", ["billing", "InvoiceStore", 1], "production", [site(4, "new", from(orders, "new InvoiceStore()", "InvoiceStore"),
      "InvoiceStore", "../billing/index.js")]),
    group("use-3", ["billing", "InvoiceStore", 1], "test", [site(15, "new", from(ordersTest, "new InvoiceStore()", "InvoiceStore"),
      "InvoiceStore", "../src/billing/index.js")]),
    group("use-4", ["billing", "InvoiceStore.save", 1], "production", [site(5, "call", from(orders, "store.save(invoice)", "save"),
      "InvoiceStore.save", null), site(7, "call", from(orders, "loaded.save(invoice)", "save"), "InvoiceStore.save", null)]),
    group("use-5", ["billing", "loadStore", 1], "production", [site(6, "call", from(orders, "await loadStore()", "loadStore"),
      "loadStore", "../billing/index.js")]),
    group("use-6", ["reporting", "src/reporting/pdf.ts#renderPdf", 4], "production", [site(8, "call",
      from(orders, "return renderPdf(", "renderPdf"), "src/reporting/pdf.ts#renderPdf", "../reporting/pdf.js")]),
  ],
  unclassifiedGroups: [],
  unownedSites: [{ ...site(1, "call", from(exporter, "return formatLine(", "formatLine"), "formatLine", "../billing/invoice.js"),
    callerComponent: null, callerRole: "production", component: "billing", targetRole: "production", class: "internal" }],
  // The reason of the entry of unknownOwners of the reviewed component packet.
  unownedFiles: [{ path: exporter, reason: reviewedPacket({ attemptId: "components-001", snapshotRef: "snapshot-check" },
    Object.fromEntries(seededSources.map((path) => [path, "read"]))).unknownOwners?.[0]?.reason ?? null, role: "production", usesOut: 1,
  internalUsesOut: 1, usesIn: 0, callerComponents: [] }],
  leakyComponents: ["billing"],
  components: [
    summary("billing", [roles({ production: [2, 4, 1], test: [1, 1] }), roles(), roles({ production: [4, 6], test: [1, 1] })], 6,
      [`${invoice}#Item`, `${invoice}#Invoice`]),
    summary("orders", [roles(), roles({ production: [2, 4, 1], test: [1, 1] }), roles()], 4, ["src/orders/orders.ts#OrderService",
      "src/orders/orders.ts#OrderService.place", "src/orders/orders.ts#OrderService.receipt", "src/orders/refunds.ts#refund"]),
    summary("reporting", [roles(), roles(), roles({ production: [1, 1] })], 2, ["src/reporting/email.ts#sendReport"]),
    summary("plugins", [roles(), roles(), roles()], 2, ["src/plugins/plugins.ts#register", "src/plugins/plugins.ts#run"]),
  ],
  // The split candidate of the reviewed component packet. Each file of Reporting is in a part. OrderService.place calls
  // renderPdf of PDF rendering, and no other edge has a file of Reporting at an end.
  splitEvidence: [{ component: "reporting", parts: [
    { name: "PDF rendering", files: ["src/reporting/pdf.ts"], internalEdges: 0, toParts: [{ part: "email delivery", edges: 0 }],
      toRest: 0, fromRest: 0, users: [{ component: "orders", edges: 1 }], otherUses: 0, unownedUses: 0 },
    { name: "email delivery", files: ["src/reporting/email.ts"], internalEdges: 0, toParts: [{ part: "PDF rendering", edges: 0 }],
      toRest: 0, fromRest: 0, users: [], otherUses: 0, unownedUses: 0 },
  ], restFiles: 0 }],
};
const savedLines = [`Saved evidence/${attemptId}/comparison.json with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members ` +
  "in 6 use groups, 2 uses in one component, 0 unclassified uses and 1 unowned use.",
"Leaks by caller role: production 4, test 1, other 0. Leaks of the kind type: 1. Leaky components: 1 of 4."];
const splitLine = "Split candidates: 1. Candidates without an edge between their parts: 1.";
// The line of the review list, and the beginning of the line of the prompt (ticket L6).
const listLine = `Saved evidence/${attemptId}/leak-groups.json with 3 leak groups: 2 from production code, 1 from test code and 0 ` +
  "from other code.";
const notSurface = `The record ${refs.surface} is not the surface inventory of the interface model ${refs.interfaces}.`;

// The call sites of the saved call graph of the run, in total and for the files of each component of the fixtures.
function callSitesOf(run: StageOneRun): { total: ComparisonCallSites; components: Record<string, ComparisonCallSites> } {
  const { coverage } = JSON.parse(readFileSync(recordPath(run, refs.callGraph), "utf8")) as CallGraph;
  const sum = (files: typeof coverage): ComparisonCallSites => ({ total: files.reduce((all, file) => all + file.callSites, 0),
    unbound: files.reduce((all, file) => all + file.unbound, 0) });
  return { total: sum(coverage), components: Object.fromEntries(["billing", "orders", "reporting", "plugins"].map((id) =>
    [id, sum(coverage.filter(({ path }) => ownerOf(path)?.id === id))])) };
}

function changeJson(path: string, change: (record: Json) => Json): string {
  const text = JSON.stringify(change(JSON.parse(readFileSync(path, "utf8")) as Json), null, 2) + "\n";
  writeFileSync(path, text);
  return text;
}

// Saves other bytes of the record `ref` and registers their SHA-256 in run.yaml, as a person who changes the record can do.
const replaceJson = (run: StageOneRun, ref: string, change: (record: Json) => Json): void =>
  replaceArtifact(run, ref, changeJson(recordPath(run, ref), change));
// Saves the same record as JSON without the indent: other bytes, with their SHA-256 in run.yaml.
const reformat = (run: StageOneRun, ref: string): void =>
  replaceArtifact(run, ref, JSON.stringify(JSON.parse(readFileSync(recordPath(run, ref), "utf8"))) + "\n");

// Saves other bytes of a frozen record, with their SHA-256 in the freeze record and in run.yaml, as a person who changes the
// model and the freeze can do. The check of the frozen model then finds no difference.
function refreeze(run: StageOneRun, ref: string, change: (record: Json) => Json): void {
  replaceJson(run, ref, change);
  const text = readFileSync(recordPath(run, ref));
  replaceJson(run, refs.freeze, (freeze) => ({ ...freeze, records: (freeze.records as Json[]).map((record) =>
    (record.ref === ref ? { ...record, sha256: sha256(text) } : record)) }));
}

// The record with each item of its list `key` changed.
const changeEach = (key: string, change: (item: Json) => Json) => (record: Json): Json =>
  ({ ...record, [key]: (record[key] as Json[]).map(change) });

describe("comparison collect", () => {
  test("saves comparison.json, which the contract accepts, with the comparison of the seeded repository", () => {
    const run = runs.copy("comparison started");
    const { status, stdout, stderr } = runs.comparison(run, "collect");
    const sites = callSitesOf(run);
    const prompt = readFileSync(join(run.work, "evidence", attemptId, "review-prompt.md"), "utf8");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stderr: "", stdout: [...savedLines, `Not compared: ${sites.total.unbound} ` +
      `of ${sites.total.total} call sites that the call graph did not bind, and 0 edges that the call graph record omits.`, splitLine,
    listLine, `Saved evidence/${attemptId}/review-prompt.md with ${Buffer.byteLength(prompt)} bytes.`, ""].join("\n") });
    const text = readFileSync(join(run.work, "evidence", attemptId, "comparison.json"), "utf8");
    const record = JSON.parse(text) as Comparison;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(comparisonContract(record)).toBe(true);
    const { inputs: _inputs, callSites, limits, components, ...fields } = record;
    expect({ ...fields, components: components.map(({ callSites: _sites, ...component }) => component) }).toEqual(expected);
    expect({ total: callSites, components: Object.fromEntries(components.map(({ id, callSites: own }) => [id, own])) }).toEqual(sites);
    expect(sites.total).toEqual({ total: 30, unbound: 1 });
    expect(limits.length).toBeGreaterThan(0);
    expect(readdirSync(join(run.work, "evidence", attemptId)).sort()).toEqual(["comparison.json", "leak-groups.json", "review-prompt.md",
      "start.json"]);
  }, commandTimeout);

  // Ticket L6: the review list has each leak group of comparison.json with the declarations of its member and its sites, and
  // the prompt names the numbers of the review list and the paths of the records of the run.
  test("saves leak-groups.json, which the contract accepts, with the leak groups of the seeded repository, and the prompt", () => {
    const run = runs.copy("comparison started");
    expect(runs.comparison(run, "collect").status).toBe(0);
    const text = readFileSync(join(run.work, "evidence", attemptId, "leak-groups.json"), "utf8");
    const list = JSON.parse(text) as ComparisonReviewList;
    expect(text).toBe(JSON.stringify(list, null, 2) + "\n");
    expect(schemas.compile({ $ref: "ComparisonReviewList.json" })(list)).toBe(true);
    expect({ ...list, limits: [] }).toEqual({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check", groups: seededLeakGroups,
      limits: [] });
    expect(list.groups.map(({ id }) => id)).toEqual(savedRecord(run).leakGroups.map(({ id }) => id));
    const { runRef } = JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8")) as PassAttemptStart;
    expect(readFileSync(join(run.work, "evidence", attemptId, "review-prompt.md"), "utf8")).toBe(new LeakReviewPrompt({ runRef,
      snapshotRef: "snapshot-check", attemptId, groups: 3, production: 2, test: 1, other: 0,
      componentModelPath: "evidence/components-001/component-model.json", interfaceModelPath: "evidence/interfaces-001/interface-model.json",
      callGraphPath: "evidence/call-graph-001/call-graph.json", hiddenFiles: 0 }).text());
  }, commandTimeout);

  test("names the five records that it read, each with the SHA-256 of its bytes in the run, the scope list last", () => {
    const run = runs.copy("comparison started");
    expect(runs.comparison(run, "collect").status).toBe(0);
    expect(savedRecord(run).inputs).toEqual(([["model-freeze", refs.freeze], ["component-model", refs.components],
      ["interface-model", refs.interfaces], ["call-graph", refs.callGraph], ["scope-list", refs.scope]] as const)
      .map(([kind, ref]) => ({ kind, ref, sha256: sha256(readFileSync(recordPath(run, ref))) })));
  }, commandTimeout);

  test("prints the edges that the call graph record omits in the third line, and the record counts them", () => {
    const run = runs.copy("comparison started");
    replaceJson(run, refs.callGraph, (graph) => ({ ...graph, omittedEdges: 12 }));
    const { status, stdout, stderr } = runs.comparison(run, "collect");
    expect({ status, stderr, third: stdout.split("\n")[2] }).toEqual({ status: 0, stderr: "",
      third: "Not compared: 1 of 30 call sites that the call graph did not bind, and 12 edges that the call graph record omits." });
    expect(savedRecord(run).edges).toEqual({ ...expected.edges, omitted: 12 });
  }, commandTimeout);

  // Ticket L4: a use of a member that the frozen classification gives the class unknown is an unclassified use, and not a leak.
  test("puts a use of a member with the class unknown in an unclassified group with the reason unknown-class", () => {
    const run = runs.unknownMemberRun(`${invoice}#loadStore`);
    const { status, stdout, stderr } = runs.comparison(run, "collect");
    expect({ status, stderr, first: stdout.split("\n")[0] }).toEqual({ status: 0, stderr: "", first: `Saved evidence/${attemptId}/` +
      "comparison.json with 16 edges: 5 leaks in 3 leak groups, 7 uses of public members in 5 use groups, 2 uses in one component, " +
      "1 unclassified use and 1 unowned use." });
    const record = savedRecord(run);
    expect(comparisonContract(record)).toBe(true);
    // The reviewed packet has five entries of classification, so the new entry of loadStore is the entry 6.
    expect(record.unclassifiedGroups).toEqual([{ id: `${attemptId}-unclassified-1`, component: "billing", reason: "unknown-class",
      member: `${invoice}#loadStore`, entry: 6, callerComponent: "orders", callerRole: "production",
      sites: [site(6, "call", from(orders, "await loadStore()", "loadStore"), "loadStore", "../billing/index.js")] }]);
    expect(record.useGroups.map(({ member }) => member)).not.toContain(`${invoice}#loadStore`);
    expect(record.components[0]?.publicMembers).toBe(5);
  }, 120_000);
});

describe("the refusals of comparison collect", () => {
  const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["the attempt has no start.json", (run) => rmSync(attemptFile(run, "start.json")), `The attempt ${attemptId} has no start.json.`],
    ["the attempt is an attempt of another command", (run) => changeJson(attemptFile(run, "start.json"),
      (start) => ({ ...start, command: "call-graph" })), `The attempt ${attemptId} is an attempt of call-graph, not of comparison.`],
    ["the inventory file changed", (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
      "The inventory evidence/inventory.json changed after comparison start."],
    ["the interface model changed after the freeze", (run) => reformat(run, refs.interfaces),
      `The interface model ${refs.interfaces} changed after the freeze of the model.`],
    ["the model of the run is not frozen", (run) => editManifest(run, ({ progress, ...manifest }) => ({ ...manifest,
      progress: { ...progress as Json, interfaces: undefined } })), "The model of the run is not frozen: run interfaces finish."],
    ["run.yaml names no published call graph", (run) => editManifest(run, ({ passes, ...manifest }) => ({ ...manifest,
      passes: { ...passes as Json, callGraph: undefined } })), noCallGraph],
    ["run.yaml registers a file of the attempt", (run) => editArtifact(run, `${attemptId}-file@start.json`, () =>
      ({ path: `evidence/${attemptId}/start.json`, sha256: sha256(readFileSync(attemptFile(run, "start.json"))) })),
    `The attempt ${attemptId} is published. Start a new attempt.`],
    ["the attempt already has comparison.json", (run) => expect(runs.comparison(run, "collect").status).toBe(0),
      `The attempt ${attemptId} already has comparison.json.`],
    // Ticket L6: collect also refuses an attempt that has the review list or the prompt.
    ["the attempt already has leak-groups.json", (run) => writeFileSync(attemptFile(run, "leak-groups.json"), "{}\n"),
      `The attempt ${attemptId} already has leak-groups.json.`],
    ["the attempt already has review-prompt.md", (run) => writeFileSync(attemptFile(run, "review-prompt.md"), "# Prompt\n"),
      `The attempt ${attemptId} already has review-prompt.md.`],
    ["run.yaml names no published component pass", (run) => editManifest(run, ({ progress, ...manifest }) => ({ ...manifest,
      progress: { ...progress as Json, components: undefined } })),
    "Run components finish before comparison collect: run.yaml names no published component pass."],
  ])("refuses the attempt when %s, and saves no file", (_name, change, message) => {
    const run = runs.copy("comparison started");
    change(run);
    expectRefusal(run, collect(run), message);
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["the bytes of the call graph changed", (run) => appendFileSync(recordPath(run, refs.callGraph), " "),
      `The artifact ${refs.callGraph} (evidence/call-graph-001/call-graph.json) does not have the SHA-256 that run.yaml registers.`],
    ["run.yaml does not register the call graph", (run) => editArtifact(run, refs.callGraph, () => undefined),
      `run.yaml does not register ${refs.callGraph}.`],
    ["the call graph describes another snapshot", (run) => replaceJson(run, refs.callGraph, (graph) => ({ ...graph,
      snapshotRef: "snapshot-other" })), notCallGraph],
    ["the call graph is a record of another attempt", (run) => replaceJson(run, refs.callGraph, (graph) => ({ ...graph,
      attemptId: "call-graph-002" })), notCallGraph],
    ["an edge of the call graph has no target", (run) => replaceJson(run, refs.callGraph, changeEach("edges",
      ({ to: _to, ...edge }) => edge)), notCallGraph],
    ["the number of omitted edges is below zero", (run) => replaceJson(run, refs.callGraph, (graph) => ({ ...graph, omittedEdges: -1 })),
      notCallGraph],
    ["a file of the coverage has no number of unbound call sites", (run) => replaceJson(run, refs.callGraph, changeEach("coverage",
      ({ unbound: _unbound, ...file }) => file)), notCallGraph],
    ["the call sites of a file are not the sum of its three classes", (run) => replaceJson(run, refs.callGraph, changeEach("coverage",
      (file) => ({ ...file, callSites: (file.callSites as number) + 1 }))), notCallGraph],
    ["the interface model names another component model", (run) => refreeze(run, refs.interfaces, (model) => ({ ...model,
      componentModelRef: "components-002-file@component-model.json" })), notInterfaceModel],
    ["a member of the interface model is in a component that does not own its file", (run) => refreeze(run, refs.interfaces,
      changeEach("members", (member) => (member.id === `${invoice}#formatLine` ? { ...member, component: "orders" } : member))),
    notInterfaceModel],
    ["a member of the interface model has a class that its entry does not give", (run) => refreeze(run, refs.interfaces,
      changeEach("members", (member) => (member.id === `${invoice}#formatLine` ? { ...member, class: "public" } : member))),
    notInterfaceModel],
    ["a member of the interface model names no entry of the classification", (run) => refreeze(run, refs.interfaces,
      changeEach("members", (member) => ({ ...member, entry: 9 }))), notInterfaceModel],
    ["the component model has no files", (run) => refreeze(run, refs.components, ({ files: _files, ...model }) => model),
      notComponentModel],
    // Ticket L5: the split evidence reads the component, the name and the path selectors of each part.
    ["a split candidate of the component model has one part", (run) => refreeze(run, refs.components, changeEach("splitCandidates",
      (candidate) => ({ ...candidate, parts: (candidate.parts as Json[]).slice(0, 1) }))), notComponentModel],
    ["a part of a split candidate has no list of path selectors", (run) => refreeze(run, refs.components, changeEach("splitCandidates",
      (candidate) => ({ ...candidate, parts: (candidate.parts as Json[]).map((part) => ({ ...part, paths: "src/reporting/pdf.ts" })) }))),
    notComponentModel],
    ["the scope list is a record of another attempt", (run) => replaceJson(run, refs.scope, (scope) => ({ ...scope,
      attemptId: "components-002" })), `The record ${refs.scope} is not the scope list of the attempt components-001.`],
    ["a file of the scope list has no roles", (run) => replaceJson(run, refs.scope, changeEach("files", ({ roles: _roles, ...file }) =>
      file)), `The record ${refs.scope} is not the scope list of the attempt components-001.`],
    // Ticket L6: the review list reads the surface inventory and the interface model of the frozen model.
    ["the surface inventory has no member formatLine", (run) => refreeze(run, refs.surface, changeEach("components", (component) =>
      ({ ...component, members: (component.members as Json[]).filter(({ id }) => id !== `${invoice}#formatLine`) }))), notSurface],
    ["a declaration of formatLine in the surface inventory has no kind", (run) => refreeze(run, refs.surface, changeEach("components",
      (component) => ({ ...component, members: (component.members as Json[]).map((member) => (member.id === `${invoice}#formatLine`
        ? { ...member, declarations: (member.declarations as Json[]).map(({ kind: _kind, ...item }) => item) } : member)) }))),
    notSurface],
    ["the surface inventory is a record of another attempt", (run) => refreeze(run, refs.surface, (surface) => ({ ...surface,
      attemptId: "interfaces-002" })), notSurface],
    ["the entry of the internal members of Billing has no reason", (run) => refreeze(run, refs.interfaces, changeEach("classification",
      ({ reason, ...entry }) => (entry.class === "internal" ? entry : { ...entry, reason }))), notInterfaceModel],
  ])("refuses a run when %s, and saves no file", (_name, change, message) => {
    const run = runs.copy("comparison started");
    change(run);
    expectRefusal(run, collect(run), message);
  }, commandTimeout);
});

describe("the order of the checks of comparison collect", () => {
  test("reads start.json before the check of the frozen model, and makes that check before each other check", () => {
    const [unstarted, saved] = [runs.copy("comparison started"), runs.copy("comparison started")];
    editManifest(unstarted, ({ progress, ...manifest }) => ({ ...manifest, progress: { ...progress as Json, interfaces: undefined } }));
    rmSync(join(unstarted.work, "evidence", attemptId, "start.json"));
    expectRefusal(unstarted, collect(unstarted), `The attempt ${attemptId} has no start.json.`);
    expect(runs.comparison(saved, "collect").status).toBe(0);
    reformat(saved, refs.interfaces);
    expectRefusal(saved, collect(saved), `The interface model ${refs.interfaces} changed after the freeze of the model.`);
  }, commandTimeout);

  test("makes the check of the call graph before the refusal of a saved record, and reads the call graph before the scope list", () => {
    const [saved, both] = [runs.copy("comparison started"), runs.copy("comparison started")];
    expect(runs.comparison(saved, "collect").status).toBe(0);
    editManifest(saved, ({ passes, ...manifest }) => ({ ...manifest, passes: { ...passes as Json, callGraph: undefined } }));
    expectRefusal(saved, collect(saved), noCallGraph);
    replaceJson(both, refs.scope, (scope) => ({ ...scope, attemptId: "components-002" }));
    replaceJson(both, refs.callGraph, (graph) => ({ ...graph, snapshotRef: "snapshot-other" }));
    expectRefusal(both, collect(both), notCallGraph);
  }, commandTimeout);
});
