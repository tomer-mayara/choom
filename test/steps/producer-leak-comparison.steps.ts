import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { After, AfterAll, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse } from "yaml";
import type { CallGraph, CallGraphEdge, CallGraphSite, Comparison, ComparisonComponent, ComparisonGroup, ComparisonSplitEvidence,
  ComponentModel, ComponentScope, InterfaceModel, InterfaceModelMember, RunManifest }
  from "../../packages/producer/src/generated/contracts.ts";
import { seededRepository } from "../../packages/producer/test/fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { SeededPassChain } from "../../packages/producer/test/support/frozen-pass-run.ts";
import { commandOutcome, copyPassRun, passCommand } from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios of tickets L1 to L5 (CR-006, pass 5) on copies of one pass run of the seeded
// repository through the command line. Its Stage 1 review gives the folder test the role
// tests (ticket L3), so the test file of Orders is test code. The model is frozen with the
// reviewed packets of the passes of the model (frozen-pass-run.ts), and the call graph is
// collected with call-graph start and collect, and then published with call-graph finish. The
// first scenario of the test process that needs the run makes it, and each scenario copies it.
// comparison start and collect run in a new attempt, and the steps read the saved
// comparison.json with the frozen component model, the frozen interface model, the scope list
// and the published call graph of the run.
interface ComparisonWorld extends World {
  comparisonScratch?: string;
  comparisonRun?: StageOneRun;
  // The result of comparison start, and whether it changed the run.
  comparisonStart?: CommandResult & { changedRun: boolean };
  // The result of comparison collect, and the record that it saved.
  comparisonCollect?: CommandResult;
  comparison?: Comparison;
  // The edge of the call graph that a Given step names.
  namedEdge?: CallGraphEdge;
  // The files of each part of the split candidate that a Given step names, by the name of the part, in the order of the parts.
  splitParts?: Map<string, string[]>;
}

type GraphState = "collected" | "published";

const attemptId = "comparison-001";
const callGraphAttempt = "call-graph-001";
const invoicePath = "src/billing/invoice.ts";
const ordersPath = "src/orders/orders.ts";
const refundsPath = "src/orders/refunds.ts";
const exporterPath = "src/legacy/exporter.ts";
const ordersTestPath = "test/orders.test.ts";
const formatLine = `${invoicePath}#formatLine`;
const createInvoice = `${invoicePath}#createInvoice`;
const rawRows = `${invoicePath}#InvoiceStore.rawRows`;
const row = `${invoicePath}#Row`;

// The value of a JSON record of an attempt of the run.
const savedJson = <Saved>(run: StageOneRun, attempt: string, name: string): Saved =>
  JSON.parse(readFileSync(join(run.work, "evidence", attempt, name), "utf8")) as Saved;
const componentModel = (run: StageOneRun): ComponentModel => savedJson(run, "components-001", "component-model.json");
const scopeList = (run: StageOneRun): ComponentScope => savedJson(run, "components-001", "scope.json");
const interfaceModel = (run: StageOneRun): InterfaceModel => savedJson(run, "interfaces-001", "interface-model.json");
const callGraph = (run: StageOneRun): CallGraph => savedJson(run, callGraphAttempt, "call-graph.json");

// The frozen run of the seeded repository with the role tests for the folder test, and the call graph attempt call-graph-001:
// after call-graph collect, and after call-graph finish. The first call makes the two states in a new scratch folder.
class GraphRuns {
  #scratch: string | undefined;
  readonly #states = new Map<GraphState, StageOneRun>();

  get(state: GraphState): StageOneRun {
    if (this.#states.size === 0) {
      this.#scratch = makeScratch();
      const run = SeededPassChain.make(join(this.#scratch, "chain"), [["test", ["tests"]]]).copy("frozen", join(this.#scratch, "run"));
      for (const [action, kept] of [["start"], ["collect", "collected"], ["finish", "published"]] as const) {
        const result = passCommand(run, callGraphAttempt, ["call-graph", action]);
        assert.equal(result.status, 0, `call-graph ${action} failed: ${result.stderr}`);
        if (kept !== undefined) this.#states.set(kept, copyPassRun(run, join(this.#scratch, kept)));
      }
    }
    const run = this.#states.get(state);
    assert.ok(run, `The scenarios have no run in the state ${state}.`);
    return run;
  }

  remove(): void {
    if (this.#scratch !== undefined) removeScratch(this.#scratch);
    this.#scratch = undefined;
    this.#states.clear();
  }
}

const graphRuns = new GraphRuns();

// A copy of the run in the state, in a new scratch folder of the scenario.
function copyRun(world: ComparisonWorld, state: GraphState): StageOneRun {
  world.comparisonScratch = makeScratch();
  world.comparisonRun = copyPassRun(graphRuns.get(state), join(world.comparisonScratch, "run"));
  return world.comparisonRun;
}

function comparisonRun(world: ComparisonWorld): StageOneRun {
  assert.ok(world.comparisonRun, "Make the pass run first.");
  return world.comparisonRun;
}

function savedComparison(world: ComparisonWorld): Comparison {
  assert.ok(world.comparison, `comparison collect saved no record: ${world.comparisonCollect?.stderr ?? "run it first."}`);
  return world.comparison;
}

function namedEdge(world: ComparisonWorld): CallGraphEdge {
  assert.ok(world.namedEdge, "Find the edge of the Given step first.");
  return world.namedEdge;
}

// The member of the frozen interface model with the ID.
function frozenMember(run: StageOneRun, id: string): InterfaceModelMember {
  const member = interfaceModel(run).members.find((item) => item.id === id);
  assert.ok(member, `The frozen interface model has no member ${id}.`);
  return member;
}

// The ID of the component of the frozen component model with the name, such as billing for Billing.
function componentId(world: ComparisonWorld, name: string): string {
  const component = componentModel(comparisonRun(world)).components.find((item) => item.name === name);
  assert.ok(component, `The frozen component model has no component ${name}.`);
  return component.id;
}

// The owner of a file in the frozen component model.
const ownerOf = (world: ComparisonWorld, path: string): string | null | undefined =>
  componentModel(comparisonRun(world)).files.find((file) => file.path === path)?.owner;

// The one edge of the call graph from the caller file to the target member.
function edgeTo(run: StageOneRun, caller: string, target: string): CallGraphEdge {
  const edges = callGraph(run).edges.filter(({ from, to }) => from.path === caller &&
    `${to.path}#${to.symbol}${to.member === null ? "" : `.${to.member}`}` === target);
  assert.equal(edges.length, 1, `Expected one edge from ${caller} to ${target}: ${JSON.stringify(edges)}`);
  return edges[0] as CallGraphEdge;
}

// The range of the name in the one line of the seeded file that holds the text `at`, with the columns from 1.
function siteRange(path: string, at: string, name: string): Pick<CallGraphSite, "start" | "end"> {
  const lines = (seededRepository[path] ?? "").split("\n");
  const index = lines.findIndex((text) => text.includes(at));
  assert.ok(index >= 0 && at.includes(name), `The seeded ${path} must hold ${at}.`);
  const column = (lines[index] ?? "").indexOf(at) + at.indexOf(name) + 1;
  return { start: { line: index + 1, column }, end: { line: index + 1, column: column + name.length } };
}

// The groups of the list whose member is the member, and the groups of the list with a site of the edge.
const groupsOf = (groups: readonly ComparisonGroup[], member: string): ComparisonGroup[] =>
  groups.filter((group) => group.member === member);
const groupsWith = <Group extends { sites: readonly { edgeRef: string }[] }>(groups: readonly Group[], edge: CallGraphEdge): Group[] =>
  groups.filter(({ sites }) => sites.some(({ edgeRef }) => edgeRef === edge.id));

// The summary of the component with the name.
function summaryOf(world: ComparisonWorld, name: string): ComparisonComponent {
  const id = componentId(world, name);
  const summary = savedComparison(world).components.find((item) => item.id === id);
  assert.ok(summary, `The comparison has no summary of ${name}.`);
  return summary;
}

function splitParts(world: ComparisonWorld): Map<string, string[]> {
  assert.ok(world.splitParts, "Find the split candidate of the Given step first.");
  return world.splitParts;
}

// The one entry of the split evidence of the component with the name.
function splitEvidenceOf(world: ComparisonWorld, name: string): ComparisonSplitEvidence {
  const id = componentId(world, name);
  const entries = savedComparison(world).splitEvidence.filter(({ component }) => component === id);
  assert.equal(entries.length, 1, `The comparison must have one entry of split evidence of ${name}.`);
  return entries[0] as ComparisonSplitEvidence;
}

// A path selector of the component model selects the file at its exact path, or each file below a folder with /**.
const selects = (path: string, selector: string): boolean =>
  selector.endsWith("/**") ? path.startsWith(selector.slice(0, -2)) : path === selector;

After({ tags: "@producer" }, function (this: ComparisonWorld) {
  if (this.comparisonScratch) removeScratch(this.comparisonScratch);
});

AfterAll(() => graphRuns.remove());

Given("the frozen model lists createInvoice as public and formatLine as internal", { timeout: 300_000 },
  function (this: ComparisonWorld) {
    const run = copyRun(this, "published");
    // Each of the two members has its own entry of the classification.
    assert.deepEqual([createInvoice, formatLine].map((id) => frozenMember(run, id)).map(({ class: value, inherited }) =>
      ({ class: value, inherited })), [{ class: "public", inherited: false }, { class: "internal", inherited: false }]);
  });

// A production call: the scope list gives the caller file of Orders no role, so it is a production source file.
Given("the call graph has a production call from Orders to formatLine", function (this: ComparisonWorld) {
  const run = comparisonRun(this);
  assert.equal(ownerOf(this, ordersPath), componentId(this, "Orders"));
  assert.deepEqual(scopeList(run).files.filter(({ path }) => path === ordersPath).map(({ roles, noteRequired }) =>
    ({ roles, noteRequired })), [{ roles: [], noteRequired: true }]);
  const edge = edgeTo(run, ordersPath, formatLine);
  assert.deepEqual({ kind: edge.kind, declaration: edge.from.declaration, ...siteRange(ordersPath, "formatLine({", "formatLine") },
    { kind: "call", declaration: "OrderService.place", start: edge.from.start, end: edge.from.end });
  this.namedEdge = edge;
});

Given("createInvoice is public, and Orders imports it from billing\\/invoice.ts and not from the barrel", { timeout: 300_000 },
  function (this: ComparisonWorld) {
    // The barrel exports each member of invoice.ts, and refunds.ts of Orders imports createInvoice from invoice.ts.
    assert.equal(seededRepository["src/billing/index.ts"], "export * from './invoice.js';\n");
    assert.match(seededRepository[refundsPath] ?? "", /^import \{ createInvoice \} from '\.\.\/billing\/invoice\.js';$/m,
      `The seeded ${refundsPath} must import createInvoice from the invoice file of Billing.`);
    const run = copyRun(this, "published");
    assert.equal(frozenMember(run, createInvoice).class, "public");
    assert.equal(ownerOf(this, refundsPath), componentId(this, "Orders"));
    this.namedEdge = edgeTo(run, refundsPath, createInvoice);
    assert.equal(this.namedEdge.writtenPath, "../billing/invoice.js");
  });

Given("a pass run of the seeded repository with a frozen model and a published call graph", { timeout: 300_000 },
  function (this: ComparisonWorld) {
    const run = copyRun(this, "published");
    const { progress, passes } = parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
    assert.deepEqual({ interfaces: progress.interfaces, callGraph: progress.callGraph, passes: passes?.callGraph },
      { interfaces: "complete", callGraph: "complete",
        passes: { attemptRef: callGraphAttempt, recordRef: `${callGraphAttempt}-file@call-graph.json` } });
  });

// The call graph attempt has call-graph.json, and call-graph finish did not publish it.
Given("a pass run with a frozen model and no published call graph", { timeout: 300_000 }, function (this: ComparisonWorld) {
  const run = copyRun(this, "collected");
  const { progress, passes } = parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
  assert.deepEqual({ interfaces: progress.interfaces, callGraph: progress.callGraph, passes: passes?.callGraph },
    { interfaces: "complete", callGraph: undefined, passes: undefined });
  assert.ok(existsSync(join(run.work, "evidence", callGraphAttempt, "call-graph.json")), "The call graph attempt must be collected.");
});

// Ticket L3: the scope list gives the test file of Orders the Stage 1 role tests, and the classification gives rawRows its own
// entry with the class internal.
Given("a test file of Orders calls InvoiceStore.rawRows, which is internal to Billing", { timeout: 300_000 },
  function (this: ComparisonWorld) {
    const run = copyRun(this, "published");
    assert.equal(ownerOf(this, ordersTestPath), componentId(this, "Orders"));
    assert.deepEqual(scopeList(run).files.filter(({ path }) => path === ordersTestPath).map(({ roles }) => roles), [["tests"]]);
    assert.deepEqual([frozenMember(run, rawRows)].map(({ component, class: value, inherited }) => ({ component, class: value,
      inherited })), [{ component: componentId(this, "Billing"), class: "internal", inherited: false }]);
    this.namedEdge = edgeTo(run, ordersTestPath, rawRows);
  });

// Ticket L3: refunds.ts imports the type Row and names it in the type of the parameter rows.
Given("Orders names the internal type Row of Billing in a type of refunds.ts", { timeout: 300_000 }, function (this: ComparisonWorld) {
  assert.match(seededRepository[refundsPath] ?? "", /^import type \{ Row \} from '\.\.\/billing\/invoice\.js';$/m,
    `The seeded ${refundsPath} must import the type Row.`);
  const run = copyRun(this, "published");
  assert.equal(frozenMember(run, row).class, "internal");
  const edge = edgeTo(run, refundsPath, row);
  assert.deepEqual({ kind: edge.kind, ...siteRange(refundsPath, "rows: Row[]", "Row") },
    { kind: "type", start: edge.from.start, end: edge.from.end });
  this.namedEdge = edge;
});

// Ticket L4: the component model gives src/legacy/exporter.ts no owner, with the reason of the reviewed packet.
Given("a call to formatLine from a file with an unknown owner", { timeout: 300_000 }, function (this: ComparisonWorld) {
  const run = copyRun(this, "published");
  const file = componentModel(run).files.find(({ path }) => path === exporterPath);
  assert.ok(file?.owner === null && typeof file.reason === "string", `The component model must give ${exporterPath} no owner.`);
  this.namedEdge = edgeTo(run, exporterPath, formatLine);
});

// Ticket L5: the frozen component model has one split candidate, of Reporting. The files of a part are the files of Reporting
// in the component model that the path selectors of the part select.
Given("Reporting is a split candidate with the parts PDF rendering and email delivery", { timeout: 300_000 },
  function (this: ComparisonWorld) {
    const model = componentModel(copyRun(this, "published"));
    const reporting = componentId(this, "Reporting");
    assert.deepEqual(model.splitCandidates.map(({ component, parts }) => ({ component, parts: parts.map(({ name }) => name) })),
      [{ component: reporting, parts: ["PDF rendering", "email delivery"] }]);
    this.splitParts = new Map(model.splitCandidates[0]?.parts.map(({ name, paths }) => [name, model.files.filter(({ path, owner }) =>
      owner === reporting && paths.some((selector) => selects(path, selector))).map(({ path }) => path)]));
    assert.ok([...this.splitParts.values()].every((files) => files.length > 0), "Each part of Reporting must have a file.");
  });

// No edge of the call graph goes from a file of one part to a file of the other part. Each edge from a file of Orders to a file
// of Reporting goes to PDF rendering.
Given("no edge connects the two parts, and Orders uses only PDF rendering", function (this: ComparisonWorld) {
  const [pdf = [], email = []] = [splitParts(this).get("PDF rendering"), splitParts(this).get("email delivery")];
  const { edges } = callGraph(comparisonRun(this));
  assert.deepEqual(edges.filter(({ from, to }) => (pdf.includes(from.path) && email.includes(to.path)) ||
    (email.includes(from.path) && pdf.includes(to.path))), []);
  const orders = componentId(this, "Orders");
  const used = edges.filter(({ from, to }) => ownerOf(this, from.path) === orders && [...pdf, ...email].includes(to.path));
  assert.ok(used.length > 0 && used.every(({ to }) => pdf.includes(to.path)),
    `Orders must use only PDF rendering: ${JSON.stringify(used)}`);
});

// Runs comparison start and then comparison collect in a new attempt. A refused collect saves no record.
When("comparison collect compares them", { timeout: 60_000 }, function (this: ComparisonWorld) {
  const run = comparisonRun(this);
  const start = passCommand(run, attemptId, ["comparison", "start"]);
  assert.equal(start.status, 0, `comparison start failed: ${start.stderr}`);
  this.comparisonCollect = passCommand(run, attemptId, ["comparison", "collect"]);
  if (this.comparisonCollect.status === 0) this.comparison = savedJson<Comparison>(run, attemptId, "comparison.json");
});

When("the operator runs comparison start", { timeout: 60_000 }, function (this: ComparisonWorld) {
  const run = comparisonRun(this);
  this.comparisonStart = commandOutcome(run, () => passCommand(run, attemptId, ["comparison", "start"]));
});

Then("one leak group names Billing, formatLine, Orders and the call site", function (this: ComparisonWorld) {
  const edge = namedEdge(this);
  const groups = groupsOf(savedComparison(this).leakGroups, formatLine);
  assert.deepEqual(groups.map(({ component, member, entry, callerComponent, callerRole, sites }) => ({ component, member, entry,
    callerComponent, callerRole, sites })), [{ component: componentId(this, "Billing"), member: formatLine,
    entry: frozenMember(comparisonRun(this), formatLine).entry, callerComponent: componentId(this, "Orders"), callerRole: "production",
    sites: [{ edgeRef: edge.id, kind: "call", from: edge.from, target: formatLine, writtenPath: "../billing/index.js" }] }]);
});

Then("Billing is in the list of leaky components", function (this: ComparisonWorld) {
  assert.ok(savedComparison(this).leakyComponents.includes(componentId(this, "Billing")),
    `Billing is not leaky: ${JSON.stringify(savedComparison(this).leakyComponents)}`);
});

// No leak group has the site of the edge, and the use group of createInvoice has it.
Then("the use is not a leak", function (this: ComparisonWorld) {
  const edge = namedEdge(this);
  const { leakGroups, useGroups } = savedComparison(this);
  assert.deepEqual(groupsWith(leakGroups, edge), []);
  assert.deepEqual(groupsWith(useGroups, edge).map(({ component, member, callerComponent }) => ({ component, member, callerComponent })),
    [{ component: componentId(this, "Billing"), member: createInvoice, callerComponent: componentId(this, "Orders") }]);
});

// The use group of createInvoice has the barrel route of orders.ts and the direct route of refunds.ts, each with its written path.
Then("the record keeps the written path", function (this: ComparisonWorld) {
  const [group] = groupsOf(savedComparison(this).useGroups, createInvoice);
  assert.ok(group, "The comparison has no use group of createInvoice.");
  const barrel = edgeTo(comparisonRun(this), ordersPath, createInvoice);
  assert.deepEqual(group.sites.map(({ edgeRef, from, target, writtenPath }) => ({ edgeRef, path: from.path, target, writtenPath })), [
    { edgeRef: barrel.id, path: ordersPath, target: createInvoice, writtenPath: "../billing/index.js" },
    { edgeRef: namedEdge(this).id, path: refundsPath, target: createInvoice, writtenPath: "../billing/invoice.js" }]);
});

// The five classes together have each edge of the call graph record. The record lists each edge that is not a use in one
// component one time: as a site of a leak group, of a use group or of an unclassified group, or as an unowned site.
Then("each edge of the call graph is in one class", function (this: ComparisonWorld) {
  const graph = callGraph(comparisonRun(this));
  const { edges, leakGroups, useGroups, unclassifiedGroups, unownedSites } = savedComparison(this);
  const { total, sameOwner, publicUses, leaks, unclassified, unowned, omitted } = edges;
  assert.deepEqual({ total, classes: sameOwner + publicUses + leaks + unclassified + unowned, omitted },
    { total: graph.edges.length, classes: graph.edges.length, omitted: graph.omittedEdges });
  const refs = (sites: readonly { edgeRef: string }[]): string[] => sites.map(({ edgeRef }) => edgeRef);
  const lists = [leakGroups, useGroups, unclassifiedGroups].map((groups) => refs(groups.flatMap(({ sites }) => sites)));
  const listed = [...lists.flat(), ...refs(unownedSites)];
  assert.deepEqual({ counts: [...lists, unownedSites].map((list) => list.length), listed: listed.length, twice: listed.length -
    new Set(listed).size, unknown: listed.filter((ref) => !graph.edges.some(({ id }) => id === ref)) },
  { counts: [leaks, publicUses, unclassified, unowned], listed: total - sameOwner, twice: 0, unknown: [] });
});

Then("the summary of {word} counts {int} leak groups from production code that come in and {int} use groups from production code",
  function (this: ComparisonWorld, name: string, leaks: number, uses: number) {
    const { leaksIn, usesIn } = summaryOf(this, name);
    assert.deepEqual({ leaks: leaksIn.production.groups, uses: usesIn.production.groups }, { leaks, uses });
  });

Then("the summary of {word} counts {int} leak groups from production code that go out", function (this: ComparisonWorld,
  name: string, leaks: number) {
  assert.equal(summaryOf(this, name).leaksOut.production.groups, leaks);
});

// The member has its own public entry in the frozen classification, and the summary lists it as a member without a use.
Then("{word} is a public member of {word} without a use", function (this: ComparisonWorld, symbol: string, name: string) {
  const component = componentId(this, name);
  const members = interfaceModel(comparisonRun(this)).members.filter((member) => member.component === component &&
    member.id.endsWith(`#${symbol}`));
  assert.deepEqual(members.map(({ class: value, inherited }) => ({ class: value, inherited })), [{ class: "public", inherited: false }]);
  assert.ok(summaryOf(this, name).unusedPublicMembers.includes((members[0] as InterfaceModelMember).id),
    `${symbol} has a use: ${JSON.stringify(summaryOf(this, name))}`);
});

// Ticket L3: one leak group has the site of the edge from the test file, with the caller role test.
Then("the leak group has the caller role test", function (this: ComparisonWorld) {
  assert.deepEqual(groupsWith(savedComparison(this).leakGroups, namedEdge(this)).map(({ component, member, callerComponent,
    callerRole, sites }) => ({ component, member, callerComponent, callerRole, sites: sites.length })), [{ component: componentId(this,
    "Billing"), member: rawRows, callerComponent: componentId(this, "Orders"), callerRole: "test", sites: 1 }]);
});

// No leak group from production code has the site, and the summary of Billing counts the test leak apart.
Then("Billing has no production leak from this call", function (this: ComparisonWorld) {
  const { leakGroups } = savedComparison(this);
  assert.deepEqual(groupsWith(leakGroups.filter(({ callerRole }) => callerRole === "production"), namedEdge(this)), []);
  assert.deepEqual(groupsOf(leakGroups, rawRows).map(({ callerRole }) => callerRole), ["test"]);
  assert.deepEqual(summaryOf(this, "Billing").leaksIn.test, { groups: 1, sites: 1, typeSites: 0 });
});

// Ticket L3: the leak group of Row from production code of Orders has the site of the type, with the kind type.
Then("the leak group of Row has a site of the kind type", function (this: ComparisonWorld) {
  const edge = namedEdge(this);
  const groups = groupsWith(savedComparison(this).leakGroups, edge);
  assert.deepEqual(groups.map(({ member, callerComponent, callerRole }) => ({ member, callerComponent, callerRole })),
    [{ member: row, callerComponent: componentId(this, "Orders"), callerRole: "production" }]);
  assert.deepEqual(groups[0]?.sites.filter(({ edgeRef }) => edgeRef === edge.id).map(({ kind, target }) => ({ kind, target })),
    [{ kind: "type", target: row }]);
});

Then("the summary of {word} counts {int} leak(s) of the kind type from production code", function (this: ComparisonWorld,
  name: string, sites: number) {
  assert.equal(summaryOf(this, name).leaksIn.production.typeSites, sites);
});

// Ticket L4: the edge is one unowned site with the class of its target, it is in no group, and its file has an entry.
Then("the site is in the unowned list and is not a leak", function (this: ComparisonWorld) {
  const edge = namedEdge(this);
  const { leakGroups, useGroups, unclassifiedGroups, unownedSites, unownedFiles } = savedComparison(this);
  assert.deepEqual([...groupsWith(leakGroups, edge), ...groupsWith(useGroups, edge), ...groupsWith(unclassifiedGroups, edge)], []);
  assert.deepEqual(unownedSites.filter(({ edgeRef }) => edgeRef === edge.id).map(({ target, callerComponent, component, class: value }) =>
    ({ target, callerComponent, component, class: value })), [{ target: formatLine, callerComponent: null,
    component: componentId(this, "Billing"), class: "internal" }]);
  assert.deepEqual(unownedFiles.filter(({ path }) => path === exporterPath).map(({ usesOut, internalUsesOut }) =>
    ({ usesOut, internalUsesOut })), [{ usesOut: 1, internalUsesOut: 1 }]);
});

// The limits of the record say which uses the leak list has.
Then("the summary says that the leak list includes only bound sites with known owners", function (this: ComparisonWorld) {
  assert.ok(savedComparison(this).limits.includes("The leak list has only the uses that the call graph bound, whose two files have " +
    "an owner and whose named member is internal."), `The limits do not say it: ${JSON.stringify(savedComparison(this).limits)}`);
});

// The record copies the call sites of the coverage of the call graph record, for the record and for each component, and the
// third line of collect names the unbound call sites.
Then("the record counts the call sites that the call graph did not bind", function (this: ComparisonWorld) {
  const run = comparisonRun(this);
  const { coverage } = callGraph(run);
  const owners = new Map(componentModel(run).files.map(({ path, owner }) => [path, owner]));
  const sum = (files: typeof coverage): { total: number; unbound: number } => ({ total: files.reduce((all, file) =>
    all + file.callSites, 0), unbound: files.reduce((all, file) => all + file.unbound, 0) });
  const { callSites, components } = savedComparison(this);
  assert.deepEqual({ callSites, components: components.map(({ id, callSites: own }) => ({ id, own })) }, { callSites: sum(coverage),
    components: components.map(({ id }) => ({ id, own: sum(coverage.filter(({ path }) => owners.get(path) === id)) })) });
  assert.ok(callSites.unbound > 0, "The seeded call graph must have an unbound call site.");
  assert.equal(this.comparisonCollect?.stdout.split("\n")[2], `Not compared: ${callSites.unbound} of ${callSites.total} call sites ` +
    "that the call graph did not bind, and 0 edges that the call graph record omits.");
});

// Ticket L5: each part of the split evidence of Reporting has the files of the part and 0 edges to the other part, and the
// fourth line of collect counts Reporting as a candidate without an edge between its parts.
Then("the split evidence shows no edge between the parts", function (this: ComparisonWorld) {
  const parts = [...splitParts(this)];
  assert.deepEqual(splitEvidenceOf(this, "Reporting").parts.map(({ name, files, toParts }) => ({ name, files, toParts })),
    parts.map(([name, files]) => ({ name, files,
      toParts: parts.filter(([other]) => other !== name).map(([part]) => ({ part, edges: 0 })) })));
  assert.equal(this.comparisonCollect?.stdout.split("\n")[3], "Split candidates: 1. Candidates without an edge between their parts: 1.");
});

// The users of PDF rendering are Orders, with the edges from the files of Orders to the files of the part. No test code or
// other code of another component uses the part, and no file without an owner. No other part has Orders as a user.
Then("it lists Orders as the only outside user of PDF rendering", function (this: ComparisonWorld) {
  const pdf = splitParts(this).get("PDF rendering") ?? [];
  const orders = componentId(this, "Orders");
  const edges = callGraph(comparisonRun(this)).edges.filter(({ from, to }) => ownerOf(this, from.path) === orders &&
    pdf.includes(to.path)).length;
  const [rendering, ...others] = splitEvidenceOf(this, "Reporting").parts;
  assert.ok(rendering, "The split evidence of Reporting has no part.");
  const { name, users, otherUses, unownedUses } = rendering;
  assert.deepEqual({ name, users, otherUses, unownedUses },
    { name: "PDF rendering", users: [{ component: orders, edges }], otherUses: 0, unownedUses: 0 });
  assert.deepEqual(others.filter((part) => part.users.some(({ component }) => component === orders)), []);
});

Then("the command refuses and names call-graph finish", function (this: ComparisonWorld) {
  assert.deepEqual(this.comparisonStart, { status: 1, stdout: "", changedRun: false,
    stderr: "Run call-graph finish before comparison start: run.yaml names no published call graph.\n" });
});

Then("the run has no folder of the comparison attempt", function (this: ComparisonWorld) {
  assert.equal(existsSync(join(comparisonRun(this).work, "evidence", attemptId)), false);
});
