import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { ts } from "ts-morph";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentPrompt } from "../../../src/components-prompt.ts";
import type { ComponentScope, Outline } from "../../../src/generated/contracts.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch, toolsRoot } from "../../support/commands.ts";
import { commandOutcome, completeStageOne, copyPassRun, editManifest, newPassRun, passCommand, seededPassRun }
  from "../../support/pass-run.ts";
import { changedCodeMessage } from "../../support/producer-record.ts";
import { type StageOneRun, stageOneRun } from "../../support/stage-1-run.ts";
import { copyToolCheckout } from "../../support/tool-checkout.ts";
import { pathWithDoubles } from "../../support/tool-doubles.ts";

// components collect (CR-006, tickets C1, C2 and C3) on copies of one pass run of the
// seeded repository after components start: the saved outline.json, scope.json and
// review-prompt.md, the refusals, and the files that the outline skips.
type Json = Record<string, unknown>;

const attemptId = "components-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const outlineContract = schemas.compile({ $ref: "Outline.json" });
const scopeContract = schemas.compile({ $ref: "ComponentScope.json" });
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const installed = (path: string): Buffer => readFileSync(join(toolsRoot, "node_modules", path));
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const collect = (run: StageOneRun, id = attemptId): CommandResult => passCommand(run, id, ["components", "collect"]);
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const savedOutline = (run: StageOneRun): Outline => JSON.parse(readFileSync(attemptFile(run, "outline.json"), "utf8")) as Outline;
const savedScope = (run: StageOneRun): ComponentScope =>
  JSON.parse(readFileSync(attemptFile(run, "scope.json"), "utf8")) as ComponentScope;
// The prompt of the module for the IDs of a test run, the numbers of files that its outline read and skipped, and the
// numbers of files of its scope list and of the files that need a note. The attempt hides no file.
const promptText = (files: number, skipped: number, scopeFiles: number, noteFiles: number): string =>
  new ComponentPrompt({ runRef: "run-check", snapshotRef: "snapshot-check", attemptId, files, skipped, scopeFiles, noteFiles,
    hiddenFiles: 0 }).text();
// The three lines that collect prints: the counts of the outline and of the scope list, and the number of bytes of the
// saved prompt.
const collectOutput = (run: StageOneRun, outlineCounts: string, scopeCounts: string): string =>
  `Saved evidence/${attemptId}/outline.json with ${outlineCounts}.\n` +
  `Saved evidence/${attemptId}/scope.json with ${scopeCounts}.\n` +
  `Saved evidence/${attemptId}/review-prompt.md with ${readFileSync(attemptFile(run, "review-prompt.md")).length} bytes.\n`;

let scratch: string;
let base: StageOneRun;
let copies = 0;

beforeAll(() => {
  scratch = makeScratch();
  base = seededPassRun(scratch);
  expect(outcome(passCommand(base, attemptId, ["components", "start"])).status).toBe(0);
}, 120_000);

afterAll(() => removeScratch(scratch));

// A new copy of the pass run, after components start.
const passRun = (): StageOneRun => copyPassRun(base, join(scratch, `run-${++copies}`));

function editJson(path: string, change: (record: Json) => Json): void {
  writeFileSync(path, JSON.stringify(change(JSON.parse(readFileSync(path, "utf8")) as Json), null, 2) + "\n");
}

// The command refuses with exit code 1 and one sentence, and the run does not change.
const expectRefusal = (run: StageOneRun, command: () => CommandResult, message: string): void =>
  expect(commandOutcome(run, command)).toEqual({ status: 1, stdout: "", stderr: message + "\n", changedRun: false });

describe("components collect", () => {
  test("saves outline.json, which the contract accepts, with each source file of the inventory in path order", () => {
    const run = passRun();
    expect(outcome(collect(run))).toEqual({ status: 0, stderr: "",
      stdout: collectOutput(run, "9 files, 16 declarations and 0 skipped files", "9 files, 9 of them with a note required") });
    const text = readFileSync(attemptFile(run, "outline.json"), "utf8");
    const outline = JSON.parse(text) as Outline;
    expect(text).toBe(JSON.stringify(outline, null, 2) + "\n");
    expect(outlineContract(outline)).toBe(true);
    expect({ formatVersion: outline.formatVersion, attemptId: outline.attemptId, snapshotRef: outline.snapshotRef,
      skipped: outline.skipped }).toEqual({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check", skipped: [] });
    const sources = Object.keys(seededRepository).filter((path) => path.endsWith(".ts")).sort()
      .map((path) => ({ path, sha256: sha256(seededRepository[path] as string) }));
    expect(outline.files.map(({ path, sha256: digest }) => ({ path, sha256: digest }))).toEqual(sources);
    expect(outline.limits.length).toBeGreaterThan(0);
    // No module name of an import or a re-export of the seeded files, such as ../billing/index.js or node:test.
    expect(JSON.stringify(outline.files)).not.toMatch(/\.\/|\.js|node:/);
  }, commandTimeout);

  test("names the parser, its versions and the SHA-256 of each tool file that it loaded", () => {
    const run = passRun();
    expect(collect(run).status).toBe(0);
    const { modules, ...versions } = savedOutline(run).tool;
    expect(versions).toEqual({ name: "ts-morph snapshot project (TypeScript parser, Latest)",
      node: execFileSync("node", ["--version"], { encoding: "utf8" }).trim(),
      tsMorph: (JSON.parse(installed("ts-morph/package.json").toString()) as { version: string }).version, typescript: ts.version });
    expect(Object.keys(modules)).toEqual(expect.arrayContaining(["@ts-morph/common/dist/typescript.js", "ts-morph/dist/ts-morph.js",
      "ts-morph/package.json"]));
    for (const [path, digest] of Object.entries(modules)) expect({ path, digest }).toEqual({ path, digest: sha256(installed(path)) });
  }, commandTimeout);

  test("saves scope.json, which the contract accepts, with each source file in path order and the roles of the Stage 1 review",
    () => {
      const run = passRun();
      expect(collect(run).status).toBe(0);
      const text = readFileSync(attemptFile(run, "scope.json"), "utf8");
      const { files, limits, ...scope } = JSON.parse(text) as ComponentScope;
      expect(text).toBe(JSON.stringify({ ...scope, files, limits }, null, 2) + "\n");
      expect(scopeContract({ ...scope, files, limits })).toBe(true);
      expect(scope).toEqual({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check", reviewRef: "review-001" });
      // The one role record of the Stage 1 review of the test support selects package.json, which is not in the scope list.
      expect(files).toEqual(Object.keys(seededRepository).filter((path) => path.endsWith(".ts")).sort()
        .map((path) => ({ path, roles: [], roleRefs: [], noteRequired: true })));
      expect(limits.length).toBeGreaterThan(0);
    }, commandTimeout);

  test("saves review-prompt.md with the prompt text for the IDs of start.json and the numbers of the outline and the scope list",
    () => {
      const run = passRun();
      expect(collect(run).status).toBe(0);
      const prompt = readFileSync(attemptFile(run, "review-prompt.md"), "utf8");
      expect(prompt).toBe(promptText(9, 0, 9, 9));
      // No path of the computer that made the run.
      for (const path of [scratch, run.work, run.tools]) expect(prompt).not.toContain(path);
    }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string | ((run: StageOneRun) => string)]>([
    ["the producer code changed", (run) => editJson(join(run.work, "evidence/producer.json"),
      (record) => ({ ...record, codeDigest: "0".repeat(64) })), (run) => changedCodeMessage(run.work).trimEnd()],
    ["the run uses the six stages", (run) => editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest),
      "This run uses the six-stage workflow. components is a command of the pass workflow."],
    ["the attempt has no start.json", (run) => rmSync(attemptFile(run, "start.json")), `The attempt ${attemptId} has no start.json.`],
    ["the attempt has no folder", (run) => rmSync(join(run.work, "evidence", attemptId), { recursive: true }),
      `The attempt ${attemptId} has no start.json.`],
    ["start.json names another attempt", (run) => editJson(attemptFile(run, "start.json"),
      (record) => ({ ...record, attemptId: "components-002" })),
    `evidence/${attemptId}/start.json is not a start record of the attempt ${attemptId}.`],
    ["start.json has another field", (run) => editJson(attemptFile(run, "start.json"), (record) => ({ ...record, extra: true })),
      `evidence/${attemptId}/start.json is not a start record of the attempt ${attemptId}.`],
    ["start.json names another command", (run) => editJson(attemptFile(run, "start.json"),
      (record) => ({ ...record, command: "interfaces" })), `The attempt ${attemptId} is an attempt of interfaces, not of components.`],
    ["run.yaml does not record a complete Stage 1", (run) => editManifest(run, (manifest) => ({ ...manifest, progress: {} })),
      "run.yaml does not record a complete Stage 1."],
    ["the inventory file changed", (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
      "The inventory evidence/inventory.json changed after components start."],
    ["run.yaml registers another SHA-256 for the inventory", (run) => editManifest(run, (manifest) => ({ ...manifest,
      artifacts: { ...manifest.artifacts as Json, "inventory-001": { path: "evidence/inventory.json", sha256: "0".repeat(64) } } })),
    "The inventory evidence/inventory.json changed after components start."],
    ["the attempt already has outline.json", (run) => expect(collect(run).status).toBe(0),
      `The attempt ${attemptId} already has outline.json.`],
    ["the attempt already has scope.json", (run) => writeFileSync(attemptFile(run, "scope.json"), "{}\n"),
      `The attempt ${attemptId} already has scope.json.`],
    ["the attempt already has review-prompt.md", (run) => writeFileSync(attemptFile(run, "review-prompt.md"), "# Prompt\n"),
      `The attempt ${attemptId} already has review-prompt.md.`],
    ["run.yaml does not register the Stage 1 review", (run) => editManifest(run, (manifest) => {
      const { "review-001": _review, ...artifacts } = manifest.artifacts as Json;
      return { ...manifest, artifacts };
    }), "run.yaml does not register review-001."],
    ["the Stage 1 review changed", (run) => appendFileSync(join(run.work, "evidence/review.yaml"), "# A later change.\n"),
      "The artifact review-001 (evidence/review.yaml) does not have the SHA-256 that run.yaml registers."],
    ["the registered Stage 1 review is not a YAML mapping", (run) => {
      writeFileSync(join(run.work, "evidence/review.yaml"), "- roles\n");
      editManifest(run, (manifest) => ({ ...manifest, artifacts: { ...manifest.artifacts as Json,
        "review-001": { path: "evidence/review.yaml", sha256: sha256("- roles\n") } } }));
    }, "The Stage 1 review review-001 is not a YAML mapping."],
    // Stage 1 start accepts a run ID of any length.
    ["the prompt is larger than 8 KiB", (run) => {
      const runRef = "run-" + "a".repeat(8 * 1024);
      editManifest(run, (manifest) => ({ ...manifest, id: runRef }));
      editJson(attemptFile(run, "start.json"), (record) => ({ ...record, runRef }));
    }, "The component prompt is larger than 8 KiB."],
    ["a snapshot file changed", (run) => appendFileSync(join(run.work, "snapshot/src/orders/orders.ts"), "\n"),
      "The snapshot file src/orders/orders.ts changed after Stage 1."],
  ])("refuses the attempt when %s, and saves no file", (_name, change, message) => {
    const run = passRun();
    change(run);
    expectRefusal(run, () => collect(run), typeof message === "string" ? message : message(run));
  }, commandTimeout);

  test("refuses an inventory that does not list the files of the snapshot of the run", () => {
    const run = passRun();
    const inventory = JSON.stringify({ formatVersion: 1, snapshotId: "snapshot-other", files: [] }) + "\n";
    writeFileSync(join(run.work, "evidence/inventory.json"), inventory);
    editManifest(run, (manifest) => ({ ...manifest,
      artifacts: { ...manifest.artifacts as Json, "inventory-001": { path: "evidence/inventory.json", sha256: sha256(inventory) } } }));
    expect(outcome(passCommand(run, "components-002", ["components", "start"])).status).toBe(0);
    expectRefusal(run, () => collect(run, "components-002"),
      "The inventory evidence/inventory.json does not list the files of the snapshot snapshot-check.");
  }, commandTimeout);

  // The producer code record covers packages/*/src, so a changed package passes the code check.
  test("refuses a ts-morph that resolves outside the tool checkout, and saves no file", () => {
    const folder = join(scratch, "linked");
    mkdirSync(folder);
    const tools = copyToolCheckout(folder);
    const run = completeStageOne(stageOneRun(folder, { PATH: pathWithDoubles(folder), CHOOM_WORKFLOW: "passes" }, tools,
      seededRepository));
    expect(outcome(passCommand(run, attemptId, ["components", "start"])).status).toBe(0);
    rmSync(join(tools, "node_modules/ts-morph"), { recursive: true, force: true });
    symlinkSync(join(toolsRoot, "node_modules/ts-morph"), join(tools, "node_modules/ts-morph"));
    expectRefusal(run, () => collect(run), "Use ts-morph from the trusted checkout.");
  }, 180_000);
});

describe("the files that components collect skips", () => {
  // The seeded repository with a file over 2 MiB and a file that is not UTF-8 text
  // before the seeded files, and 50,000 declarations in a file after them.
  test("skips a file that is not UTF-8 text, a file over 2 MiB and each file after 50,000 declarations, in path order", () => {
    const folder = join(scratch, "skipped");
    mkdirSync(folder);
    const many = Array.from({ length: 50_000 }, (_, index) => `let value${index} = ${index};`).join("\n") + "\n";
    const run = newPassRun(folder, { ...seededRepository, "lib/large.ts": "// " + "x".repeat(2 * 1024 * 1024) + "\n",
      "zz/many.ts": many, "zz/next.ts": "export const next = 1;\n" });
    writeFileSync(join(run.target, "lib/latin1.ts"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    completeStageOne(run);
    expect(outcome(passCommand(run, attemptId, ["components", "start"])).status).toBe(0);
    expect(outcome(collect(run))).toEqual({ status: 0, stderr: "",
      stdout: collectOutput(run, "10 files, 50016 declarations and 3 skipped files", "13 files, 13 of them with a note required") });
    expect(readFileSync(attemptFile(run, "review-prompt.md"), "utf8")).toBe(promptText(10, 3, 13, 13));
    const outline = savedOutline(run);
    expect(outlineContract(outline)).toBe(true);
    expect(outline.skipped).toEqual([{ path: "lib/large.ts", reason: "The file is larger than 2 MiB." },
      { path: "lib/latin1.ts", reason: "The file is not UTF-8 text." },
      { path: "zz/next.ts", reason: "The outline already has 50,000 declarations." }]);
    expect(outline.files.map(({ path }) => path).filter((path) => !Object.hasOwn(seededRepository, path))).toEqual(["zz/many.ts"]);
    expect(outline.files.at(-1)?.declarations.length).toBe(50_000);
    // The scope list also has each file that the outline skipped: the packet needs a note for it too.
    expect(savedScope(run).files.map(({ path }) => path).filter((path) => path.startsWith("lib/") || path.startsWith("zz/")))
      .toEqual(["lib/large.ts", "lib/latin1.ts", "zz/many.ts", "zz/next.ts"]);
  }, 180_000);
});

describe("the roles of the scope list", () => {
  // Role records after the role record of package.json: the folder test is tests, the folder src is source, the file
  // src/plugins/plugins.ts is generated, and the folder src/legacy/ is configuration. Stage 1 finish refuses a pattern
  // selector, which selects no file (ticket D2).
  test("gives each file the roles of the role records that select it, and needs no note for a test or a generated file", () => {
    const folder = join(scratch, "roles");
    mkdirSync(folder);
    const run = completeStageOne(newPassRun(folder), [["test", ["tests"]], ["src", ["source"]], ["src/plugins/plugins.ts",
      ["generated"]], ["src/legacy/", ["configuration"]]]);
    expect(outcome(passCommand(run, attemptId, ["components", "start"])).status).toBe(0);
    expect(outcome(collect(run))).toEqual({ status: 0, stderr: "",
      stdout: collectOutput(run, "9 files, 16 declarations and 0 skipped files", "9 files, 7 of them with a note required") });
    const entries = Object.fromEntries(savedScope(run).files.map(({ path, ...entry }) => [path, entry]));
    expect(entries["test/orders.test.ts"]).toEqual({ roles: ["tests"], roleRefs: ["review-001#/roles/1"], noteRequired: false });
    expect(entries["src/orders/orders.ts"]).toEqual({ roles: ["source"], roleRefs: ["review-001#/roles/2"], noteRequired: true });
    expect(entries["src/plugins/plugins.ts"]).toEqual({ roles: ["source", "generated"],
      roleRefs: ["review-001#/roles/2", "review-001#/roles/3"], noteRequired: false });
    expect(entries["src/legacy/exporter.ts"]).toEqual({ roles: ["source", "configuration"],
      roleRefs: ["review-001#/roles/2", "review-001#/roles/4"], noteRequired: true });
    expect(readFileSync(attemptFile(run, "review-prompt.md"), "utf8")).toBe(promptText(9, 0, 9, 7));
  }, 180_000);
});
