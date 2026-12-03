import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { commandOutcome, componentsUsage, editArtifact, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, StartedPassRun } from "../../support/started-pass-run.ts";

// components verify (CR-006, tickets C5 and C9) on copies of one pass run of the seeded
// repository whose component pass components finish published from the reviewed
// packet, and the actions that a published attempt refuses or still runs.
const runs = new StartedPassRun("components-001", "published");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
// start.json, outline.json, scope.json, review-prompt.md, nine read records and the four files of finish.
const verified = `Verified the component pass of ${attemptId}: 17 registered files.\n`;
const noPass = `The run has no published component pass of the attempt ${attemptId}.`;
const closed = `The attempt ${attemptId} is published. Start a new attempt.`;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const changedSha = (name: string): string => `The artifact ${attemptId}-file@${name} (evidence/${attemptId}/${name}) does not have ` +
  "the SHA-256 that run.yaml registers.";
type Json = Record<string, unknown>;
// Changes the entry of a file of the attempt in run.yaml.
const editEntry = (run: StageOneRun, name: string, change: (entry: Json) => Json): void =>
  editArtifact(run, `${attemptId}-file@${name}`, change);
// Saves new bytes for a file of the attempt and registers their SHA-256 in run.yaml.
const replaceFile = (run: StageOneRun, name: string, text: string): void => replaceArtifact(run, `${attemptId}-file@${name}`, text);

describe("components verify", () => {
  test("checks the published component pass, prints one line and changes no file", () => {
    const run = runs.copy();
    expect(commandOutcome(run, () => runs.components(run, "verify"))).toEqual({ status: 0, stdout: verified, stderr: "",
      changedRun: false });
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["a run without the publication", (run) => editManifest(run, ({ passes: _passes, ...manifest }) => {
      const { components: _components, ...progress } = manifest.progress as Json;
      return { ...manifest, progress };
    }), noPass],
    ["a run without components: complete", (run) => editManifest(run, (manifest) => ({ ...manifest,
      progress: { ...manifest.progress as Json, components: undefined } })), noPass],
    ["a run whose component pass is another attempt", (run) => editManifest(run, (manifest) => ({ ...manifest,
      passes: { components: { attemptRef: "components-002", recordRef: "components-002-file@component-model.json" } } })), noPass],
    ["a run whose component pass names another record", (run) => editManifest(run, (manifest) => ({ ...manifest,
      passes: { components: { attemptRef: attemptId, recordRef: `${attemptId}-file@packet.yaml` } } })), noPass],
    ["a changed file of the attempt", (run) => appendFileSync(attemptFile(run, "packet.yaml"), "# A later change.\n"),
      changedSha("packet.yaml")],
    ["a removed file of the attempt", (run) => rmSync(attemptFile(run, "llm-call.yaml")),
      `run.yaml registers ${attemptId}-file@llm-call.yaml, which is not a file of the attempt folder.`],
    ["a registered file of the attempt with a path outside the attempt folder", (run) => {
      writeFileSync(join(run.work, "evidence", "packet.yaml"), readFileSync(attemptFile(run, "packet.yaml")));
      rmSync(attemptFile(run, "packet.yaml"));
      editEntry(run, "packet.yaml", (entry) => ({ ...entry, path: "evidence/packet.yaml" }));
    }, `run.yaml registers ${attemptId}-file@packet.yaml, which is not a file of the attempt folder.`],
    ["an artifact with another ID and a path in the attempt folder", (run) => editManifest(run, (manifest) => ({ ...manifest,
      artifacts: { ...manifest.artifacts as Json, "notes-001": { path: `evidence/${attemptId}/start.json`,
        sha256: sha256(readFileSync(attemptFile(run, "start.json"))) } } })),
    "run.yaml registers notes-001, which is not a file of the attempt folder."],
    ["a changed SHA-256 in run.yaml", (run) => editEntry(run, "component-model.json", (entry) => ({ ...entry,
      sha256: "0".repeat(64) })), changedSha("component-model.json")],
    ["a file of the attempt that run.yaml does not register", (run) => writeFileSync(attemptFile(run, "notes.md"), "Notes.\n"),
      `The file evidence/${attemptId}/notes.md is not registered in run.yaml.`],
    ["a run.yaml entry with another path", (run) => editEntry(run, "packet.yaml", (entry) => ({ ...entry,
      path: `evidence/${attemptId}/llm-call.yaml`, sha256: sha256(readFileSync(attemptFile(run, "llm-call.yaml"))) })),
    `The file evidence/${attemptId}/packet.yaml is not registered in run.yaml.`],
    ["a saved packet with a problem", (run) => replaceFile(run, "packet.yaml", stringify({ ...runs.packet(), unknownOwners: [] })),
      "The file src/legacy/exporter.ts has no owner and no reason."],
    ["a saved model that the saved packet does not give", (run) => replaceFile(run, "component-model.json",
      JSON.stringify(JSON.parse(readFileSync(attemptFile(run, "component-model.json"), "utf8")))),
    `The saved component-model.json of the attempt ${attemptId} is not the component model that the tool makes from the saved ` +
      "packet."],
  ])("refuses %s, and changes nothing", (_name, change, message) => {
    const run = runs.copy();
    change(run);
    expectRefusal(run, () => runs.components(run, "verify"), message);
  }, commandTimeout);

  test("refuses an argument with the usage", () => {
    const run = runs.copy();
    expectRefusal(run, () => runs.components(run, "verify", "now"), componentsUsage);
  }, commandTimeout);

  // Ticket C9: the option --all belongs to components check.
  test("refuses the option --all with the usage", () => {
    const run = runs.copy();
    expectRefusal(run, () => runs.components(run, "verify", "--all"), componentsUsage);
  }, commandTimeout);
});

describe("a published attempt", () => {
  test.each([[["read", "src/orders/orders.ts", "1", "19"]], [["search", "formatLine"]], [["collect"]]])(
    "is closed: components %p refuses it and saves no file", (args: string[]) => {
      const run = runs.copy();
      expectRefusal(run, () => runs.components(run, ...args), closed);
    }, commandTimeout);

  test("still takes components check of a packet", () => {
    const run = runs.copy();
    const folder = runs.reviewFolder();
    expect(commandOutcome(run, () => runs.components(run, "check", join(folder, "packet.yaml")))).toEqual({ status: 0, stderr: "",
      changedRun: false, stdout: "The packet has no problem: 4 components, 8 files with an owner, 1 file with an unknown owner " +
        "and 9 file notes.\n" });
  }, commandTimeout);
});
