import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { producerReceipt } from "../../src/producer-code.ts";
import { producerDocuments, producerSource, runHelper, toolsRoot, withScratch } from "../support/commands.ts";

// Stage 1 start saves a copy of the document that the stage follows, as a record,
// under a fixed name. A start saves no producer code: every action runs the code in
// the tool checkout after the producer code check. The case states where every saved
// name comes from in the tool checkout.
type SourceMap = Record<string, string>;

const snapshotRef = "snapshot-check";
const code = (name: string): string => join(producerSource, name);
const producerCode = (name: unknown): boolean => /\.(?:m?ts|mjs|py)$/.test(String(name));
const documents = (name: string): string => join(producerDocuments, name);

function expectCopies(folder: string, sources: SourceMap): void {
  for (const [saved, source] of Object.entries(sources))
    expect({ saved, matches: readFileSync(join(folder, saved)).equals(readFileSync(source)) }).toEqual({ saved, matches: true });
}

function json(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

describe("Stage 1 start saves its document and no producer code", () => {
  test("Stage 1 saves its cookbook and the producer code record, and no producer code", () => {
    withScratch((scratch) => {
      const target = join(scratch, "target");
      const work = join(scratch, "run");
      mkdirSync(target);
      writeFileSync(join(target, "app.ts"), "export const value = 1;\n");
      const result = runHelper(code("stage-1-commands.ts"), ["start"], { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: work,
        CHOOM_TARGET: target, CHOOM_RUN_ID: "run-check", CHOOM_SNAPSHOT_ID: snapshotRef, CHOOM_BASELINE_ID: "baseline-check" });
      expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
      expect(result.stdout).toBe("Working folder prepared. Review exclusions.txt and scope-notes.md before capture.\n");
      expectCopies(join(work, "evidence"), { "cookbook.md": documents("step-1-cookbook.md") });
      expect(readdirSync(work, { recursive: true }).filter(producerCode)).toEqual([]);
      expect(json(join(work, "evidence/producer.json"))).toEqual(producerReceipt(toolsRoot));
      expect(json(join(work, "evidence/stage1-inputs.json"))).toMatchObject({ tools: toolsRoot, target, workLayout: "separate" });
      expect(Object.keys(json(join(work, "evidence/tools.json")) as object)).toEqual(["node", "tsMorph", "typescript", "yaml"]);
    });
  });
});
