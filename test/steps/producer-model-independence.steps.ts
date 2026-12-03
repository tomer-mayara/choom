import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { After, AfterAll, Given, Then, When } from "@cucumber/cucumber";
import { parse, stringify } from "yaml";
import type { RunManifest } from "../../packages/producer/src/generated/contracts.ts";
import { reviewedPacket } from "../../packages/producer/test/fixtures/passes/component-packet.ts";
import { reviewedInterfacePacket } from "../../packages/producer/test/fixtures/passes/interface-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { scenarioChain, type SeededState } from "../../packages/producer/test/support/frozen-pass-run.ts";
import { commandOutcome, passCommand, replaceArtifact } from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";
import type { CallGraphWorld } from "./producer-call-graph.steps.ts";

// The scenarios of ticket C4 (CR-006) on copies of one pass run of the seeded repository
// through the command line, in the state that each scenario needs (frozen-pass-run.ts): the
// interface pass collected and not published, the model frozen, or a collected attempt of the
// component pass or of the interface pass with the read records of the reviewed packet. The
// first scenario of the test process makes the run. call-graph start refuses a run whose model
// is not frozen, and call-graph collect stops when a frozen record changed: the When step of
// collect is in producer-call-graph.steps.ts. A packet of the component pass or of the interface
// pass that cites a record that the pass did not make gets a problem that names the reference.
interface IndependenceWorld extends CallGraphWorld {
  independenceScratch?: string;
  independenceRun?: StageOneRun;
  // The result of call-graph start, and whether it changed the run.
  startResult?: CommandResult & { changedRun: boolean };
  // The packet file of a Given step, the start of the sentence of the field that cites the reference, and the result of the check.
  evidencePacket?: string;
  citingField?: string;
  evidenceCheck?: CommandResult;
}

const componentAttempt = "components-001";
const interfaceAttempt = "interfaces-001";
const callGraphAttempt = "call-graph-001";
const snapshotRef = "snapshot-check";
const notFrozen = "The model of the run is not frozen: run interfaces finish.";

function independenceRun(world: IndependenceWorld): StageOneRun {
  assert.ok(world.independenceRun, "Make the pass run first.");
  return world.independenceRun;
}

// A copy of the seeded pass run in the state, in a new scratch folder of the scenario.
function copyRun(world: IndependenceWorld, state: SeededState): StageOneRun {
  world.independenceScratch = makeScratch();
  world.independenceRun = scenarioChain.get().copy(state, join(world.independenceScratch, "run"));
  return world.independenceRun;
}

// Writes the packet in the scratch folder, outside the run. `field` is the start of the sentence of the field that cites the reference.
function writePacket(world: IndependenceWorld, packet: object, field: string): void {
  world.evidencePacket = join(world.independenceScratch ?? "", "packet.yaml");
  writeFileSync(world.evidencePacket, stringify(packet));
  world.citingField = field;
}

// Runs the check of the pass on the packet file of the Given step.
function checkPacket(world: IndependenceWorld, command: "components" | "interfaces", attemptId: string): void {
  assert.ok(world.evidencePacket, "Write the packet first.");
  world.evidenceCheck = passCommand(independenceRun(world), attemptId, [command, "check", world.evidencePacket]);
}

After({ tags: "@producer" }, function (this: IndependenceWorld) {
  if (this.independenceScratch) removeScratch(this.independenceScratch);
});

AfterAll(() => scenarioChain.remove());

// The run has a published component pass, and an attempt of the interface pass that collect saved and that finish did not publish.
Given("a pass run whose interface pass is not complete", { timeout: 300_000 }, function (this: IndependenceWorld) {
  const run = copyRun(this, "interfaces collected");
  const { progress, passes } = parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
  assert.deepEqual({ components: progress.components, interfaces: progress.interfaces, published: Object.keys(passes ?? {}) },
    { components: "complete", interfaces: undefined, published: ["components"] });
  assert.ok(existsSync(join(run.work, "evidence", interfaceAttempt, "surface.json")), "The interface pass must have a collected attempt.");
});

When("the operator runs call-graph start", { timeout: 60_000 }, function (this: IndependenceWorld) {
  const run = independenceRun(this);
  this.startResult = commandOutcome(run, () => passCommand(run, callGraphAttempt, ["call-graph", "start"]));
});

Then("the command refuses and says that the model is not frozen", function (this: IndependenceWorld) {
  assert.deepEqual(this.startResult, { status: 1, stdout: "", stderr: notFrozen + "\n", changedRun: false });
});

Then("the run has no folder of the call graph attempt", function (this: IndependenceWorld) {
  assert.equal(existsSync(join(independenceRun(this).work, "evidence", callGraphAttempt)), false);
});

// The When step of collect in producer-call-graph.steps.ts runs only collect, because this step started the attempt.
Given("a pass run with a frozen model and a started call graph attempt", { timeout: 300_000 }, function (this: IndependenceWorld) {
  const run = copyRun(this, "frozen");
  const result = passCommand(run, callGraphAttempt, ["call-graph", "start"]);
  assert.equal(result.status, 0, `call-graph start failed: ${result.stderr}`);
  this.callGraphRun = run;
  this.callGraphStarted = true;
});

// The same component model as JSON without the indent: other bytes. run.yaml registers the SHA-256 of the new bytes, as a person who
// changes the record and the manifest after the freeze can do.
Given("the component model of the run changes after the freeze", function (this: IndependenceWorld) {
  const run = independenceRun(this);
  const saved = readFileSync(join(run.work, "evidence", componentAttempt, "component-model.json"), "utf8");
  const text = JSON.stringify(JSON.parse(saved)) + "\n";
  assert.notEqual(text, saved, "The new bytes of the component model must differ.");
  replaceArtifact(run, `${componentAttempt}-file@component-model.json`, text);
});

Then("the command refuses and names the component model", function (this: IndependenceWorld) {
  assert.deepEqual(this.collectResult, { status: 1, stdout: "", changedRun: false,
    stderr: `The component model ${componentAttempt}-file@component-model.json changed after the freeze of the model.\n` });
});

Then("the attempt has no call graph", function (this: IndependenceWorld) {
  assert.deepEqual(readdirSync(join(independenceRun(this).work, "evidence", callGraphAttempt)), ["start.json"]);
});

// The reviewed packet of a collected attempt of the component pass, in which the component also cites a file of the six stages.
Given("a component packet whose component {word} cites the dependency graph file {word}", { timeout: 300_000 },
  function (this: IndependenceWorld, name: string, file: string) {
    copyRun(this, "components collected");
    const packet = reviewedPacket({ attemptId: componentAttempt, snapshotRef }, scenarioChain.get().componentReads);
    const component = packet.components.find((item) => item.name === name);
    assert.ok(component, `The reviewed packet has no component ${name}.`);
    component.readRefs = [...component.readRefs, file];
    writePacket(this, packet, `The component ${component.id}`);
  });

// The reviewed interface packet of a collected attempt of the interface pass, in which the first entry of classification with the
// class public also cites an edge of a call graph. An edge has the ID <attempt ID>-edge-<number>.
Given("an interface packet whose public entry cites the call graph edge {word}", { timeout: 300_000 },
  function (this: IndependenceWorld, edge: string) {
    assert.match(edge, /^call-graph-[0-9]+-edge-[0-9]+$/, `${edge} is not the ID of an edge of a call graph.`);
    copyRun(this, "interfaces collected");
    const packet = reviewedInterfacePacket({ attemptId: interfaceAttempt, snapshotRef }, scenarioChain.get().declarationReads);
    const index = packet.classification.findIndex((entry) => entry.class === "public");
    const entry = packet.classification[index];
    assert.ok(entry?.readRefs, "The reviewed interface packet must have a public entry with read records.");
    entry.readRefs = [...entry.readRefs, edge];
    writePacket(this, packet, `The entry ${index + 1} of classification`);
  });

When("components check reads the packet", { timeout: 60_000 }, function (this: IndependenceWorld) {
  checkPacket(this, "components", componentAttempt);
});

When("interfaces check reads the packet", { timeout: 60_000 }, function (this: IndependenceWorld) {
  checkPacket(this, "interfaces", interfaceAttempt);
});

// The check prints one problem: the field cites the reference, which is not a read record of the attempt.
Then("the check refuses and names {word}", function (this: IndependenceWorld, reference: string) {
  const { status, stdout, stderr } = this.evidenceCheck ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "",
    stderr: `${this.citingField ?? ""} cites ${reference}, which is not a read record of this attempt.\n` });
});
