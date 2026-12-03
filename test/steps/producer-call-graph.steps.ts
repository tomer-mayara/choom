import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { After, AfterAll, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse } from "yaml";
import type { CallGraph, CallGraphEdge, CallGraphSite, CallGraphTarget, RunManifest }
  from "../../packages/producer/src/generated/contracts.ts";
import { seededRepository } from "../../packages/producer/test/fixtures/passes/seeded-repository.ts";
import { workspaceRepository } from "../../packages/producer/test/fixtures/passes/workspace-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { freezeGeneratedModel, scenarioChain } from "../../packages/producer/test/support/frozen-pass-run.ts";
import { commandOutcome, completeStageOne, newPassRun, passCommand } from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios make a pass run of the seeded repository, or of a small workspace,
// through the command line (CR-006, tickets G1 to G3 and G5), with a frozen model
// (ticket C4), run call-graph start and collect in a new attempt, and read the edges, the
// unbound call sites, the coverage and the module names that do not resolve of the saved
// call-graph.json. The run of the seeded repository is a copy of the one frozen run of the
// test process, with the reviewed packets of the passes of the model (frozen-pass-run.ts).
// The workspace gets a small generated packet for each pass. Ticket G6 publishes the
// collected call graph with call-graph finish, and reads run.yaml and call-graph verify.
// The scenarios of producer-model-independence.steps.ts use the When step of collect.
export interface CallGraphWorld extends World {
  callGraphScratch?: string;
  callGraphRun?: StageOneRun;
  // True when a Given step started the call graph attempt. Then the When step of collect runs only collect (ticket C4).
  callGraphStarted?: boolean;
  // The result of call-graph collect, whether it changed the run, and the record that it saved.
  collectResult?: CommandResult & { changedRun: boolean };
  callGraph?: CallGraph;
  placeEdge?: CallGraphEdge;
  saveTarget?: CallGraphTarget;
  // The result of call-graph finish (ticket G6).
  finishResult?: CommandResult;
}

const attemptId = "call-graph-001";
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const ordersPath = "src/orders/orders.ts";
const invoicePath = "src/billing/invoice.ts";
const pluginsPath = "src/plugins/plugins.ts";
const ordersText = seededRepository[ordersPath] ?? "";
const pluginsText = seededRepository[pluginsPath] ?? "";
// The caller in the package app, and the source file of the package model.
const checkoutPath = "packages/app/src/checkout.ts";
const pricesPath = "packages/model/src/prices.ts";

function savedGraph(world: CallGraphWorld): CallGraph {
  assert.ok(world.callGraph, `call-graph collect saved no call graph: ${world.collectResult?.stderr ?? "run it first."}`);
  return world.callGraph;
}

function callGraphRun(world: CallGraphWorld): StageOneRun {
  assert.ok(world.callGraphRun, "Make the pass run first.");
  return world.callGraphRun;
}

// The range of a name in the first line of a seeded file that holds the text `at`: the
// line and the columns from 1, with the end after the last character of the name.
function siteRange(at: string, name: string, path = ordersPath): Pick<CallGraphSite, "start" | "end"> {
  const lines = (seededRepository[path] ?? "").split("\n");
  const line = lines.findIndex((text) => text.includes(at)) + 1;
  assert.ok(line > 0 && at.includes(name), `The seeded ${path} must hold ${at}.`);
  const column = (lines[line - 1] ?? "").indexOf(at) + at.indexOf(name) + 1;
  return { start: { line, column }, end: { line, column: column + name.length } };
}

// The one edge from OrderService.place at the name save in the text `at` of the seeded orders.ts.
function saveEdgeAt(world: CallGraphWorld, at: string): CallGraphEdge {
  const { start, end } = siteRange(at, "save");
  const edges = savedGraph(world).edges.filter(({ from }) => from.path === ordersPath &&
    from.declaration === "OrderService.place" && isDeepStrictEqual([from.start, from.end], [start, end]));
  assert.equal(edges.length, 1, `Expected one edge at the name save of ${at}: ${JSON.stringify(edges)}`);
  return edges[0] as CallGraphEdge;
}

// A copy of the frozen pass run of the seeded repository in a new scratch folder. The first scenario of the test process makes the
// frozen run.
function makePassRun(world: CallGraphWorld): void {
  world.callGraphScratch = makeScratch();
  world.callGraphRun = scenarioChain.get().copy("frozen", join(world.callGraphScratch, "run"));
}

After({ tags: "@producer" }, function (this: CallGraphWorld) {
  if (this.callGraphScratch) removeScratch(this.callGraphScratch);
});

AfterAll(() => scenarioChain.remove());

Given("a pass run where OrderService.place in orders.ts calls createInvoice through the Billing barrel", { timeout: 300_000 },
  function (this: CallGraphWorld) {
    assert.match(ordersText, /^import \{ createInvoice,[^}]*\} from '\.\.\/billing\/index\.js';$/m,
      `The seeded ${ordersPath} must import createInvoice from the Billing barrel.`);
    assert.equal(seededRepository["src/billing/index.ts"], "export * from './invoice.js';\n");
    makePassRun(this);
  });

Given("a pass run where the function run in plugins.ts calls a handler through handlers[name]", { timeout: 300_000 },
  function (this: CallGraphWorld) {
    assert.match(pluginsText, /^export function run\(name: string\): void \{\n {2}handlers\[name\]\(\);\n\}$/m,
      `The seeded ${pluginsPath} must call handlers[name]() in the function run.`);
    makePassRun(this);
  });

Given("a pass run where OrderService.place makes an InvoiceStore and calls save on it", { timeout: 300_000 },
  function (this: CallGraphWorld) {
    // place saves through the instance that it makes, and through the awaited result of loadStore.
    for (const line of ["const store = new InvoiceStore();", "await store.save(invoice);", "const loaded = await loadStore();",
      "await loaded.save(invoice);"]) assert.ok(ordersText.includes(line), `The seeded ${ordersPath} must hold ${line}`);
    assert.match(seededRepository[invoicePath] ?? "", /^export async function loadStore\(\): Promise<InvoiceStore> \{$/m,
      `The seeded ${invoicePath} must declare that loadStore gives an InvoiceStore.`);
    makePassRun(this);
  });

Given("a pass run on a workspace where the package app imports priceOf from the package model by its name", { timeout: 180_000 },
  function (this: CallGraphWorld) {
    const manifest = (path: string): unknown => JSON.parse(workspaceRepository[path] ?? "{}");
    assert.deepEqual(manifest("package.json"), { name: "shop", private: true, type: "module", workspaces: ["packages/*"] },
      "The root package.json must declare the workspace packages/*.");
    assert.deepEqual(manifest("packages/model/package.json"), { name: "@shop/model", version: "1.0.0", type: "module",
      exports: { ".": "./src/prices.ts" } }, "The exports of the package model must name its source file.");
    assert.match(workspaceRepository[checkoutPath] ?? "", /^import \{ priceOf \} from '@shop\/model';$/m,
      `The ${checkoutPath} must import priceOf by the name of the package model.`);
    assert.match(workspaceRepository[pricesPath] ?? "", /^export function priceOf\(/m, `The ${pricesPath} must declare priceOf.`);
    // The workspace gets a small generated packet for each pass of the model.
    this.callGraphScratch = makeScratch();
    const run = completeStageOne(newPassRun(this.callGraphScratch, workspaceRepository));
    freezeGeneratedModel(run, this.callGraphScratch);
    this.callGraphRun = run;
  });

// Runs call-graph start, unless a Given step started the attempt, and then call-graph collect. A refused collect saves no record.
When("the operator runs call-graph collect", { timeout: 60_000 }, function (this: CallGraphWorld) {
  const run = callGraphRun(this);
  if (!this.callGraphStarted) {
    const result = passCommand(run, attemptId, ["call-graph", "start"]);
    assert.equal(result.status, 0, `call-graph start failed: ${result.stderr}`);
  }
  this.collectResult = commandOutcome(run, () => passCommand(run, attemptId, ["call-graph", "collect"]));
  if (this.collectResult.status === 0)
    this.callGraph = JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "call-graph.json"), "utf8")) as CallGraph;
});

Then("one edge goes from OrderService.place to createInvoice in invoice.ts", function (this: CallGraphWorld) {
  const edges = savedGraph(this).edges.filter(({ from, to }) => from.path === ordersPath &&
    from.declaration === "OrderService.place" && to.path === invoicePath && to.symbol === "createInvoice");
  assert.equal(edges.length, 1, `Expected one edge from OrderService.place to createInvoice: ${JSON.stringify(edges)}`);
  this.placeEdge = edges[0];
});

Then("the edge records the call site, the written import path and the kind call", function (this: CallGraphWorld) {
  assert.ok(this.placeEdge, "Find the edge from OrderService.place to createInvoice first.");
  // The site is the name createInvoice in the line of place that calls it.
  const { from: { start, end }, writtenPath, kind } = this.placeEdge;
  assert.deepEqual({ start, end, writtenPath, kind },
    { ...siteRange("= createInvoice(", "createInvoice"), writtenPath: "../billing/index.js", kind: "call" });
});

Then("the call store.save has an edge to the member save of InvoiceStore", function (this: CallGraphWorld) {
  const { kind, to, writtenPath } = saveEdgeAt(this, "store.save(invoice)");
  // No import gives the member of a value, so the edge has no written path.
  assert.deepEqual({ kind, to, writtenPath },
    { kind: "call", to: { path: invoicePath, symbol: "InvoiceStore", member: "save" }, writtenPath: null });
  this.saveTarget = to;
});

Then("the call on the awaited result of loadStore has an edge to the same member", function (this: CallGraphWorld) {
  assert.ok(this.saveTarget, "Find the edge of store.save first.");
  const { kind, to, writtenPath } = saveEdgeAt(this, "loaded.save(invoice)");
  assert.deepEqual({ kind, to, writtenPath }, { kind: "call", to: this.saveTarget, writtenPath: null });
});

Then("the unbound list has the call site handlers[name] with the reason computed-member", function (this: CallGraphWorld) {
  const sites = savedGraph(this).unbound.filter(({ from }) => from.path === pluginsPath);
  // The callee has no name of a member, so the range is the whole callee.
  assert.deepEqual(sites.map(({ kind, reason, from, expression, writtenPath }) => ({ kind, reason, from, expression, writtenPath })),
    [{ kind: "call", reason: "computed-member", expression: "handlers[name]", writtenPath: null,
      from: { path: pluginsPath, symbol: "run", declaration: "run", ...siteRange("handlers[name]();", "handlers[name]", pluginsPath) } }]);
});

Then("the coverage of plugins.ts counts one call site and one unbound call site", function (this: CallGraphWorld) {
  const entries = savedGraph(this).coverage.filter(({ path }) => path === pluginsPath);
  assert.deepEqual(entries, [{ path: pluginsPath, callSites: 1, bound: 0, outside: 0, unbound: 1 }]);
});

Then("one edge goes from the caller in app to priceOf in the source file of model", function (this: CallGraphWorld) {
  const edges = savedGraph(this).edges.filter(({ to }) => to.symbol === "priceOf");
  // The edge names the source file of model in the snapshot, and the module name that the caller writes.
  assert.deepEqual(edges.map(({ kind, from, to, writtenPath }) => ({ kind, from: [from.path, from.declaration], to, writtenPath })),
    [{ kind: "call", from: [checkoutPath, "checkout"], to: { path: pricesPath, symbol: "priceOf", member: null },
      writtenPath: "@shop/model" }]);
});

Then("the name of the package model is not in the list of module names that do not resolve", function (this: CallGraphWorld) {
  const modules = savedGraph(this).unresolvedModules.filter(({ name }) => name.startsWith("@shop/"));
  assert.deepEqual(modules, [], `Expected no unresolved module of the workspace: ${JSON.stringify(modules)}`);
});

// Ticket G6: the files of the attempt folder, and run.yaml.
const attemptFiles = (world: CallGraphWorld): string[] => readdirSync(join(callGraphRun(world).work, "evidence", attemptId)).sort();
const savedManifest = (world: CallGraphWorld): RunManifest =>
  parse(readFileSync(join(callGraphRun(world).work, "run.yaml"), "utf8")) as RunManifest;

Given("a pass run with a collected call graph attempt", { timeout: 300_000 }, function (this: CallGraphWorld) {
  makePassRun(this);
  for (const action of ["start", "collect"]) {
    const result = passCommand(callGraphRun(this), attemptId, ["call-graph", action]);
    assert.equal(result.status, 0, `call-graph ${action} failed: ${result.stderr}`);
  }
});

When("the operator runs call-graph finish", { timeout: 60_000 }, function (this: CallGraphWorld) {
  this.finishResult = passCommand(callGraphRun(this), attemptId, ["call-graph", "finish"]);
});

// finish prints the number of edges that the record holds. It changes progress and passes of run.yaml.
Then("the run manifest names the call graph of that attempt", function (this: CallGraphWorld) {
  const { status, stdout, stderr } = this.finishResult ?? {};
  const { edges } = JSON.parse(readFileSync(join(callGraphRun(this).work, "evidence", attemptId, "call-graph.json"), "utf8")) as CallGraph;
  assert.ok(edges.length > 1, "The call graph of the seeded repository must have more than one edge.");
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stderr: "",
    stdout: `Published the call graph of ${attemptId}: ${edges.length} edges. Run call-graph verify.\n` });
  const { progress, passes } = savedManifest(this);
  assert.deepEqual({ progress: progress.callGraph, passes: passes?.callGraph },
    { progress: "complete", passes: { attemptRef: attemptId, recordRef: `${attemptId}-file@call-graph.json` } });
});

// finish saves no file in the attempt: the attempt has the files of start and collect. run.yaml registers each of them, and no
// other file of the attempt.
Then("each file of the attempt is registered with its SHA-256", function (this: CallGraphWorld) {
  const names = attemptFiles(this);
  assert.deepEqual(names, ["call-graph.json", "start.json"]);
  const { artifacts } = savedManifest(this);
  const registered = Object.entries(artifacts).filter(([ref]) => ref.startsWith(`${attemptId}-file@`));
  assert.deepEqual(Object.fromEntries(registered), Object.fromEntries(names.map((name) => [`${attemptId}-file@${name}`,
    { path: `evidence/${attemptId}/${name}`, sha256: sha256(readFileSync(join(callGraphRun(this).work, "evidence", attemptId, name))) }])));
});

Then("call-graph verify finds the published call graph", { timeout: 60_000 }, function (this: CallGraphWorld) {
  const run = callGraphRun(this);
  assert.deepEqual(commandOutcome(run, () => passCommand(run, attemptId, ["call-graph", "verify"])), { status: 0, stderr: "",
    changedRun: false, stdout: `Verified the call graph of ${attemptId}: ${attemptFiles(this).length} registered files, and the 3 ` +
      "frozen records have their SHA-256.\n" });
});
