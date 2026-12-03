import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { After, AfterAll, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse } from "yaml";
import { baselineSchema } from "@choom/baseline-model";
import type { BaselineV6, DiscoveryResult, Findings } from "@choom/baseline-model/contracts";
import { validateDiscoveryResult } from "@choom/baseline-model/discovery-result";
import { validateFindings } from "@choom/baseline-model/findings";
import type { CallGraph, Comparison, ComponentModel, InterfaceModel, RunManifest, SaveNotAssessed }
  from "../../packages/producer/src/generated/contracts.ts";
import { seededQuestions } from "../../packages/producer/test/fixtures/passes/fixed-questions.ts";
import { seededRepository } from "../../packages/producer/test/fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { commandOutcome, passCommand } from "../../packages/producer/test/support/pass-run.ts";
import { line, seededReport, under } from "../../packages/producer/test/support/report-text.ts";
import { saveScenarioRuns } from "../../packages/producer/test/support/save-scenario-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";
import { baselineCodec } from "../../src/lib/baseline-yaml.ts";
import { BoundaryInventory } from "../../src/lib/boundary-inventory.ts";
import { type DiscoveryPlacement, placeDiscovery } from "../../src/lib/discovery-placement.ts";
import { discoveryResultCodec } from "../../src/lib/discovery-result-yaml.ts";

// The scenarios of the save pass (CR-006, ticket S1) on copies of one pass run of the seeded
// repository through the command line, after the published comparison with the reviewed leak
// review packet, after comparison collect without the publication, or after save finish, which
// completes the run (save-scenario-run.ts). The steps run the actions of the save command in the
// attempt save-001, and read the candidates and the fixed files with the records of the run. The
// scenario of ticket S2 opens the fixed files of the complete run with the readers of the viewer
// and places the questions and the gaps with the placement of the viewer. It needs no browser.
// The scenario of ticket S3 reads the fixed report and compares each section with the records of
// the passes: the component model, the interface model, the call graph and the comparison record.
// Ticket S4 changed its last step: the share of call sites with a known target, and the unbound
// call sites of each reason in the call graph record. Ticket S5 added a step to the scenario of
// ticket S2: the caller component Orders shows the questions of its leak groups.
interface SaveWorld extends World {
  saveScratch?: string;
  saveRun?: StageOneRun;
  // The result of save start with whether it changed the run, and the result of save collect.
  saveStart?: CommandResult & { changedRun: boolean };
  saveCollect?: CommandResult;
  // The results of save finish and of save verify. A verify on a complete run also says whether it changed the run.
  saveFinish?: CommandResult;
  saveVerify?: CommandResult & { changedRun?: boolean };
  // The questions and the gaps of the fixed discovery result on the items of the fixed baseline, as the viewer places them.
  savePlacement?: DiscoveryPlacement;
}

const attemptId = "save-001";
const ordersPath = "src/orders/orders.ts";
const sha256 = (data: Buffer): string => createHash("sha256").update(data).digest("hex");

function saveRun(world: SaveWorld): StageOneRun {
  assert.ok(world.saveRun, "Make the pass run first.");
  return world.saveRun;
}

// A copy of the run in the state, in a new scratch folder of the scenario.
function copyRun(world: SaveWorld, state: "comparison collected" | "comparison published" | "save finished"): void {
  world.saveScratch = makeScratch();
  world.saveRun = saveScenarioRuns.copy(state, join(world.saveScratch, "run"));
}

// The paths of the four fixed files in the run, from the IDs of run.yaml.
function fixedPaths(world: SaveWorld): { baseline: string; discovery: string; findings: string; report: string } {
  const { id, baselineRef } = savedRecord<RunManifest>(world, "run.yaml");
  return { baseline: `baselines/${baselineRef ?? ""}/baseline.yaml`, discovery: `runs/${id}/discovery.yaml`,
    findings: `runs/${id}/findings.yaml`, report: `runs/${id}/report.md` };
}

// A record of the run: a YAML file or a JSON file by its path in the run.
const savedRecord = <Saved>(world: SaveWorld, path: string): Saved => parse(readFileSync(join(saveRun(world).work, path), "utf8")) as Saved;

// The text of the fixed report, which run.yaml names in reportRef with its path and its SHA-256.
function fixedReport(world: SaveWorld): string {
  assert.equal(world.saveFinish?.status, 0, `save finish failed: ${world.saveFinish?.stderr ?? "run it first."}`);
  const { reportRef, artifacts } = savedRecord<RunManifest>(world, "run.yaml");
  const path = fixedPaths(world).report;
  const bytes = readFileSync(join(saveRun(world).work, path));
  assert.deepEqual(reportRef === undefined ? undefined : artifacts[reportRef], { path, sha256: sha256(bytes) });
  return bytes.toString("utf8");
}

// The share of a part of a total that is not 0, with one digit after the point and a half up, such as "96.7%".
function share(part: number, total: number): string {
  const tenths = Math.floor((2000 * part + total) / (2 * total));
  return `${Math.floor(tenths / 10)}.${tenths % 10}%`;
}

// The name of a member, the text of its ID after the first #, as a code span: `InvoiceStore.save`.
const memberName = (id: string): string => `\`${id.slice(id.indexOf("#") + 1)}\``;

// Items in a sentence, as the report lists them: "a", "a and b", "a, b and c".
const listed = (items: readonly string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ` +
  `${items.at(-1) ?? ""}`);

// A candidate or a record of the attempt, after save collect saved it.
function collected<Saved>(world: SaveWorld, name: string): Saved {
  assert.equal(world.saveCollect?.status, 0, `save collect failed: ${world.saveCollect?.stderr ?? "run it first."}`);
  return savedRecord<Saved>(world, `evidence/${attemptId}/${name}`);
}

// The ID of the component of the frozen component model with the name, such as billing for Billing.
function componentId(world: SaveWorld, name: string): string {
  const component = savedRecord<ComponentModel>(world, "evidence/components-001/component-model.json").components
    .find((item) => item.name === name);
  assert.ok(component, `The frozen component model has no component ${name}.`);
  return component.id;
}

// The texts of the recorded questions that the viewer places on the component with the name.
function placedQuestions(world: SaveWorld, name: string): string[] {
  assert.ok(world.savePlacement, "Attach the discovery result first.");
  return (world.savePlacement.items.get(componentId(world, name))?.questions ?? []).map(({ text }) => text);
}

// The section of a component in the report has "Split candidate: yes" and one split mark for each split candidate of the
// component in the component model, with the reason of the worker and one row for each part. Else it has "Split candidate: no"
// and no split mark.
function expectSplitMarks(section: string[], name: string, candidates: ComponentModel["splitCandidates"]): void {
  assert.equal(line(section[1], "- Split candidate:"), `- Split candidate: ${candidates.length > 0 ? "yes" : "no"}`);
  assert.deepEqual(section.filter((block) => block.startsWith("Split mark: ")), candidates.map(({ reason }) => "Split mark: a worker of " +
    `the component pass marked ${name} as a component that does more than one thing. Reason: ${reason}`));
  const tables = section.filter((block) => block.startsWith("| Part |"));
  candidates.forEach(({ parts }, index) => assert.deepEqual(tables[index]?.split("\n").slice(2).map((row) => row.split(" | ")[0]),
    parts.map((part) => `| ${part.name}`), `The split mark of ${name} does not have one row for each part.`));
}

// The section of a component has one paragraph for each interface of the component in the interface model, with the number
// of its public members, its ID, its name and its summary, and then a list with the name of each public member after its file.
// A component without an interface has one paragraph.
function expectPublicMembers(section: string[], name: string, owned: InterfaceModel["interfaces"]): void {
  if (owned.length === 0)
    assert.ok(section.includes(`Public members: 0. The baseline has no interface for ${name}.`), `${name} has public members.`);
  for (const { id, name: title, summary, publicAccess } of owned) {
    const index = section.indexOf(`Public members: ${publicAccess.length}, in the interface \`${id}\` (${title}). ${summary}`);
    assert.ok(index > 0, `The section of ${name} does not name the interface ${id} with the number of its public members.`);
    const items = section[index + 1]?.split("\n") ?? [];
    for (const member of publicAccess) {
      const item = items.find((entry) => entry.startsWith(`- \`${member.slice(0, member.indexOf("#"))}\`: `));
      assert.ok(item?.includes(memberName(member)), `The section of ${name} does not list the public member ${member}.`);
    }
  }
}

// The section of a component has the number of the leak groups of the comparison record for its members, and an item with the
// member and the caller of each group. Then it has the number of the leak groups where it is the caller, and an item with the
// member, the owner of the member and the role of the caller code of each group.
function expectLeaks(section: string[], { id, name }: { id: string; name: string }, groups: Comparison["leakGroups"],
  names: ReadonlyMap<string, string>): void {
  const lines = section.join("\n").split("\n");
  const counted = (start: string, count: number): void => assert.ok(lines.some((item) => item.startsWith(`${start}: ${count}` +
    (count === 0 ? "." : " ("))), `The section of ${name} does not have the line ${start}: ${count}.`);
  const members = groups.filter(({ component }) => component === id);
  counted(`Leak groups for members of ${name}`, members.length);
  for (const { id: group, member, callerComponent } of members)
    assert.ok(lines.some((item) => /^[0-9]+\. /.test(item) && item.includes(memberName(member)) &&
      item.endsWith(`, used by ${names.get(callerComponent) ?? ""} (\`${group}\`)`)), `The section of ${name} does not list ${group}.`);
  const callers = groups.filter(({ callerComponent }) => callerComponent === id);
  counted(`Leak groups where ${name} is the caller`, callers.length);
  for (const { id: group, member, component, callerRole } of callers)
    assert.ok(lines.some((item) => item.startsWith(`- ${memberName(member)} of ${names.get(component) ?? ""}, from ${callerRole} code, `) &&
      item.endsWith(`(\`${group}\`)`)), `The section of ${name} does not list ${group} as a group of the caller.`);
}

After({ tags: "@producer" }, function (this: SaveWorld) {
  if (this.saveScratch) removeScratch(this.saveScratch);
});

AfterAll(() => saveScenarioRuns.remove());

Given("a run with a published leak review", { timeout: 300_000 }, function (this: SaveWorld) {
  copyRun(this, "comparison published");
});

Given("a pass run with a published call graph and no published comparison", { timeout: 300_000 }, function (this: SaveWorld) {
  copyRun(this, "comparison collected");
});

Given("a complete pass run", { timeout: 300_000 }, function (this: SaveWorld) {
  copyRun(this, "save finished");
});

Given("the fixed baseline and discovery result of the seeded repository", { timeout: 300_000 }, function (this: SaveWorld) {
  copyRun(this, "save finished");
});

Given("the fixed findings record of the run changes", function (this: SaveWorld) {
  appendFileSync(join(saveRun(this).work, fixedPaths(this).findings), "# A later change.\n");
});

When("save finish and save verify run", { timeout: 120_000 }, function (this: SaveWorld) {
  const run = saveRun(this);
  for (const action of ["start", "collect"]) {
    const result = passCommand(run, attemptId, ["save", action]);
    assert.equal(result.status, 0, `save ${action} failed: ${result.stderr}`);
  }
  this.saveFinish = passCommand(run, attemptId, ["save", "finish"]);
  this.saveVerify = passCommand(run, attemptId, ["save", "verify"]);
});

When("the operator runs save verify", { timeout: 60_000 }, function (this: SaveWorld) {
  const run = saveRun(this);
  this.saveVerify = commandOutcome(run, () => passCommand(run, attemptId, ["save", "verify"]));
});

When("save collect makes the candidates", { timeout: 120_000 }, function (this: SaveWorld) {
  const run = saveRun(this);
  const start = passCommand(run, attemptId, ["save", "start"]);
  assert.equal(start.status, 0, `save start failed: ${start.stderr}`);
  this.saveCollect = passCommand(run, attemptId, ["save", "collect"]);
});

When("save finish writes report.md", { timeout: 120_000 }, function (this: SaveWorld) {
  const run = saveRun(this);
  for (const action of ["start", "collect"]) {
    const result = passCommand(run, attemptId, ["save", action]);
    assert.equal(result.status, 0, `save ${action} failed: ${result.stderr}`);
  }
  this.saveFinish = passCommand(run, attemptId, ["save", "finish"]);
});

When("the operator runs save start", { timeout: 60_000 }, function (this: SaveWorld) {
  const run = saveRun(this);
  this.saveStart = commandOutcome(run, () => passCommand(run, attemptId, ["save", "start"]));
});

// The baseline reader of the viewer opens the fixed baseline, and the discovery reader opens the fixed discovery result for
// the bytes of that baseline. Then the viewer places each question and each gap on the items that it names.
When("I open the baseline and attach the discovery result", function (this: SaveWorld) {
  const paths = fixedPaths(this);
  const baselineBytes = readFileSync(join(saveRun(this).work, paths.baseline));
  const opened = baselineCodec.decode(baselineBytes.toString("utf8"));
  if (opened.status === "failure") assert.fail(`The baseline reader of the viewer refused the fixed baseline: ${opened.message}`);
  const attached = discoveryResultCodec.decode(readFileSync(join(saveRun(this).work, paths.discovery), "utf8"), opened.baseline,
    sha256(baselineBytes));
  if (attached.status === "failure") assert.fail(`The discovery reader refused the fixed discovery result: ${attached.message}`);
  this.savePlacement = placeDiscovery(opened.baseline, attached.result);
});

// The private operation formatLine is in a unit of Billing, and the component view of the Production scope shows it.
Then("the baseline lists formatLine as a private operation of Billing", function (this: SaveWorld) {
  const baseline = collected<BaselineV6>(this, "baseline.candidate.yaml");
  const { operations, units } = baseline.boundaryReview;
  const formatLine = operations.find(({ member }) => member === "formatLine");
  assert.equal(formatLine?.visibility, "private");
  assert.equal(units.find(({ id }) => id === formatLine.unitId)?.ownerId, componentId(this, "Billing"));
  const provided = new BoundaryInventory(baseline, false).components.get(componentId(this, "Billing"))?.provides;
  assert.equal(provided?.find(({ name }) => name === "formatLine")?.visibility, "private");
});

// The access names the operation of formatLine, its caller unit is a file of Orders, and its use note is the line of the call.
Then("the baseline has an access from Orders to formatLine at the call site", function (this: SaveWorld) {
  const { accesses, units, operations, sourceNotes } = collected<BaselineV6>(this, "baseline.candidate.yaml").boundaryReview;
  const orders = componentId(this, "Orders");
  const callers = new Map(units.map(({ id, ownerId, path }) => [id, { ownerId, path }]));
  const found = accesses.filter(({ member, callerUnitId }) => member === "formatLine" && callers.get(callerUnitId)?.ownerId === orders);
  assert.equal(found.length, 1, "The baseline must have one access from Orders to formatLine.");
  const [access] = found;
  assert.equal(access?.operationId, operations.find(({ member }) => member === "formatLine")?.id);
  assert.equal(access?.kind, "call");
  const location = sourceNotes.find(({ evidenceRef }) => evidenceRef === access?.callerRef)?.location;
  assert.equal(location?.path, ordersPath);
  const line = seededRepository[ordersPath]?.split("\n")[(location?.lines[0] ?? 0) - 1] ?? "";
  assert.ok(line.includes("formatLine("), `Line ${location?.lines[0]} of ${ordersPath} has no call of formatLine.`);
});

// The questions of the findings (ticket S2) follow the questions of Stage 1, and the gaps of the save pass follow the gaps of
// Stage 1.
Then("the discovery result has each question and each gap of the Stage 1 discovery result", function (this: SaveWorld) {
  const stageOne = savedRecord<Pick<DiscoveryResult, "questions" | "gaps">>(this, "evidence/stage1-discovery.yaml");
  const { questions, gaps } = collected<DiscoveryResult>(this, "discovery.candidate.yaml");
  assert.ok(stageOne.questions.length > 0 && stageOne.gaps.length > 0, "The Stage 1 discovery result has no question or no gap.");
  assert.deepEqual(questions.slice(0, stageOne.questions.length), stageOne.questions);
  assert.deepEqual(gaps.slice(0, stageOne.gaps.length), stageOne.gaps);
});

// The two gaps after the gaps of Stage 1 cite the two facts of not-assessed.json, which has the status not-assessed for each.
Then("it has one gap for the entry analysis and one for the resource access, which the pass workflow does not assess",
  function (this: SaveWorld) {
    const stageOne = savedRecord<Pick<DiscoveryResult, "gaps">>(this, "evidence/stage1-discovery.yaml");
    const { gaps, entryAnalysisRef, resourceAccessRef } = collected<DiscoveryResult>(this, "discovery.candidate.yaml");
    const facts = [`${attemptId}-file@not-assessed.json#/entryAnalysis`, `${attemptId}-file@not-assessed.json#/resourceAccess`];
    assert.deepEqual([entryAnalysisRef, resourceAccessRef], facts);
    assert.deepEqual(gaps.filter(({ kind }) => kind === "not-assessed").map(({ evidenceRefs }) => evidenceRefs), facts.map((ref) => [ref]));
    assert.deepEqual(gaps.slice(stageOne.gaps.length, stageOne.gaps.length + 2).map(({ kind }) => kind), ["not-assessed", "not-assessed"]);
    const record = collected<SaveNotAssessed>(this, "not-assessed.json");
    assert.deepEqual([record.entryAnalysis.status, record.resourceAccess.status], ["not-assessed", "not-assessed"]);
  });

// The question names the call of formatLine on line 8 of src/orders/orders.ts. It is on Billing, which owns formatLine.
Then("Billing shows a recorded question about formatLine and the Orders call", function (this: SaveWorld) {
  assert.ok(placedQuestions(this, "Billing").includes(seededQuestions.formatLine), "Billing shows no recorded question about formatLine.");
  assert.ok(seededRepository[ordersPath]?.split("\n")[7]?.includes("formatLine("), `Line 8 of ${ordersPath} has no call of formatLine.`);
});

// Orders, the caller component, also shows the question of each leak group, in the order of the findings record (ticket S5).
Then("Orders shows the three recorded questions about its uses of Billing", function (this: SaveWorld) {
  assert.deepEqual(placedQuestions(this, "Orders"), [seededQuestions.row, seededQuestions.formatLine, seededQuestions.rawRows]);
});

Then("Reporting shows a recorded question about its two parts", function (this: SaveWorld) {
  assert.deepEqual(placedQuestions(this, "Reporting"), [seededQuestions.reporting]);
});

// The fixed report is fixed-report.md with the SHA-256 of the fixed baseline and the inventory digest of the run. Each
// component of the frozen component model has a section with its purpose, its split marks from the component model, the
// public members of its interfaces in the interface model, and the leak groups of the comparison record.
Then("each component has its purpose, its split mark, its public members and its leaks", function (this: SaveWorld) {
  const report = fixedReport(this);
  const { snapshot, artifacts } = savedRecord<RunManifest>(this, "run.yaml");
  assert.equal(report, seededReport({ baseline: sha256(readFileSync(join(saveRun(this).work, fixedPaths(this).baseline))),
    inventory: artifacts[snapshot.inventoryRef]?.sha256 ?? "" }));
  const model = savedRecord<ComponentModel>(this, "evidence/components-001/component-model.json");
  const { interfaces } = savedRecord<InterfaceModel>(this, "evidence/interfaces-001/interface-model.json");
  const { leakGroups } = savedRecord<Comparison>(this, "evidence/comparison-001/comparison.json");
  assert.ok(model.splitCandidates.length > 0 && leakGroups.length > 0, "The seeded run has no split candidate or no leak group.");
  const names = new Map(model.components.map(({ id, name }) => [id, name]));
  for (const { id, name, purpose } of model.components) {
    const section = under(report, `### ${name}`);
    assert.equal(line(section[1], "- Purpose:"), `- Purpose: ${purpose}`, `The report has no section of ${name} with its purpose.`);
    expectSplitMarks(section, name, model.splitCandidates.filter(({ component }) => component === id));
    expectPublicMembers(section, name, interfaces.filter(({ component }) => component === id));
    expectLeaks(section, { id, name }, leakGroups, names);
  }
});

// The call sites of the coverage of the call graph record, in all files and in the files that each component owns in the
// component model. A call site has a known target when it is not unbound (ticket S4). The coverage of the report, and the
// section and the row of each component, state the share with a known target, with one digit after the point. The coverage
// also names each reason of unboundCounts of the call graph record with one or more sites, in the order of the record, with
// its number of sites.
Then("the report states the share of call sites with a known target and the unbound call sites for each reason",
  function (this: SaveWorld) {
    const report = fixedReport(this);
    const { coverage, unboundCounts } = savedRecord<CallGraph>(this, "evidence/call-graph-001/call-graph.json");
    const { components, files } = savedRecord<ComponentModel>(this, "evidence/components-001/component-model.json");
    const owners = new Map(files.map(({ path, owner }) => [path, owner]));
    const sites = (entries: CallGraph["coverage"]): { total: number; known: number } => {
      const total = entries.reduce((sum, { callSites }) => sum + callSites, 0);
      return { total, known: total - entries.reduce((sum, { unbound }) => sum + unbound, 0) };
    };
    const stated = ({ total, known }: { total: number; known: number }): string =>
      total === 0 ? "Call sites: 0." : `Call sites: ${total}. With a known target: ${known} (${share(known, total)}).`;
    const all = sites(coverage);
    const reasons = unboundCounts.filter((count) => count.sites > 0).map(({ reason, sites: count }) => `\`${reason}\` ${count}`);
    assert.ok(all.known < all.total && reasons.length > 0, "The call graph of the seeded repository has no unbound call site.");
    const [, list] = under(report, "## Coverage");
    assert.equal(line(list, "- Call sites:"), `- ${stated(all)}`);
    assert.equal(line(list, "- Unbound call sites:"), `- Unbound call sites: ${all.total - all.known}. By reason: ${listed(reasons)}.`);
    const [, table] = under(report, "## Components");
    for (const { id, name } of components) {
      const owned = sites(coverage.filter(({ path }) => owners.get(path) === id));
      assert.equal(line(under(report, `### ${name}`)[1], "- Call sites:"), `- ${stated(owned)}`);
      const cell = owned.total === 0 ? "0 of 0" : `${owned.known} of ${owned.total} (${share(owned.known, owned.total)})`;
      assert.ok(line(table, `| ${name} |`)?.endsWith(` | ${cell} |`), `The row of ${name} does not end with ${cell}.`);
    }
  });

Then("the command refuses and names comparison finish", function (this: SaveWorld) {
  assert.deepEqual(this.saveStart, { status: 1, stdout: "", changedRun: false,
    stderr: "Run comparison finish before save start: run.yaml names no published comparison.\n" });
});

// run.yaml completes the run and registers each fixed file by its ID with the SHA-256 of its bytes. The shared model accepts
// the baseline, and the discovery result for the bytes of the baseline.
Then("the run has a fixed baseline, a fixed discovery result and a fixed findings record", function (this: SaveWorld) {
  assert.equal(this.saveFinish?.status, 0, `save finish failed: ${this.saveFinish?.stderr ?? "run it first."}`);
  assert.equal(this.saveVerify?.status, 0, `save verify failed: ${this.saveVerify?.stderr ?? "run it first."}`);
  const { status, progress, artifacts, baselineRef, discoveryRef, findingsRef } = savedRecord<RunManifest>(this, "run.yaml");
  assert.deepEqual([status, progress.baselineRecovery], ["completed", "complete"]);
  const paths = fixedPaths(this);
  const bytes = (path: string): Buffer => readFileSync(join(saveRun(this).work, path));
  assert.deepEqual([baselineRef, discoveryRef, findingsRef].map((ref) => ref === undefined ? undefined : artifacts[ref]),
    [paths.baseline, paths.discovery, paths.findings].map((path) => ({ path, sha256: sha256(bytes(path)) })));
  const baseline = baselineSchema.parse(parse(bytes(paths.baseline).toString("utf8")));
  assert.equal(baseline.formatVersion, 6);
  assert.equal(validateDiscoveryResult(parse(bytes(paths.discovery).toString("utf8")), { baseline,
    sha256: sha256(bytes(paths.baseline)) }).status, "valid");
});

Then("the findings record names the baseline by its ID and the SHA-256 of its file", function (this: SaveWorld) {
  const paths = fixedPaths(this);
  const baselineBytes = readFileSync(join(saveRun(this).work, paths.baseline));
  const { id, components } = parse(baselineBytes.toString("utf8")) as BaselineV6;
  const findings = savedRecord<Findings>(this, paths.findings);
  assert.deepEqual([findings.baselineRef, findings.baselineDigest], [id, sha256(baselineBytes)]);
  assert.equal(validateFindings(findings, { baseline: { id, components }, sha256: sha256(baselineBytes) }).status, "valid");
});

Then("the command refuses and names the fixed findings record", function (this: SaveWorld) {
  assert.deepEqual(this.saveVerify, { status: 1, stdout: "", changedRun: false,
    stderr: `The fixed file ${fixedPaths(this).findings} does not have the SHA-256 of run.yaml.\n` });
});

Then("the run has no folder of the save attempt", function (this: SaveWorld) {
  assert.equal(existsSync(join(saveRun(this).work, "evidence", attemptId)), false);
});
