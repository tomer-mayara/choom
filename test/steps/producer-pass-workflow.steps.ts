import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { newStageOneRun, stageOne, type StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios run Stage 1 start through the command line, as the step-1 cookbook
// does. The six stages are retired (CR-006, ticket R1), so start refuses the setting
// stages. Without CHOOM_WORKFLOW, the run uses the pass workflow (ticket D1).
interface PassWorkflowWorld extends World {
  workflowScratch?: string;
  // The run of a target before Stage 1 start, and the result of start.
  workflowRun?: StageOneRun;
  workflowStart?: CommandResult;
}

function workflowRun(world: PassWorkflowWorld): StageOneRun {
  assert.ok(world.workflowRun, "Prepare a target repository first.");
  return world.workflowRun;
}

function workflowStart(world: PassWorkflowWorld): CommandResult {
  assert.ok(world.workflowStart, "Run stage-1 start first.");
  return world.workflowStart;
}

After({ tags: "@producer" }, function (this: PassWorkflowWorld) {
  if (this.workflowScratch) removeScratch(this.workflowScratch);
});

Given("a target repository", function (this: PassWorkflowWorld) {
  this.workflowScratch = makeScratch();
  this.workflowRun = newStageOneRun(this.workflowScratch);
});

// Before ticket R1, the setting stages started a run of the six stages.
When("the operator runs stage-1 start with CHOOM_WORKFLOW=stages", { timeout: 60_000 }, function (this: PassWorkflowWorld) {
  const run = workflowRun(this);
  run.env.CHOOM_WORKFLOW = "stages";
  this.workflowStart = stageOne(run, "start");
});

// The support gives a run no workflow setting, and the command line of the tests
// removes each CHOOM_* value of the caller.
When("the operator runs stage-1 start without a workflow setting", { timeout: 60_000 }, function (this: PassWorkflowWorld) {
  this.workflowStart = stageOne(workflowRun(this), "start");
});

// The refusal comes before start makes the run folder.
Then("the command refuses and names the pass workflow", function (this: PassWorkflowWorld) {
  const start = workflowStart(this);
  assert.deepEqual({ status: start.status, stdout: start.stdout, stderr: start.stderr }, { status: 1, stdout: "",
    stderr: "The six stages are retired (ticket R1 of CR-006). Leave CHOOM_WORKFLOW unset for the pass workflow.\n" });
  assert.equal(existsSync(workflowRun(this).work), false, "The refused start made the run folder.");
});

Then("the Stage 1 inputs name the pass workflow", function (this: PassWorkflowWorld) {
  const start = workflowStart(this);
  assert.equal(start.status, 0, `Stage 1 start failed: ${start.stderr}`);
  const inputs = JSON.parse(readFileSync(join(workflowRun(this).work, "evidence/stage1-inputs.json"), "utf8")) as
    Record<string, unknown>;
  assert.equal(inputs.workflow, "passes");
});
