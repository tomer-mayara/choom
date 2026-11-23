import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse, stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { withScratch } from "../../support/commands.ts";
import { newStageOneRun, reviewPacket, settingsAndExcerpt, stageOne, type StageOneRun, startAndCapture, writeReview }
  from "../../support/stage-1-run.ts";

// Stage 1 start selects the workflow of the run from CHOOM_WORKFLOW (CR-006). The
// Stage 1 inputs and run.yaml of a pass run have workflow: passes. A run of the six
// stages has no field, so its records keep the bytes of earlier runs. Stage 1 runs
// through the command line with the rsync test double.
type Json = Record<string, unknown>;

const runManifestContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }))
  .compile({ $ref: "RunManifest.json" });
const inputsPath = "evidence/stage1-inputs.json";
// The fields of the Stage 1 inputs of a run of the six stages, in their order.
const stageInputs = ["formatVersion", "runRef", "snapshotRef", "baselineId", "projectKey", "referenceBaseline", "target",
  "tools", "workLayout", "requiredExclusion", "startedAt"];
const unknownWorkflow = (setting: string): string => `Unknown workflow in CHOOM_WORKFLOW: ${JSON.stringify(setting)}. ` +
  "Set it to passes or stages, or leave it unset for stages.\n";

const savedInputs = (run: StageOneRun): Json => JSON.parse(readFileSync(join(run.work, inputsPath), "utf8")) as Json;
const manifestText = (run: StageOneRun): string => readFileSync(join(run.work, "run.yaml"), "utf8");

function expectSuccess(result: { status: number | null; stderr: string }): void {
  expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
}

// A Stage 1 run of the fixture target before start, with the given CHOOM_WORKFLOW or without it.
function newRun(scratch: string, workflow?: string): StageOneRun {
  const run = newStageOneRun(scratch);
  if (workflow !== undefined) run.env.CHOOM_WORKFLOW = workflow;
  return run;
}

// A run after Stage 1 finish, with a complete review packet.
function finishedRun(scratch: string, workflow?: string): StageOneRun {
  const run = newRun(scratch, workflow);
  const { excerpt } = settingsAndExcerpt(startAndCapture(run));
  expectSuccess(stageOne(run, "finish", writeReview(run, reviewPacket(excerpt))));
  return run;
}

describe("Stage 1 start selects the workflow of the run", () => {
  test("CHOOM_WORKFLOW=passes saves workflow: passes in the Stage 1 inputs, after the IDs", () => {
    withScratch((scratch) => {
      const run = newRun(scratch, "passes");
      expectSuccess(stageOne(run, "start"));
      const inputs = savedInputs(run);
      expect(Object.keys(inputs)).toEqual([...stageInputs.slice(0, 4), "workflow", ...stageInputs.slice(4)]);
      expect(inputs.workflow).toBe("passes");
    });
  });

  test.each([["stages"], [undefined]])("CHOOM_WORKFLOW %p saves Stage 1 inputs without the workflow field", (workflow) => {
    withScratch((scratch) => {
      const run = newRun(scratch, workflow);
      expectSuccess(stageOne(run, "start"));
      expect(Object.keys(savedInputs(run))).toEqual(stageInputs);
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
  test("finish writes workflow: passes directly after mode in run.yaml of a pass run", () => {
    withScratch((scratch) => {
      const run = finishedRun(scratch, "passes");
      expect(manifestText(run)).toStartWith("formatVersion: 1\nid: run-check\nmode: A\nworkflow: passes\nstatus: in-progress\n");
      expect(runManifestContract(parse(manifestText(run)))).toBe(true);
      expect(savedInputs(run).workflow).toBe("passes");
      expectSuccess(stageOne(run, "verify"));
    });
  }, 60_000);

  test.each([["stages"], [undefined]])("a run of the six stages with CHOOM_WORKFLOW %p keeps a manifest without the field",
    (workflow) => {
      withScratch((scratch) => {
        const run = finishedRun(scratch, workflow);
        expect(manifestText(run)).toStartWith("formatVersion: 1\nid: run-check\nmode: A\nstatus: in-progress\n");
        expect(Object.hasOwn(parse(manifestText(run)) as Json, "workflow")).toBe(false);
        expect(runManifestContract(parse(manifestText(run)))).toBe(true);
        expectSuccess(stageOne(run, "verify"));
      });
    }, 60_000);

  // Each case changes one record of a finished run. verify compares the two workflows
  // before it checks the registered artifacts, so a changed Stage 1 inputs file also
  // gets the workflow message.
  const changedWorkflow = "The workflow in run.yaml differs from the workflow in evidence/stage1-inputs.json.\n";
  const changes: [string, string | undefined, (run: StageOneRun) => void, string][] = [
    ["run.yaml of a pass run loses its workflow", "passes", (run) => {
      const { workflow: _removed, ...manifest } = parse(manifestText(run)) as Json;
      writeFileSync(join(run.work, "run.yaml"), stringify(manifest));
    }, changedWorkflow],
    ["run.yaml of a run of the six stages gets workflow: passes", undefined, (run) => {
      const { formatVersion, id, mode, ...manifest } = parse(manifestText(run)) as Json;
      writeFileSync(join(run.work, "run.yaml"), stringify({ formatVersion, id, mode, workflow: "passes", ...manifest }));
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
