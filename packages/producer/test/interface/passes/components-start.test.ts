import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { type CommandResult, makeScratch, removeScratch, runCli, toolsRoot } from "../../support/commands.ts";
import { commandOutcome, componentsUsage as usage, copyPassRun, editManifest, passCommand, seededPassRun }
  from "../../support/pass-run.ts";
import { changedCodeMessage, folderState } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";

// components start (CR-006, ticket C1) on copies of one pass run of the seeded
// repository. Start makes the checks of pass-records.md in order: the producer
// code, the workflow of the run, a complete Stage 1, the SHA-256 of the inventory,
// and a new attempt folder. A refused start writes no file.
type Json = Record<string, unknown>;

const attemptId = "components-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const startContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassAttemptStart.json" });
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const start = (run: StageOneRun): CommandResult => passCommand(run, attemptId, ["components", "start"]);

let scratch: string;
let base: StageOneRun;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  base = seededPassRun(scratch);
}, 120_000);

afterAll(() => removeScratch(scratch));

// A new copy of the pass run, after Stage 1.
const passRun = (): StageOneRun => copyPassRun(base, join(scratch, `run-${++copies}`));

// The command refuses with exit code 1 and one sentence, and the run does not change.
const expectRefusal = (run: StageOneRun, command: () => CommandResult, message: string): void =>
  expect(commandOutcome(run, command)).toEqual({ status: 1, stdout: "", stderr: message + "\n", changedRun: false });

describe("components start", () => {
  test("makes the attempt folder with start.json, which the contract accepts, and changes no other file", () => {
    const run = passRun();
    const before = folderState(run.work);
    expect(outcome(start(run))).toEqual({ status: 0, stdout: `Saved evidence/${attemptId}/start.json.\n`, stderr: "" });
    const text = readFileSync(join(run.work, "evidence", attemptId, "start.json"), "utf8");
    const record = JSON.parse(text) as Json;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(startContract(record)).toBe(true);
    const { startedAt, ...fields } = record;
    expect(fields).toEqual({ formatVersion: 1, command: "components", attemptId, runRef: "run-check", snapshotRef: "snapshot-check",
      inventoryRef: "inventory-001", inventorySha256: sha256(readFileSync(join(run.work, "evidence/inventory.json"))) });
    expect(new Date(startedAt as string).toISOString()).toBe(startedAt as string);
    expect(readdirSync(join(run.work, "evidence", attemptId))).toEqual(["start.json"]);
    expect(folderState(run.work).filter(([path]) => !path.startsWith(`evidence/${attemptId}`))).toEqual(before);
  }, commandTimeout);

  test.each<[string, string[], Record<string, string>, string]>([
    ["no action", ["components"], {}, usage],
    ["an unknown action", ["components", "outline"], {}, usage],
    ["an extra argument", ["components", "start", "now"], {}, usage],
    ["no attempt ID", ["components", "start"], { CHOOM_ATTEMPT_ID: "" },
      "Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as components-001."],
    ["an attempt ID with a capital letter", ["components", "start"], { CHOOM_ATTEMPT_ID: "Components-001" },
      "Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as components-001."],
    ["an attempt ID that is a path", ["components", "start"], { CHOOM_ATTEMPT_ID: "../components-001" },
      "Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as components-001."],
    ["a relative run folder", ["components", "start"], { CHOOM_WORK: "run" },
      "Set CHOOM_WORK to the canonical path of the run folder."],
    ["a missing tool checkout", ["components", "start"], { CHOOM_TOOLS: "/missing-tool-checkout" },
      "Set CHOOM_TOOLS to the canonical path of the tool checkout."],
    ["the tool checkout as the run folder", ["components", "start"], { CHOOM_WORK: toolsRoot },
      "Keep the tool checkout out of the run folder."],
  ])("refuses %s before it reads the run", (_name, args, settings, message) => {
    const run = passRun();
    expectRefusal(run, () => runCli(args, { CHOOM_TOOLS: toolsRoot, CHOOM_WORK: run.work, CHOOM_ATTEMPT_ID: attemptId,
      ...settings }), message);
  }, commandTimeout);
});

describe("the checks of components start, in their order", () => {
  // The change that breaks each check, in the order of the checks.
  const breaks: ((run: StageOneRun) => void)[] = [
    (run) => {
      const path = join(run.work, "evidence/producer.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as Json, codeDigest: "0".repeat(64) }));
    },
    (run) => editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest),
    (run) => editManifest(run, (manifest) => ({ ...manifest, progress: { baselineRecovery: "pending" } })),
    (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
    (run) => mkdirSync(join(run.work, "evidence", attemptId)),
  ];
  const refusals = (run: StageOneRun): string[] => [
    changedCodeMessage(run.work).trimEnd(),
    "This run uses the six-stage workflow. components is a command of the pass workflow.",
    "run.yaml does not record a complete Stage 1.",
    "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers.",
    `The attempt folder evidence/${attemptId} already exists.`,
  ];

  // A run that fails check n also fails each later check, so the refusal shows that start makes check n first.
  test.each([[1], [2], [3], [4], [5]])("check %p refuses before the later checks and writes no file", (check) => {
    const run = passRun();
    for (const change of breaks.slice(check - 1)) change(run);
    expectRefusal(run, () => start(run), refusals(run)[check - 1] as string);
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["has no run.yaml", (run) => rmSync(join(run.work, "run.yaml")), "This run has no run.yaml. components is a command of the " +
      "pass workflow. Complete Stage 1 first."],
    ["registers no inventory", (run) => editManifest(run, (manifest) => ({ ...manifest, artifacts: {} })),
      "run.yaml does not record a complete Stage 1."],
    ["has no inventory file", (run) => rmSync(join(run.work, "evidence/inventory.json")),
      "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers."],
    ["registers another SHA-256 for the inventory", (run) => editManifest(run, (manifest) => ({ ...manifest,
      artifacts: { ...manifest.artifacts as Json, "inventory-001": { path: "evidence/inventory.json", sha256: "0".repeat(64) } } })),
    "The inventory evidence/inventory.json does not have the SHA-256 that run.yaml registers."],
  ])("start refuses a run that %s", (_name, change, message) => {
    const run = passRun();
    change(run);
    expectRefusal(run, () => start(run), message);
  }, commandTimeout);
});
