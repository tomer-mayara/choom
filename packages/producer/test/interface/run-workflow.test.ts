import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { runCli, toolsRoot, withScratch } from "../support/commands.ts";
import { folderState } from "../support/producer-record.ts";
import { stagedRun } from "../support/staged-run.ts";

// A run uses one workflow (CR-006). Each action of each stage command after Stage 1
// refuses a pass run, directly after the producer code check, before it reads or
// writes other files of the run. These cases run the command line.
type Stage = 2 | 3 | 4 | 5 | 6;

function stageSettings(work: string, stage: Stage): Record<string, string> {
  const id = `s${stage}-check`;
  return { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: work, [`CHOOM_STAGE${stage}_ID`]: id,
    [`CHOOM_STAGE${stage}`]: join(work, "evidence", id) };
}

// A saved Stage 1 run with workflow: passes after mode in run.yaml, as Stage 1 finish
// writes it for a pass run, and the attempt folders that later actions look for first.
function passRun(work: string): void {
  stagedRun(work, 1);
  const { formatVersion, id, mode, ...manifest } = parse(readFileSync(join(work, "run.yaml"), "utf8")) as
    Record<string, unknown>;
  writeFileSync(join(work, "run.yaml"), stringify({ formatVersion, id, mode, workflow: "passes", ...manifest }));
  for (const stage of [2, 3, 4, 5, 6]) mkdirSync(join(work, "evidence", `s${stage}-check`));
}

// Each action of the nine commands of Stages 2 to 6.
function commands(review: string): [Stage, string[]][] {
  return [
    [2, ["stage-2", "start"]], [2, ["stage-2", "excerpt", "app.ts", "1", "1", "Check the entry."]],
    [2, ["stage-2", "plan", review]], [2, ["stage-2", "prepare"]], [2, ["stage-2", "toolchain"]], [2, ["stage-2", "run"]],
    [2, ["stage-2", "save-review", review]], [2, ["stage-2", "finish"]], [2, ["stage-2-consolidate", "s2-003", "s2-002"]],
    [3, ["stage-3", "start"]], [3, ["stage-3", "collect"]], [3, ["stage-3", "excerpt", "app.ts", "1", "1"]],
    [3, ["stage-3", "text-search", "value"]], [3, ["stage-3", "exports", "app.ts"]], [3, ["stage-3", "save-review", review]],
    [3, ["stage-3-finish"]], [3, ["stage-3-finish", "verify"]],
    [4, ["stage-4", "start"]], [4, ["stage-4", "toolchain"]], [4, ["stage-4", "run"]],
    [4, ["stage-4-inspect", "collect"]], [4, ["stage-4-inspect", "excerpt", "app.ts", "1", "1"]],
    [4, ["stage-4-inspect", "references", "app.ts", "value"]],
    [4, ["stage-4-5-publish", "check", "4", review]], [4, ["stage-4-5-publish", "finish", "4", review]],
    [4, ["stage-4-5-publish", "verify", "4"]],
    [5, ["stage-5", "start"]], [5, ["stage-5", "collect"]], [5, ["stage-5", "excerpt", "app.ts", "1", "1"]],
    [5, ["stage-5", "parts", "app.ts", "value"]], [5, ["stage-4-5-publish", "check", "5", review]],
    [5, ["stage-4-5-publish", "finish", "5", review]], [5, ["stage-4-5-publish", "verify", "5"]],
    [6, ["stage-6", "preflight", review]], [6, ["stage-6", "start", review]], [6, ["stage-6", "check"]],
    [6, ["stage-6", "finish"]], [6, ["stage-6", "verify"]],
  ];
}

describe("stage commands on a pass run", () => {
  test("each action of each command of the six stages refuses the run with exit code 1 and changes nothing", () => {
    withScratch((scratch) => {
      const work = join(scratch, "run");
      passRun(work);
      const review = join(scratch, "review");
      mkdirSync(review);
      const before = folderState(work);
      for (const [stage, args] of commands(review)) {
        const result = runCli(args, stageSettings(work, stage));
        expect({ args, status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({ args, status: 1,
          stdout: "", stderr: `This run uses the pass workflow. ${args[0]} is a command of the six-stage workflow.\n` });
      }
      expect(folderState(work)).toEqual(before);
    });
  }, 120_000);
});
