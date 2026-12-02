import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { validateDiscoveryResult } from "@choom/baseline-model/discovery-result";
import * as yaml from "yaml";
import { fixedDiscoveryYaml } from "../../src/stage-6-records.ts";
import { producerFixture } from "../fixtures/entry-points/producer.ts";

// A run of the six stages that Stage 6 completed, which the test writes. The six
// stages are retired (CR-006, ticket R1), but a completed run of the six stages stays
// readable for the baseline commands and the viewer. The run is the producer fixture
// after Stage 5 with the records that Stage 6 saved when it published the run: the
// LLM call record of the readiness review, the fixed baseline, the fixed discovery
// result and the completed run.yaml. The model `model` made the readiness review, so
// the call record names that model. Use a fictional model name.
export interface FixtureComponent {
  id: string;
  name: string;
  purpose: { value: string; status: string };
}
export interface FixtureBaseline { id: string; components: FixtureComponent[] }
export interface CompletedRunFixture {
  root: string;
  work: string;
  runId: string;
  baselineId: string;
  // The fixed baseline and the fixed discovery result, relative to the run folder.
  baselinePath: string;
  discoveryPath: string;
}
type BaselineChange = (baseline: FixtureBaseline) => void;
type Fields = Record<string, unknown>;

// The ID of the Stage 6 attempt that completed the run.
export const stageSixAttempt = "s6-decisions";

const sha256 = (bytes: string | Buffer): string => createHash("sha256").update(bytes).digest("hex");

// The fixed discovery result (formatVersion 2), as Stage 6 saved it: the working
// discovery with the ID of the fixed baseline and the SHA-256 of the bytes of its
// saved file. All other fields stay the same, in the same order. Stage 6 saved only
// a result that the viewer can open, so the fixture refuses another result too.
function fixedDiscovery(working: Fields, baselineRef: string, baselineFile: Buffer): Fields {
  const fixed = { ...working, formatVersion: 2, baselineRef, baselineDigest: sha256(baselineFile) };
  const viewer = validateDiscoveryResult(fixed, { baseline: { id: baselineRef }, sha256: sha256(baselineFile) });
  if (viewer.status === "invalid") throw new Error(`The viewer could not open the fixed discovery result. ${viewer.message}`);
  return fixed;
}

// `change` edits the proposed baseline before the fixture saves the drafts.
export function completedRun(model: string, change?: BaselineChange): CompletedRunFixture {
  const { root, work, runRef, baselineId } = producerFixture((baseline) => change?.(baseline as unknown as FixtureBaseline));
  const run = yaml.parse(readFileSync(join(work, "run.yaml"), "utf8")) as Fields;
  const artifacts = { ...run.artifacts as Record<string, { path: string; sha256: string }> };
  function save(ref: string, path: string, bytes: string | Buffer): void {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), bytes);
    artifacts[ref] = { path, sha256: sha256(bytes) };
  }
  const baselinePath = `baselines/${baselineId}/baseline.yaml`;
  const discoveryPath = `runs/${runRef}/discovery.yaml`;
  const discoveryRef = `${stageSixAttempt}-discovery`;
  save(`${stageSixAttempt}-file@llm%2Fanalysis-call.yaml`, `evidence/${stageSixAttempt}/llm/analysis-call.yaml`, llmCallRecord(model));
  // The fixed baseline has the bytes of the baseline draft. The fixed discovery result
  // also replaces the working discovery draft.
  const baseline = readFileSync(join(work, "baseline.yaml"));
  save(baselineId, baselinePath, baseline);
  const working = yaml.parse(readFileSync(join(work, "discovery.yaml"), "utf8")) as Fields;
  const discovery = fixedDiscoveryYaml(fixedDiscovery(working, baselineId, baseline), yaml);
  save(discoveryRef, discoveryPath, discovery);
  writeFileSync(join(work, "discovery.yaml"), discovery);
  writeFileSync(join(work, "run.yaml"), yaml.stringify({ ...run, status: "completed",
    progress: { ...run.progress as Fields, baselineRecovery: "complete" }, baselineRef: baselineId, discoveryRef,
    completedAt: "2026-01-01T00:00:00.000Z", artifacts }));
  return { root, work, runId: runRef, baselineId, baselinePath, discoveryPath };
}

// Copies the run folder to scratch/run, so that a test can change the copy and
// keep the run for other tests. Returns the path of the copy.
export function copyRunFolder(run: CompletedRunFixture, scratch: string): string {
  const work = join(scratch, "run");
  cpSync(run.work, work, { recursive: true });
  return work;
}

export interface DecisionEntry { action: string; itemId: string; field: string; oldValue?: unknown; newValue?: unknown }
export interface DecisionFile {
  formatVersion: number;
  id: string;
  baselineRef: string;
  baselineDigest: string;
  decider: { name: string; kind: string };
  decidedAt: string;
  entries: DecisionEntry[];
}

// The YAML text of a decision file of a person for the published baseline in the
// run folder `run.work`, with the fields of `change` replaced. It starts with a
// YAML comment that names the baseline, as a copied entry does.
export function decisionFileYaml(run: Pick<CompletedRunFixture, "work" | "baselineId" | "baselinePath">, entries: DecisionEntry[],
  change: Partial<DecisionFile> = {}): string {
  const digest = createHash("sha256").update(readFileSync(join(run.work, run.baselinePath))).digest("hex");
  return `# Baseline ${run.baselineId}, SHA-256 ${digest}\n` + yaml.stringify({ formatVersion: 1, id: "decisions-001",
    baselineRef: run.baselineId, baselineDigest: digest, decider: { name: "Ada Example", kind: "human" },
    decidedAt: "2026-11-15T10:30:00Z", entries, ...change });
}

// A file of a small run folder that a test writes. run.yaml registers it with its
// SHA-256 unless `registered` is false.
export interface RunFile { path: string; text: string; registered?: boolean }

const smallRunBaselineId = "baseline-check";
export const smallRunBaselinePath = `baselines/${smallRunBaselineId}/baseline.yaml`;

// The call record that an action saves for one LLM call.
export const llmCallRecord = (model: string): string =>
  yaml.stringify({ provider: "fixture", model, date: "2026-01-01", settings: "unknown", hiddenReasoning: "not-saved" });

// Writes the files and the run.yaml of a small completed run, with the
// fields of `manifest` replaced. Only the fields that the baseline decide command
// reads are real: the status, the published baseline and the artifact registry.
export function writeSmallCompletedRun(work: string, files: RunFile[], manifest: Record<string, unknown> = {}): void {
  const artifacts: Record<string, { path: string; sha256: string }> = {};
  for (const { path, text, registered } of files) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
    const ref = path === smallRunBaselinePath ? smallRunBaselineId : "file@" + encodeURIComponent(path);
    if (registered !== false) artifacts[ref] = { path, sha256: createHash("sha256").update(text).digest("hex") };
  }
  writeFileSync(join(work, "run.yaml"), yaml.stringify({ formatVersion: 1, id: "run-check", mode: "A", status: "completed",
    progress: { inventory: "complete", baselineRecovery: "complete" }, artifacts, baselineRef: smallRunBaselineId,
    discoveryRef: "s6-check-discovery", completedAt: "2026-01-01T00:00:00.000Z", ...manifest }));
}
