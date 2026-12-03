import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { decodeBaselineYaml } from "../../../../../src/lib/baseline-yaml.ts";
import { decodeDiscoveryResultYaml } from "../../../../../src/lib/discovery-result-yaml.ts";
import { completedRun, type CompletedRunFixture } from "../../support/completed-run.ts";

// The viewer opens the fixed records of a completed run of the six stages, which the
// test support writes: the fixed baseline with its decoder, and the fixed discovery
// result with its codec, bound to the bytes of the saved baseline file. The producer
// records, the baseline model and the viewer run together, so this is an integration suite.
let fixture: CompletedRunFixture;

beforeAll(() => { fixture = completedRun("Fictional Model 7"); });
afterAll(() => rmSync(fixture.root, { recursive: true, force: true }));

// The viewer outcome for the saved discovery result of a completed run, with its saved baseline file.
function openSavedDiscovery(run: CompletedRunFixture): { outcome: ReturnType<typeof decodeDiscoveryResultYaml>; sha256: string } {
  const baselineFile = readFileSync(join(run.work, run.baselinePath));
  const baseline = decodeBaselineYaml(baselineFile.toString("utf8"));
  if (baseline.status !== "success") throw new Error(`The viewer could not open the fixed baseline: ${baseline.message}`);
  const sha256 = createHash("sha256").update(baselineFile).digest("hex");
  return { outcome: decodeDiscoveryResultYaml(readFileSync(join(run.work, run.discoveryPath), "utf8"), baseline.baseline, sha256),
    sha256 };
}

test("the viewer opens the saved discovery result of a completed run with its saved baseline file", () => {
  const { outcome, sha256 } = openSavedDiscovery(fixture);
  expect(outcome).toMatchObject({ status: "success", result: { formatVersion: 2, kind: "architecture-discovery",
    runRef: fixture.runId, baselineRef: fixture.baselineId, baselineDigest: sha256 } });
  expect(outcome.status === "success" && [outcome.result.questions.length, outcome.result.gaps.length]).toEqual([0, 1]);
});
