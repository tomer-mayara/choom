import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { producerReceipt } from "../../src/producer-code.ts";
import { runCli, toolsRoot, withScratch } from "../support/commands.ts";
import { changedCodeMessage, folderState, missingRecordMessage } from "../support/producer-record.ts";

// Each Stage 1 action after start checks the producer code record of the run before
// it reads or writes the run. These cases run the command line. The Stage 1 suites
// change the code during a real run, and the suites of the passes check the pass
// commands. Stages 2 to 6 are retired (CR-006, ticket R1).

// Runs each Stage 1 action and expects a refusal with the message and no change to the run.
function expectRefused(work: string, actions: string[][], message: string): void {
  const before = folderState(work);
  for (const args of actions) {
    const result = runCli(["stage-1", ...args], { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: work });
    expect({ args, status: result.status, stdout: result.stdout, stderr: result.stderr })
      .toEqual({ args, status: 1, stdout: "", stderr: message });
  }
  expect(folderState(work)).toEqual(before);
}

describe("Stage 1 actions in a run without a matching producer code record", () => {
  // Each Stage 1 action after start.
  const actions = (review: string): string[][] => [["capture"], ["settings"],
    ["excerpt", "app.ts", "1", "1", "Check the entry."], ["finish", review], ["verify"]];
  const records: [string, (work: string) => void, (work: string) => string][] = [
    ["no record", () => undefined, () => missingRecordMessage],
    ["a record of other code", (work) => writeFileSync(join(work, "evidence/producer.json"),
      JSON.stringify({ ...producerReceipt(toolsRoot), codeDigest: "0".repeat(64) })), changedCodeMessage],
  ];

  test.each(records)("each action refuses a run with %s", (_name, record, message) => {
    withScratch((scratch) => {
      const work = join(scratch, "run");
      mkdirSync(join(work, "evidence"), { recursive: true });
      const review = join(scratch, "review");
      mkdirSync(review);
      record(work);
      expectRefused(work, actions(review), message(work));
    });
  }, 60_000);
});
