import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { ComparisonPacketExplanation, ComparisonReviewPacket, PassRead, PassSearch } from "../../../src/generated/contracts.ts";
import { leakReviewTexts, reviewedLeakPacket } from "../../fixtures/passes/leak-review-packet.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import type { CommandResult } from "../../support/commands.ts";
import { ComparisonPassRun } from "../../support/comparison-pass-run.ts";
import { saveLeakReviewRecords } from "../../support/leak-review-run.ts";
import { commandOutcome, comparisonUsage, editManifest, replaceArtifact } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// comparison read, comparison search and comparison check (CR-006, pass 5, tickets L6 and L7)
// on copies of one pass run of the seeded repository after comparison collect, a read of the
// three files of the leak review, comparison-001-read-001 to comparison-001-read-003, and the
// search of formatLine, comparison-001-search-001. The read actions save their records in the
// attempt of the comparison, as in the other passes. The check reads the review list, the read
// records and the search records of the attempt, and the classes of the frozen interface model
// (ticket L7). It saves nothing. Each action first makes the check of the frozen model and the
// check of the published call graph, after its checks of start.json and of the inventory. The
// packets are changed copies of the reviewed leak review packet, in a folder outside the run.
type Json = Record<string, unknown>;

const runs = new ComparisonPassRun("comparison collected");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const schemas = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }));
const accepted = "The packet has no problem: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not " +
  "explained.\n";
const interfaceModel = "interfaces-001-file@interface-model.json";
const pdf = "src/reporting/pdf.ts";
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;
const attemptFile = (run: StageOneRun, name: string): string => join(run.work, "evidence", attemptId, name);
const savedRecord = <Saved>(run: StageOneRun, name: string): Saved => JSON.parse(readFileSync(attemptFile(run, name), "utf8")) as Saved;
const action = (run: StageOneRun, name: string, ...args: string[]): CommandResult => runs.comparison(run, name, {}, ...args);
// The same interface model as JSON without the indent: other bytes, with their SHA-256 in run.yaml but not in the freeze record.
const reformatModel = (run: StageOneRun): void => replaceArtifact(run, interfaceModel,
  JSON.stringify(JSON.parse(readFileSync(join(run.work, "evidence/interfaces-001/interface-model.json"), "utf8"))) + "\n");
const withoutCallGraph = (run: StageOneRun): void => editManifest(run, ({ passes, ...manifest }) => ({ ...manifest,
  passes: { ...passes as Json, callGraph: undefined } }));
let packets = 0;
// Writes a packet file outside the run, and returns its path.
function packetFile(value: unknown): string {
  const folder = join(runs.scratch, "packets");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `leak-packet-${++packets}.yaml`);
  writeFileSync(path, typeof value === "string" ? value : stringify(value));
  return path;
}
const check = (run: StageOneRun, value: unknown, ...options: string[]) =>
  commandOutcome(run, () => action(run, "check", packetFile(value), ...options));
// The change of the reviewed packet that changes the entry of explanations with the number from 1. The test makes the packet,
// after the hook of the file read the records of the run.
const changedEntry = (number: number, change: (entry: ComparisonPacketExplanation) => object) => (): ComparisonReviewPacket => {
  const packet = runs.packet();
  return { ...packet, explanations: packet.explanations.map((entry, index) => (index === number - 1 ? change(entry) : entry)) as
    ComparisonPacketExplanation[] };
};

describe("comparison read", () => {
  test("saves read-004.json in the attempt of the comparison, and prints its ID and its numbered lines", () => {
    const run = runs.copy("comparison collected");
    const source = seededRepository[pdf] as string;
    const text = source.split("\n").slice(0, 4).map((line, index) => `${index + 1}: ${line}`).join("\n");
    expect(action(run, "read", pdf)).toEqual({ status: 0, stderr: "", stdout: `Saved evidence/${attemptId}/read-004.json with lines ` +
      `1 to 4 of ${pdf}.\nThe ID of the record is ${attemptId}-read-004. The file has 4 lines.\n${text}\n` });
    const record = savedRecord<PassRead>(run, "read-004.json");
    expect(schemas.compile({ $ref: "PassRead.json" })(record)).toBe(true);
    expect(record).toEqual({ formatVersion: 1, id: `${attemptId}-read-004`, attemptId, snapshotRef: "snapshot-check", path: pdf,
      sha256: createHash("sha256").update(source).digest("hex"), lines: [1, 4], totalLines: 4, text });
  }, commandTimeout);

  test("reads a range in a started attempt before collect, and refuses a path that the inventory does not have", () => {
    const run = runs.copy("comparison started");
    expect(action(run, "read", "src/orders/orders.ts", "8", "8").stdout.split("\n").slice(0, 2)).toEqual([`Saved evidence/` +
      `${attemptId}/read-001.json with lines 8 to 8 of src/orders/orders.ts.`, `The ID of the record is ${attemptId}-read-001. The ` +
      "file has 19 lines."]);
    expectRefusal(run, () => action(run, "read", "src/missing.ts"), "The path src/missing.ts is not a regular file of the inventory.");
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["the interface model changed after the freeze", reformatModel, `The interface model ${interfaceModel} changed after the freeze ` +
      "of the model."],
    ["run.yaml names no published call graph", withoutCallGraph,
      "Run call-graph finish before comparison read: run.yaml names no published call graph."],
    ["the attempt has no start.json", (run) => rmSync(attemptFile(run, "start.json")), `The attempt ${attemptId} has no start.json.`],
  ])("makes the two checks of the comparison after the checks of start.json: refuses a read when %s", (_name, change, message) => {
    const run = runs.copy("comparison collected");
    change(run);
    expectRefusal(run, () => action(run, "read", pdf), message);
  }, commandTimeout);

  test("refuses the arguments of read without a path, or with one line number, with the usage", () => {
    const run = runs.copy("comparison collected");
    expectRefusal(run, () => action(run, "read"), comparisonUsage);
    expectRefusal(run, () => action(run, "read", pdf, "1"), comparisonUsage);
  }, commandTimeout);
});

describe("comparison search", () => {
  // The collected run already has search-001.json, the search of the leak review (ticket L7).
  test("saves search-002.json in the attempt of the comparison, and prints the ID of the record and each match", () => {
    const run = runs.copy("comparison collected");
    expect(action(run, "search", "formatLine")).toEqual({ status: 0, stderr: "", stdout: [
      `Saved evidence/${attemptId}/search-002.json. The outcome is match, and ripgrep searched 12 files.`,
      `The ID of the record is ${attemptId}-search-002. The record holds 5 of 5 matching lines.`,
      "src/billing/invoice.ts:26: export function formatLine(row: Row): string {",
      "src/legacy/exporter.ts:1: import { formatLine } from '../billing/invoice.js';",
      "src/legacy/exporter.ts:5:   return formatLine({ key: sku, value: cents });",
      "src/orders/orders.ts:1: import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';",
      "src/orders/orders.ts:8:     const label = formatLine({ key: sku, value: cents });",
    ].join("\n") + "\n" });
    const record = savedRecord<PassSearch>(run, "search-002.json");
    expect(schemas.compile({ $ref: "PassSearch.json" })(record)).toBe(true);
    expect({ id: record.id, attemptId: record.attemptId, hiddenFiles: record.scope.hiddenFiles }).toEqual({
      id: `${attemptId}-search-002`, attemptId, hiddenFiles: undefined });
  }, commandTimeout);

  test("makes the two checks of the comparison first", () => {
    const run = runs.copy("comparison collected");
    withoutCallGraph(run);
    expectRefusal(run, () => action(run, "search", "formatLine"),
      "Run call-graph finish before comparison search: run.yaml names no published call graph.");
  }, commandTimeout);
});

describe("comparison check", () => {
  // The reviewed packet names the public member Item for the group of Row, and cites the search record of the attempt (ticket L7).
  test("accepts the reviewed packet, which the contract accepts, at an absolute or a relative path, also with --all", () => {
    const run = runs.copy("comparison collected");
    expect(runs.packet().explanations.map(({ publicMember, searchRefs }) => [publicMember, searchRefs])).toEqual([
      [invoice("Item"), undefined], [undefined, [`${attemptId}-search-001`]]]);
    expect(schemas.compile({ $ref: "ComparisonReviewPacket.json" })(runs.packet())).toBe(true);
    const absolute = packetFile(runs.packet());
    for (const args of [[absolute], [relative(process.cwd(), absolute)], [absolute, "--all"]])
      expect(commandOutcome(run, () => action(run, "check", ...args)), args.join(" ")).toEqual({ status: 0, stdout: accepted,
        stderr: "", changedRun: false });
  }, commandTimeout);

  test("prints the problems of the checks in their order, ends with exit code 1, and saves nothing", () => {
    const run = runs.copy("comparison collected");
    const packet = runs.packet();
    const row = packet.explanations[0] as ComparisonPacketExplanation;
    expect(check(run, { ...packet, explanations: [{ ...row, selection: "wrong-owner", readRefs: [`${attemptId}-read-003`] }] }))
      .toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
        `The leak group ${attemptId}-leak-2 has no explanation, and no entry of notExplained names it.`,
        "The entry 1 of explanations has the selection wrong-owner and no owner.",
        `The entry 1 of explanations explains ${attemptId}-leak-1, and its read records do not hold the lines 15 to 18 of ` +
          "src/billing/invoice.ts.",
        `The entry 1 of explanations explains ${attemptId}-leak-1, and its read records hold no site of the group.`,
        // The entry keeps the public member Item of the reviewed packet (ticket L7).
        "The entry 1 of explanations has the selection wrong-owner, and it has a publicMember.",
      ].join("\n") + "\n" });
  }, commandTimeout);

  test("prints 20 problems and the number of the others, or each problem with the option --all", () => {
    const run = runs.copy("comparison collected");
    const packet = runs.packet();
    const groups = Array.from({ length: 22 }, (_, index) => `${attemptId}-leak-${index + 10}`);
    const changed = { ...packet, notExplained: [{ groups: [`${attemptId}-leak-3`, ...groups], reason: "None." }] };
    const lines = groups.map((group) => `The entry 1 of notExplained names ${group}, which is not a leak group of this attempt.`);
    expect(check(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: [...lines.slice(0, 20), "The packet has 2 more problems."].join("\n") + "\n" });
    expect(check(run, changed, "--all")).toEqual({ status: 1, stdout: "", changedRun: false, stderr: lines.join("\n") + "\n" });
  }, commandTimeout);

  // Ticket L7: checks 9 and 10, and the form of the two new fields.
  test.each<[string, () => ComparisonReviewPacket, string]>([
    ["interface-too-narrow with a public member", changedEntry(2, (entry) => ({ ...entry, publicMember: invoice("Item") })),
      "The entry 2 of explanations has the selection interface-too-narrow, and it has a publicMember."],
    ["a public member that the interface model does not have", changedEntry(1, (entry) => ({ ...entry,
      publicMember: invoice("nothing") })), `The entry 1 of explanations names the public member ${invoice("nothing")}, which is ` +
      "not a member of the interface model."],
    ["a public member with the class internal", changedEntry(1, (entry) => ({ ...entry, publicMember: invoice("formatLine") })),
      `The entry 1 of explanations names the public member ${invoice("formatLine")}, which has the class internal.`],
    ["a search reference that is not a search record of the attempt", changedEntry(2, (entry) => ({ ...entry,
      searchRefs: [`${attemptId}-search-001`, `${attemptId}-search-009`] })), `The entry 2 of explanations cites ` +
      `${attemptId}-search-009, which is not a search record of this attempt.`],
    ["an empty list of search references", changedEntry(2, (entry) => ({ ...entry, searchRefs: [] })), "The field searchRefs of " +
      "the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts."],
  ])("refuses a packet with %s, prints one problem and saves nothing", (_name, packet, problem) => {
    const run = runs.copy("comparison collected");
    expect(check(run, packet())).toEqual({ status: 1, stdout: "", changedRun: false, stderr: problem + "\n" });
  }, commandTimeout);

  // The interface model of this run gives loadStore the class unknown. The leak groups are those of the reviewed packet.
  test("reads the class of the public member from the frozen interface model, and names the class unknown", () => {
    const run = runs.unknownMemberRun(invoice("loadStore"));
    expect(action(run, "collect")).toMatchObject({ status: 0, stderr: "" });
    const packet = reviewedLeakPacket({ attemptId, snapshotRef: "snapshot-check" }, saveLeakReviewRecords(run, attemptId),
      { selection: "leak", explanation: leakReviewTexts.rowLeak, publicMember: invoice("loadStore") });
    expect(check(run, packet)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: "The entry 1 of explanations names the " +
      `public member ${invoice("loadStore")}, which has the class unknown.\n` });
  }, 120_000);

  test("refuses a packet that is not a regular file, and a packet that is not UTF-8 text", () => {
    const run = runs.copy("comparison collected");
    const folder = join(runs.scratch, "packets");
    expectRefusal(run, () => action(run, "check", folder), `The packet ${folder} is not a regular file.`);
    const path = packetFile("");
    writeFileSync(path, Buffer.from([0xff, 0xfe, 0x00]));
    expectRefusal(run, () => action(run, "check", path), `The packet ${path} is not UTF-8 text.`);
  }, commandTimeout);
});

describe("the records that comparison check needs", () => {
  test.each<[string, (run: StageOneRun) => void, string]>([
    ["has no comparison.json", (run) => rmSync(attemptFile(run, "comparison.json")),
      `Run comparison collect before comparison check: the attempt ${attemptId} has no comparison.json.`],
    ["has no leak-groups.json", (run) => rmSync(attemptFile(run, "leak-groups.json")),
      `Run comparison collect before comparison check: the attempt ${attemptId} has no leak-groups.json.`],
    ["has a leak-groups.json of another attempt", (run) => writeFileSync(attemptFile(run, "leak-groups.json"), JSON.stringify({
      ...savedRecord<Json>(run, "leak-groups.json"), attemptId: "comparison-002" })),
    `evidence/${attemptId}/leak-groups.json is not the review list of the attempt ${attemptId}.`],
    ["has a leak-groups.json that is not JSON", (run) => writeFileSync(attemptFile(run, "leak-groups.json"), "groups:\n"),
      `evidence/${attemptId}/leak-groups.json is not the review list of the attempt ${attemptId}.`],
    ["has a read-002.json of another file", (run) => writeFileSync(attemptFile(run, "read-002.json"), JSON.stringify({
      ...savedRecord<Json>(run, "read-002.json"), path: pdf })), `evidence/${attemptId}/read-002.json is not a read record of the ` +
      `attempt ${attemptId}.`],
    ["has a search-001.json of another attempt", (run) => writeFileSync(attemptFile(run, "search-001.json"), JSON.stringify({
      ...savedRecord<Json>(run, "search-001.json"), attemptId: "comparison-002" })), `evidence/${attemptId}/search-001.json is not ` +
      `a search record of the attempt ${attemptId}.`],
    ["has a search-002.json that is not JSON", (run) => writeFileSync(attemptFile(run, "search-002.json"), "matches:\n"),
      `evidence/${attemptId}/search-002.json is not a search record of the attempt ${attemptId}.`],
    ["is in a run whose interface model changed after the freeze", reformatModel, `The interface model ${interfaceModel} changed ` +
      "after the freeze of the model."],
    ["is in a run.yaml that names no published call graph", withoutCallGraph,
      "Run call-graph finish before comparison check: run.yaml names no published call graph."],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = runs.copy("comparison collected");
    change(run);
    expectRefusal(run, () => action(run, "check", packetFile(runs.packet())), message);
  }, commandTimeout);

  test("refuses a started attempt, which has no comparison.json", () => {
    const run = runs.copy("comparison started");
    expectRefusal(run, () => action(run, "check", packetFile(runs.packet())),
      `Run comparison collect before comparison check: the attempt ${attemptId} has no comparison.json.`);
  }, commandTimeout);

  test.each([[[]], [["--all"]], [["packet.yaml", "--every"]], [["one", "two", "--all"]]])(
    "refuses the arguments %p with the usage", (args: string[]) => {
      const run = runs.copy("comparison collected");
      expectRefusal(run, () => action(run, "check", ...args), comparisonUsage);
    }, commandTimeout);
});
