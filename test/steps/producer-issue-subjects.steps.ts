import assert from "node:assert/strict";
import { After, Given, Then } from "@cucumber/cucumber";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { folderState } from "../../packages/producer/test/support/producer-record.ts";
import { capturedStageOneRun, reviewPacket, stageOne, writeReview } from "../../packages/producer/test/support/stage-1-run.ts";
import { readyToFinish, type StageFinish, type StageFinishWorld } from "./producer-stage-finish.steps.ts";

// The subjects of questions and gaps. Stage 1 checks the subjects of the records that
// it adds when the operator finishes the stage: producer-stage-finish.steps.ts runs the
// finish action. Stage 1 runs through its command line and captures the settings target
// with the rsync test double. The review is complete except for the new gap.
interface SubjectsWorld extends StageFinishWorld {
  // The ID of the gap that the scenario adds, and its subject.
  subjectIssue?: { id: string; subject: string };
  // The folder of the Stage 1 run, which the scenario removes at the end.
  earlyStageScratch?: string;
}

// The ID of the new gap. The Stage 1 review of the test support has the gap s1-gap-001.
const newGapId = "s1-gap-002";

// The finish action of Stage 1.
function lastCommand(world: SubjectsWorld): CommandResult {
  const command = world.stageFinishResult;
  assert.ok(command, "Finish the stage first.");
  return command;
}

function addedIssue(world: SubjectsWorld): { id: string; subject: string } {
  assert.ok(world.subjectIssue, "Add a question or gap to the review first.");
  return world.subjectIssue;
}

After({ tags: "@producer" }, function (this: SubjectsWorld) {
  if (this.earlyStageScratch) removeScratch(this.earlyStageScratch);
});

// A refused Stage 1 finish changes no file of the run.
function stageOneReview(scratch: string, gap: Record<string, unknown>): StageFinish {
  const { run, excerpt } = capturedStageOneRun(scratch);
  const packet = reviewPacket(excerpt);
  packet.review.gaps = [...packet.review.gaps as unknown[], gap];
  const review = writeReview(run, packet);
  return { stage: 1, finish: () => stageOne(run, "finish", review), published: () => folderState(run.work) };
}

Given("a Stage {int} review with a new gap whose subject is {string}", function (this: SubjectsWorld, stage: number,
  subject: string) {
  assert.equal(stage, 1, "Stage 1 has a review that the operator finishes.");
  const gap = { id: newGapId, kind: "missing-input", subjectRefs: [subject],
    reason: "The review names a file that it did not find.", evidenceRefs: ["inventory-001"] };
  this.subjectIssue = { id: newGapId, subject };
  this.earlyStageScratch = makeScratch();
  readyToFinish(this, stageOneReview(this.earlyStageScratch, gap));
});

Then("the operator is told that the subject {string} of the gap names nothing", function (this: SubjectsWorld, subject: string) {
  const message = lastCommand(this).stderr;
  assert.ok(message.startsWith(`The subject ${subject} of the gap ${addedIssue(this).id} names nothing.`), message);
});
