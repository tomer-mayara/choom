import assert from "node:assert/strict";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { folderState } from "../../packages/producer/test/support/producer-record.ts";
import { newStageOneRun, reviewPacket, settingsAndExcerpt, stageOne, type StageOneRun, startAndCapture, writeReview }
  from "../../packages/producer/test/support/stage-1-run.ts";
import { stageTwo, stageTwoAttempt } from "../../packages/producer/test/support/stage-2-attempt.ts";

// The scenario runs Stage 1 through the command line with CHOOM_WORKFLOW=passes, as
// the step-1 cookbook does, and then the first action of Stage 2 on the saved run.
// The capture uses the rsync test double.
interface PassWorkflowWorld extends World {
  workflowScratch?: string;
  passRun?: StageOneRun;
  // Every folder and file digest of the run before the Stage 2 command.
  runBefore?: [string, string][];
  stageTwoStart?: CommandResult;
}

function passRun(world: PassWorkflowWorld): StageOneRun {
  assert.ok(world.passRun, "Complete Stage 1 of a pass run first.");
  return world.passRun;
}

function succeeded(result: CommandResult, action: string): void {
  assert.equal(result.status, 0, `Stage 1 ${action} failed: ${result.stderr}`);
}

After({ tags: "@producer" }, function (this: PassWorkflowWorld) {
  if (this.workflowScratch) removeScratch(this.workflowScratch);
});

Given("a run that completed Stage 1 with the pass workflow", { timeout: 120_000 }, function (this: PassWorkflowWorld) {
  this.workflowScratch = makeScratch();
  const run = newStageOneRun(this.workflowScratch);
  run.env.CHOOM_WORKFLOW = "passes";
  const { excerpt } = settingsAndExcerpt(startAndCapture(run));
  succeeded(stageOne(run, "finish", writeReview(run, reviewPacket(excerpt))), "finish");
  succeeded(stageOne(run, "verify"), "verify");
  this.passRun = run;
});

When("the operator runs stage-2 start on that run", { timeout: 60_000 }, function (this: PassWorkflowWorld) {
  const run = passRun(this);
  this.runBefore = folderState(run.work);
  this.stageTwoStart = stageTwo(stageTwoAttempt(run.work, "s2-check"), "start");
});

Then("the command refuses and names the pass workflow", function (this: PassWorkflowWorld) {
  const start = this.stageTwoStart;
  assert.ok(start, "Run stage-2 start first.");
  assert.deepEqual({ status: start.status, stdout: start.stdout, stderr: start.stderr }, { status: 1, stdout: "",
    stderr: "This run uses the pass workflow. stage-2 is a command of the six-stage workflow.\n" });
  assert.deepEqual(folderState(passRun(this).work), this.runBefore, "The refused command changed the run.");
});
