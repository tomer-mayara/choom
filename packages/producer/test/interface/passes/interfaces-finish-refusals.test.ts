import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { InterfacePacket, SurfaceInventory } from "../../../src/generated/contracts.ts";
import { reviewCall } from "../../support/component-review.ts";
import { interfaceReview } from "../../support/interface-pass-run.ts";
import { editArtifact, editManifest, interfacesUsage, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, InterfacePassRun } from "../../support/started-pass-run.ts";

// The refusals of interfaces finish (CR-006, ticket I4) on copies of one pass run of the
// seeded repository after the published component pass, interfaces start, collect and a read
// of the declaration of each member that the reviewed interface packet marks public: each of
// the five checks of finish, and the review folder, whose rules are those of the component
// pass. Each refusal prints one sentence, or the problems of the packet, and changes no file of
// the run.
const runs = new InterfacePassRun("collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const componentModel = "components-001-file@component-model.json";
const notNamed = `The surface inventory of the attempt ${attemptId} does not name the component model of run.yaml.`;
type Json = Record<string, unknown>;
const finish = (run: StageOneRun, ...args: string[]) => () => runs.interfaces(run, "finish", ...args);
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
// A review folder of the reviewed interface packet after a change to the packet, and to the other files of the review.
const reviewOf = (change: (packet: InterfacePacket) => unknown, files: Partial<Record<"response" | "call", string>> = {}): string =>
  runs.reviewFolder({ ...interfaceReview(change(runs.packet()) as object), ...files });
// Saves the surface inventory of the attempt after a change.
const changeSurface = (run: StageOneRun, change: (surface: SurfaceInventory) => SurfaceInventory): void => {
  const surface = JSON.parse(readFileSync(attemptFile(run, "surface.json"), "utf8")) as SurfaceInventory;
  writeFileSync(attemptFile(run, "surface.json"), JSON.stringify(change(surface), null, 2) + "\n");
};

describe("checks 1 and 2 of interfaces finish: the records of collect and no published interface pass", () => {
  test.each<[string, (run: StageOneRun) => void, (run: StageOneRun) => string]>([
    ["has no surface.json", (run) => rmSync(attemptFile(run, "surface.json")),
      () => `Run interfaces collect before interfaces finish: the attempt ${attemptId} has no surface.json.`],
    ["has no review-prompt.md", (run) => rmSync(attemptFile(run, "review-prompt.md")),
      () => `Run interfaces collect before interfaces finish: the attempt ${attemptId} has no review-prompt.md.`],
    ["is in a run with interfaces: complete", (run) => editManifest(run, (manifest) => ({ ...manifest,
      progress: { ...manifest.progress as Json, interfaces: "complete" } })), () => "The run already has a published interface pass."],
    ["is in a run whose passes name an interface pass", (run) => editManifest(run, (manifest) => ({ ...manifest,
      passes: { ...manifest.passes as Json, interfaces: { attemptRef: "interfaces-000", recordRef: "interfaces-000-file@x.json" } } })),
    () => "The run already has a published interface pass."],
    ["is registered in run.yaml", (run) => editArtifact(run, `${attemptId}-file@start.json`, () =>
      ({ path: `evidence/${attemptId}/start.json`, sha256: "0".repeat(64) })), () => `The attempt ${attemptId} is published. Start a new attempt.`],
    ["is in a run with the publication lock", (run) => mkdirSync(join(run.work, ".app-a-publish.lock")),
      (run) => `Another publication owns the lock or cleanup is pending: ${join(run.work, ".app-a-publish.lock")}`],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = runs.copy();
    change(run);
    expectRefusal(run, finish(run, runs.reviewFolder()), message(run));
  }, commandTimeout);

  test("refuses a second finish of a run whose interface pass it published", () => {
    const run = runs.copy();
    expect(runs.interfaces(run, "finish", runs.reviewFolder()).status).toBe(0);
    expectRefusal(run, finish(run, runs.reviewFolder()), "The run already has a published interface pass.");
  }, commandTimeout);
});

describe("check 3 of interfaces finish: the surface inventory names the component model of run.yaml", () => {
  test.each<[string, (run: StageOneRun) => void]>([
    ["names another component model", (run) => changeSurface(run, (surface) => ({ ...surface,
      componentModelRef: "components-002-file@component-model.json" }))],
    ["names another SHA-256 of the component model", (run) => changeSurface(run, (surface) => ({ ...surface,
      componentModelSha256: "0".repeat(64) }))],
    // The same component model as JSON without the indent: other bytes, with their SHA-256 in run.yaml.
    ["names a component model that changed after collect", (run) => replaceArtifact(run, componentModel, JSON.stringify(JSON.parse(
      readFileSync(join(run.work, "evidence", "components-001", "component-model.json"), "utf8"))) + "\n")],
  ])("refuses a surface inventory that %s", (_name, change) => {
    const run = runs.copy();
    change(run);
    expectRefusal(run, finish(run, runs.reviewFolder()), notNamed);
  }, commandTimeout);

  test("refuses a surface.json that is not the surface inventory of the attempt", () => {
    const run = runs.copy();
    changeSurface(run, (surface) => ({ ...surface, attemptId: "interfaces-002" }));
    expectRefusal(run, finish(run, runs.reviewFolder()), `evidence/${attemptId}/surface.json is not the surface inventory of the ` +
      `attempt ${attemptId}.`);
  }, commandTimeout);
});

describe("checks 4 and 5 of interfaces finish: the packet, the response and the call record", () => {
  test("prints the problems of a packet as interfaces check does without an option", () => {
    const run = runs.copy();
    const folder = reviewOf((packet) => ({ ...packet, classification: packet.classification.map((entry, index) =>
      (index === 3 ? { ...entry, readRefs: undefined } : index === 1 ? { ...entry, readRefs: [`${attemptId}-read-099`] } : entry)) }));
    expectRefusal(run, finish(run, folder), [`The entry 2 of classification cites ${attemptId}-read-099, which is not a read record ` +
      "of this attempt.", "The entry 4 of classification has the class public and cites no read record."].join("\n"));
  }, commandTimeout);

  // Ticket D2: finish makes check 10 again. Entry 1 has the public members of billing, and entry 2 its internal members.
  test("prints the problem of the type rule for an internal type that a public function returns", () => {
    const run = runs.copy();
    const invoice = "src/billing/invoice.ts#Invoice";
    const folder = reviewOf((packet) => ({ ...packet, classification: packet.classification.map((entry, index) => ({ ...entry,
      members: [...entry.members.filter((member) => member !== invoice), ...index === 1 ? [invoice] : []] })),
    interfaces: packet.interfaces.map((item) => ({ ...item, entries: item.entries.filter(({ member }) => member !== invoice) })) }));
    expectRefusal(run, finish(run, folder), `The type ${invoice} has the class internal. The type rule makes it public: ` +
      "src/billing/invoice.ts#createInvoice names it in its signature.");
  }, commandTimeout);

  test("prints 20 of 23 problems and the number of the other problems", () => {
    const run = runs.copy();
    const extra = Object.fromEntries(Array.from({ length: 23 }, (_, number) => [`field${number + 1}`, number]));
    expectRefusal(run, finish(run, reviewOf((packet) => ({ ...packet, ...extra }))), [...Array.from({ length: 20 }, (_, number) =>
      `The packet has the field field${number + 1}, which the form does not have.`), "The packet has 3 more problems."].join("\n"));
  }, commandTimeout);

  test.each<[string, Partial<Record<"response" | "call", string>>, string]>([
    ["a response with a hidden reasoning block", { response: "<thinking>\nMark the store public.\n</thinking>\n\nDone.\n" },
      "llm-response.md contains a hidden reasoning block. Save only the visible response."],
    ["a call record without a date", { call: stringify({ ...reviewCall, date: "" }) },
      "Record LLM provider, model, date and settings; use unknown for unavailable metadata."],
    ["an empty call record", { call: "" }, "Record LLM provider, model, date and settings; use unknown for unavailable metadata."],
  ])("refuses a review folder with %s", (_name, files, message) => {
    const run = runs.copy();
    expectRefusal(run, finish(run, reviewOf((packet) => packet, files)), message);
  }, commandTimeout);

  test("checks the packet before the response", () => {
    const run = runs.copy();
    const folder = reviewOf((packet) => ({ ...packet, interfaces: [] }), { response: "" });
    expectRefusal(run, finish(run, folder), ["billing", "orders", "reporting", "plugins"].map((id) =>
      `The component ${id} has a public member and no interface.`).join("\n"));
  }, commandTimeout);
});

describe("the review folder and the arguments of interfaces finish", () => {
  test("refuses a review folder in the run, and a review folder without llm-call.yaml", () => {
    const run = runs.copy();
    const inside = join(run.work, "review");
    mkdirSync(inside);
    expectRefusal(run, finish(run, inside), `The review folder ${inside} is in the run folder. Use a folder outside the run folder.`);
    const folder = runs.reviewFolder();
    rmSync(join(folder, "llm-call.yaml"));
    expectRefusal(run, finish(run, folder), "The review folder has no regular file llm-call.yaml.");
  }, commandTimeout);

  test.each([[[]], [["one", "two"]], [["folder", "--all"]]])("refuses the arguments %p with the usage", (args: string[]) => {
    const run = runs.copy();
    expectRefusal(run, finish(run, ...args), interfacesUsage);
  }, commandTimeout);
});
