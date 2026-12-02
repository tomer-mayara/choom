import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { rgPath } from "@vscode/ripgrep";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { PassSearch, PassSearchMatch } from "../../../src/generated/contracts.ts";
import { captureExclusionRules } from "../../../src/stage-1-exclusions.ts";
import { textSearchLimits, textSearchNotes } from "../../../src/stage-3-text-search.ts";
import { seededRepository } from "../../fixtures/passes/seeded-repository.ts";
import { type CommandResult, toolsRoot } from "../../support/commands.ts";
import { componentsUsage as usage, editManifest } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal, StartedPassRun } from "../../support/started-pass-run.ts";

// components search (CR-006, ticket C1b) on copies of one pass run of the seeded
// repository after components start, with the ripgrep program of this checkout: the
// saved search-NNN.json, its outcomes, and each refusal. The query, the arguments, the
// scope, the limits and the notes are those of the Stage 3 text search. Ticket I5: the
// output has the ID of the record and each match of the record.
type Json = Record<string, unknown>;

const runs = new StartedPassRun("components-001");
const { attemptId } = runs;
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const searchContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "PassSearch.json" });
const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");
const search = (run: StageOneRun, ...args: string[]): CommandResult => runs.components(run, "search", ...args);
const passRun = (): StageOneRun => runs.copy();
const attemptFolder = (run: StageOneRun): string => join(run.work, "evidence", attemptId);
const saved = (run: StageOneRun, name = "search-001.json"): PassSearch =>
  JSON.parse(readFileSync(join(attemptFolder(run), name), "utf8")) as PassSearch;
const regularFiles = Object.keys(seededRepository).length;

// The matches of a fixed text in the seeded repository, in the order of the paths and the lines.
function matchesOf(text: string): PassSearchMatch[] {
  return Object.keys(seededRepository).sort().flatMap((path) => {
    const source = seededRepository[path] as string;
    return source.split("\n").flatMap((line, index) => line.includes(text)
      ? [{ path, sha256: sha256(source), line: index + 1, text: line, truncated: false, validUtf8: true }] : []);
  });
}

describe("components search", () => {
  // Ticket I5: the output is the example of pass-records.md.
  test("prints the ID of the record and each match of the record, in the order of the record", () => {
    const run = passRun();
    expect(search(run, "formatLine")).toEqual({ status: 0, stderr: "", stdout: [
      "Saved evidence/components-001/search-001.json. The outcome is match, and ripgrep searched 12 files.",
      "The ID of the record is components-001-search-001. The record holds 5 of 5 matching lines.",
      "src/billing/invoice.ts:26: export function formatLine(row: Row): string {",
      "src/legacy/exporter.ts:1: import { formatLine } from '../billing/invoice.js';",
      "src/legacy/exporter.ts:5:   return formatLine({ key: sku, value: cents });",
      "src/orders/orders.ts:1: import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';",
      "src/orders/orders.ts:8:     const label = formatLine({ key: sku, value: cents });",
    ].join("\n") + "\n" });
    expect(saved(run).matches.map(({ path, line, text }) => `${path}:${line}: ${text}`))
      .toEqual(matchesOf("formatLine").map(({ path, line, text }) => `${path}:${line}: ${text}`));
  }, commandTimeout);

  test("saves search-001.json, which the contract accepts, with the matches and their files, and no raw output", () => {
    const run = passRun();
    const result = search(run, "formatLine");
    expect({ ...result, stdout: result.stdout.split("\n")[0] }).toEqual({ status: 0, stderr: "",
      stdout: `Saved evidence/${attemptId}/search-001.json. The outcome is match, and ripgrep searched ${regularFiles} files.` });
    const text = readFileSync(join(attemptFolder(run), "search-001.json"), "utf8");
    const record = JSON.parse(text) as PassSearch;
    expect(text).toBe(JSON.stringify(record, null, 2) + "\n");
    expect(searchContract(record)).toBe(true);
    const exclusions = readFileSync(join(run.work, "exclusions.txt"));
    const matches = matchesOf("formatLine");
    expect(record).toEqual({
      formatVersion: 1, id: `${attemptId}-search-001`, attemptId, snapshotRef: "snapshot-check",
      query: { text: "formatLine", kind: "fixed-string" }, outcome: "match",
      tool: { name: "ripgrep", version: "ripgrep 15.0.0 (rev 3a612f88b8)", program: relative(join(toolsRoot, "node_modules"), rgPath),
        sha256: sha256(readFileSync(rgPath)), arguments: ["--no-config", "--json", "--hidden", "--no-ignore", "--no-follow",
          "--no-search-zip", "--case-sensitive", "--line-number", "--sort=path", "--max-count=20", "--fixed-strings",
          "--regexp=formatLine", "--", join(run.work, "snapshot")], removedEnvironment: ["RIPGREP_CONFIG_PATH"], exitCode: 0 },
      scope: { root: "snapshot", inventoryRef: "inventory-001", indexedRegularFiles: regularFiles, searchedFiles: regularFiles,
        symbolicLinks: 0, captureExclusions: { ref: "exclusions-001", path: "exclusions.txt", sha256: sha256(exclusions),
          rules: captureExclusionRules(exclusions.toString("utf8")) } },
      limits: textSearchLimits, matchedLines: matches.length, matches, filesAtMatchLimit: [], notes: textSearchNotes,
    });
    expect([...new Set(matches.map(({ path }) => path))]).toEqual(["src/billing/invoice.ts", "src/legacy/exporter.ts",
      "src/orders/orders.ts"]);
    expect(readdirSync(attemptFolder(run)).sort()).toEqual(["search-001.json", "start.json"]);
  }, commandTimeout);

  // Ticket I5: a search without a match prints the line of the saved record and the line of the ID, and no other line.
  test("saves a search with no match, with the searched scope, and prints the ID of the record", () => {
    const run = passRun();
    expect(search(run, "notInTheShop").stdout).toBe(`Saved evidence/${attemptId}/search-001.json. ` +
      `The outcome is no-match, and ripgrep searched ${regularFiles} files.\n` +
      `The ID of the record is ${attemptId}-search-001. The record holds 0 of 0 matching lines.\n`);
    const record = saved(run);
    expect(searchContract(record)).toBe(true);
    expect(record).toMatchObject({ query: { text: "notInTheShop", kind: "fixed-string" }, outcome: "no-match", matchedLines: 0,
      matches: [], filesAtMatchLimit: [], tool: { exitCode: 1 }, scope: { searchedFiles: regularFiles } });
  }, commandTimeout);

  test("reads the text as a ripgrep pattern only after --pattern", () => {
    const run = passRun();
    expect(search(run, "^export (async )?function (create|load)", "--pattern").status).toBe(0);
    expect(search(run, "^export (async )?function (create|load)").status).toBe(0);
    const pattern = saved(run, "search-001.json");
    expect(searchContract(pattern)).toBe(true);
    expect(pattern).toMatchObject({ query: { text: "^export (async )?function (create|load)", kind: "pattern" }, outcome: "match",
      matches: [...matchesOf("export function createInvoice"), ...matchesOf("export async function loadStore")] });
    expect(pattern.tool.arguments).not.toContain("--fixed-strings");
    expect(saved(run, "search-002.json")).toMatchObject({ query: { kind: "fixed-string" }, outcome: "no-match" });
  }, commandTimeout);

  test("keeps at most 20 matching lines of a file and marks the search truncated", () => {
    const run = passRun();
    expect(search(run, "^", "--pattern").status).toBe(0);
    const record = saved(run);
    expect(searchContract(record)).toBe(true);
    const invoice = record.matches.filter(({ path }) => path === "src/billing/invoice.ts").map(({ line }) => line);
    expect({ outcome: record.outcome, invoice, atLimit: record.filesAtMatchLimit.includes("src/billing/invoice.ts") })
      .toEqual({ outcome: "truncated", invoice: Array.from({ length: 20 }, (_, index) => index + 1), atLimit: true });
  }, commandTimeout);

  test.each<[string, string[], string]>([
    ["a text with a control character", ["format\tLine"],
      "Use a search text of 1 to 1000 characters without line breaks or other control characters."],
    ["a pattern that ripgrep cannot read", ["a(b", "--pattern"],
      "Ripgrep failed with exit code 2: rg: regex parse error:\n    (?:a(b)\n    ^\nerror: unclosed group"],
  ])("refuses %s, and saves no file", (_name, args, message) => {
    const run = passRun();
    expectRefusal(run, () => search(run, ...args), message);
  }, commandTimeout);

  test.each([[[]], [["formatLine", "--other"]], [["formatLine", "--pattern", "x"]]])("refuses the arguments %p with the usage",
    (args: string[]) => {
      const run = passRun();
      expectRefusal(run, () => search(run, ...args), usage);
    }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string, string]>([
    ["the attempt is not started", (run) => rmSync(attemptFolder(run), { recursive: true }), "formatLine",
      `The attempt ${attemptId} has no start.json.`],
    // The start record of the attempt names the call-graph command. Since ticket C4, call-graph start needs a frozen model.
    ["the attempt is an attempt of call-graph", (run) => {
      const path = join(attemptFolder(run), "start.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as object, command: "call-graph" }, null, 2) + "\n");
    }, "formatLine", `The attempt ${attemptId} is an attempt of call-graph, not of components.`],
    ["the snapshot has a file with a match that the inventory does not list",
      (run) => writeFileSync(join(run.work, "snapshot/extra.txt"), "formatLine\n"), "formatLine",
      "Ripgrep matched a path that is not an indexed regular file: extra.txt"],
    ["the snapshot has a file without a match that the inventory does not list",
      (run) => writeFileSync(join(run.work, "snapshot/extra.txt"), "x\n"), "notInTheShop",
      `Ripgrep searched ${regularFiles + 1} files, but the inventory lists ${regularFiles} regular files. ` +
        "The snapshot does not match its inventory."],
    ["an indexed file changed after Stage 1", (run) => appendFileSync(join(run.work, "snapshot/src/orders/orders.ts"), "\n"),
      "notInTheShop", "The snapshot file src/orders/orders.ts changed after Stage 1."],
    ["run.yaml names no capture exclusion rules", (run) => editManifest(run, (manifest) => {
      const { exclusions: _exclusions, ...snapshot } = manifest.snapshot as Json;
      return { ...manifest, snapshot };
    }), "formatLine", "The run names no registered capture exclusion rules (snapshot.exclusions in run.yaml)."],
    ["the capture exclusion rules changed", (run) => appendFileSync(join(run.work, "exclusions.txt"), "*.log\n"), "formatLine",
      "The artifact exclusions-001 (exclusions.txt) does not have the SHA-256 that run.yaml registers."],
  ])("refuses a search when %s, and saves no file", (_name, change, text, message) => {
    const run = passRun();
    change(run);
    expectRefusal(run, () => search(run, text), message);
  }, commandTimeout);
});
