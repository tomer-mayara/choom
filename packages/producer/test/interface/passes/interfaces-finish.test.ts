import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { FrozenModel } from "../../../src/frozen-model.ts";
import type { ComponentModel, InterfaceModel, RunManifest, SurfaceInventory } from "../../../src/generated/contracts.ts";
import { InterfaceModelBuilder } from "../../../src/interfaces-model.ts";
import type { CommandResult } from "../../support/commands.ts";
import { interfaceReview } from "../../support/interface-pass-run.ts";
import { passCommand } from "../../support/pass-run.ts";
import { folderState } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, InterfacePassRun } from "../../support/started-pass-run.ts";

// interfaces finish (CR-006, ticket I4) on copies of one pass run of the seeded repository
// after the published component pass, interfaces start, collect and a read of the declaration
// of each member that the reviewed interface packet marks public: the published interface pass
// of the reviewed packet, the five saved files with the interface model and the freeze record,
// the three changed fields of run.yaml, and a second finish after a stop.
const runs = new InterfacePassRun("collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const published = `Published the interface pass of ${attemptId}: 19 public, 5 internal and 0 unknown members, and 4 interfaces ` +
  "with 14 entries. The model is frozen. Run interfaces verify.\n";
const componentAttempt = "components-001";
const modelRef = `${attemptId}-file@interface-model.json`;
const savedNames = ["packet.yaml", "llm-response.md", "llm-call.yaml", "interface-model.json", "freeze.json"];
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const attemptFile = (run: StageOneRun, name: string, attempt = attemptId): string => join(run.work, "evidence", attempt, name);
const savedJson = <Saved>(run: StageOneRun, name: string, attempt = attemptId): Saved =>
  JSON.parse(readFileSync(attemptFile(run, name, attempt), "utf8")) as Saved;
const manifest = (run: StageOneRun): RunManifest => parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;

// The interface model that the tool makes from the reviewed packet, the saved surface inventory and the published component model.
function expectedModel(run: StageOneRun): string {
  const { components } = savedJson<ComponentModel>(run, "component-model.json", componentAttempt);
  return new InterfaceModelBuilder({ packet: runs.packet(), components: savedJson<SurfaceInventory>(run, "surface.json").components,
    names: new Map(components.map(({ id, name }) => [id, name])), refs: { packetRef: `${attemptId}-file@packet.yaml`,
      surfaceRef: `${attemptId}-file@surface.json`, componentModelRef: `${componentAttempt}-file@component-model.json` } }).text();
}

// The five files that finish saves for the reviewed packet, by name: the freeze record has the SHA-256 of the component model
// of the run, of the saved surface inventory and of the interface model.
function savedFiles(run: StageOneRun): Record<string, string> {
  const review = interfaceReview(runs.packet());
  const model = expectedModel(run);
  const freeze = FrozenModel.text({ attemptId, snapshotRef: "snapshot-check" }, [
    { kind: "component-model", ref: `${componentAttempt}-file@component-model.json`,
      sha256: sha256(readFileSync(attemptFile(run, "component-model.json", componentAttempt))) },
    { kind: "surface-inventory", ref: `${attemptId}-file@surface.json`, sha256: sha256(readFileSync(attemptFile(run, "surface.json"))) },
    { kind: "interface-model", ref: modelRef, sha256: sha256(model) }]);
  return { "packet.yaml": review.packet, "llm-response.md": review.response, "llm-call.yaml": review.call,
    "interface-model.json": model, "freeze.json": freeze };
}

describe("interfaces finish", () => {
  test("publishes the reviewed packet: it prints one line and saves the review folder, the interface model and the freeze record", () => {
    const run = runs.copy();
    expect(outcome(runs.interfaces(run, "finish", runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    const files = savedFiles(run);
    expect(Object.fromEntries(savedNames.map((name) => [name, readFileSync(attemptFile(run, name), "utf8")]))).toEqual(files);
    const model = savedJson<InterfaceModel>(run, "interface-model.json");
    expect(schemas.compile({ $ref: "InterfaceModel.json" })(model)).toBe(true);
    expect(schemas.compile({ $ref: "ModelFreeze.json" })(savedJson(run, "freeze.json"))).toBe(true);
    const classes = model.members.reduce<Record<string, number>>((counts, { class: value }) =>
      ({ ...counts, [value]: (counts[value] ?? 0) + 1 }), {});
    expect({ classes, interfaces: model.interfaces.map(({ id, name, publicAccess }) => [id, name, publicAccess.length]) }).toEqual({
      classes: { public: 19, internal: 5 }, interfaces: [["billing-api", "Billing interface", 6], ["orders-api", "Orders interface", 4],
        ["reporting-api", "Reporting interface", 2], ["plugins-api", "Plugins interface", 2]] });
  }, commandTimeout);

  test("changes three fields of run.yaml, registers each file of the attempt and writes run.yaml through a new file", () => {
    const run = runs.copy();
    expect(runs.interfaces(run, "search", "formatLine").status).toBe(0);
    const before = manifest(run);
    const beforeFiles = folderState(run.work);
    expect(outcome(runs.interfaces(run, "finish", runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    const after = manifest(run);
    expect(schemas.compile({ $ref: "RunManifest.json" })(after)).toBe(true);
    const names = readdirSync(join(run.work, "evidence", attemptId)).sort();
    expect(names).toEqual(["freeze.json", "interface-model.json", "llm-call.yaml", "llm-response.md", "packet.yaml",
      ...Array.from({ length: 14 }, (_, index) => `read-${String(index + 1).padStart(3, "0")}.json`), "review-prompt.md",
      "search-001.json", "start.json", "surface.json"]);
    const { artifacts, progress, passes, ...rest } = after;
    const { artifacts: beforeArtifacts, progress: beforeProgress, passes: beforePasses, ...beforeRest } = before;
    expect(rest).toEqual(beforeRest);
    expect(progress).toEqual({ ...beforeProgress, interfaces: "complete" });
    expect(passes).toEqual({ ...beforePasses, interfaces: { attemptRef: attemptId, recordRef: modelRef } });
    expect(artifacts).toEqual({ ...beforeArtifacts, ...Object.fromEntries(names.map((name) => [`${attemptId}-file@${name}`,
      { path: `evidence/${attemptId}/${name}`, sha256: sha256(readFileSync(attemptFile(run, name))) }])) });
    // The keys of run.yaml keep their order. Only run.yaml and the five saved files changed, and no lock or temporary file stays.
    expect(Object.keys(after)).toEqual(Object.keys(before));
    const changed = folderState(run.work).filter((entry) => !beforeFiles.some((old) => old[0] === entry[0] && old[1] === entry[1]))
      .map(([path]) => path);
    expect(changed).toEqual([...[...savedNames].sort().map((name) => `evidence/${attemptId}/${name}`), "run.yaml"]);
  }, commandTimeout);

  test("gives the component pass that it froze a passing components verify", () => {
    const run = runs.copy();
    expect(runs.interfaces(run, "finish", runs.reviewFolder()).status).toBe(0);
    expect(outcome(passCommand(run, componentAttempt, ["components", "verify"]))).toMatchObject({ status: 0, stderr: "" });
  }, commandTimeout);
});

describe("a second interfaces finish after a stop", () => {
  test.each([["one saved file", ["packet.yaml"]], ["the interface model and the freeze record", ["interface-model.json", "freeze.json"]],
    ["the five saved files", savedNames]])("keeps %s with the same bytes and completes the publication", (_name, names) => {
    const run = runs.copy();
    const files = savedFiles(run);
    for (const name of names) writeFileSync(attemptFile(run, name), files[name] as string);
    expect(outcome(runs.interfaces(run, "finish", runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    expect(Object.fromEntries(savedNames.map((name) => [name, readFileSync(attemptFile(run, name), "utf8")]))).toEqual(files);
    expect(manifest(run).passes?.interfaces).toEqual({ attemptRef: attemptId, recordRef: modelRef });
  }, commandTimeout);

  test.each(savedNames)("refuses a saved %s with other bytes, and changes nothing", (name) => {
    const run = runs.copy();
    const files = savedFiles(run);
    writeFileSync(attemptFile(run, "packet.yaml"), files["packet.yaml"] as string);
    writeFileSync(attemptFile(run, name), (files[name] as string) + "\n");
    expectRefusal(run, () => runs.interfaces(run, "finish", runs.reviewFolder()),
      `The attempt ${attemptId} already has ${name} with other bytes.`);
  }, commandTimeout);
});
