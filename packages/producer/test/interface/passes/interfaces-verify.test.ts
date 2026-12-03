import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { FrozenModel } from "../../../src/frozen-model.ts";
import type { ModelFreeze } from "../../../src/generated/contracts.ts";
import { commandOutcome, editArtifact, editManifest, interfacesUsage, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, InterfacePassRun } from "../../support/started-pass-run.ts";

// interfaces verify (CR-006, ticket I4) on copies of one pass run of the seeded repository
// whose interface pass interfaces finish published from the reviewed interface packet: the
// line, the registered files of the attempt, the check of the frozen model, the saved packet
// and the saved interface model. Then the actions that a published attempt refuses or still runs.
const runs = new InterfacePassRun("published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
// start.json, surface.json, review-prompt.md, 14 read records and the five files of finish.
const verified = `Verified the interface pass of ${attemptId}: 22 registered files, and the 3 frozen records have their SHA-256.\n`;
const ref = (name: string, attempt = attemptId): string => `${attempt}-file@${name}`;
const componentModel = ref("component-model.json", "components-001");
const changed = (name: string, record: string): string => `The ${name} ${record} changed after the freeze of the model.`;
type Json = Record<string, unknown>;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const verify = (run: StageOneRun, ...args: string[]) => () => runs.interfaces(run, "verify", ...args);
// The same JSON record of the run without the indent: other bytes with the same values.
const compact = (run: StageOneRun, path: string): string => JSON.stringify(JSON.parse(readFileSync(join(run.work, path), "utf8"))) + "\n";
// Saves the freeze record of the attempt after a change to its records, with its SHA-256 in run.yaml.
const replaceFreeze = (run: StageOneRun, change: (records: ModelFreeze["records"]) => ModelFreeze["records"]): void => {
  const freeze = JSON.parse(readFileSync(attemptFile(run, "freeze.json"), "utf8")) as ModelFreeze;
  replaceArtifact(run, ref("freeze.json"), FrozenModel.text(freeze, change(freeze.records)));
};

describe("interfaces verify", () => {
  test("checks the published interface pass and the frozen model, prints one line and changes no file", () => {
    const run = runs.copy();
    expect(commandOutcome(run, verify(run))).toEqual({ status: 0, stdout: verified, stderr: "", changedRun: false });
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a run without the published interface pass", (run) => editManifest(run, ({ passes, progress, ...manifest }) => ({ ...manifest,
      progress: { ...progress as Json, interfaces: undefined }, passes: { ...passes as Json, interfaces: undefined } })),
    `The run has no published interface pass of the attempt ${attemptId}.`],
    ["a file of the attempt that run.yaml does not register", (run) => writeFileSync(attemptFile(run, "notes.md"), "Notes.\n"),
      `The file evidence/${attemptId}/notes.md is not registered in run.yaml.`],
    ["a changed packet without its SHA-256 in run.yaml", (run) => appendFileSync(attemptFile(run, "packet.yaml"), "# A later change.\n"),
      `The artifact ${ref("packet.yaml")} (evidence/${attemptId}/packet.yaml) does not have the SHA-256 that run.yaml registers.`],
    ["a saved packet with a problem, with its SHA-256 in run.yaml", (run) => replaceArtifact(run, ref("packet.yaml"),
      stringify({ ...runs.packet(), classification: runs.packet().classification.map((entry, index) =>
        (index === 2 ? { ...entry, readRefs: undefined } : entry)) })),
    "The entry 3 of classification has the class public and cites no read record."],
  ])("refuses %s, and changes nothing", (_name, change, message) => {
    const run = runs.copy();
    change(run);
    expectRefusal(run, verify(run), message);
  }, commandTimeout);

  test("refuses a saved interface model that the saved packet does not give, with a freeze record of its SHA-256", () => {
    const run = runs.copy();
    const model = compact(run, `evidence/${attemptId}/interface-model.json`);
    replaceArtifact(run, ref("interface-model.json"), model);
    replaceFreeze(run, (records) => records.map((record) => (record.kind === "interface-model" ? { ...record, sha256: sha256(model) }
      : record)));
    expectRefusal(run, verify(run), `The saved interface-model.json of the attempt ${attemptId} is not the interface model that the ` +
      "tool makes from the saved packet.");
  }, commandTimeout);

  test("refuses an argument with the usage", () => {
    const run = runs.copy();
    expectRefusal(run, verify(run, "now"), interfacesUsage);
  }, commandTimeout);
});

describe("the check of the frozen model in interfaces verify", () => {
  test.each<[string, string, string]>([
    ["the component model", "evidence/components-001/component-model.json", changed("component model", componentModel)],
    ["the surface inventory", `evidence/${attemptId}/surface.json`, changed("surface inventory", ref("surface.json"))],
    ["the interface model", `evidence/${attemptId}/interface-model.json`, changed("interface model", ref("interface-model.json"))],
  ])("refuses %s with other bytes, with their SHA-256 in run.yaml", (_name, path, message) => {
    const run = runs.copy();
    replaceArtifact(run, `${path.split("/")[1]}-file@${path.split("/")[2]}`, compact(run, path));
    expectRefusal(run, verify(run), message);
  }, commandTimeout);

  test("refuses a run whose component pass names another record than the freeze record", () => {
    const run = runs.copy();
    editManifest(run, (manifest) => ({ ...manifest, passes: { ...manifest.passes as Json,
      components: { attemptRef: "components-001", recordRef: ref("scope.json", "components-001") } } }));
    expectRefusal(run, verify(run), changed("component model", componentModel));
  }, commandTimeout);

  test("refuses a freeze record of another attempt, with its SHA-256 in run.yaml", () => {
    const run = runs.copy();
    const freeze = JSON.parse(readFileSync(attemptFile(run, "freeze.json"), "utf8")) as ModelFreeze;
    replaceArtifact(run, ref("freeze.json"), FrozenModel.text({ ...freeze, attemptId: "interfaces-002" }, freeze.records));
    expectRefusal(run, verify(run), `The record ${ref("freeze.json")} is not a freeze record of the attempt ${attemptId}.`);
  }, commandTimeout);

  // The attempt folder has no freeze.json, and run.yaml does not register one, so the registered files of the attempt agree.
  test("refuses an attempt without a freeze record that run.yaml registers", () => {
    const run = runs.copy();
    rmSync(attemptFile(run, "freeze.json"));
    editArtifact(run, ref("freeze.json"), () => undefined);
    expectRefusal(run, verify(run), `run.yaml does not register the freeze record ${ref("freeze.json")} with the SHA-256 of its bytes.`);
  }, commandTimeout);

  test("refuses a freeze record with another SHA-256 of the component model, with its SHA-256 in run.yaml", () => {
    const run = runs.copy();
    replaceFreeze(run, (records) => records.map((record) => (record.kind === "component-model" ? { ...record, sha256: "0".repeat(64) }
      : record)));
    expectRefusal(run, verify(run), changed("component model", componentModel));
  }, commandTimeout);
});

describe("a published attempt of the interface pass", () => {
  test.each([[["read", "src/orders/orders.ts", "1", "19"]], [["search", "formatLine"]], [["collect"]]])(
    "is closed: interfaces %p refuses it and saves no file", (args: string[]) => {
      const run = runs.copy();
      expectRefusal(run, () => runs.interfaces(run, ...args), `The attempt ${attemptId} is published. Start a new attempt.`);
    }, commandTimeout);

  test("still takes interfaces check of a packet", () => {
    const run = runs.copy();
    expect(commandOutcome(run, () => runs.interfaces(run, "check", join(runs.reviewFolder(), "packet.yaml")))).toEqual({ status: 0,
      stderr: "", changedRun: false, stdout: "The packet has no problem: 19 public, 5 internal and 0 unknown members, and 4 " +
        "interfaces with 14 entries.\n" });
  }, commandTimeout);
});
