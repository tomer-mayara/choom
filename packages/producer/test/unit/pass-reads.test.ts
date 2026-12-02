import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import type { PassHiddenPaths, PassRead, PassSearch, PassSearchMatch } from "../../src/generated/contracts.ts";
import { type LineRange, PassReads, type ReadAttempt, SourceRange } from "../../src/pass-reads.ts";
import { lineLookup } from "../../src/snapshot-project.ts";
import { ripgrepArgs, textSearchNotes } from "../../src/stage-3-text-search.ts";
import { toolsRoot, withScratch } from "../support/commands.ts";
import { writeFiles } from "../support/stage-1-run.ts";

// The read action of a pass command (CR-006, ticket C1b) on texts in memory: the
// rules of a range, and the numbers of the saved records. The attempt double holds
// the inventory and the bytes of each file, and keeps each record that the action saves.
// In an attempt that hides files (ticket C6), the read refuses a hidden path, and the
// search, with the ripgrep of this checkout, does not search a hidden file. Ticket C8
// ends a range at the last line of the file, prints the ID and the text of the record,
// and gives a hidden path the refusal of a path that the inventory does not have. Ticket
// I5: the search prints the ID of its record and each match of the record.
type Content = string | Buffer | number;

const path = "src/model.ts";
const kib100 = 100 * 1024;
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
// A text of `count` lines, each with a line feed at its end.
const linesOf = (count: number, line = (number: number): string => `line ${number}`): string =>
  Array.from({ length: count }, (_, index) => line(index + 1) + "\n").join("");
const rangeOf = (text: string, range?: LineRange): Pick<PassRead, "lines" | "totalLines" | "text"> =>
  new SourceRange(path, text).read(range);
const refusalOf = (text: string, range?: LineRange): string => {
  try {
    rangeOf(text, range);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("The range was not refused.");
};
// The line count of the outline: the line of the last character, or 0 for an empty text.
const outlineCount = (text: string): number => (text === "" ? 0 : lineLookup(text)(text.length - 1));

// An attempt double with the files of an inventory. A number is the size of a file that the read must not read. The
// double keeps each saved record as a value, and gives a copy of it as the value of a JSON file. Its start record has
// the hidden field `hidden` when it is given.
function attemptOf(contents: Record<string, Content>, saved = new Map<string, unknown>(), hidden?: PassHiddenPaths): ReadAttempt {
  const bytes = (file: string): Buffer => {
    const content = contents[file];
    if (typeof content === "number" || content === undefined) throw new Error("The read read " + file);
    return Buffer.from(content);
  };
  const files = Object.entries(contents).map(([file, content]) => typeof content === "number"
    ? { path: file, kind: "file", bytes: content, sha256: "0".repeat(64) }
    : { path: file, kind: "file", bytes: bytes(file).length, sha256: sha256(bytes(file)) });
  const start = { formatVersion: 1 as const, command: "components", attemptId: "components-001", runRef: "run-check",
    snapshotRef: "snapshot-check", inventoryRef: "inventory-001", inventorySha256: "0".repeat(64), startedAt: "2026-11-23T00:00:00.000Z",
    ...hidden && { hidden } };
  return {
    id: "components-001", work: "/run", tools: "/tools", folder: "evidence/components-001", snapshotRoot: "/run/snapshot",
    started: () => ({ start, files }),
    // The attempt is not published.
    refusePublished: () => undefined,
    snapshotBytes: (file) => bytes(file.path),
    registeredBytes: () => {
      throw new Error("The read reads no registered artifact.");
    },
    save: (name, record) => {
      if (saved.has(name)) throw Object.assign(new Error(`EEXIST: file already exists, open '${name}'`), { code: "EEXIST" });
      saved.set(name, record);
      return `evidence/components-001/${name}`;
    },
    names: () => [...saved.keys()].sort(),
    savedJson: (name) => (saved.has(name) ? structuredClone(saved.get(name)) : undefined),
  };
}

// The search of the text with the ripgrep of this checkout, in a run folder in the scratch folder: run.yaml names the
// capture exclusion rules, and the snapshot has the files of `contents`. Returns the message of the action, the saved
// search record, and the snapshot root of the search.
function searchedIn(contents: Record<string, string>, text: string, hides?: PassHiddenPaths):
  { message: string; record: PassSearch; root: string } {
  return withScratch((work) => {
    const root = join(work, "snapshot");
    writeFiles(root, contents);
    writeFileSync(join(work, "exclusions.txt"), ".git/\n");
    writeFileSync(join(work, "run.yaml"), stringify({ snapshot: { exclusions: "exclusions.txt" },
      artifacts: { "exclusions-001": { path: "exclusions.txt" } } }));
    const saved = new Map<string, unknown>();
    const attempt: ReadAttempt = { ...attemptOf(contents, saved, hides), work, tools: toolsRoot, snapshotRoot: root,
      registeredBytes: () => readFileSync(join(work, "exclusions.txt")) };
    const message = new PassReads(attempt).search([text]);
    return { message, record: saved.get("search-001.json") as PassSearch, root };
  });
}

describe("the range of a read", () => {
  test("reads the whole file without a range", () => {
    expect(rangeOf("const a = 1;\nconst b = 2;\n")).toEqual({ lines: [1, 2], totalLines: 2, text: "1: const a = 1;\n2: const b = 2;" });
  });

  test("numbers each line of a range from the first line of the range", () => {
    expect(rangeOf(linesOf(5), [2, 4])).toEqual({ lines: [2, 4], totalLines: 5, text: "2: line 2\n3: line 3\n4: line 4" });
  });

  test("reads the first line and the last line of a file alone", () => {
    expect(rangeOf(linesOf(5), [1, 1])).toEqual({ lines: [1, 1], totalLines: 5, text: "1: line 1" });
    expect(rangeOf(linesOf(5), [5, 5])).toEqual({ lines: [5, 5], totalLines: 5, text: "5: line 5" });
  });

  // Ticket C8 changed the second case: a range that ends after the last line now ends at the last line, but a range
  // whose first line is after the last line is still refused.
  test.each<[string, LineRange, string]>([
    ["a range after the last line", [6, 6], `The range 6 to 6 is not in ${path} (5 lines).`],
    ["a range that starts after the last line and ends after it", [6, 400], `The range 6 to 400 is not in ${path} (5 lines).`],
    ["a range whose first line is after its last line", [3, 2],
      `The first line of the range 3 to 2 of ${path} (5 lines) is after its last line.`],
  ])("refuses %s and names the number of lines", (_name, range, message) => {
    expect(refusalOf(linesOf(5), range)).toBe(message);
  });

  // Ticket C8 (finding F16 of evaluation E1 on Choom).
  test("ends a range that ends after the last line of the file at the last line", () => {
    expect(rangeOf(linesOf(5), [4, 7])).toEqual({ lines: [4, 5], totalLines: 5, text: "4: line 4\n5: line 5" });
    expect(rangeOf(linesOf(5), [5, 400])).toEqual({ lines: [5, 5], totalLines: 5, text: "5: line 5" });
    expect(rangeOf(linesOf(5), [1, Number.MAX_SAFE_INTEGER])).toMatchObject({ lines: [1, 5], totalLines: 5 });
  });

  // Ticket C8: the limits are for the lines that the action reads, and a refusal names these lines.
  test("applies the limits of 300 lines and of 100 KiB to the lines that it reads, and names these lines", () => {
    expect(rangeOf(linesOf(301), [2, 1000])).toMatchObject({ lines: [2, 301], totalLines: 301 });
    expect(refusalOf(linesOf(301), [1, 1000])).toBe(`The range 1 to 301 of ${path} (301 lines) has more than 300 lines.`);
    const wide = "x".repeat(kib100) + "\nshort\n";
    expect(rangeOf(wide, [2, 99])).toEqual({ lines: [2, 2], totalLines: 2, text: "2: short" });
    expect(refusalOf(wide, [1, 99])).toBe(`The numbered text of the range 1 to 2 of ${path} (2 lines) is larger than 100 KiB.`);
  });

  test("reads 300 lines and refuses a range of 301 lines", () => {
    const text = linesOf(301);
    expect(rangeOf(text, [1, 300])).toMatchObject({ lines: [1, 300], totalLines: 301 });
    expect(rangeOf(text, [2, 301]).text.split("\n")).toHaveLength(300);
    expect(refusalOf(text, [1, 301])).toBe(`The range 1 to 301 of ${path} (301 lines) has more than 300 lines.`);
  });

  test("reads a whole file of 300 lines and asks for a range in a whole file of 301 lines", () => {
    expect(rangeOf(linesOf(300))).toMatchObject({ lines: [1, 300], totalLines: 300 });
    expect(refusalOf(linesOf(301))).toBe(`The file ${path} has 301 lines, so give a range of at most 300 lines.`);
  });

  test("reads numbered text of 100 KiB and refuses one byte more", () => {
    // "1: " and the line feed between two lines count; "é" is two bytes of UTF-8.
    const fits = "x".repeat(kib100 - "1: ".length - "\n2: ".length - 2) + "\né\n";
    expect(Buffer.byteLength(rangeOf(fits).text)).toBe(kib100);
    expect(refusalOf("x" + fits)).toBe(`The numbered text of ${path} (2 lines) is larger than 100 KiB, so give a smaller range.`);
    expect(refusalOf("x" + fits, [1, 2])).toBe(`The numbered text of the range 1 to 2 of ${path} (2 lines) is larger than 100 KiB.`);
    expect(rangeOf("x" + fits, [2, 2])).toEqual({ lines: [2, 2], totalLines: 2, text: "2: é" });
  });

  test("refuses an empty file, with and without a range", () => {
    expect(refusalOf("")).toBe(`The file ${path} has 0 lines, so it has no range to read.`);
    expect(refusalOf("", [1, 1])).toBe(`The range 1 to 1 is not in ${path} (0 lines).`);
  });

  test.each<[string, string, number, string]>([
    ["LF", "a\nb\n", 2, "1: a\n2: b"],
    ["CRLF", "a\r\nb\r\n", 2, "1: a\n2: b"],
    ["CR", "a\rb", 2, "1: a\n2: b"],
    ["mixed line breaks and an empty last line", "a\r\n\rb\n\n", 4, "1: a\n2: \n3: b\n4: "],
    ["no line break at the end", "a\nb", 2, "1: a\n2: b"],
    ["one line break only", "\n", 1, "1: "],
    ["U+2028 and U+2029, which do not end a line", "a b c\n", 1, "1: a b c"],
  ])("counts the lines of a text with %s as the outline counts them", (_name, text, totalLines, numbered) => {
    expect(rangeOf(text)).toEqual({ lines: [1, totalLines], totalLines, text: numbered });
    expect(outlineCount(text)).toBe(totalLines);
  });
});

describe("the range that the command line gives", () => {
  test("is two line numbers from 1", () => {
    expect(SourceRange.requested(path, "1", "19")).toEqual([1, 19]);
    expect(SourceRange.requested(path, "300", "20")).toEqual([300, 20]);
  });

  test.each([["0", "5"], ["1", "-2"], ["a", "b"], ["1.5", "2"], ["01", "2"], ["1", ""], ["1", "9".repeat(20)]])(
    "refuses %p to %p", (first, last) => {
      expect(() => SourceRange.requested(path, first, last))
        .toThrow(`The range ${first} to ${last} of ${path} does not use line numbers from 1.`);
    });
});

describe("the read action", () => {
  const orders = "export class OrderService {\n  place(): void {}\n}\n";

  // Ticket C8: the output has the line of the saved record, the ID of the record with the number of lines of the file, and
  // the numbered lines, so that the worker does not open the record.
  test("saves read-001.json with the path, the digest, the lines, the line count and the text, and prints its ID and text", () => {
    const saved = new Map<string, unknown>();
    const message = new PassReads(attemptOf({ "src/orders.ts": orders }, saved)).read(["src/orders.ts", "1", "2"]);
    expect(message).toBe("Saved evidence/components-001/read-001.json with lines 1 to 2 of src/orders.ts.\n" +
      "The ID of the record is components-001-read-001. The file has 3 lines.\n1: export class OrderService {\n2:   place(): void {}");
    expect([...saved]).toEqual([["read-001.json", { formatVersion: 1, id: "components-001-read-001", attemptId: "components-001",
      snapshotRef: "snapshot-check", path: "src/orders.ts", sha256: sha256(Buffer.from(orders)), lines: [1, 2], totalLines: 3,
      text: "1: export class OrderService {\n2:   place(): void {}" }]]);
  });

  test("prints 1 line for a file of one line", () => {
    expect(new PassReads(attemptOf({ "src/one.ts": "export const one = 1;\n" })).read(["src/one.ts"]).split("\n").slice(1))
      .toEqual(["The ID of the record is components-001-read-001. The file has 1 line.", "1: export const one = 1;"]);
  });

  test("reads any file of the inventory, and the whole file without a range", () => {
    const saved = new Map<string, unknown>();
    new PassReads(attemptOf({ "README.md": "# Shop\n\nA shop.\n" }, saved)).read(["README.md"]);
    expect(saved.get("read-001.json")).toMatchObject({ path: "README.md", lines: [1, 3], totalLines: 3, text: "1: # Shop\n2: \n3: A shop." });
  });

  test("gives each read the next free number from 001", () => {
    const saved = new Map<string, unknown>([["read-002.json", {}]]);
    const reads = new PassReads(attemptOf({ "src/orders.ts": orders }, saved));
    const messages = [reads.read(["src/orders.ts", "1", "1"]), reads.read(["src/orders.ts", "2", "2"]), reads.read(["src/orders.ts"])];
    expect(messages.map((message) => message.split(" ")[1])).toEqual(["evidence/components-001/read-001.json",
      "evidence/components-001/read-003.json", "evidence/components-001/read-004.json"]);
    expect([1, 3, 4].map((number) => (saved.get(`read-00${number}.json`) as PassRead).id))
      .toEqual(["components-001-read-001", "components-001-read-003", "components-001-read-004"]);
  });

  // Ticket C8: the range 2 to 9 of this file is no longer refused, so the refused range starts after the last line.
  test("saves no record and uses no number for a refused read", () => {
    const saved = new Map<string, unknown>();
    const reads = new PassReads(attemptOf({ "src/orders.ts": orders }, saved));
    expect(() => reads.read(["src/orders.ts", "4", "9"])).toThrow("The range 4 to 9 is not in src/orders.ts (3 lines).");
    expect(saved.size).toBe(0);
    reads.read(["src/orders.ts", "2", "3"]);
    expect([...saved.keys()]).toEqual(["read-001.json"]);
  });

  test("saves and names the lines that it read when the range ends after the last line of the file", () => {
    const saved = new Map<string, unknown>();
    const message = new PassReads(attemptOf({ "src/orders.ts": orders }, saved)).read(["src/orders.ts", "2", "400"]);
    expect(message.split("\n")[0]).toBe("Saved evidence/components-001/read-001.json with lines 2 to 3 of src/orders.ts.");
    expect(saved.get("read-001.json")).toMatchObject({ lines: [2, 3], totalLines: 3, text: "2:   place(): void {}\n3: }" });
  });

  test("leaves out a byte order mark at the start of the file, as the parser does", () => {
    const saved = new Map<string, unknown>();
    const reads = new PassReads(attemptOf({ "src/bom.ts": "﻿export const a = 1;\r\n", "src/only-bom.ts": "﻿" }, saved));
    reads.read(["src/bom.ts"]);
    expect(saved.get("read-001.json")).toMatchObject({ lines: [1, 1], totalLines: 1, text: "1: export const a = 1;" });
    expect(() => reads.read(["src/only-bom.ts"])).toThrow("The file src/only-bom.ts has 0 lines, so it has no range to read.");
  });

  test.each<[string, Record<string, Content>, string[], string]>([
    ["a path that the inventory does not list", { "src/orders.ts": orders }, ["src/missing.ts"],
      "The path src/missing.ts is not a regular file of the inventory."],
    ["a folder", { "src/orders.ts": orders }, ["src"], "The path src is not a regular file of the inventory."],
    ["a path that is not written as the inventory writes it", { "src/orders.ts": orders }, ["./src/orders.ts", "1", "1"],
      "The path ./src/orders.ts is not a regular file of the inventory."],
    ["a file that is larger than 2 MiB, without reading it", { "src/large.ts": 2 * 1024 * 1024 + 1 }, ["src/large.ts", "1", "1"],
      "The file src/large.ts is larger than 2 MiB."],
    ["a file that is not UTF-8 text", { "src/latin1.ts": Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]) }, ["src/latin1.ts"],
      "The file src/latin1.ts is not UTF-8 text."],
    ["a range that does not use line numbers", { "src/orders.ts": orders }, ["src/orders.ts", "1", "x"],
      "The range 1 to x of src/orders.ts does not use line numbers from 1."],
    // Ticket C8: the action checks the path before the range.
    ["a path that the inventory does not list before a range that does not use line numbers", { "src/orders.ts": orders },
      ["src/missing.ts", "0", "x"], "The path src/missing.ts is not a regular file of the inventory."],
  ])("refuses %s", (_name, contents, args, message) => {
    const saved = new Map<string, unknown>();
    expect(() => new PassReads(attemptOf(contents, saved)).read(args)).toThrow(message);
    expect(saved.size).toBe(0);
  });
});

describe("the saved read records of an attempt", () => {
  const contents = { "src/orders.ts": "export class OrderService {\n  place(): void {}\n}\n", "README.md": "# Shop\n" };
  // An attempt with a read record of src/orders.ts, read-001, a read record of README.md, read-002, and two other records.
  function readAttempt(saved: Map<string, unknown>): { reads: PassReads; attempt: ReadAttempt } {
    const attempt = attemptOf(contents, saved);
    const reads = new PassReads(attempt);
    reads.read(["src/orders.ts", "1", "2"]);
    reads.read(["README.md"]);
    return { reads, attempt };
  }

  test("gives the path of each read record by its ID, and reads no other record", () => {
    const { reads, attempt } = readAttempt(new Map<string, unknown>([["search-001.json", {}], ["start.json", {}],
      ["read-01.json", {}]]));
    expect(reads.saved(attempt.started())).toEqual(new Map([["components-001-read-001", "src/orders.ts"],
      ["components-001-read-002", "README.md"]]));
  });

  // Ticket I4: the check of the interface packet compares the lines of a declaration with the lines of the read records.
  test("gives the path and the lines of each read record by its ID", () => {
    const { reads, attempt } = readAttempt(new Map<string, unknown>([["search-001.json", {}]]));
    expect(reads.ranges(attempt.started())).toEqual(new Map([["components-001-read-001", { path: "src/orders.ts", lines: [1, 2] }],
      ["components-001-read-002", { path: "README.md", lines: [1, 1] }]]));
  });

  test.each<[string, (record: PassRead) => unknown]>([
    ["another ID", (record) => ({ ...record, id: "components-001-read-009" })],
    ["another attempt", (record) => ({ ...record, attemptId: "components-002" })],
    ["another snapshot", (record) => ({ ...record, snapshotRef: "snapshot-other" })],
    ["a path that the inventory does not list", (record) => ({ ...record, path: "src/missing.ts" })],
    ["the path of another file", (record) => ({ ...record, path: "src/orders.ts" })],
    ["a field that the record does not have", (record) => ({ ...record, extra: true })],
    ["no text", ({ text: _text, ...record }) => record],
    ["a value that is not a record", () => "read"],
  ])("refuses a read-NNN.json with %s", (_name, change) => {
    const saved = new Map<string, unknown>();
    const { reads, attempt } = readAttempt(saved);
    saved.set("read-002.json", change(saved.get("read-002.json") as PassRead));
    expect(() => reads.saved(attempt.started()))
      .toThrow("evidence/components-001/read-002.json is not a read record of the attempt components-001.");
  });

  // The read action of an attempt that hides README.md cannot save read-002.json, so the record is not a record of the attempt.
  test("refuses a read record of a file that the attempt hides", () => {
    const saved = new Map<string, unknown>();
    readAttempt(saved);
    const hiding = attemptOf(contents, saved, { patterns: ["README.md"], paths: ["README.md"] });
    expect(() => new PassReads(hiding).saved(hiding.started()))
      .toThrow("evidence/components-001/read-002.json is not a read record of the attempt components-001.");
  });
});

// Ticket L7: the check of the leak review packet compares each search reference with the search records of the attempt.
describe("the saved search records of an attempt", () => {
  const contents = { "src/orders.ts": "export class OrderService {}\n", "README.md": "# Shop\nThe OrderService places orders.\n" };
  const refusal = "evidence/components-001/search-001.json is not a search record of the attempt components-001.";
  // The search record of OrderService that the search action saved with the ripgrep of this checkout: two matches.
  const { record } = searchedIn(contents, "OrderService");
  // An attempt of the files of `contents` whose files are the saved records, and the IDs of its search records.
  const searchIds = (saved: Record<string, unknown>, hidden?: PassHiddenPaths): Set<string> => {
    const attempt = attemptOf(contents, new Map(Object.entries(saved)), hidden);
    return new PassReads(attempt).searches(attempt.started());
  };

  test("gives the ID of each search record, and reads no other record", () => {
    expect(record.matches.map(({ path }) => path)).toEqual(["README.md", "src/orders.ts"]);
    expect(searchIds({ "search-001.json": record, "search-002.json": { ...record, id: "components-001-search-002" },
      "read-001.json": {}, "search-01.json": {}, "start.json": {} })).toEqual(new Set(["components-001-search-001",
      "components-001-search-002"]));
    expect(searchIds({})).toEqual(new Set());
  });

  test.each<[string, (saved: PassSearch) => unknown]>([
    ["another ID", (saved) => ({ ...saved, id: "components-001-search-009" })],
    ["another attempt", (saved) => ({ ...saved, attemptId: "components-002" })],
    ["another snapshot", (saved) => ({ ...saved, snapshotRef: "snapshot-other" })],
    ["another format version", (saved) => ({ ...saved, formatVersion: 2 })],
    ["a field that the record does not have", (saved) => ({ ...saved, extra: true })],
    ["no notes", ({ notes: _notes, ...saved }) => saved],
    ["a match of a file that the inventory does not list", (saved) => ({ ...saved, matches: [...saved.matches,
      { ...saved.matches[0], path: "src/missing.ts" }] })],
    ["a match with another SHA-256", (saved) => ({ ...saved, matches: [{ ...saved.matches[0], sha256: "0".repeat(64) }] })],
    ["matches that are not a list", (saved) => ({ ...saved, matches: {} })],
    ["a value that is not a record", () => "search"],
  ])("refuses a search-NNN.json with %s", (_name, change) => {
    expect(() => searchIds({ "search-001.json": change(record) })).toThrow(refusal);
  });

  // The search action of an attempt that hides README.md does not search it, so a record with a match of README.md is not a
  // record of the attempt.
  test("refuses a search record with a match of a file that the attempt hides", () => {
    expect(() => searchIds({ "search-001.json": record }, { patterns: ["README.md"], paths: ["README.md"] })).toThrow(refusal);
  });
});

describe("the read action in an attempt that hides files", () => {
  const hidden: PassHiddenPaths = { patterns: ["**/component.yaml"], paths: ["src/component.yaml"] };
  // The size of the hidden file only: the read must not read it.
  const contents = { "src/component.yaml": 40, "src/orders.ts": "export class OrderService {}\n" };

  // Ticket C8 (finding F10 of evaluation E1 on Choom): a hidden path and a path that the inventory does not have get one
  // sentence, so that a refusal does not show that a hidden file exists. The action checks the path before the range, so
  // the two cases give the same output also for a range that is wrong.
  test.each([[[]], [["1", "99"]], [["0", "x"]]])(
    "refuses the hidden path without a read, and a path that the inventory does not have, with one sentence for the range %p",
    (range: string[]) => {
      const saved = new Map<string, unknown>();
      const reads = new PassReads(attemptOf(contents, saved, hidden));
      for (const refused of ["src/component.yaml", "src/missing.yaml", "src"])
        expect(() => reads.read([refused, ...range])).toThrow(new Error(`The path ${refused} is not a regular file of the ` +
          "inventory, or this attempt hides it."));
      expect(saved.size).toBe(0);
    });

  test("reads a file that the attempt does not hide", () => {
    const saved = new Map<string, unknown>();
    new PassReads(attemptOf(contents, saved, hidden)).read(["src/orders.ts"]);
    expect(saved.get("read-001.json")).toMatchObject({ path: "src/orders.ts", lines: [1, 1] });
  });
});

describe("the search action in an attempt that hides files", () => {
  const hidden: PassHiddenPaths = { patterns: ["**/component.yaml"], paths: ["src/billing/component.yaml", "src/component.yaml"] };
  const contents = { "README.md": "The shop has a needle.\n", "src/billing/component.yaml": "kind: needle\n",
    "src/component.yaml": "kind: needle\n", "src/orders.ts": "export class OrderService {}\n" };

  // The note of a record of an attempt that hides files (ticket C7 added its second sentence).
  const hiddenNote = "ripgrep did not search the files that this attempt hides (scope.hiddenFiles), so the record has no match " +
    "and no number from a hidden file. tool.arguments does not list the exclusions that kept ripgrep from these files.";
  const searched = (text: string, hides?: PassHiddenPaths): ReturnType<typeof searchedIn> => searchedIn(contents, text, hides);

  // Ticket I5: the message has the line of the saved record, the line of the ID, and the match of README.md.
  test("does not search a hidden file, and saves the number of hidden files and one more note", () => {
    const { message, record, root } = searched("needle", hidden);
    expect(message).toBe("Saved evidence/components-001/search-001.json. The outcome is match, and ripgrep searched 2 files.\n" +
      "The ID of the record is components-001-search-001. The record holds 1 of 1 matching line.\n" +
      "README.md:1: The shop has a needle.");
    expect({ outcome: record.outcome, matchedLines: record.matchedLines, matches: record.matches.map(({ path }) => path),
      scope: { ...record.scope, captureExclusions: undefined } }).toEqual({ outcome: "match", matchedLines: 1, matches: ["README.md"],
      scope: { root: "snapshot", inventoryRef: "inventory-001", indexedRegularFiles: 2, searchedFiles: 2, symbolicLinks: 0,
        captureExclusions: undefined, hiddenFiles: 2 } });
    expect(Object.keys(record.scope).at(-1)).toBe("hiddenFiles");
    // ripgrep got one exclusion for each hidden path, but the record keeps the arguments of the search without them.
    expect(record.tool.arguments).toEqual(ripgrepArgs({ text: "needle", kind: "fixed-string" }, root));
    expect(record.notes).toEqual([...textSearchNotes, hiddenNote]);
  });

  // Ticket C7: the paths of the hidden files are not secret, but the record must not hand them to the worker.
  test("names no hidden path in any field of the record, and has the arguments of the same search without hidden files", () => {
    const hiding = searched("needle", hidden);
    const open = searched("needle");
    const text = JSON.stringify(hiding.record);
    for (const path of hidden.paths) expect(text).not.toContain(path);
    // Only the snapshot root differs between the two searches: it is the last argument, and each record names its own.
    expect(hiding.record.tool.arguments.slice(0, -1)).toEqual(open.record.tool.arguments.slice(0, -1));
    expect([hiding.record.tool.arguments.at(-1), open.record.tool.arguments.at(-1)]).toEqual([hiding.root, open.root]);
  });

  // Ticket I5: the action prints the matches of the record, and the record has no match of a hidden file.
  test("prints no line of a hidden file, and prints the lines of the same files in an attempt that hides no file", () => {
    const hiding = searched("needle", hidden);
    const open = searched("needle");
    for (const path of hidden.paths) expect(hiding.message).not.toContain(path);
    expect(hiding.message.split("\n").slice(2)).toEqual(["README.md:1: The shop has a needle."]);
    expect(open.message.split("\n").slice(1)).toEqual(["The ID of the record is components-001-search-001. The record holds 3 " +
      "of 3 matching lines.", "README.md:1: The shop has a needle.", "src/billing/component.yaml:1: kind: needle",
    "src/component.yaml:1: kind: needle"]);
  });

  test("gives no match for a text that only a hidden file holds", () => {
    expect(searched("kind: needle", hidden).record).toMatchObject({ outcome: "no-match", matchedLines: 0, matches: [],
      scope: { searchedFiles: 2, hiddenFiles: 2 } });
  });

  test("keeps the fields of a search record in an attempt that hides no file", () => {
    const { record } = searched("kind: needle");
    expect({ outcome: record.outcome, files: record.matches.map(({ path }) => path), notes: record.notes })
      .toEqual({ outcome: "match", files: ["src/billing/component.yaml", "src/component.yaml"], notes: textSearchNotes });
    expect(Object.keys(record.scope)).toEqual(["root", "inventoryRef", "indexedRegularFiles", "searchedFiles", "symbolicLinks",
      "captureExclusions"]);
    expect(record.tool.arguments.filter((argument) => argument.startsWith("--glob"))).toEqual([]);
  });
});

// Ticket I5 (finding F35 of evaluation E4): after the line of the saved record, the search action prints the ID of the
// record with the number of its matches and of the matching lines that ripgrep reported, and then one line for each match
// of the record, so that the worker does not open the record.
describe("the lines that the search action prints", () => {
  const id = "components-001-search-001";
  const match = (path: string, line: number, text: string): PassSearchMatch =>
    ({ path, sha256: "0".repeat(64), line, text, truncated: false, validUtf8: true });
  const holds = (count: number, total: number): string =>
    `The ID of the record is ${id}. The record holds ${count} of ${total} matching ${total === 1 ? "line" : "lines"}.`;

  test("prints the ID of the record and no other line for a search without a match", () => {
    expect(PassReads.searchLines({ id, matchedLines: 0, matches: [] }))
      .toEqual(["The ID of the record is components-001-search-001. The record holds 0 of 0 matching lines."]);
  });

  test("ends the sentence with 1 matching line for one matching line", () => {
    expect(PassReads.searchLines({ id, matchedLines: 1, matches: [match("src/orders.ts", 7, "  formatLine(row);")] })).toEqual([
      "The ID of the record is components-001-search-001. The record holds 1 of 1 matching line.",
      "src/orders.ts:7:   formatLine(row);"]);
  });

  test("prints one line for each match in the order of the record: the path, the line number and the text", () => {
    const matches = [match("src/b.ts", 9, "b9"), match("src/a.ts", 12, "a: 12"), match("src/a.ts", 3, ""), match("README.md", 1, "r1")];
    expect(PassReads.searchLines({ id, matchedLines: 4, matches })).toEqual([holds(4, 4), "src/b.ts:9: b9", "src/a.ts:12: a: 12",
      "src/a.ts:3: ", "README.md:1: r1"]);
  });

  test("prints a text of 240 characters, and the first 240 characters of a text of 241 characters with three dots", () => {
    const matches = [match("src/a.ts", 1, "a".repeat(240)), match("src/a.ts", 2, "b".repeat(240) + "c")];
    expect(PassReads.searchLines({ id, matchedLines: 2, matches }).slice(1))
      .toEqual([`src/a.ts:1: ${"a".repeat(240)}`, `src/a.ts:2: ${"b".repeat(240)}...`]);
  });

  // A character is a code point, as in the check of a packet: U+1F600 is two UTF-16 code units, and the cut does not split it.
  test("counts the characters of a text as code points", () => {
    const smile = "\u{1F600}";
    const matches = [match("src/a.ts", 1, smile.repeat(240)), match("src/a.ts", 2, smile.repeat(241))];
    expect(PassReads.searchLines({ id, matchedLines: 2, matches }).slice(1))
      .toEqual([`src/a.ts:1: ${smile.repeat(240)}`, `src/a.ts:2: ${smile.repeat(240)}...`]);
  });

  // The record keeps at most 200 matches, so the number of matches of the record can be smaller than the number of matching lines.
  test("gives the number of matches of the record and the number of matching lines when the record does not hold each line", () => {
    const matches = Array.from({ length: 200 }, (_, index) => match("src/many.ts", index + 1, "needle"));
    const lines = PassReads.searchLines({ id, matchedLines: 230, matches });
    expect([lines[0], lines.length, lines.at(-1)]).toEqual([holds(200, 230), 201, "src/many.ts:200: needle"]);
  });

  // ripgrep stops each file at 20 matching lines, and the record keeps the first 200 matches: 10 of the 11 files.
  test("prints the 200 matches of a real search that reports 220 matching lines", () => {
    const files = Array.from({ length: 11 }, (_, index) => `src/file-${String(index + 1).padStart(2, "0")}.ts`);
    const { message, record } = searchedIn(Object.fromEntries(files.map((file) => [file, "needle\n".repeat(20)])), "needle");
    expect({ outcome: record.outcome, matchedLines: record.matchedLines, matches: record.matches.length })
      .toEqual({ outcome: "truncated", matchedLines: 220, matches: 200 });
    expect(message.split("\n")).toEqual(["Saved evidence/components-001/search-001.json. The outcome is truncated, and ripgrep " +
      "searched 11 files.", holds(200, 220), ...files.slice(0, 10).flatMap((file) =>
      Array.from({ length: 20 }, (_, index) => `${file}:${index + 1}: needle`))]);
  });
});

describe("the arguments of the read actions", () => {
  test.each<[string, string[], boolean]>([
    ["read", ["src/a.ts"], true],
    ["read", ["src/a.ts", "1", "2"], true],
    ["read", [], false],
    ["read", ["src/a.ts", "1"], false],
    ["read", ["src/a.ts", "1", "2", "3"], false],
    ["search", ["formatLine"], true],
    ["search", ["format(Line)?", "--pattern"], true],
    ["search", ["--pattern"], true],
    ["search", [], false],
    ["search", ["formatLine", "--other"], false],
    ["search", ["formatLine", "--pattern", "--pattern"], false],
    ["collect", [], false],
  ])("%s %p is %p", (action, args, accepted) => {
    expect(PassReads.accepts(action, args)).toBe(accepted);
  });
});
