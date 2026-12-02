import { beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { Outline, PassRead } from "../../../src/generated/contracts.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import type { CommandResult } from "../../support/commands.ts";
import { completeStageOne, componentsUsage as usage, copyPassRun, editManifest, newPassRun } from "../../support/pass-run.ts";
import { changedCodeMessage } from "../../support/producer-record.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, StartedPassRun } from "../../support/started-pass-run.ts";

// components read (CR-006, tickets C1b and C8) on copies of one pass run of the seeded
// repository after components start: the saved read-NNN.json, its numbers, the output,
// a range that ends after the last line, and each refusal. A second pass run adds files
// that a read refuses or reads at its limits.
const runs = new StartedPassRun("components-001");
const { attemptId } = runs;
const ordersPath = "src/orders/orders.ts";
const orders = seededRepository[ordersPath] as string;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const readContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassRead.json" });
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const outcome = ({ status, stdout, stderr }: CommandResult): CommandResult => ({ status, stdout, stderr });
const components = (run: StageOneRun, ...args: string[]): CommandResult => runs.components(run, ...args);
const passRun = (): StageOneRun => runs.copy();
const attemptFolder = (run: StageOneRun): string => join(run.work, "evidence", attemptId);
const saved = <Saved>(run: StageOneRun, name: string): Saved =>
  JSON.parse(readFileSync(join(attemptFolder(run), name), "utf8")) as Saved;
// The lines first to last of a text with line feeds, each as "<number>: <text>".
const numbered = (text: string, first: number, last: number): string =>
  text.split("\n").slice(first - 1, last).map((line, index) => `${first + index}: ${line}`).join("\n");

describe("components read", () => {
  // Ticket C8: the output also has the ID of the record, the number of lines of the file and the numbered lines.
  test("saves read-001.json, which the contract accepts, with the numbered lines of the range, and prints its ID and text", () => {
    const run = passRun();
    expect(outcome(components(run, "read", ordersPath, "5", "14"))).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/read-001.json with lines 5 to 14 of ${ordersPath}.\n` +
        `The ID of the record is ${attemptId}-read-001. The file has 19 lines.\n${numbered(orders, 5, 14)}\n` });
    const text = readFileSync(join(attemptFolder(run), "read-001.json"), "utf8");
    const record = JSON.parse(text) as PassRead;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(readContract(record)).toBe(true);
    expect(record).toEqual({ formatVersion: 1, id: `${attemptId}-read-001`, attemptId, snapshotRef: "snapshot-check",
      path: ordersPath, sha256: sha256(orders), lines: [5, 14], totalLines: 19, text: numbered(orders, 5, 14) });
    expect(readdirSync(attemptFolder(run)).sort()).toEqual(["read-001.json", "start.json"]);
  }, commandTimeout);

  // Ticket C8 (finding F16 of evaluation E1 on Choom).
  test("ends a range that ends after the last line of the file at the last line, and names the lines that it read", () => {
    const run = passRun();
    const result = outcome(components(run, "read", ordersPath, "10", "400"));
    expect({ status: result.status, stderr: result.stderr, first: result.stdout.split("\n")[0] }).toEqual({ status: 0, stderr: "",
      first: `Saved evidence/${attemptId}/read-001.json with lines 10 to 19 of ${ordersPath}.` });
    expect(saved<PassRead>(run, "read-001.json")).toMatchObject({ lines: [10, 19], totalLines: 19, text: numbered(orders, 10, 19) });
  }, commandTimeout);

  test("reads the whole file without a range, also a file that is not source code", () => {
    const run = passRun();
    const readme = seededRepository["README.md"] as string;
    expect(components(run, "read", "README.md").status).toBe(0);
    expect(saved<PassRead>(run, "read-001.json")).toMatchObject({ path: "README.md", sha256: sha256(readme), lines: [1, 8],
      totalLines: 8, text: numbered(readme, 1, 8) });
  }, commandTimeout);

  test("counts the lines of each source file as the outline counts them, before and after collect", () => {
    const run = passRun();
    const sources = Object.keys(seededRepository).filter((path) => path.endsWith(".ts")).sort();
    expect(components(run, "read", ordersPath).status).toBe(0);
    expect(components(run, "collect").status).toBe(0);
    for (const path of sources.filter((source) => source !== ordersPath)) expect(components(run, "read", path).status).toBe(0);
    const reads = Object.fromEntries(sources.map((_, index) => saved<PassRead>(run, `read-${String(index + 1).padStart(3, "0")}.json`))
      .map((record) => [record.path, record.totalLines]));
    const outline = saved<Outline>(run, "outline.json");
    expect(reads).toEqual(Object.fromEntries(outline.files.map((file) => [file.path, file.lineCount])));
  }, commandTimeout);

  test("gives the reads and the searches their own numbers from 001, before and after collect", () => {
    const run = passRun();
    for (const args of [["read", ordersPath, "1", "4"], ["search", "formatLine"], ["collect"], ["read", ordersPath, "6", "14"],
      ["search", "InvoiceStore"]]) expect({ args, status: components(run, ...args).status }).toEqual({ args, status: 0 });
    expect(readdirSync(attemptFolder(run)).sort()).toEqual(["outline.json", "read-001.json", "read-002.json", "review-prompt.md",
      "scope.json", "search-001.json", "search-002.json", "start.json"]);
    expect(["read-001.json", "read-002.json", "search-001.json", "search-002.json"].map((name) => saved<PassRead>(run, name).id))
      .toEqual([`${attemptId}-read-001`, `${attemptId}-read-002`, `${attemptId}-search-001`, `${attemptId}-search-002`]);
    expect(saved<PassRead>(run, "read-002.json").lines).toEqual([6, 14]);
  }, commandTimeout);

  test.each<[string, string[], string]>([
    ["a path that the inventory does not list", ["src/missing.ts"], "The path src/missing.ts is not a regular file of the inventory."],
    ["a folder of the snapshot", ["src/orders"], "The path src/orders is not a regular file of the inventory."],
    ["a file of the run outside the snapshot", ["../run.yaml", "1", "1"], "The path ../run.yaml is not a regular file of the inventory."],
    ["a range that does not use line numbers", [ordersPath, "0", "19"],
      `The range 0 to 19 of ${ordersPath} does not use line numbers from 1.`],
    ["a range whose first line is after its last line", [ordersPath, "19", "1"],
      `The first line of the range 19 to 1 of ${ordersPath} (19 lines) is after its last line.`],
    // Ticket C8: a range that only ends after the last line is not refused.
    ["a range that is not in the file", [ordersPath, "20", "21"], `The range 20 to 21 is not in ${ordersPath} (19 lines).`],
  ])("refuses %s, and saves no file", (_name, args, message) => {
    const run = passRun();
    expectRefusal(run, () => components(run, "read", ...args), message);
  }, commandTimeout);

  test.each([[[]], [["src/orders/orders.ts", "1"]], [["src/orders/orders.ts", "1", "2", "3"]]])(
    "refuses the arguments %p with the usage", (args: string[]) => {
      const run = passRun();
      expectRefusal(run, () => components(run, "read", ...args), usage);
    }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string | ((run: StageOneRun) => string)]>([
    ["the attempt is not started", (run) => rmSync(attemptFolder(run), { recursive: true }), `The attempt ${attemptId} has no start.json.`],
    // The start record of the attempt names the call-graph command. Since ticket C4, call-graph start needs a frozen model.
    ["the attempt is an attempt of call-graph", (run) => {
      const path = join(attemptFolder(run), "start.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as object, command: "call-graph" }, null, 2) + "\n");
    }, `The attempt ${attemptId} is an attempt of call-graph, not of components.`],
    ["the run uses the six stages", (run) => editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest),
      "This run uses the six-stage workflow. components is a command of the pass workflow."],
    ["the producer code changed", (run) => {
      const path = join(run.work, "evidence/producer.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as object, codeDigest: "0".repeat(64) }));
    }, (run) => changedCodeMessage(run.work).trimEnd()],
    ["the inventory file changed", (run) => appendFileSync(join(run.work, "evidence/inventory.json"), " "),
      "The inventory evidence/inventory.json changed after components start."],
    ["the file changed after Stage 1", (run) => appendFileSync(join(run.work, "snapshot", ordersPath), "\n"),
      `The snapshot file ${ordersPath} changed after Stage 1.`],
  ])("refuses a read when %s, and saves no file", (_name, change, message) => {
    const run = passRun();
    change(run);
    expectRefusal(run, () => components(run, "read", ordersPath, "1", "19"), typeof message === "string" ? message : message(run));
  }, commandTimeout);
});

describe("the files of components read at its limits", () => {
  // The seeded repository with a file over 2 MiB, a file that is not UTF-8 text, a file of
  // 301 lines, a file of two lines whose numbered text is over 100 KiB, an empty file and a
  // file with a byte order mark.
  const extra: Record<string, string> = {
    "lib/large.ts": "// " + "x".repeat(2 * 1024 * 1024) + "\n",
    "lib/long.ts": Array.from({ length: 301 }, (_, index) => `export const value${index + 1} = ${index + 1};\n`).join(""),
    "lib/wide.ts": "// " + "x".repeat(100 * 1024) + "\nexport const wide = 1;\n",
    "lib/empty.ts": "",
    "lib/bom.ts": "﻿export const bom = 1;\r\n",
  };
  let limits: StageOneRun;

  beforeAll(() => {
    const folder = join(runs.scratch, "limits");
    mkdirSync(folder);
    const run = newPassRun(folder, { ...seededRepository, ...extra });
    writeFileSync(join(run.target, "lib/latin1.ts"), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
    limits = completeStageOne(run);
    expect(outcome(components(limits, "start")).status).toBe(0);
  }, 120_000);

  test.each<[string, string[], string]>([
    ["a file over 2 MiB", ["lib/large.ts", "1", "1"], "The file lib/large.ts is larger than 2 MiB."],
    ["a file that is not UTF-8 text", ["lib/latin1.ts"], "The file lib/latin1.ts is not UTF-8 text."],
    ["a whole file of 301 lines", ["lib/long.ts"], "The file lib/long.ts has 301 lines, so give a range of at most 300 lines."],
    ["a range of 301 lines", ["lib/long.ts", "1", "301"], "The range 1 to 301 of lib/long.ts (301 lines) has more than 300 lines."],
    ["a whole file whose numbered text is over 100 KiB", ["lib/wide.ts"],
      "The numbered text of lib/wide.ts (2 lines) is larger than 100 KiB, so give a smaller range."],
    ["a range whose numbered text is over 100 KiB", ["lib/wide.ts", "1", "2"],
      "The numbered text of the range 1 to 2 of lib/wide.ts (2 lines) is larger than 100 KiB."],
    ["an empty file", ["lib/empty.ts"], "The file lib/empty.ts has 0 lines, so it has no range to read."],
    // Ticket C8: the limits are for the lines that the action would read, and the refusal names these lines.
    ["a range that ends after the last line and reads 301 lines", ["lib/long.ts", "1", "1000"],
      "The range 1 to 301 of lib/long.ts (301 lines) has more than 300 lines."],
    ["a range that ends after the last line and reads a numbered text over 100 KiB", ["lib/wide.ts", "1", "9"],
      "The numbered text of the range 1 to 2 of lib/wide.ts (2 lines) is larger than 100 KiB."],
  ])("refuses %s, and saves no file", (_name, args, message) => {
    expectRefusal(limits, () => components(limits, "read", ...args), message);
  }, commandTimeout);

  test("reads 300 lines of a long file, a short range of a wide file, and a file with a byte order mark", () => {
    const run = copyPassRun(limits, join(runs.scratch, "limits-reads"));
    for (const args of [["lib/long.ts", "2", "301"], ["lib/wide.ts", "2", "2"], ["lib/bom.ts"]])
      expect({ args, status: components(run, "read", ...args).status }).toEqual({ args, status: 0 });
    expect(saved<PassRead>(run, "read-001.json")).toMatchObject({ lines: [2, 301], totalLines: 301,
      text: numbered(extra["lib/long.ts"] as string, 2, 301) });
    expect(saved<PassRead>(run, "read-002.json")).toMatchObject({ lines: [2, 2], totalLines: 2, text: "2: export const wide = 1;" });
    expect(saved<PassRead>(run, "read-003.json")).toMatchObject({ sha256: sha256(extra["lib/bom.ts"] as string), lines: [1, 1],
      totalLines: 1, text: "1: export const bom = 1;" });
  }, commandTimeout);

  // Ticket C8: 300 lines of a file of 301 lines, with a range that ends after the last line.
  test("reads the last 300 lines of a long file with a range that ends after the last line", () => {
    const run = copyPassRun(limits, join(runs.scratch, "limits-end"));
    expect(components(run, "read", "lib/long.ts", "2", "1000").status).toBe(0);
    expect(saved<PassRead>(run, "read-001.json")).toMatchObject({ lines: [2, 301], totalLines: 301,
      text: numbered(extra["lib/long.ts"] as string, 2, 301) });
  }, commandTimeout);
});
