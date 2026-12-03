import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { PassAttemptStart, SurfaceInventory } from "../../../src/generated/contracts.ts";
import { InterfacePrompt } from "../../../src/interfaces-prompt.ts";
import { reviewedPacket, seededSources } from "../../fixtures/passes/component-packet.ts";
import { seededSurfaceMembers as seededMembers } from "../../fixtures/passes/interface-packet.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch, toolsRoot } from "../../support/commands.ts";
import { collectedComponentPass, finishComponentPass, publishSeededComponentPass } from "../../support/component-pass-run.ts";
import { completeStageOne, copyPassRun, editManifest, newPassRun, passCommand, seededPassRun } from "../../support/pass-run.ts";
import { changedCodeMessage } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// interfaces collect (CR-006, ticket I1) on copies of pass runs after interfaces start: the
// seeded repository, whose Stage 1 review gives the folder test the role tests, and the seeded
// repository with a component that has files in two folders. The saved surface.json, its
// members and routes, and the refusals of collect. Ticket I2 adds the saved review-prompt.md and
// its refusals. Ticket C4 moved the test of one identity of a member in the surface inventory
// and in the call graph to call-graph.test.ts, because the call graph needs a frozen model.
type Json = Record<string, unknown>;

const attemptId = "interfaces-001";
const componentAttempt = "components-001";
const modelRef = `${componentAttempt}-file@component-model.json`;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const surfaceContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "SurfaceInventory.json" });
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const collect = (run: StageOneRun): CommandResult => passCommand(run, attemptId, ["interfaces", "collect"]);
const attemptFile = (run: StageOneRun, name: string, id = attemptId): string => join(run.work, "evidence", id, name);
const savedJson = <Saved>(path: string): Saved => JSON.parse(readFileSync(path, "utf8")) as Saved;
const invoice = "src/billing/invoice.ts";
const index = "src/billing/index.ts";
// A component of the seeded repository in two folders: billing also owns lib/money, and its file money.ts exports formatMoney again.
const money = "lib/money/money.ts";
const twoFolders: Record<string, string> = { ...seededRepository,
  [money]: "/** Formats an amount of cents as text. */\nexport function formatMoney(cents: number): string {\n  return (cents / 100).toFixed(2);\n}\n",
  "src/billing/money.ts": "export { formatMoney as money } from '../../lib/money/money.js';\n" };

let scratch: string;
// The seeded run after interfaces start, and the run of the component in two folders after interfaces start.
let seeded: StageOneRun;
let folders: StageOneRun;
let copies = 0;

// Publishes the reviewed packet of the seeded repository in which billing also owns lib/money/**, with a note of each new file.
function publishTwoFolders(run: StageOneRun): void {
  const sources = Object.keys(twoFolders).filter((path) => path.endsWith(".ts")).sort();
  const reads = collectedComponentPass(run, componentAttempt, sources);
  const packet = reviewedPacket({ attemptId: componentAttempt, snapshotRef: "snapshot-check" }, reads);
  for (const path of sources.filter((item) => !seededSources.includes(item)))
    packet.fileNotes.push({ path, does: "Formats an amount of money.", hides: [], state: null, words: ["money"], readRefs: [reads[path] ?? ""] });
  packet.components = packet.components.map((component) => component.id === "billing"
    ? { ...component, paths: [...component.paths, "lib/money/**"] } : component);
  finishComponentPass(run, componentAttempt, join(scratch, "reviews", "folders"), packet);
}

beforeAll(() => {
  scratch = makeScratch();
  seeded = seededPassRun(scratch, [["test", ["tests"]]]);
  publishSeededComponentPass(seeded, componentAttempt, join(scratch, "reviews", "seeded"));
  expect(passCommand(seeded, attemptId, ["interfaces", "start"]).status).toBe(0);
  mkdirSync(join(scratch, "folders"));
  folders = completeStageOne(newPassRun(join(scratch, "folders"), twoFolders));
  publishTwoFolders(folders);
  expect(passCommand(folders, attemptId, ["interfaces", "start"]).status).toBe(0);
}, 240_000);

afterAll(() => removeScratch(scratch));

// A new copy of one of the pass runs.
const passRun = (from: StageOneRun): StageOneRun => copyPassRun(from, join(scratch, `run-${++copies}`));

describe("interfaces collect on the seeded repository", () => {
  // Ticket I2: collect also saves review-prompt.md, and prints its line after the line of the inventory.
  test("saves surface.json, which the contract accepts, with 24 members of 4 components, and prints a line for each record", () => {
    const run = passRun(seeded);
    const result = outcome(collect(run));
    const promptBytes = readFileSync(attemptFile(run, "review-prompt.md")).length;
    expect(result).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/surface.json with 24 members of 4 ` +
      `components and 0 skipped files.\nSaved evidence/${attemptId}/review-prompt.md with ${promptBytes} bytes.\n` });
    const text = readFileSync(attemptFile(run, "surface.json"), "utf8");
    const surface = JSON.parse(text) as SurfaceInventory;
    expect(text).toBe(JSON.stringify(surface, null, 2) + "\n");
    expect(surfaceContract(surface)).toBe(true);
    const { components, tool, limits, ...fields } = surface;
    expect(fields).toEqual({ formatVersion: 1, attemptId, snapshotRef: "snapshot-check", componentModelRef: modelRef,
      componentModelSha256: sha256(readFileSync(attemptFile(run, "component-model.json", componentAttempt))), skipped: [] });
    expect(tool.name).toBe("ts-morph snapshot project (TypeScript type checker)");
    const library = "@ts-morph/common/dist/ts-morph-common.js";
    expect(tool.modules[library]).toBe(sha256(readFileSync(join(toolsRoot, "node_modules", library))));
    expect(limits.length).toBeGreaterThan(0);
    expect(Object.fromEntries(components.map(({ id, members }) => [id, members.map((member) => member.id)]))).toEqual(seededMembers);
  }, commandTimeout);

  test("gives each member of billing both export routes, and keeps out the private members and the test file", () => {
    const run = passRun(seeded);
    expect(collect(run).status).toBe(0);
    const { components } = savedJson<SurfaceInventory>(attemptFile(run, "surface.json"));
    const billing = components.find(({ id }) => id === "billing")?.members ?? [];
    expect(billing.filter(({ symbol, exportRoutes }) =>
      JSON.stringify(exportRoutes) !== JSON.stringify([{ path: index, name: symbol }, { path: invoice, name: symbol }]))).toEqual([]);
    // The example member of pass-records.md.
    expect(billing.find(({ id }) => id === `${invoice}#InvoiceStore.save`)).toEqual({ id: `${invoice}#InvoiceStore.save`, path: invoice,
      symbol: "InvoiceStore", member: "save", visibility: "public", static: false,
      declarations: [{ kind: "method", lines: [34, 37], signature: "save(invoice: Invoice): Promise<void>" }],
      exportRoutes: [{ path: index, name: "InvoiceStore" }, { path: invoice, name: "InvoiceStore" }] });
    for (const name of ["rows", "flush"]) expect(billing.map(({ id }) => id)).not.toContain(`${invoice}#InvoiceStore.${name}`);
    expect(components.map(({ id, files }) => [id, files])).toEqual([["billing", [index, invoice]],
      ["orders", ["src/orders/orders.ts", "src/orders/refunds.ts"]], ["reporting", ["src/reporting/email.ts", "src/reporting/pdf.ts"]],
      ["plugins", ["src/plugins/plugins.ts"]]]);
  }, commandTimeout);

  // Ticket I2: the prompt names the run, the numbers of the inventory and the path that run.yaml registers for the model.
  test("saves review-prompt.md, the prompt of the worker, with the facts of the run, of the inventory and of the model", () => {
    const run = passRun(seeded);
    expect(collect(run).status).toBe(0);
    const { runRef } = savedJson<PassAttemptStart>(attemptFile(run, "start.json"));
    const prompt = new InterfacePrompt({ runRef, snapshotRef: "snapshot-check", attemptId, components: 4, members: 24, topLevel: 13,
      modelPath: `evidence/${componentAttempt}/component-model.json`, hiddenFiles: 0 }).text();
    expect(readFileSync(attemptFile(run, "review-prompt.md"), "utf8")).toBe(prompt);
    expect(prompt).toContain(`- \`evidence/${componentAttempt}/component-model.json\` is the component model of the run:`);
    expect(readdirSync(join(run.work, "evidence", attemptId)).sort()).toEqual(["review-prompt.md", "start.json", "surface.json"]);
  }, commandTimeout);
});

describe("the refusals of interfaces collect", () => {
  const changeJson = (path: string, change: (record: Json) => Json): void =>
    writeFileSync(path, JSON.stringify(change(savedJson<Json>(path)), null, 2) + "\n");
  // A changed record of the component attempt, with the SHA-256 that run.yaml registers for its new bytes.
  const registered = (run: StageOneRun, name: string, change: (record: Json) => Json): void => {
    const path = attemptFile(run, name, componentAttempt);
    changeJson(path, change);
    editManifest(run, (manifest) => ({ ...manifest, artifacts: { ...manifest.artifacts as Json,
      [`${componentAttempt}-file@${name}`]: { path: `evidence/${componentAttempt}/${name}`, sha256: sha256(readFileSync(path)) } } }));
  };
  test.each<[string, (run: StageOneRun) => void, string | ((run: StageOneRun) => string)]>([
    ["the producer code changed", (run) => changeJson(join(run.work, "evidence/producer.json"),
      (record) => ({ ...record, codeDigest: "0".repeat(64) })), (run) => changedCodeMessage(run.work).trimEnd()],
    ["the attempt has no start.json", (run) => rmSync(attemptFile(run, "start.json")), `The attempt ${attemptId} has no start.json.`],
    ["the attempt is an attempt of another command", (run) => changeJson(attemptFile(run, "start.json"),
      (record) => ({ ...record, command: "components" })), `The attempt ${attemptId} is an attempt of components, not of interfaces.`],
    ["the inventory file changed", (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
      "The inventory evidence/inventory.json changed after interfaces start."],
    ["the attempt already has surface.json", (run) => expect(collect(run).status).toBe(0),
      `The attempt ${attemptId} already has surface.json.`],
    // Ticket I2: collect refuses an attempt that has one of its two records.
    ["the attempt already has review-prompt.md", (run) => writeFileSync(attemptFile(run, "review-prompt.md"), "# A prompt\n"),
      `The attempt ${attemptId} already has review-prompt.md.`],
    // Ticket I2: collect makes the inventory and the prompt before it saves a file. A run ID of 8,200 characters makes the
    // prompt too large, so collect saves no surface.json.
    ["the prompt is larger than 8 KiB", (run) => {
      const runRef = `run-${"r".repeat(8200)}`;
      editManifest(run, (manifest) => ({ ...manifest, id: runRef }));
      changeJson(attemptFile(run, "start.json"), (record) => ({ ...record, runRef }));
    }, "The interface prompt is larger than 8 KiB."],
    ["run.yaml names no published component pass", (run) => editManifest(run, ({ passes: _passes, ...manifest }) => manifest),
      "Run components finish before interfaces collect: run.yaml names no published component pass."],
    ["the component model changed", (run) => appendFileSync(attemptFile(run, "component-model.json", componentAttempt), " "),
      `The artifact ${modelRef} (evidence/${componentAttempt}/component-model.json) does not have the SHA-256 that run.yaml registers.`],
    ["the scope list changed", (run) => appendFileSync(attemptFile(run, "scope.json", componentAttempt), " "),
      `The artifact ${componentAttempt}-file@scope.json (evidence/${componentAttempt}/scope.json) does not have the SHA-256 that ` +
      "run.yaml registers."],
    ["the scope list is not the scope list of the component attempt", (run) => registered(run, "scope.json",
      (record) => ({ ...record, attemptId: "components-002" })),
    `The record ${componentAttempt}-file@scope.json is not the scope list of the attempt ${componentAttempt}.`],
    ["the settings record changed", (run) => appendFileSync(join(run.work, "evidence/settings.json"), " "),
      "The artifact settings-001 (evidence/settings.json) does not have the SHA-256 that run.yaml registers."],
    ["a source file of a component changed", (run) => appendFileSync(join(run.work, "snapshot", invoice), "\n"),
      `The snapshot file ${invoice} changed after Stage 1.`],
  ])("refuses the attempt when %s, and saves no file", (_name, change, message) => {
    const run = passRun(seeded);
    change(run);
    expectRefusal(run, () => collect(run), typeof message === "string" ? message : message(run));
  }, commandTimeout);
});

describe("a component that has files in two folders", () => {
  test("reads the files of both folders in path order, and gives a member of one folder its route in the other folder", () => {
    const run = passRun(folders);
    const { status, stdout } = outcome(collect(run));
    expect({ status, first: stdout.split("\n")[0] }).toEqual({ status: 0,
      first: `Saved evidence/${attemptId}/surface.json with 25 members of 4 components and 0 skipped files.` });
    const surface = savedJson<SurfaceInventory>(attemptFile(run, "surface.json"));
    expect(surfaceContract(surface)).toBe(true);
    const billing = surface.components.find(({ id }) => id === "billing");
    expect(billing?.files).toEqual([money, index, invoice, "src/billing/money.ts"]);
    expect(billing?.members.map(({ id }) => id)).toEqual([`${money}#formatMoney`, ...seededMembers.billing ?? []]);
    expect(billing?.members[0]).toEqual({ id: `${money}#formatMoney`, path: money, symbol: "formatMoney", member: null,
      visibility: "public", static: false, declarations: [{ kind: "function", lines: [2, 4], signature: "formatMoney(cents: number): string" }],
      exportRoutes: [{ path: money, name: "formatMoney" }, { path: "src/billing/money.ts", name: "money" }] });
  }, commandTimeout);
});
