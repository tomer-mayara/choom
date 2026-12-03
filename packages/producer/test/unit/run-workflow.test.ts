import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { RunWorkflow, WorkflowGuard } from "../../src/run-workflow.ts";
import { withScratch } from "../support/commands.ts";

// The guard reads run.yaml of a run folder in a scratch folder. components stands
// for a command of the pass workflow. The commands of the six stages are retired
// (ticket R1), so the guard serves the pass commands only.
const manifest = { formatVersion: 1, id: "run-check", mode: "A", status: "in-progress" };
const passCommand = new WorkflowGuard("components");

// A run folder with the given run.yaml text, or with no run.yaml.
function runFolder(scratch: string, runYaml?: string): string {
  const work = join(scratch, "run");
  mkdirSync(work);
  if (runYaml !== undefined) writeFileSync(join(work, "run.yaml"), runYaml);
  return work;
}

const sixStageRun = (scratch: string): string => runFolder(scratch, stringify(manifest));
const passRun = (scratch: string): string => runFolder(scratch, stringify({ ...manifest, workflow: "passes" }));

describe("workflow guard of a command of the pass workflow", () => {
  test("accepts a pass run", () => {
    withScratch((scratch) => expect(() => passCommand.check(passRun(scratch))).not.toThrow());
  });

  test("refuses a manifest without the workflow field and names both workflows", () => {
    withScratch((scratch) => expect(() => passCommand.check(sixStageRun(scratch))).toThrow(new Error(
      "This run uses the six-stage workflow. components is a command of the pass workflow.")));
  });

  test("refuses a run without run.yaml", () => {
    withScratch((scratch) => expect(() => passCommand.check(runFolder(scratch))).toThrow(new Error(
      "This run has no run.yaml. components is a command of the pass workflow. Complete Stage 1 first.")));
  });
});

describe("workflow guard of a run that has no known workflow", () => {
  // A run of the six stages has no field, so the record has no value "stages".
  test.each([["stages", "\"stages\""], ["pass", "\"pass\""], [null, "null"], [["passes"], "[\"passes\"]"]])(
    "refuses the workflow %p", (workflow, shown) => {
      withScratch((scratch) => {
        const work = runFolder(scratch, stringify({ ...manifest, workflow }));
        const message = `run.yaml names an unknown workflow: ${shown}. ` +
          "A pass run has workflow: passes, and a run of the six stages has no workflow field.";
        expect(() => passCommand.check(work)).toThrow(new Error(message));
      });
    });

  test.each([
    ["text that is not YAML", (scratch: string) => runFolder(scratch, "status: [in-progress\n"), /^Cannot read run\.yaml: /],
    ["a list", (scratch: string) => runFolder(scratch, stringify([manifest])), /^run\.yaml is not a run manifest\.$/],
    ["a folder", (scratch: string) => {
      const work = runFolder(scratch);
      mkdirSync(join(work, "run.yaml"));
      return work;
    }, /^run\.yaml is not a regular file\.$/],
  ])("refuses a run.yaml that is %s", (_name, makeRun, message) => {
    withScratch((scratch) => {
      const work = makeRun(scratch);
      expect(() => passCommand.check(work)).toThrow(message);
    });
  });
});

describe("workflow of a run", () => {
  // A saved record of a pass run has the field workflow: passes. A record of the six stages has no field.
  // Without a setting, the run uses the pass workflow (ticket D1).
  test.each([[undefined], ["passes"]] as const)("CHOOM_WORKFLOW %p selects the pass workflow", (setting) => {
    const selected = RunWorkflow.selected(setting);
    expect({ workflow: selected.workflow, field: selected.field() }).toEqual({ workflow: "passes", field: { workflow: "passes" } });
  });

  // The six stages are retired (ticket R1), so no setting starts a run of the six stages.
  test("refuses CHOOM_WORKFLOW=stages and names the pass workflow", () => {
    expect(() => RunWorkflow.selected("stages")).toThrow(new Error("The six stages are retired (ticket R1 of CR-006). " +
      "Leave CHOOM_WORKFLOW unset for the pass workflow."));
  });

  test.each(["", "Passes", "pass", "six-stages"])("refuses CHOOM_WORKFLOW %p and names the allowed value", (setting) => {
    expect(() => RunWorkflow.selected(setting)).toThrow(new Error(`Unknown workflow in CHOOM_WORKFLOW: ${JSON.stringify(setting)}. ` +
      "Set it to passes, or leave it unset for passes."));
  });

  // A reader can still tell an old run of the six stages: its records have no workflow field.
  test("reads the workflow of a saved record and names the record in a refusal", () => {
    const inputs = "evidence/stage1-inputs.json";
    const sixStages = RunWorkflow.recorded({ runRef: "run-check" }, inputs);
    expect({ workflow: sixStages.workflow, field: sixStages.field() }).toEqual({ workflow: "stages", field: {} });
    expect(RunWorkflow.recorded({ runRef: "run-check", workflow: "passes" }, inputs).workflow).toBe("passes");
    expect(() => RunWorkflow.recorded({ workflow: "other" }, inputs)).toThrow(new Error(`${inputs} names an unknown ` +
      "workflow: \"other\". A pass run has workflow: passes, and a run of the six stages has no workflow field."));
  });
});
