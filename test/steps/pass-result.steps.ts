import assert from "node:assert/strict";
import { Given, Then, When, type World } from "@cucumber/cucumber";
import type { BaselineV6 } from "@choom/baseline-model/contracts";
import { type FixedFiles, fixedFiles } from "../../packages/producer/test/fixtures/passes/fixed-files.ts";
import { baselineCodec } from "../../src/lib/baseline-yaml.ts";
import { BoundaryInventory } from "../../src/lib/boundary-inventory.ts";
import { discoveryResultCodec } from "../../src/lib/discovery-result-yaml.ts";

// The scenario opens the hand-made fixed files of the seeded repository (CR-006,
// ticket W2) with the readers of the viewer, and then makes the component view
// model of the Production scope. It needs no browser.
interface PassResultWorld extends World {
  passFiles?: FixedFiles;
  passBaseline?: ReturnType<typeof baselineCodec.decode>;
  passDiscovery?: ReturnType<typeof discoveryResultCodec.decode>;
}

function openedBaseline(world: PassResultWorld): BaselineV6 {
  const outcome = world.passBaseline;
  assert.ok(outcome, "Open the fixed files first.");
  if (outcome.status === "failure") assert.fail(`The shared baseline reader refused the fixed baseline: ${outcome.message}`);
  const { baseline } = outcome;
  if (baseline.formatVersion !== 6) assert.fail(`The fixed baseline has format version ${baseline.formatVersion}, not 6.`);
  return baseline;
}

Given("a fixed baseline and a fixed discovery result of the seeded repository, written by hand in the planned form",
  function (this: PassResultWorld) {
    this.passFiles = fixedFiles();
  });

When("the shared baseline reader and the discovery reader open them", function (this: PassResultWorld) {
  const files = this.passFiles;
  assert.ok(files, "Make the fixed files first.");
  this.passBaseline = baselineCodec.decode(files.baselineText);
  if (this.passBaseline.status === "success") {
    this.passDiscovery = discoveryResultCodec.decode(files.discoveryText, this.passBaseline.baseline, files.baselineSha256);
  }
});

Then("both readers accept the files", function (this: PassResultWorld) {
  openedBaseline(this);
  const discovery = this.passDiscovery;
  assert.ok(discovery, "The discovery reader did not run.");
  if (discovery.status === "failure") assert.fail(`The discovery reader refused the fixed discovery result: ${discovery.message}`);
});

Then("the component view lists formatLine under Billing with the Orders caller", function (this: PassResultWorld) {
  const view = new BoundaryInventory(openedBaseline(this), false);
  const billing = view.components.get("billing");
  assert.ok(billing, "The Production scope has no Billing component.");
  const formatLine = billing.provides.find(({ name }) => name === "formatLine");
  assert.ok(formatLine, "Billing does not provide formatLine.");
  assert.equal(formatLine.visibility, "private");
  const orders = formatLine.callers.get("production")?.find(({ name }) => name === "Orders");
  assert.ok(orders, "formatLine has no production caller named Orders.");
  assert.ok(orders.sites.some(({ kind }) => kind === "Call"), "The Orders caller has no call site.");
});
