import { describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { producerReceipt } from "../../src/producer-code.ts";
import { producerSource, runHelper, toolsRoot, withScratch } from "../support/commands.ts";
import { callGraphUsage, comparisonUsage, componentsUsage, interfacesUsage, saveUsage } from "../support/pass-run.ts";

// Each case runs a producer command file as an operator does, with no action or an
// unknown action, and records the current exit code and the key part of its message.
interface UsageCase {
  helper: string;
  args: string[];
  attempt?: Record<string, string>;
  status: number;
  message: string;
}

const usageCases: UsageCase[] = [
  { helper: "stage-1-commands.ts", args: [], status: 1,
    message: "Use start, capture, settings, excerpt PATH FIRST LAST REASON, finish REVIEW_FOLDER, or verify." },
  { helper: "components-commands.ts", args: [], attempt: { CHOOM_ATTEMPT_ID: "components-check" }, status: 1,
    message: componentsUsage },
  { helper: "interfaces-commands.ts", args: [], attempt: { CHOOM_ATTEMPT_ID: "interfaces-check" }, status: 1,
    message: interfacesUsage },
  { helper: "call-graph-commands.ts", args: [], attempt: { CHOOM_ATTEMPT_ID: "call-graph-check" }, status: 1,
    message: callGraphUsage },
  { helper: "comparison-commands.ts", args: [], attempt: { CHOOM_ATTEMPT_ID: "comparison-check" }, status: 1,
    message: comparisonUsage },
  { helper: "save-commands.ts", args: [], attempt: { CHOOM_ATTEMPT_ID: "save-check" }, status: 1, message: saveUsage },
  { helper: "duplication-commands.mjs", args: [], status: 1,
    message: "Use start RUN OUTPUT ID, collect OUTPUT, skip OUTPUT REASON, review OUTPUT INPUT_JSON, or publish OUTPUT." },
  { helper: "recover-capture.ts", args: ["unknown"], status: 1,
    message: "Use no argument to capture, or --check for read-only verification." },
];

function emptyRun(scratch: string): string {
  const work = join(scratch, "run");
  mkdirSync(join(work, "evidence"), { recursive: true });
  return work;
}

// An empty run with the producer code record of this checkout, so that each helper passes the code check.
function recordedRun(scratch: string): string {
  const work = emptyRun(scratch);
  writeFileSync(join(work, "evidence/producer.json"), JSON.stringify(producerReceipt(toolsRoot)));
  return work;
}

// A copy of a helper outside the tool checkout, with the producer modules that it imports
// and a link to the installed packages of the checkout, such as @choom/baseline-model.
// So the copy loads, and its own check of where it runs refuses it.
function helperCopy(folder: string, helper: string): string {
  cpSync(producerSource, folder, { recursive: true });
  if (!existsSync(join(folder, "node_modules"))) symlinkSync(join(toolsRoot, "node_modules"), join(folder, "node_modules"));
  return join(folder, helper);
}

describe("producer command usage", () => {
  test.each(usageCases)("$helper $args reports its usage", ({ helper, args, attempt, status, message }) => {
    withScratch((scratch) => {
      const work = emptyRun(scratch);
      const result = runHelper(join(producerSource, helper), args, { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: work, ...attempt });
      expect({ status: result.status, stdout: result.stdout }).toEqual({ status, stdout: "" });
      expect(result.stderr).toContain(message);
      expect(readdirSync(work, { recursive: true })).toEqual(["evidence"]);
    });
  });
});

describe("helpers that run only from the tool checkout", () => {
  test.each(["components", "interfaces", "call-graph", "comparison", "save"])(
    "%s refuses a helper copy, and the checkout helper refuses the run without run.yaml",
    (command) => {
      withScratch((scratch) => {
        const work = recordedRun(scratch);
        const settings = { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: work, CHOOM_ATTEMPT_ID: `${command}-check` };
        const copy = runHelper(helperCopy(join(scratch, "copy"), `${command}-commands.ts`), ["start"], settings);
        expect({ status: copy.status, stdout: copy.stdout, stderr: copy.stderr })
          .toEqual({ status: 1, stdout: "", stderr: `Use the ${command} helper in the trusted checkout.\n` });
        const trusted = runHelper(join(producerSource, `${command}-commands.ts`), ["start"], settings);
        expect({ status: trusted.status, stdout: trusted.stdout }).toEqual({ status: 1, stdout: "" });
        expect(trusted.stderr).toStartWith(`This run has no run.yaml. ${command} is a command of the pass workflow.`);
        expect(readdirSync(join(work, "evidence"))).toEqual(["producer.json"]);
      });
    }, 60_000);
});
