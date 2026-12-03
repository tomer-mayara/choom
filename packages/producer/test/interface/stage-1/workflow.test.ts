import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse, stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { type CommandResult, withScratch } from "../../support/commands.ts";
import { newStageOneRun, reviewPacket, settingsAndExcerpt, stageOne, type StageOneRun, startAndCapture, writeReview }
  from "../../support/stage-1-run.ts";

// Stage 1 start selects the workflow of the run from CHOOM_WORKFLOW (CR-006). Without
// the setting, the run uses the pass workflow (ticket D1). The six stages are retired
// (ticket R1), so start refuses the setting stages. The Stage 1 inputs and run.yaml of
// a pass run have workflow: passes. A run of the six stages has no field. Stage 1 runs
// through the command line with the rsync test double.
type Json = Record<string, unknown>;

const runManifestContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }))
  .compile({ $ref: "RunManifest.json" });
const inputsPath = "evidence/stage1-inputs.json";
// The fields of the Stage 1 inputs other than workflow, in their order.
const stageInputs = ["formatVersion", "runRef", "snapshotRef", "baselineId", "projectKey", "referenceBaseline", "target",
  "tools", "workLayout", "requiredExclusion", "startedAt"];
const unknownWorkflow = (setting: string): string => `Unknown workflow in CHOOM_WORKFLOW: ${JSON.stringify(setting)}. ` +
  "Set it to passes, or leave it unset for passes.\n";
// The output of Stage 1 finish, which names the next step of the pass workflow.
const finishOutput = "Stage 1 saved. Run verify, then continue to the component pass.\n";

const savedInputs = (run: StageOneRun): Json => JSON.parse(readFileSync(join(run.work, inputsPath), "utf8")) as Json;
const manifestText = (run: StageOneRun): string => readFileSync(join(run.work, "run.yaml"), "utf8");

function expectSuccess(result: { status: number | null; stderr: string }): void {
  expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
}

// A Stage 1 run of the fixture target before start, with the given CHOOM_WORKFLOW or
// without it. The support gives a run no setting.
function newRun(scratch: string, workflow?: string): StageOneRun {
  const run = newStageOneRun(scratch);
  if (workflow !== undefined) run.env.CHOOM_WORKFLOW = workflow;
  return run;
}

// Runs Stage 1 of a run before start up to finish, with a complete review packet,
// and returns the result of finish.
function finishStageOne(run: StageOneRun): CommandResult {
  const { excerpt } = settingsAndExcerpt(startAndCapture(run));
  return stageOne(run, "finish", writeReview(run, reviewPacket(excerpt)));
}

// A run after Stage 1 finish, with a complete review packet.
function finishedRun(scratch: string, workflow?: string): StageOneRun {
  const run = newRun(scratch, workflow);
  expectSuccess(finishStageOne(run));
  return run;
}

describe("Stage 1 start selects the workflow of the run", () => {
  test.each([["passes"], [undefined]])("CHOOM_WORKFLOW %p saves workflow: passes in the Stage 1 inputs, after the IDs",
    (workflow) => {
      withScratch((scratch) => {
        const run = newRun(scratch, workflow);
        expectSuccess(stageOne(run, "start"));
        const inputs = savedInputs(run);
        expect(Object.keys(inputs)).toEqual([...stageInputs.slice(0, 4), "workflow", ...stageInputs.slice(4)]);
        expect(inputs.workflow).toBe("passes");
      });
    });

  // The six stages are retired (ticket R1 of CR-006).
  test("CHOOM_WORKFLOW=stages is refused before start makes the run folder, and the refusal names the pass workflow", () => {
    withScratch((scratch) => {
      const run = newRun(scratch, "stages");
      const start = stageOne(run, "start");
      expect({ status: start.status, stdout: start.stdout, stderr: start.stderr }).toEqual({ status: 1, stdout: "",
        stderr: "The six stages are retired (ticket R1 of CR-006). Leave CHOOM_WORKFLOW unset for the pass workflow.\n" });
      expect(existsSync(run.work)).toBe(false);
    });
  });

  test.each([["pass"], ["Passes"], [""]])("CHOOM_WORKFLOW %p is refused before start makes the run folder", (workflow) => {
    withScratch((scratch) => {
      const run = newRun(scratch, workflow);
      const start = stageOne(run, "start");
      expect({ status: start.status, stdout: start.stdout, stderr: start.stderr })
        .toEqual({ status: 1, stdout: "", stderr: unknownWorkflow(workflow) });
      expect(existsSync(run.work)).toBe(false);
    });
  });
});

describe("Stage 1 finish and verify keep the workflow of the run", () => {
  test.each([["passes"], [undefined]])("finish of a pass run with CHOOM_WORKFLOW %p writes workflow: passes directly after " +
    "mode in run.yaml and names the component pass as the next step", (workflow) => {
    withScratch((scratch) => {
      const run = newRun(scratch, workflow);
      expect(finishStageOne(run)).toEqual({ status: 0, stdout: finishOutput, stderr: "" });
      expect(manifestText(run)).toStartWith("formatVersion: 1\nid: run-check\nmode: A\nworkflow: passes\nstatus: in-progress\n");
      expect(runManifestContract(parse(manifestText(run)))).toBe(true);
      expect(savedInputs(run).workflow).toBe("passes");
      expectSuccess(stageOne(run, "verify"));
    });
  }, 60_000);

  // Each case changes one record of a finished run. verify compares the two workflows
  // before it checks the registered artifacts, so a changed Stage 1 inputs file also
  // gets the workflow message.
  const changedWorkflow = "The workflow in run.yaml differs from the workflow in evidence/stage1-inputs.json.\n";
  const changes: [string, string, (run: StageOneRun) => void, string][] = [
    ["run.yaml of a pass run loses its workflow", "passes", (run) => {
      const { workflow: _removed, ...manifest } = parse(manifestText(run)) as Json;
      writeFileSync(join(run.work, "run.yaml"), stringify(manifest));
    }, changedWorkflow],
    ["the Stage 1 inputs of a pass run lose their workflow", "passes", (run) => {
      const { workflow: _removed, ...inputs } = savedInputs(run);
      writeFileSync(join(run.work, inputsPath), JSON.stringify(inputs, null, 2) + "\n");
    }, changedWorkflow],
    ["run.yaml names an unknown workflow", "passes", (run) => {
      writeFileSync(join(run.work, "run.yaml"), manifestText(run).replace("workflow: passes\n", "workflow: stages\n"));
    }, "run.yaml names an unknown workflow: \"stages\". " +
      "A pass run has workflow: passes, and a run of the six stages has no workflow field.\n"],
  ];

  test.each(changes)("verify refuses a run when %s", (_name, workflow, change, message) => {
    withScratch((scratch) => {
      const run = finishedRun(scratch, workflow);
      change(run);
      const verify = stageOne(run, "verify");
      expect({ status: verify.status, stdout: verify.stdout, stderr: verify.stderr })
        .toEqual({ status: 1, stdout: "", stderr: message });
    });
  }, 60_000);
});
