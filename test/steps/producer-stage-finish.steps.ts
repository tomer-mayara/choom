import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { Then, When, type World } from "@cucumber/cucumber";
import type { CommandResult } from "../../packages/producer/test/support/commands.ts";

// The finish action of Stage 1, through the command line, for the steps "the operator
// finishes Stage N" and "the Stage N result is not published". A step text can have
// one definition only, so a feature prepares its run in a Given and gives the finish
// action to readyToFinish. The When and the Then of this file then serve the feature.
export interface StageFinish {
  stage: number;
  // Runs the finish action of the stage.
  finish(): CommandResult;
  // The state that a publication changes, such as the run folder. A refused finish
  // must leave it as it was.
  published(): unknown;
}
export interface StageFinishWorld extends World {
  stageFinish?: StageFinish;
  publishedBefore?: unknown;
  stageFinishResult?: CommandResult;
}

// A Given calls this when its run is ready for the finish action of the stage.
export function readyToFinish(world: StageFinishWorld, finish: StageFinish): void {
  world.stageFinish = finish;
}

// The result of the finish action of the scenario.
export function finishResult(world: StageFinishWorld): CommandResult {
  assert.ok(world.stageFinishResult, "Finish the stage first.");
  return world.stageFinishResult;
}

function prepared(world: StageFinishWorld, stage: number): StageFinish {
  assert.equal(world.stageFinish?.stage, stage, `Prepare a run that is ready to finish Stage ${stage} first.`);
  return world.stageFinish as StageFinish;
}

When("the operator finishes Stage {int}", function (this: StageFinishWorld, stage: number) {
  const ready = prepared(this, stage);
  this.publishedBefore = ready.published();
  this.stageFinishResult = ready.finish();
});

Then("the Stage {int} result is not published", function (this: StageFinishWorld, stage: number) {
  const ready = prepared(this, stage);
  const finish = finishResult(this);
  assert.equal(finish.status, 1, finish.stdout);
  assert.ok(isDeepStrictEqual(ready.published(), this.publishedBefore),
    `The refused Stage ${stage} finish changed the published state of the run.`);
});
