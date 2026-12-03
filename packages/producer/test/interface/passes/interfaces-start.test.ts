import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { ComponentModel, PassAttemptStart } from "../../../src/generated/contracts.ts";
import { seededSources } from "../../fixtures/passes/component-packet.ts";
import { componentDeclarations, seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { collectedComponentPass, publishSeededComponentPass } from "../../support/component-pass-run.ts";
import { completeStageOne, copyPassRun, editManifest, interfacesUsage as usage, newPassRun, passCommand, seededPassRun }
  from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// interfaces start (CR-006, ticket I1) on copies of pass runs of the seeded repository:
// after Stage 1, with a collected component pass attempt, with a published component
// pass, and with a published component pass whose attempt hid the component.yaml files.
// start makes the checks of each pass command, and after check 4 it needs the published
// component pass. It refuses CHOOM_HIDE_PATHS, and it copies the hidden field of the
// component model. A refused start writes no file.
type Json = Record<string, unknown>;

const attemptId = "interfaces-001";
const componentAttempt = "components-001";
const modelRef = `${componentAttempt}-file@component-model.json`;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const noPublishedPass = "Run components finish before interfaces start: run.yaml names no published component pass.";
const hideRefusal = "The interface pass hides the files that the component pass hid, so interfaces start refuses CHOOM_HIDE_PATHS.";
const startContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassAttemptStart.json" });
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const interfaces = (run: StageOneRun, args: string[], settings: Record<string, string> = {}): CommandResult =>
  passCommand(run, attemptId, ["interfaces", ...args], settings);
const start = (run: StageOneRun): CommandResult => interfaces(run, ["start"]);
const savedStart = (run: StageOneRun): PassAttemptStart =>
  JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8")) as PassAttemptStart;
const modelPath = (run: StageOneRun): string => join(run.work, "evidence", componentAttempt, "component-model.json");

let scratch: string;
// The seeded run after Stage 1, with a collected component pass attempt, with a published component pass, and with a
// published component pass whose attempt hid the three component.yaml files of the target.
let completed: StageOneRun;
let collected: StageOneRun;
let published: StageOneRun;
let hidden: StageOneRun;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  completed = seededPassRun(scratch);
  collected = copyPassRun(completed, join(scratch, "collected"));
  collectedComponentPass(collected, componentAttempt, seededSources);
  published = copyPassRun(completed, join(scratch, "published"));
  publishSeededComponentPass(published, componentAttempt, join(scratch, "reviews", "published"));
  mkdirSync(join(scratch, "hidden"));
  hidden = completeStageOne(newPassRun(join(scratch, "hidden"), { ...seededRepository, ...componentDeclarations }));
  publishSeededComponentPass(hidden, componentAttempt, join(scratch, "reviews", "hidden"),
    { CHOOM_HIDE_PATHS: JSON.stringify(["**/component.yaml"]) });
}, 240_000);

afterAll(() => removeScratch(scratch));

// A new copy of one of the pass runs.
const passRun = (from: StageOneRun): StageOneRun => copyPassRun(from, join(scratch, `run-${++copies}`));

describe("interfaces start", () => {
  test("makes the attempt folder with start.json of the interfaces command, which the contract accepts", () => {
    const run = passRun(published);
    expect(outcome(start(run))).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    const text = readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8");
    const record = JSON.parse(text) as PassAttemptStart;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(startContract(record)).toBe(true);
    expect(Object.keys(record)).toEqual(["formatVersion", "command", "attemptId", "runRef", "snapshotRef", "inventoryRef",
      "inventorySha256", "startedAt"]);
    expect({ command: record.command, attemptId: record.attemptId, snapshotRef: record.snapshotRef })
      .toEqual({ command: "interfaces", attemptId, snapshotRef: "snapshot-check" });
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
  }, commandTimeout);

  test("copies the field hidden of the component model, and prints the number of hidden files", () => {
    const run = passRun(hidden);
    expect(outcome(start(run))).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/start.json. The attempt hides 3 files.\n` });
    const model = JSON.parse(readFileSync(modelPath(run), "utf8")) as ComponentModel;
    expect(model.hidden).toEqual({ patterns: ["**/component.yaml"], paths: Object.keys(componentDeclarations).sort() });
    const record = savedStart(run);
    expect(startContract(record)).toBe(true);
    expect(record.hidden).toEqual(model.hidden);
    expect(Object.keys(record).slice(-2)).toEqual(["startedAt", "hidden"]);
  }, commandTimeout);

  test.each<[string, string[]]>([
    ["no action", ["interfaces"]],
    // Ticket I2 adds the read actions and check, so the unknown action of this case is publish.
    ["an unknown action", ["interfaces", "publish"]],
    ["read without a path", ["interfaces", "read"]],
    ["an extra argument", ["interfaces", "start", "now"]],
    ["an extra argument of collect", ["interfaces", "collect", "now"]],
  ])("refuses %s before it reads the run", (_name, args) => {
    const run = passRun(published);
    expectRefusal(run, () => passCommand(run, attemptId, args), usage);
  }, commandTimeout);

  test.each([["a pattern list", JSON.stringify(["**/component.yaml"])], ["an empty value", ""]])(
    "refuses CHOOM_HIDE_PATHS with %s", (_name, value) => {
      const run = passRun(hidden);
      expectRefusal(run, () => interfaces(run, ["start"], { CHOOM_HIDE_PATHS: value }), hideRefusal);
    }, commandTimeout);
});

describe("the published component pass of interfaces start", () => {
  test.each<[string, () => StageOneRun, (run: StageOneRun) => void]>([
    ["only completed Stage 1", () => passRun(completed), () => undefined],
    ["has a collected component pass attempt", () => passRun(collected), () => undefined],
    ["has no entry components in passes", () => passRun(published),
      (run) => editManifest(run, ({ passes: _passes, ...manifest }) => manifest)],
    ["has no key components in progress", () => passRun(published), (run) => editManifest(run, (manifest) =>
      ({ ...manifest, progress: { inventory: "complete", baselineRecovery: "pending" } }))],
    ["names no record of the component pass", () => passRun(published), (run) => editManifest(run, (manifest) =>
      ({ ...manifest, passes: { components: { attemptRef: componentAttempt } } }))],
  ])("refuses a run that %s, and writes no file", (_name, made, change) => {
    const run = made();
    change(run);
    expectRefusal(run, () => start(run), noPublishedPass);
  }, commandTimeout);

  test("checks the inventory first, and the published component pass before the attempt folder", () => {
    const first = passRun(completed);
    appendFileSync(join(first.work, "evidence/inventory.json"), " ");
    expectRefusal(first, () => start(first), "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers.");
    const second = passRun(collected);
    mkdirSync(join(second.work, "evidence", attemptId));
    expectRefusal(second, () => start(second), noPublishedPass);
    const third = passRun(published);
    mkdirSync(join(third.work, "evidence", attemptId));
    expectRefusal(third, () => start(third), `The attempt folder evidence/${attemptId} already exists.`);
  }, commandTimeout);

  // A component model with other fields, with the SHA-256 that run.yaml registers for its new bytes.
  const changedModel = (run: StageOneRun, change: (model: Json) => Json): void => {
    writeFileSync(modelPath(run), JSON.stringify(change(JSON.parse(readFileSync(modelPath(run), "utf8")) as Json), null, 2) + "\n");
    editManifest(run, (manifest) => ({ ...manifest, artifacts: { ...manifest.artifacts as Json,
      [modelRef]: { path: `evidence/${componentAttempt}/component-model.json`, sha256: sha256(readFileSync(modelPath(run))) } } }));
  };
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a component model whose bytes changed", (run) => appendFileSync(modelPath(run), " "),
      `The artifact ${modelRef} (evidence/${componentAttempt}/component-model.json) does not have the SHA-256 that run.yaml registers.`],
    ["a component model of another snapshot", (run) => changedModel(run, (model) => ({ ...model, snapshotRef: "snapshot-other" })),
      `The record ${modelRef} is not a component model of the snapshot snapshot-check.`],
    ["a record that is not a component model", (run) => changedModel(run, ({ files: _files, ...model }) => model),
      `The record ${modelRef} is not a component model of the snapshot snapshot-check.`],
    ["a component model whose file has no component", (run) => changedModel(run, (model) => ({ ...model,
      files: (model.files as Json[]).map((file) => ({ ...file, owner: file.owner === null ? null : "shipping" })) })),
    `The record ${modelRef} is not a component model of the snapshot snapshot-check.`],
  ])("refuses %s with one sentence, and writes no file", (_name, change, message) => {
    const run = passRun(published);
    change(run);
    expectRefusal(run, () => start(run), message);
  }, commandTimeout);
});
