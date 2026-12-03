import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { CallGraph, RunManifest } from "../../../src/generated/contracts.ts";
import { CallGraphPassRun } from "../../support/call-graph-pass-run.ts";
import type { CommandResult } from "../../support/commands.ts";
import { callGraphUsage as usage, commandOutcome, editArtifact, editManifest, passCommand, replaceArtifact }
  from "../../support/pass-run.ts";
import { folderState } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// call-graph finish and verify (CR-006, ticket G6) on copies of one pass run of the seeded
// repository with a frozen model, after call-graph start and collect, and after finish. finish
// registers the files of the attempt in run.yaml, with callGraph in progress and in passes, and
// saves no file in the attempt. verify checks the published call graph and writes nothing. Each
// refusal prints one sentence and changes no file of the run.
const runs = new CallGraphPassRun("published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const published = `Published the call graph of ${attemptId}: 16 edges. Run call-graph verify.\n`;
// start.json and call-graph.json, and the three records of the freeze record.
const verified = `Verified the call graph of ${attemptId}: 2 registered files, and the 3 frozen records have their SHA-256.\n`;
const graphRef = `${attemptId}-file@call-graph.json`;
const notGraph = `evidence/${attemptId}/call-graph.json is not the call graph of the attempt ${attemptId}.`;
const alreadyPublished = "The run already has a published call graph.";
const manifestContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "RunManifest.json" });
type Json = Record<string, unknown>;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const manifest = (run: StageOneRun): RunManifest => parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
const savedGraph = (run: StageOneRun): Json => JSON.parse(readFileSync(attemptFile(run, "call-graph.json"), "utf8")) as Json;
const call = (run: StageOneRun, ...args: string[]) => (): CommandResult => passCommand(run, attemptId, ["call-graph", ...args]);
// The text of a record as call-graph collect saves it: JSON with two spaces of indent and a final line feed.
const recordText = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";

describe("call-graph finish", () => {
  test("publishes the call graph: it prints one line, saves no file and changes three fields of run.yaml", () => {
    const run = runs.copy("collected");
    const before = manifest(run);
    const beforeFiles = folderState(run.work);
    expect(outcome(runs.callGraph(run, "finish"))).toEqual({ status: 0, stderr: "", stdout: published });
    const after = manifest(run);
    expect(manifestContract(after)).toBe(true);
    const names = readdirSync(join(run.work, "evidence", attemptId)).sort();
    expect(names).toEqual(["call-graph.json", "start.json"]);
    const { artifacts, progress, passes, ...rest } = after;
    const { artifacts: beforeArtifacts, progress: beforeProgress, passes: beforePasses, ...beforeRest } = before;
    expect(rest).toEqual(beforeRest);
    expect(progress).toEqual({ ...beforeProgress, callGraph: "complete" });
    expect(passes).toEqual({ ...beforePasses, callGraph: { attemptRef: attemptId, recordRef: graphRef } });
    expect(artifacts).toEqual({ ...beforeArtifacts, ...Object.fromEntries(names.map((name) => [`${attemptId}-file@${name}`,
      { path: `evidence/${attemptId}/${name}`, sha256: sha256(readFileSync(attemptFile(run, name))) }])) });
    // The keys of run.yaml keep their order. Only run.yaml changed, and no lock or temporary file stays.
    expect(Object.keys(after)).toEqual(Object.keys(before));
    expect(folderState(run.work).filter((entry) => !beforeFiles.some((old) => old[0] === entry[0] && old[1] === entry[1]))
      .map(([path]) => path)).toEqual(["run.yaml"]);
  }, commandTimeout);

  // The record has only the fields that finish reads: the format version, the attempt, the snapshot, the edges and the number of
  // omitted edges.
  test("prints the number of edges that the record holds, with the singular for one edge", () => {
    const run = runs.copy("collected");
    const { edges } = savedGraph(run) as unknown as CallGraph;
    writeFileSync(attemptFile(run, "call-graph.json"), recordText({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check",
      edges: edges.slice(0, 1), omittedEdges: 0 }));
    expect(outcome(runs.callGraph(run, "finish"))).toEqual({ status: 0, stderr: "",
      stdout: `Published the call graph of ${attemptId}: 1 edge. Run call-graph verify.\n` });
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string | ((run: StageOneRun) => string)]>([
    ["has no call-graph.json", (run) => rmSync(attemptFile(run, "call-graph.json")),
      `Run call-graph collect before call-graph finish: the attempt ${attemptId} has no call-graph.json.`],
    ["is in a run with callGraph: complete", (run) => editManifest(run, (value) => ({ ...value,
      progress: { ...value.progress as Json, callGraph: "complete" } })), alreadyPublished],
    ["is in a run whose passes name a call graph", (run) => editManifest(run, (value) => ({ ...value, passes: { ...value.passes as Json,
      callGraph: { attemptRef: "call-graph-000", recordRef: "call-graph-000-file@call-graph.json" } } })), alreadyPublished],
    ["is registered in run.yaml", (run) => editArtifact(run, `${attemptId}-file@start.json`, () =>
      ({ path: `evidence/${attemptId}/start.json`, sha256: "0".repeat(64) })), `The attempt ${attemptId} is published. Start a new attempt.`],
    ["is in a run with the publication lock", (run) => mkdirSync(join(run.work, ".app-a-publish.lock")),
      (run) => `Another publication owns the lock or cleanup is pending: ${join(run.work, ".app-a-publish.lock")}`],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = runs.copy("collected");
    change(run);
    expectRefusal(run, call(run, "finish"), typeof message === "string" ? message : message(run));
  }, commandTimeout);

  test.each<[string, (graph: Json) => unknown]>([
    ["text that is not JSON", () => "{ \"formatVersion\": 1,"],
    ["a list", () => []],
    ["another format version", (graph) => ({ ...graph, formatVersion: 2 })],
    ["the ID of another attempt", (graph) => ({ ...graph, attemptId: "call-graph-002" })],
    ["the ID of another snapshot", (graph) => ({ ...graph, snapshotRef: "snapshot-other" })],
    ["no list of edges", ({ edges: _edges, ...graph }) => graph],
    ["edges that are not a list", (graph) => ({ ...graph, edges: {} })],
    ["no number of omitted edges", ({ omittedEdges: _omitted, ...graph }) => graph],
    ["a negative number of omitted edges", (graph) => ({ ...graph, omittedEdges: -1 })],
    ["a number of omitted edges that is not an integer", (graph) => ({ ...graph, omittedEdges: 0.5 })],
  ])("refuses a call-graph.json with %s", (_name, change) => {
    const run = runs.copy("collected");
    const value = change(savedGraph(run));
    writeFileSync(attemptFile(run, "call-graph.json"), typeof value === "string" ? value : recordText(value));
    expectRefusal(run, call(run, "finish"), notGraph);
  }, commandTimeout);

  test("refuses a call-graph.json that is not a regular file", () => {
    const run = runs.copy("collected");
    rmSync(attemptFile(run, "call-graph.json"));
    mkdirSync(attemptFile(run, "call-graph.json"));
    expectRefusal(run, call(run, "finish"), notGraph);
  }, commandTimeout);

  test("refuses a second finish of the published call graph", () => {
    const run = runs.copy("published");
    expectRefusal(run, call(run, "finish"), alreadyPublished);
  }, commandTimeout);

  test("refuses to publish a second attempt after the published call graph", () => {
    const run = runs.copy("published");
    const second = (action: string) => (): CommandResult => passCommand(run, "call-graph-002", ["call-graph", action]);
    for (const action of ["start", "collect"]) expect(outcome(second(action)())).toMatchObject({ status: 0, stderr: "" });
    expectRefusal(run, second("finish"), alreadyPublished);
  }, commandTimeout);

  test.each([[["finish", "now"]], [["verify", "now"]], [["publish"]]])("refuses the arguments %p with the usage", (args: string[]) => {
    const run = runs.copy("collected");
    expectRefusal(run, call(run, ...args), usage);
  }, commandTimeout);
});

describe("a published attempt of the call graph", () => {
  test("is closed: collect refuses it and saves no file", () => {
    const run = runs.copy("published");
    expectRefusal(run, call(run, "collect"), `The attempt ${attemptId} is published. Start a new attempt.`);
  }, commandTimeout);
});

describe("call-graph verify", () => {
  test("checks the published call graph and the frozen model, prints one line and changes no file", () => {
    const run = runs.copy("published");
    expect(commandOutcome(run, call(run, "verify"))).toEqual({ status: 0, stdout: verified, stderr: "", changedRun: false });
  }, commandTimeout);

  test("refuses a collected attempt that finish did not publish", () => {
    const run = runs.copy("collected");
    expectRefusal(run, call(run, "verify"), `The run has no published call graph of the attempt ${attemptId}.`);
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a run without the published call graph", (run) => editManifest(run, ({ progress, passes, ...value }) => ({ ...value,
      progress: { ...progress as Json, callGraph: undefined }, passes: { ...passes as Json, callGraph: undefined } })),
    `The run has no published call graph of the attempt ${attemptId}.`],
    ["a run whose call graph is the record of another attempt", (run) => editManifest(run, (value) => ({ ...value,
      passes: { ...value.passes as Json, callGraph: { attemptRef: "call-graph-002", recordRef: "call-graph-002-file@call-graph.json" } } })),
    `The run has no published call graph of the attempt ${attemptId}.`],
    ["a file of the attempt that run.yaml does not register", (run) => writeFileSync(attemptFile(run, "notes.md"), "Notes.\n"),
      `The file evidence/${attemptId}/notes.md is not registered in run.yaml.`],
    ["a registered file of the attempt that the attempt folder does not have", (run) => editArtifact(run, `${attemptId}-file@old.json`,
      () => ({ path: `evidence/${attemptId}/old.json`, sha256: "0".repeat(64) })),
    `run.yaml registers ${attemptId}-file@old.json, which is not a file of the attempt folder.`],
    ["changed bytes of call-graph.json", (run) => appendFileSync(attemptFile(run, "call-graph.json"), " "),
      `The artifact ${graphRef} (evidence/${attemptId}/call-graph.json) does not have the SHA-256 that run.yaml registers.`],
    ["a call-graph.json of another attempt, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, graphRef,
      recordText({ ...savedGraph(run), attemptId: "call-graph-002" })), notGraph],
  ])("refuses %s, and changes nothing", (_name, change, message) => {
    const run = runs.copy("published");
    change(run);
    expectRefusal(run, call(run, "verify"), message);
  }, commandTimeout);
});
