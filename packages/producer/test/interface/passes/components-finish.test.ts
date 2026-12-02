import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentModelBuilder } from "../../../src/components-model.ts";
import type { ComponentModel, ComponentScope, RunManifest } from "../../../src/generated/contracts.ts";
import type { CommandResult } from "../../support/commands.ts";
import { componentReview, reviewResponse } from "../../support/component-review.ts";
import { folderState } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, StartedPassRun } from "../../support/started-pass-run.ts";

// components finish (CR-006, ticket C5) on copies of one pass run of the seeded
// repository after components start, collect and one read of each source file: the
// published component pass of the reviewed packet, the four saved files, the component
// model, the three changed fields of run.yaml, and a second finish after a stop.
const runs = new StartedPassRun("components-001", "collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const modelContract = schemas.compile({ $ref: "ComponentModel.json" });
const manifestContract = schemas.compile({ $ref: "RunManifest.json" });
const published = `Published the component pass of ${attemptId}: 4 components, 8 files with an owner, 1 file with an unknown ` +
  "owner and 1 split candidate. Run components verify.\n";
const modelRef = `${attemptId}-file@component-model.json`;
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const manifest = (run: StageOneRun): RunManifest => parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
// The component model that the tool makes from the reviewed packet and the saved scope list of the run.
const expectedModel = (run: StageOneRun): string => new ComponentModelBuilder({ packet: runs.packet(),
  scope: (JSON.parse(readFileSync(attemptFile(run, "scope.json"), "utf8")) as ComponentScope).files,
  packetRef: `${attemptId}-file@packet.yaml` }).text();

describe("components finish", () => {
  test("publishes the reviewed packet: it prints one line and saves the three files of the review folder and the model", () => {
    const run = runs.copy();
    const review = componentReview(runs.packet());
    const folder = runs.reviewFolder(review);
    expect(outcome(runs.components(run, "finish", folder))).toEqual({ status: 0, stderr: "", stdout: published });
    expect(["packet.yaml", "llm-response.md", "llm-call.yaml"].map((name) => readFileSync(attemptFile(run, name), "utf8")))
      .toEqual([review.packet, review.response, review.call]);
    const text = readFileSync(attemptFile(run, "component-model.json"), "utf8");
    expect(text).toBe(expectedModel(run));
    const model = JSON.parse(text) as ComponentModel;
    expect(modelContract(model)).toBe(true);
    expect({ components: model.components.map(({ id }) => id), files: model.files.length,
      exporter: model.files.find(({ path }) => path === "src/legacy/exporter.ts"),
      split: model.splitCandidates.map(({ component, parts }) => [component, parts.map(({ name, paths }) => [name, paths])]) })
      .toEqual({ components: ["billing", "orders", "reporting", "plugins"], files: 9,
        exporter: { path: "src/legacy/exporter.ts", owner: null, reason: runs.packet().unknownOwners?.[0]?.reason ?? "" },
        split: [["reporting", [["PDF rendering", ["src/reporting/pdf.ts"]], ["email delivery", ["src/reporting/email.ts"]]]]] });
  }, commandTimeout);

  // The worker writes the packet as a file, and its response is its last report.
  test.each<[string, (packet: string) => string]>([
    ["a last report that does not hold the packet", () => reviewResponse],
    ["a response that also holds the packet", (packet) => "The packet follows.\n\n" + packet],
  ])("accepts %s, and saves the bytes of the response", (_name, response) => {
    const run = runs.copy();
    const review = componentReview(runs.packet());
    expect(reviewResponse).not.toContain(review.packet.trim());
    expect(outcome(runs.components(run, "finish", runs.reviewFolder({ ...review, response: response(review.packet) }))))
      .toEqual({ status: 0, stderr: "", stdout: published });
    expect(readFileSync(attemptFile(run, "llm-response.md"), "utf8")).toBe(response(review.packet));
  }, commandTimeout);

  test("changes three fields of run.yaml, registers each file of the attempt and writes run.yaml through a new file", () => {
    const run = runs.copy();
    expect(runs.components(run, "search", "formatLine").status).toBe(0);
    const before = manifest(run);
    const beforeFiles = folderState(run.work);
    expect(outcome(runs.components(run, "finish", runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
    const after = manifest(run);
    expect(manifestContract(after)).toBe(true);
    const names = readdirSync(join(run.work, "evidence", attemptId)).sort();
    expect(names).toEqual(["component-model.json", "llm-call.yaml", "llm-response.md", "outline.json", "packet.yaml",
      ...Array.from({ length: 9 }, (_, index) => `read-${String(index + 1).padStart(3, "0")}.json`), "review-prompt.md",
      "scope.json", "search-001.json", "start.json"]);
    const { artifacts, progress, passes, ...rest } = after;
    const { artifacts: beforeArtifacts, progress: beforeProgress, ...beforeRest } = before;
    expect(rest).toEqual(beforeRest);
    expect(progress).toEqual({ ...beforeProgress, components: "complete" });
    expect(passes).toEqual({ components: { attemptRef: attemptId, recordRef: modelRef } });
    expect(artifacts).toEqual({ ...beforeArtifacts, ...Object.fromEntries(names.map((name) => [`${attemptId}-file@${name}`,
      { path: `evidence/${attemptId}/${name}`, sha256: sha256(readFileSync(attemptFile(run, name))) }])) });
    // The keys of run.yaml keep their order, and passes comes before artifacts, as in the contract.
    expect(Object.keys(after)).toEqual([...Object.keys(before).filter((key) => key !== "artifacts"), "passes", "artifacts"]);
    // Only run.yaml and the four saved files changed. No lock and no temporary file stays.
    const changed = folderState(run.work).filter((entry) => !beforeFiles.some((old) => old[0] === entry[0] && old[1] === entry[1]))
      .map(([path]) => path);
    expect(changed).toEqual([...["component-model.json", "llm-call.yaml", "llm-response.md", "packet.yaml"]
      .map((name) => `evidence/${attemptId}/${name}`), "run.yaml"]);
    expect(folderState(run.work).map(([path]) => path).filter((path) => !beforeFiles.some(([old]) => old === path)))
      .toEqual(changed.filter((path) => path !== "run.yaml"));
  }, commandTimeout);
});

describe("a second components finish after a stop", () => {
  // The four files that finish saves for the reviewed packet, by name.
  const savedFiles = (run: StageOneRun): Record<string, string> => {
    const review = componentReview(runs.packet());
    return { "packet.yaml": review.packet, "llm-response.md": review.response, "llm-call.yaml": review.call,
      "component-model.json": expectedModel(run) };
  };

  test.each([["one saved file", ["packet.yaml"]], ["two saved files", ["llm-response.md", "component-model.json"]],
    ["the four saved files", ["packet.yaml", "llm-response.md", "llm-call.yaml", "component-model.json"]]])(
    "keeps %s with the same bytes and completes the publication", (_name, names) => {
      const run = runs.copy();
      const files = savedFiles(run);
      for (const name of names) writeFileSync(attemptFile(run, name), files[name] as string);
      expect(outcome(runs.components(run, "finish", runs.reviewFolder()))).toEqual({ status: 0, stderr: "", stdout: published });
      for (const [name, text] of Object.entries(files)) expect({ name, text: readFileSync(attemptFile(run, name), "utf8") })
        .toEqual({ name, text });
      expect(manifest(run).passes).toEqual({ components: { attemptRef: attemptId, recordRef: modelRef } });
    }, commandTimeout);

  test.each(["packet.yaml", "llm-response.md", "llm-call.yaml", "component-model.json"])(
    "refuses a saved %s with other bytes, and changes nothing", (name) => {
      const run = runs.copy();
      const files = savedFiles(run);
      writeFileSync(attemptFile(run, "packet.yaml"), files["packet.yaml"] as string);
      writeFileSync(attemptFile(run, name), (files[name] as string) + "\n");
      expectRefusal(run, () => runs.components(run, "finish", runs.reviewFolder()),
        `The attempt ${attemptId} already has ${name} with other bytes.`);
    }, commandTimeout);
});
