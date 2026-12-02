import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { withScratch } from "../../support/commands.ts";
import { commandOutcome, editManifest, passCommand, seededPassRun } from "../../support/pass-run.ts";

// A run uses one workflow (CR-006). Each pass command refuses each action on a run of
// the six stages, whose run.yaml has no workflow field. No command starts such a run
// since ticket R1, so the test removes the field from a pass run after Stage 1, as an
// old run of the six stages has no field. A refused command changes no file.
describe("the pass commands on a run of the six stages", () => {
  test.each(["components", "call-graph"])("%s refuses each action on a run of the six stages", (command) => {
    withScratch((scratch) => {
      const run = seededPassRun(scratch);
      editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest);
      mkdirSync(join(run.work, `evidence/${command}-001`));
      for (const action of ["start", "collect"])
        expect({ action, ...commandOutcome(run, () => passCommand(run, `${command}-001`, [command, action])) }).toEqual({
          action, status: 1, stdout: "", stderr: `This run uses the six-stage workflow. ${command} is a command of the pass workflow.\n`,
          changedRun: false });
    });
  }, 120_000);
});
