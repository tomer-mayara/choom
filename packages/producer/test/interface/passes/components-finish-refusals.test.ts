import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { ComponentPacket } from "../../../src/generated/contracts.ts";
import { type ComponentReview, componentReview, reviewCall, writeComponentReview } from "../../support/component-review.ts";
import { componentsUsage, editManifest } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, StartedPassRun } from "../../support/started-pass-run.ts";

// The refusals of components finish (CR-006, tickets C5 and C9) on copies of one pass run
// of the seeded repository after components start, collect and one read of each source
// file. Each refusal prints one sentence, or the problems of the packet, and changes no
// file of the run.
const runs = new StartedPassRun("components-001", "collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const finish = (run: StageOneRun, ...args: string[]) => () => runs.components(run, "finish", ...args);
// A review folder of the reviewed packet with a change.
const changedReview = (change: (review: ComponentReview, packet: ComponentPacket) => ComponentReview): string => {
  const packet = runs.packet();
  return runs.reviewFolder(change(componentReview(packet), packet));
};
const outsideRun = (folder: string): string => `The review folder ${folder} is in the run folder. Use a folder outside the run folder.`;

describe("the review folder of components finish", () => {
  test.each<[string, (run: StageOneRun) => string, (folder: string) => string]>([
    ["a relative path", () => "reviews/review", (folder) => `The review folder ${folder} is not an absolute path.`],
    ["a path with no folder", () => join(runs.scratch, "missing"), (folder) => `The review folder ${folder} is not a folder.`],
    ["a file", () => join(runs.reviewFolder(), "packet.yaml"), (folder) => `The review folder ${folder} is not a folder.`],
    ["a folder in the run", (run) => writeComponentReview(join(run.work, "review"), componentReview(runs.packet())), outsideRun],
    ["a link to a folder in the run", (run) => {
      const link = join(runs.scratch, `link-to-${run.work.split("/").at(-1) ?? ""}`);
      symlinkSync(writeComponentReview(join(run.work, "evidence", "review"), componentReview(runs.packet())), link);
      return link;
    }, outsideRun],
  ])("refuses %s", (_name, make, message) => {
    const run = runs.copy();
    const folder = make(run);
    expectRefusal(run, finish(run, folder), message(folder));
  }, commandTimeout);

  test.each<[string, (folder: string) => void, (folder: string) => string]>([
    ["a missing packet.yaml", (folder) => rmSync(join(folder, "packet.yaml")), () => "The review folder has no regular file packet.yaml."],
    ["a missing llm-call.yaml", (folder) => rmSync(join(folder, "llm-call.yaml")),
      () => "The review folder has no regular file llm-call.yaml."],
    ["a link in place of llm-response.md", (folder) => {
      writeFileSync(join(folder, "response.md"), componentReview(runs.packet()).response);
      rmSync(join(folder, "llm-response.md"));
      symlinkSync(join(folder, "response.md"), join(folder, "llm-response.md"));
    }, () => "The review folder has no regular file llm-response.md."],
    ["a folder in place of packet.yaml", (folder) => {
      rmSync(join(folder, "packet.yaml"));
      mkdirSync(join(folder, "packet.yaml"));
    }, () => "The review folder has no regular file packet.yaml."],
    ["a response that is larger than 4 MiB", (folder) => writeFileSync(join(folder, "llm-response.md"),
      componentReview(runs.packet()).response + "x".repeat(4 * 1024 * 1024)),
    () => "The file llm-response.md of the review folder is larger than 4 MiB."],
    ["a packet that is not UTF-8 text", (folder) => writeFileSync(join(folder, "packet.yaml"), Buffer.from([0x61, 0x3a, 0x20, 0xe9, 0x0a])),
      (folder) => `The packet ${join(folder, "packet.yaml")} is not UTF-8 text.`],
    ["a response that is not UTF-8 text", (folder) => writeFileSync(join(folder, "llm-response.md"),
      Buffer.from([0x44, 0x6f, 0x6e, 0x65, 0x20, 0xe9, 0x0a])), () => "llm-response.md is not UTF-8 text."],
  ])("refuses a review folder with %s", (_name, change, message) => {
    const run = runs.copy();
    const folder = runs.reviewFolder();
    change(folder);
    expectRefusal(run, finish(run, folder), message(folder));
  }, commandTimeout);

  // Ticket C9: the option --all belongs to components check. finish has one argument, the review folder.
  test.each([[[]], [["one", "two"]], [["folder", "--all"]]])("refuses the arguments %p with the usage", (args: string[]) => {
    const run = runs.copy();
    expectRefusal(run, finish(run, ...args), componentsUsage);
  }, commandTimeout);
});

describe("the checks of components finish", () => {
  test.each<[string, (run: StageOneRun) => void, (run: StageOneRun) => string]>([
    ["has no outline.json", (run) => rmSync(join(run.work, "evidence", attemptId, "outline.json")),
      () => `Run components collect before components finish: the attempt ${attemptId} has no outline.json.`],
    ["has no scope.json", (run) => rmSync(join(run.work, "evidence", attemptId, "scope.json")),
      () => `Run components collect before components finish: the attempt ${attemptId} has no scope.json.`],
    ["has no review-prompt.md", (run) => rmSync(join(run.work, "evidence", attemptId, "review-prompt.md")),
      () => `Run components collect before components finish: the attempt ${attemptId} has no review-prompt.md.`],
    ["is in a run with a published component pass", (run) => editManifest(run, (manifest) => ({ ...manifest,
      progress: { ...manifest.progress as object, components: "complete" } })),
    () => "The run already has a published component pass."],
    ["is in a run whose passes name a component pass", (run) => editManifest(run, (manifest) => ({ ...manifest,
      passes: { components: { attemptRef: "components-000", recordRef: "components-000-file@component-model.json" } } })),
    () => "The run already has a published component pass."],
    ["is registered in run.yaml", (run) => editManifest(run, (manifest) => {
      const artifacts = manifest.artifacts as Record<string, unknown>;
      return { ...manifest, artifacts: { ...artifacts, [`${attemptId}-file@start.json`]: artifacts["inventory-001"] } };
    }), () => `The attempt ${attemptId} is published. Start a new attempt.`],
    ["is in a run with the publication lock", (run) => mkdirSync(join(run.work, ".app-a-publish.lock")),
      (run) => `Another publication owns the lock or cleanup is pending: ${join(run.work, ".app-a-publish.lock")}`],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = runs.copy();
    change(run);
    expectRefusal(run, finish(run, runs.reviewFolder()), message(run));
  }, commandTimeout);

  test("refuses a run whose component pass it published", () => {
    const run = runs.copy();
    expect(runs.components(run, "finish", runs.reviewFolder()).status).toBe(0);
    expectRefusal(run, finish(run, runs.reviewFolder()), "The run already has a published component pass.");
  }, commandTimeout);

  test("prints the problems of a packet as components check does", () => {
    const run = runs.copy();
    const folder = changedReview((_review, packet) => componentReview({ ...packet, unknownOwners: [],
      splitCandidates: packet.splitCandidates?.map((candidate) => ({ ...candidate, parts: candidate.parts.slice(0, 1) })) }));
    expectRefusal(run, finish(run, folder), "The file src/legacy/exporter.ts has no owner and no reason.\n" +
      "The split candidate of reporting has one part. A split candidate needs two or more parts.");
  }, commandTimeout);

  // Ticket C9: finish has no option. It prints 20 problems and the number of the others, as components check does without --all.
  test("prints 20 of 25 problems and the number of the other problems", () => {
    const run = runs.copy();
    const extra = Object.fromEntries(Array.from({ length: 25 }, (_, number) => [`extra${number + 1}`, true]));
    const folder = changedReview((_review, packet) => componentReview({ ...packet, ...extra }));
    const problems = Array.from({ length: 20 }, (_, number) =>
      `The packet has the field extra${number + 1}, which the form does not have.`);
    expectRefusal(run, finish(run, folder), [...problems, "The packet has 5 more problems."].join("\n"));
  }, commandTimeout);

  test.each<[string, (review: ComponentReview) => ComponentReview, string]>([
    ["a response with a hidden reasoning block", (review) => ({ ...review,
      response: "<thinking>\nGroup the files by folder.\n</thinking>\n\n" + review.response }),
    "llm-response.md contains a hidden reasoning block. Save only the visible response."],
    ["a call record without hiddenReasoning: not-saved", (review) => ({ ...review,
      call: stringify({ ...reviewCall, hiddenReasoning: "saved" }) }), "Record hiddenReasoning: not-saved in llm-call.yaml."],
    ["a call record without a model", (review) => ({ ...review, call: stringify({ ...reviewCall, model: null }) }),
      "Record LLM provider, model, date and settings; use unknown for unavailable metadata."],
    ["a call record that is not YAML", (review) => ({ ...review, call: "provider: [\n" }),
      "Record LLM provider, model, date and settings; use unknown for unavailable metadata."],
    ["an empty response", (review) => ({ ...review, response: "" }), "Empty review packet file."],
  ])("refuses a review folder with %s", (_name, change, message) => {
    const run = runs.copy();
    expectRefusal(run, finish(run, changedReview(change)), message);
  }, commandTimeout);
});
