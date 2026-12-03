import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { CallGraph, CallGraphUnboundReason, ComponentModel, SurfaceInventory } from "../../../src/generated/contracts.ts";
import { sourceExtension } from "../../../src/record-checks.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { workspaceRepository } from "../../fixtures/passes/workspace-repository.ts";
import { CallGraphPassRun } from "../../support/call-graph-pass-run.ts";
import { type CommandResult, toolsRoot } from "../../support/commands.ts";
import { freezeGeneratedModel } from "../../support/frozen-pass-run.ts";
import { callGraphUsage as usage, commandOutcome, completeStageOne, editManifest, newPassRun, passCommand }
  from "../../support/pass-run.ts";
import { changedCodeMessage } from "../../support/producer-record.ts";
import { textAt } from "../../support/source-ranges.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";

// call-graph start and collect (CR-006, tickets G1 to G3 and G5) on copies of one pass run
// of the seeded repository with a frozen model (ticket C4): the saved start.json and
// call-graph.json, the edges and the call sites of the seeded files, the targets of the edges
// as members of the frozen surface inventory, the refusals of collect, a target with two
// compiler configurations, a target with a package.json that is not UTF-8 text, and a
// workspace whose package app imports the package model by its name. Each other target gets a
// small generated packet for each pass of the model, so that its model is frozen.
type Json = Record<string, unknown>;

const runs = new CallGraphPassRun("started");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const ajv =addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const startContract = ajv.compile({ $ref: "PassAttemptStart.json" });
const graphContract = ajv.compile({ $ref: "CallGraph.json" });
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const sourcePaths = (files: Record<string, string>): string[] => Object.keys(files).filter((path) => sourceExtension.test(path)).sort();
const call = (run: StageOneRun, action: string, id = attemptId): CommandResult => passCommand(run, id, ["call-graph", action]);
const attemptFile = (run: StageOneRun, name: string, id = attemptId): string => join(run.work, "evidence", id, name);
const savedJson = <Saved>(run: StageOneRun, name: string, id = attemptId): Saved =>
  JSON.parse(readFileSync(attemptFile(run, name, id), "utf8")) as Saved;
const savedGraph = (run: StageOneRun): CallGraph => savedJson<CallGraph>(run, "call-graph.json");

// A pass run of the target after Stage 1, in a new folder of the scratch folder of the file, with a small generated packet for
// each pass of the model, so that its model is frozen.
function frozenRun(name: string, target: Record<string, string>, change: (run: StageOneRun) => void = () => undefined): StageOneRun {
  const folder = join(runs.scratch, name);
  mkdirSync(folder);
  const run = newPassRun(folder, target);
  change(run);
  completeStageOne(run);
  freezeGeneratedModel(run, folder);
  return run;
}

// The command refuses with exit code 1 and one sentence, and the run does not change.
function expectRefused(run: StageOneRun, command: () => CommandResult, message: string): void {
  expect(commandOutcome(run, command)).toEqual({ status: 1, stdout: "", stderr: message + "\n", changedRun: false });
}

function changeJson(path: string, change: (record: Json) => Json): void {
  writeFileSync(path, JSON.stringify(change(JSON.parse(readFileSync(path, "utf8")) as Json), null, 2) + "\n");
}

describe("call-graph start", () => {
  test("makes the attempt folder with start.json of the call-graph command, which the contract accepts", () => {
    const run = runs.copy("frozen");
    const { status, stdout, stderr } = call(run, "start");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    const record = JSON.parse(readFileSync(attemptFile(run, "start.json"), "utf8")) as Json;
    expect(startContract(record)).toBe(true);
    expect({ command: record.command, attemptId: record.attemptId, snapshotRef: record.snapshotRef })
      .toEqual({ command: "call-graph", attemptId, snapshotRef: "snapshot-check" });
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
  }, commandTimeout);

  // Ticket G6 adds finish and verify to the usage.
  test.each<[string, string, string[], string]>([
    ["no action", attemptId, ["call-graph"], usage],
    ["an unknown action", attemptId, ["call-graph", "read"], usage],
    ["an extra argument", attemptId, ["call-graph", "collect", "now"], usage],
    ["an attempt ID with a capital letter", "Call-graph-001", ["call-graph", "start"],
      "Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as call-graph-001."],
  ])("refuses %s before it reads the run", (_name, id, args, message) => {
    const run = runs.copy("frozen");
    expectRefused(run, () => passCommand(run, id, args), message);
  }, commandTimeout);
});

describe("call-graph collect", () => {
  test("saves call-graph.json, which the contract accepts, with one group of the seeded files and the record of the type checker", () => {
    const run = runs.copy("started");
    const { status, stdout, stderr } = call(run, "collect");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/call-graph.json ` +
      "with 1 compiler group, 16 edges, 30 call sites, 1 unbound call site and 0 skipped files.\n" });
    const text = readFileSync(attemptFile(run, "call-graph.json"), "utf8");
    const graph = JSON.parse(text) as CallGraph;
    expect(text).toBe(JSON.stringify(graph, null, 2) + "\n");
    expect(graphContract(graph)).toBe(true);
    expect({ formatVersion: graph.formatVersion, attemptId: graph.attemptId, snapshotRef: graph.snapshotRef, groups: graph.groups })
      .toEqual({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check",
        groups: [{ id: "compiler-1", compilerSettingsRef: "settings-001#/configs/0", files: sourcePaths(seededRepository) }] });
    expect(graph.tool.name).toBe("ts-morph snapshot project (TypeScript type checker)");
    // ts-morph keeps the TypeScript library files in this module.
    const library = "@ts-morph/common/dist/ts-morph-common.js";
    expect(graph.tool.modules[library]).toBe(sha256(readFileSync(join(toolsRoot, "node_modules", library))));
    expect(graph.limits.length).toBeGreaterThan(0);
    // The seeded repository declares no workspace, so the type checker has no links.
    expect(graph.packages).toEqual([]);
  }, commandTimeout);

  test("gives an edge to each use of a top-level declaration or a member of another seeded file", () => {
    const run = runs.copy("started");
    expect(call(run, "collect").status).toBe(0);
    const { edges } = savedGraph(run);
    // The name at each site, read from the seeded text at the saved range.
    const named = edges.map(({ id, group, kind, from, to, writtenPath }) => [id, group, kind, from.path, from.symbol,
      from.declaration, textAt(seededRepository[from.path] ?? "", [[from.start, from.end]]), `${to.path}#${to.symbol}`, to.member,
      writtenPath]);
    // The kind, the caller path, symbol and declaration, the name at the site, the target, its member and the written path
    // of each edge. A member of a value, such as save in store.save(), has no written path.
    const place = ["src/orders/orders.ts", "OrderService", "OrderService.place"];
    const refund = ["src/orders/refunds.ts", "refund", "refund"];
    const orderTest = ["test/orders.test.ts", null, null];
    const invoice = (symbol: string): string => `src/billing/invoice.ts#${symbol}`;
    const expected: [string, (string | null)[], string, string, string | null, string | null][] = [
      ["call", ["src/legacy/exporter.ts", "exportRow", "exportRow"], "formatLine", invoice("formatLine"), null,
        "../billing/invoice.js"],
      ["call", place, "createInvoice", invoice("createInvoice"), null, "../billing/index.js"],
      ["call", place, "formatLine", invoice("formatLine"), null, "../billing/index.js"],
      ["new", place, "InvoiceStore", invoice("InvoiceStore"), null, "../billing/index.js"],
      ["call", place, "save", invoice("InvoiceStore"), "save", null],
      ["call", place, "loadStore", invoice("loadStore"), null, "../billing/index.js"],
      ["call", place, "save", invoice("InvoiceStore"), "save", null],
      ["call", place, "renderPdf", "src/reporting/pdf.ts#renderPdf", null, "../reporting/pdf.js"],
      ["type", refund, "Row", invoice("Row"), null, "../billing/invoice.js"],
      ["call", refund, "createInvoice", invoice("createInvoice"), null, "../billing/invoice.js"],
      ["value", refund, "key", invoice("Row"), "key", null],
      ["value", refund, "value", invoice("Row"), "value", null],
      ["new", orderTest, "OrderService", "src/orders/orders.ts#OrderService", null, "../src/orders/orders.js"],
      ["call", orderTest, "place", "src/orders/orders.ts#OrderService", "place", null],
      ["new", orderTest, "InvoiceStore", invoice("InvoiceStore"), null, "../src/billing/index.js"],
      ["call", orderTest, "rawRows", invoice("InvoiceStore"), "rawRows", null],
    ];
    expect(named).toEqual(expected.map(([kind, from, name, to, member, written], index) =>
      [`${attemptId}-edge-${index + 1}`, "compiler-1", kind, ...from, name, to, member, written]));
  }, commandTimeout);

  // Ticket I1 moved here from interfaces-collect.test.ts: the call graph needs a frozen model, and the frozen model has the
  // surface inventory of the interface pass.
  test("gives each target of an edge of the call graph in a file that a component owns the identity of a member", () => {
    const run = runs.copy("started");
    expect(call(run, "collect").status).toBe(0);
    const graph = savedGraph(run);
    const model = savedJson<ComponentModel>(run, "component-model.json", "components-001");
    const owned = new Set(model.files.filter(({ owner }) => owner !== null).map(({ path }) => path));
    const members = new Set(savedJson<SurfaceInventory>(run, "surface.json", "interfaces-001").components
      .flatMap(({ members: items }) => items.map(({ path, symbol, member }) => JSON.stringify([path, symbol, member]))));
    const targets = graph.edges.filter(({ to }) => owned.has(to.path)).map(({ to }) => JSON.stringify([to.path, to.symbol, to.member]));
    expect(targets).toHaveLength(16);
    expect(targets.filter((target) => !members.has(target))).toEqual([]);
  }, commandTimeout);

  test("counts the call sites of each seeded file, and lists the one call site that the type checker cannot bind", () => {
    const run = runs.copy("started");
    expect(call(run, "collect").status).toBe(0);
    const graph = savedGraph(run);
    // The files in path order: the call sites, then the bound, the outside and the unbound call sites.
    expect(graph.coverage.map(({ path, callSites, bound, outside, unbound }) => [path, callSites, bound, outside, unbound])).toEqual([
      ["src/billing/index.ts", 0, 0, 0, 0],
      ["src/billing/invoice.ts", 7, 2, 5, 0],
      ["src/legacy/exporter.ts", 1, 1, 0, 0],
      ["src/orders/orders.ts", 8, 8, 0, 0],
      ["src/orders/refunds.ts", 2, 1, 1, 0],
      ["src/plugins/plugins.ts", 1, 0, 0, 1],
      ["src/reporting/email.ts", 2, 0, 2, 0],
      ["src/reporting/pdf.ts", 2, 0, 2, 0],
      ["test/orders.test.ts", 7, 4, 3, 0],
    ]);
    expect(graph.unbound).toEqual([{ id: `${attemptId}-unbound-1`, group: "compiler-1", kind: "call", reason: "computed-member",
      from: { path: "src/plugins/plugins.ts", symbol: "run", declaration: "run", start: { line: 12, column: 3 },
        end: { line: 12, column: 17 } },
      expression: "handlers[name]", writtenPath: null }]);
    // One entry for each reason, in the order of the contract.
    const reasons = (contracts.$defs.CallGraphUnboundReason.anyOf as { const: CallGraphUnboundReason }[]).map((reason) => reason.const);
    expect(graph.unboundCounts).toEqual(reasons.map((reason) =>
      ({ reason, sites: Number(reason === "computed-member"), saved: Number(reason === "computed-member") })));
    expect({ omittedEdges: graph.omittedEdges, unresolvedModules: graph.unresolvedModules, skipped: graph.skipped }).toEqual({
      omittedEdges: 0, skipped: [], unresolvedModules: [{ name: "node:assert/strict", kind: "external", imports: 1 },
        { name: "node:test", kind: "external", imports: 1 }] });
  }, commandTimeout);

  const settingsPath = (run: StageOneRun): string => join(run.work, "evidence/settings.json");
  test.each<[string, (run: StageOneRun) => void, string | ((run: StageOneRun) => string)]>([
    ["the producer code changed", (run) => changeJson(join(run.work, "evidence/producer.json"),
      (record) => ({ ...record, codeDigest: "0".repeat(64) })), (run) => changedCodeMessage(run.work).trimEnd()],
    ["the run uses the six stages", (run) => editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest),
      "This run uses the six-stage workflow. call-graph is a command of the pass workflow."],
    ["the attempt has no start.json", (run) => rmSync(attemptFile(run, "start.json")), `The attempt ${attemptId} has no start.json.`],
    ["the attempt is an attempt of another command", (run) => changeJson(attemptFile(run, "start.json"),
      (record) => ({ ...record, command: "components" })), `The attempt ${attemptId} is an attempt of components, not of call-graph.`],
    ["the inventory file changed", (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
      "The inventory evidence/inventory.json changed after call-graph start."],
    ["the attempt already has call-graph.json", (run) => expect(call(run, "collect").status).toBe(0),
      `The attempt ${attemptId} already has call-graph.json.`],
    ["run.yaml does not register the settings record", (run) => editManifest(run, (manifest) => {
      const { "settings-001": _settings, ...artifacts } = manifest.artifacts as Json;
      return { ...manifest, artifacts };
    }), "run.yaml does not register settings-001."],
    ["the settings record changed", (run) => appendFileSync(settingsPath(run), " "),
      "The artifact settings-001 (evidence/settings.json) does not have the SHA-256 that run.yaml registers."],
    ["the settings record describes another snapshot", (run) => {
      changeJson(settingsPath(run), (record) => ({ ...record, snapshotId: "snapshot-other" }));
      editManifest(run, (manifest) => ({ ...manifest, artifacts: { ...manifest.artifacts as Json,
        "settings-001": { path: "evidence/settings.json", sha256: sha256(readFileSync(settingsPath(run))) } } }));
    }, "The settings record settings-001 does not describe this snapshot."],
    ["a source file of the snapshot changed", (run) => appendFileSync(join(run.work, "snapshot/src/orders/orders.ts"), "\n"),
      "The snapshot file src/orders/orders.ts changed after Stage 1."],
    // The call graph checks the bytes of each file that it reads, also of a package.json, before the type checker reads it.
    ["a file that the type checker reads changed", (run) => appendFileSync(join(run.work, "snapshot/package.json"), "\n"),
      "The snapshot file package.json changed after Stage 1."],
  ])("refuses the attempt when %s, and saves no file", (_name, change, message) => {
    const run = runs.copy("started");
    change(run);
    expectRefused(run, () => call(run, "collect"), typeof message === "string" ? message : message(run));
  }, commandTimeout);
});

describe("the compiler groups of call-graph collect", () => {
  // The seeded repository with a configuration for src, one for test, and a script that no configuration selects.
  const json = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";
  const target: Record<string, string> = { ...seededRepository,
    "tsconfig.json": json({ compilerOptions: { strict: true, target: "ES2022", module: "NodeNext", moduleResolution: "NodeNext",
      noEmit: true }, include: ["src"] }),
    "test/tsconfig.json": json({ extends: "../tsconfig.json", compilerOptions: { types: [] }, include: ["."] }),
    "scripts/report.mjs": "import { renderPdf } from '../src/reporting/pdf.js';\n\nrenderPdf('report');\n" };

  test("gives each file to one group, and each edge to the group of its caller file", () => {
    const run = frozenRun("groups", target);
    expect(call(run, "start").status).toBe(0);
    expect(call(run, "collect").stdout).toBe(`Saved evidence/${attemptId}/call-graph.json ` +
      "with 3 compiler groups, 17 edges, 31 call sites, 1 unbound call site and 0 skipped files.\n");
    const graph = savedGraph(run);
    expect(graphContract(graph)).toBe(true);
    // Stage 1 lists test/tsconfig.json first. The groups are in the order of their first file.
    const source = sourcePaths(target).filter((path) => path.startsWith("src/"));
    expect(graph.groups).toEqual([
      { id: "fallback", compilerSettingsRef: null, files: ["scripts/report.mjs"] },
      { id: "compiler-2", compilerSettingsRef: "settings-001#/configs/1", files: source },
      { id: "compiler-1", compilerSettingsRef: "settings-001#/configs/0", files: ["test/orders.test.ts"] },
    ]);
    expect(graph.groups.flatMap(({ files }) => files).sort()).toEqual(sourcePaths(target));
    const groupOf = new Map(graph.groups.flatMap(({ id, files }) => files.map((path) => [path, id])));
    expect(graph.edges.filter(({ group, from }) => groupOf.get(from.path) !== group)).toEqual([]);
    expect(graph.edges.map(({ from, to }) => [from.path, to.symbol, to.member])).toEqual(expect.arrayContaining([
      ["scripts/report.mjs", "renderPdf", null], ["test/orders.test.ts", "OrderService", null],
      ["test/orders.test.ts", "OrderService", "place"], ["test/orders.test.ts", "InvoiceStore", null],
      ["test/orders.test.ts", "InvoiceStore", "rawRows"]]));
  }, 180_000);
});

describe("a target with a package.json that is not UTF-8 text", () => {
  test("lists the file in skipped and saves the call graph without it", () => {
    // The type checker reads the nearest package.json of each file of src for its module format.
    const run = frozenRun("latin1", seededRepository, ({ target }) =>
      writeFileSync(join(target, "src/package.json"), Buffer.from("{ \"name\": \"café\" }\n", "latin1")));
    expect(call(run, "start").status).toBe(0);
    const { status, stdout, stderr } = call(run, "collect");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/call-graph.json ` +
      "with 1 compiler group, 16 edges, 30 call sites, 1 unbound call site and 1 skipped file.\n" });
    const graph = savedGraph(run);
    expect(graphContract(graph)).toBe(true);
    expect(graph.skipped).toEqual([{ path: "src/package.json", reason: "The file is not UTF-8 text." }]);
  }, 180_000);
});

describe("a workspace whose package app imports the package model by its name", () => {
  test("saves the edge to the source file of model and the links of the members, which the contract accepts", () => {
    const run = frozenRun("workspace", workspaceRepository);
    expect(call(run, "start").status).toBe(0);
    const { status, stdout, stderr } = call(run, "collect");
    expect({ status, stdout, stderr }).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/call-graph.json ` +
      "with 1 compiler group, 1 edge, 2 call sites, 0 unbound call sites and 0 skipped files.\n" });
    const graph = savedGraph(run);
    expect(graphContract(graph)).toBe(true);
    // The target has no compiler settings, so its files get the Choom parsing profile, which resolves imports as a bundler does.
    expect(graph.groups).toEqual([{ id: "choom-default-v1", compilerSettingsRef: "settings-001#/parsingProfile",
      files: sourcePaths(workspaceRepository) }]);
    expect({ edges: graph.edges, unresolvedModules: graph.unresolvedModules, packages: graph.packages }).toEqual({
      edges: [{ id: `${attemptId}-edge-1`, group: "choom-default-v1", kind: "call",
        from: { path: "packages/app/src/checkout.ts", symbol: "checkout", declaration: "checkout", start: { line: 4, column: 22 },
          end: { line: 4, column: 29 } },
        to: { path: "packages/model/src/prices.ts", symbol: "priceOf", member: null }, writtenPath: "@shop/model" }],
      unresolvedModules: [],
      packages: [{ name: "@shop/app", path: "packages/app", workspace: "package.json" },
        { name: "@shop/model", path: "packages/model", workspace: "package.json" }] });
  }, 180_000);
});
