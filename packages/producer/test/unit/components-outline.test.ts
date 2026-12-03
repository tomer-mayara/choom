import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as tsMorph from "ts-morph";
import { OutlineBuilder } from "../../src/components-outline.ts";
import type { Outline, OutlineDeclaration, OutlineFile, OutlineMember } from "../../src/generated/contracts.ts";
import type { SyntaxReader } from "../../src/snapshot-project.ts";
import { parseSnapshotText } from "../support/snapshot-files.ts";

// The outline builder of components collect (CR-006, tickets C1, C6 and C8) on files in
// memory. The syntax reader of each case parses the bytes of a file as the snapshot
// project does. Lines start at 1 and end at CRLF, CR and LF, as in the excerpts.
type Lines = [number, number];

const header = { attemptId: "components-001", snapshotRef: "snapshot-check",
  tool: { name: "parser", node: "v26.13.0", tsMorph: "28.0.0", typescript: "6.0.2", modules: {} } };
const largeSource = 2 * 1024 * 1024 + 1;
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const member = (name: string, kind: OutlineMember["kind"], lines: Lines, visibility: OutlineMember["visibility"] = "public",
  isStatic = false): OutlineMember => ({ name, kind, visibility, static: isStatic, lines });
const declaration = (name: string | null, kind: OutlineDeclaration["kind"], exportNames: string[], lines: Lines,
  members: OutlineMember[] = []): OutlineDeclaration => ({ name, kind, exportNames, lines, members });

// The outline of the files, each with its text or bytes, in an attempt that hides the
// paths of `hidden`. A file with only its size in the inventory, such as a large file,
// is a file that the builder must not read.
function outlineOf(contents: Record<string, string | Buffer | number>, limit?: number, hidden?: ReadonlySet<string>): Outline {
  const bytes = (path: string): Buffer => {
    const content = contents[path];
    if (typeof content === "number" || content === undefined) throw new Error("The builder read " + path);
    return Buffer.from(content);
  };
  const files = Object.entries(contents).map(([path, content]) => typeof content === "number"
    ? { path, kind: "file", bytes: content, sha256: "0".repeat(64) }
    : { path, kind: "file", bytes: bytes(path).length, sha256: sha256(bytes(path)) });
  const parse: SyntaxReader = (path, read) => read(parseSnapshotText(path, bytes(path), tsMorph));
  const builder = new OutlineBuilder({ ts: tsMorph.ts, parse, bytes: (file) => bytes(file.path) }, limit);
  return builder.outline(header, files, hidden);
}

function fileOf(text: string, path = "src/model.ts"): OutlineFile {
  const [file] = outlineOf({ [path]: text }).files;
  if (file === undefined) throw new Error("The outline has no entry for " + path);
  return file;
}

const declarationsOf = (lines: string[], path?: string): OutlineDeclaration[] => fileOf(lines.join("\n") + "\n", path).declarations;

describe("the declarations of a file", () => {
  test("lists each function declaration with its export name, without the comment above it", () => {
    expect(declarationsOf([
      "/** Greets. */",
      "export function greet(name: string): string;",
      "export function greet(name: string[]): string;",
      "export function greet(name: string | string[]): string {",
      "  return String(name);",
      "}",
      "function helper() {}",
      "export async function* stream() {}",
      "export declare function external(): void;",
    ])).toEqual([
      declaration("greet", "function", ["greet"], [2, 2]),
      declaration("greet", "function", ["greet"], [3, 3]),
      declaration("greet", "function", ["greet"], [4, 6]),
      declaration("helper", "function", [], [7, 7]),
      declaration("stream", "function", ["stream"], [8, 8]),
      declaration("external", "function", ["external"], [9, 9]),
    ]);
  });

  test("lists the constructor, methods, properties and accessors of a class with visibility and static", () => {
    expect(declarationsOf([
      "export abstract class Store<T> extends Base implements Saver {",
      "  static count = 0;",
      "  #rows: T[] = [];",
      "  protected readonly label: string;",
      "  private cache = new Map<string, T>();",
      "  [key: string]: unknown;",
      "  static { Store.count = 1; }",
      "  constructor(private readonly name: string, public size = 1, plain = 2) {",
      "    super();",
      "  }",
      "  get total(): number { return this.#rows.length; }",
      "  set total(value: number) {}",
      "  static create(): void {}",
      "  #flush(): void {}",
      "  protected abstract load(): T;",
      "  accessor mode = 'fast';",
      "  'quoted name'(): void {}",
      "}",
      "/** A decorated class. */",
      "@sealed",
      "export class Decorated {}",
    ])).toEqual([
      declaration("Store", "class", ["Store"], [1, 18], [
        member("count", "property", [2, 2], "public", true), member("#rows", "property", [3, 3], "private"),
        member("label", "property", [4, 4], "protected"), member("cache", "property", [5, 5], "private"),
        member("constructor", "constructor", [8, 10]), member("name", "property", [8, 8], "private"),
        member("size", "property", [8, 8]), member("total", "accessor", [11, 11]), member("total", "accessor", [12, 12]),
        member("create", "method", [13, 13], "public", true), member("#flush", "method", [14, 14], "private"),
        member("load", "method", [15, 15], "protected"), member("mode", "accessor", [16, 16]),
        member("'quoted name'", "method", [17, 17])]),
      declaration("Decorated", "class", ["Decorated"], [20, 21]),
    ]);
  });

  test("lists the members of an interface and an enum as public, and a type alias without members", () => {
    expect(declarationsOf([
      "export interface Shape {",
      "  readonly size: number;",
      "  area(): number;",
      "  get name(): string;",
      "  set name(value: string);",
      "  (scale: number): Shape;",
      "  new (): Shape;",
      "  [key: string]: unknown;",
      "}",
      "interface Local {}",
      "export type Size = number | 'big';",
      "type Pair = { left: number };",
      "export enum Status {",
      "  Open,",
      "  'In review' = 2,",
      "  Paid = Open + 5,",
      "}",
      "export const enum Mode { Fast }",
    ])).toEqual([
      declaration("Shape", "interface", ["Shape"], [1, 9], [member("size", "property", [2, 2]), member("area", "method", [3, 3]),
        member("name", "accessor", [4, 4]), member("name", "accessor", [5, 5])]),
      declaration("Local", "interface", [], [10, 10]),
      declaration("Size", "type", ["Size"], [11, 11]),
      declaration("Pair", "type", [], [12, 12]),
      declaration("Status", "enum", ["Status"], [13, 17], [member("Open", "property", [14, 14]),
        member("'In review'", "property", [15, 15]), member("Paid", "property", [16, 16])]),
      declaration("Mode", "enum", ["Mode"], [18, 18], [member("Fast", "property", [18, 18])]),
    ]);
  });

  test("lists each name of a variable statement, and the members of an object literal or a class value", () => {
    expect(declarationsOf([
      "export const first = 1, second = 2;",
      "let { a, b: [c, , d], ...rest } = source;",
      "export const api = {",
      "  version: 1,",
      "  start() {},",
      "  get ready() { return true; },",
      "  ...defaults,",
      "  helper,",
      "  ['computed' + 1]: 2,",
      "} as const;",
      "var counter = (({ value: 0 }));",
      "export const Shape = class { area() { return 1; } };",
    ])).toEqual([
      declaration("first", "variable", ["first"], [1, 1]),
      declaration("second", "variable", ["second"], [1, 1]),
      ...["a", "c", "d", "rest"].map((name) => declaration(name, "variable", [], [2, 2])),
      declaration("api", "variable", ["api"], [3, 10], [member("version", "property", [4, 4]), member("start", "method", [5, 5]),
        member("ready", "accessor", [6, 6]), member("helper", "property", [8, 8]), member("['computed' + 1]", "property", [9, 9])]),
      declaration("counter", "variable", [], [11, 11], [member("value", "property", [11, 11])]),
      declaration("Shape", "variable", ["Shape"], [12, 12], [member("area", "method", [12, 12])]),
    ]);
  });

  test("lists a namespace by its first name, and no global or module augmentation", () => {
    expect(declarationsOf([
      "export namespace Shapes {",
      "  export const unit = 1;",
      "}",
      "namespace Outer.Inner {}",
      "declare module 'external' {}",
      "declare global { interface Window { extra: 1 } }",
      "export declare namespace Types { interface Shape {} }",
    ])).toEqual([
      declaration("Shapes", "namespace", ["Shapes"], [1, 3]),
      declaration("Outer", "namespace", [], [4, 4]),
      declaration("Types", "namespace", ["Types"], [7, 7]),
    ]);
  });
});

describe("the exports of a file", () => {
  test.each<[string, string[], OutlineDeclaration[]]>([
    ["an anonymous function", ["export default function () {}"], [declaration(null, "function", ["default"], [1, 1])]],
    ["an anonymous class", ["export default class {", "  run() {}", "}"],
      [declaration(null, "class", ["default"], [1, 3], [member("run", "method", [2, 2])])]],
    ["a named function", ["export default function render() {}"], [declaration("render", "function", ["default"], [1, 1])]],
    ["a named class", ["export default class View {}"], [declaration("View", "class", ["default"], [1, 1])]],
    ["an interface", ["export default interface Props { title: string }"],
      [declaration("Props", "interface", ["default"], [1, 1], [member("title", "property", [1, 1])])]],
    ["a local variable", ["const app = { start() {} };", "export default app;"],
      [declaration("app", "variable", ["default"], [1, 1], [member("start", "method", [1, 1])])]],
    ["a local function in an export list", ["function run() {}", "export { run as default };"],
      [declaration("run", "function", ["default"], [1, 1])]],
    ["a value", ["export default 42;"], [declaration(null, "expression", ["default"], [1, 1])]],
    ["an arrow function", ["export default () => 1;"], [declaration(null, "expression", ["default"], [1, 1])]],
    ["an object literal", ["export default {", "  load() {},", "};"],
      [declaration(null, "expression", ["default"], [1, 3], [member("load", "method", [2, 2])])]],
    ["an imported name", ["import render from './render.js';", "", "export default render;"],
      [declaration(null, "expression", ["default"], [3, 3])]],
  ])("a default export of %s", (_name, lines, expected) => {
    expect(declarationsOf(lines)).toEqual(expected);
    expect(JSON.stringify(declarationsOf(lines))).not.toContain("./render.js");
  });

  test.each<[string, string[], OutlineDeclaration[]]>([
    ["a local class", ["class Api {}", "export = Api;"], [declaration("Api", "class", ["export="], [1, 1])]],
    ["an object literal", ["export = {", "  version: 1,", "};"],
      [declaration(null, "expression", ["export="], [1, 3], [member("version", "property", [2, 2])])]],
    ["a class expression", ["export = class {", "  #secret = 1;", "};"],
      [declaration(null, "expression", ["export="], [1, 3], [member("#secret", "property", [2, 2], "private")])]],
    ["an import alias", ["import base = require('./base.js');", "export = base;"],
      [declaration(null, "expression", ["export="], [2, 2])]],
  ])("export = of %s", (_name, lines, expected) => {
    expect(declarationsOf(lines)).toEqual(expected);
  });

  test("adds the names of export lists to each local declaration of the name, and leaves out imported names", () => {
    const lines = [
      "export { total as sum, total, Shape as default };",
      "function total() { return 1; }",
      "interface Shape {}",
      "class Shape {}",
      "export type { Shape as ShapeType };",
      "import { helper } from './helper.js';",
      "export { helper as tool };",
    ];
    expect(declarationsOf(lines)).toEqual([
      declaration("total", "function", ["sum", "total"], [2, 2]),
      declaration("Shape", "interface", ["default", "ShapeType"], [3, 3]),
      declaration("Shape", "class", ["default", "ShapeType"], [4, 4]),
    ]);
    for (const name of ["helper", "tool"]) expect(JSON.stringify(fileOf(lines.join("\n")))).not.toContain(name);
  });

  test("counts the export ... from statements and names none of their modules", () => {
    const file = fileOf([
      "export * from './a.js';",
      "export * as tools from './b.js';",
      "export { first, second as third } from './c.js';",
      "export type { Shape } from './d.js';",
      "export {};",
      "import './side-effect.js';",
      "import alias = require('./e.js');",
      "export import Unit = Shapes.unit;",
      "export const own = 1;",
    ].join("\n"));
    expect({ reExports: file.reExports, declarations: file.declarations })
      .toEqual({ reExports: 4, declarations: [declaration("own", "variable", ["own"], [9, 9])] });
    for (const name of [".js", "tools", "first", "third", "Shape", "alias", "Unit"]) expect(JSON.stringify(file)).not.toContain(name);
  });
});

describe("the files of the outline", () => {
  // The parser reports "Variable declaration expected." at = and at 1, and gives the missing name an empty text.
  test("counts the syntax errors of a file and keeps the declarations that the parser recovered", () => {
    const file = fileOf("export const = 1;\nexport function ok() {}\n");
    expect({ syntaxErrors: file.syntaxErrors, declarations: file.declarations })
      .toEqual({ syntaxErrors: 2, declarations: [declaration("ok", "function", ["ok"], [2, 2])] });
  });

  test("reads a JavaScript file and lists no require call and no module name", () => {
    const file = fileOf([
      "const fs = require('node:fs');",
      "class Reader {",
      "  constructor(path) { this.path = path; }",
      "  read() { return fs.readFileSync(this.path); }",
      "}",
      "function open(path) { return new Reader(path); }",
      "module.exports = { open, Reader };",
    ].join("\n"), "src/legacy.cjs");
    expect(file.declarations).toEqual([
      declaration("fs", "variable", [], [1, 1]),
      declaration("Reader", "class", [], [2, 5], [member("constructor", "constructor", [3, 3]), member("read", "method", [4, 4])]),
      declaration("open", "function", [], [6, 6]),
    ]);
    expect(JSON.stringify(file)).not.toContain("node:fs");
  });

  test.each<[string, string, number, Lines]>([
    ["CRLF", "export const value = {\r\n  item: 1,\r\n};\r\n", 3, [1, 3]],
    ["CR", "// note\rexport const value = 1;", 2, [2, 2]],
    ["U+2028, which does not end a line", "// one two\nexport const value = 1;\n", 2, [2, 2]],
    ["a byte order mark, which is not counted", "﻿export const value = 1;\n", 1, [1, 1]],
  ])("counts lines with %s as the excerpts do", (_name, text, lineCount, lines) => {
    const file = fileOf(text);
    expect({ lineCount: file.lineCount, lines: file.declarations[0]?.lines }).toEqual({ lineCount, lines });
  });

  test.each([["", 0], ["﻿", 0], ["\n", 1], ["export {}", 1], ["export {}\n\n", 2]])("a file of %p has %p lines",
    (text, lineCount) => {
      expect(fileOf(text as string).lineCount).toBe(lineCount as number);
    });

  test("lists the JavaScript and TypeScript files in path order with their inventory digest, and skips the files that it cannot read", () => {
    const outline = outlineOf({ "src/b.mjs": "export const b = 1;\n", "src/a.tsx": "export const A = () => <main />;\n",
      "README.md": "# Shop\n", "src/latin1.ts": Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]), "src/large.ts": largeSource,
      "src/types.d.ts": "export type Id = string;\n" });
    expect(outline.files.map(({ path, sha256: digest, declarations }) => [path, digest, declarations.map(({ name }) => name)]))
      .toEqual([["src/a.tsx", sha256(Buffer.from("export const A = () => <main />;\n")), ["A"]],
        ["src/b.mjs", sha256(Buffer.from("export const b = 1;\n")), ["b"]],
        ["src/types.d.ts", sha256(Buffer.from("export type Id = string;\n")), ["Id"]]]);
    expect(outline.skipped).toEqual([{ path: "src/large.ts", reason: "The file is larger than 2 MiB." },
      { path: "src/latin1.ts", reason: "The file is not UTF-8 text." }]);
  });

  test("skips the files after the declaration limit in path order", () => {
    const outline = outlineOf({ "src/d.js": "export const d = 1;\n", "src/b.ts": "export const b1 = 1, b2 = 2;\n",
      "src/a.ts": "export const a1 = 1, a2 = 2;\n", "src/c.ts": "export const c = 1;\n" }, 3);
    expect(outline.files.map(({ path }) => path)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(outline.skipped).toEqual(["src/c.ts", "src/d.js"].map((path) => ({ path,
      reason: "The outline already has 3 declarations." })));
    expect(outline.limits.join("\n")).toContain("after 3 declarations");
  });

  test("has the fields of the attempt and states its limits, with the default limit of 50,000 declarations", () => {
    const outline = outlineOf({ "src/a.ts": "export const a = 1;\n" });
    const { files: _files, limits, ...fields } = outline;
    expect(fields).toEqual({ formatVersion: 1, ...header, skipped: [] });
    expect(limits.join("\n")).toContain("after 50,000 declarations");
    expect(limits.every((limit) => limit.length > 0)).toBe(true);
  });
});

// Ticket C8 (finding F10 of evaluation E1 on Choom): the outline does not list a hidden file, in files or in skipped, so
// that no record of the worker names one.
describe("the outline of an attempt that hides files", () => {
  const skippedLimit = (outline: Outline): string | undefined => outline.limits.find((limit) => limit.startsWith("A file is skipped"));
  const skippedFiles = "A file is skipped when it is not UTF-8 text, when it is larger than 2 MiB, or when it comes after 3 " +
    "declarations in path order.";
  const hiddenLimit = "The attempt hides files. The outline does not list a hidden file.";

  // src/b.ts and src/large.ts have only their sizes: the builder must not read them.
  test("lists a hidden file neither in files nor in skipped, reads no hidden file and counts no declaration of it", () => {
    const outline = outlineOf({ "src/a.ts": "export const a1 = 1, a2 = 2;\n", "src/b.ts": 10, "src/c.ts": "export const c = 1;\n",
      "src/d.ts": "export const d = 1;\n", "src/large.ts": largeSource, "README.md": 7 }, 3,
    new Set(["src/b.ts", "src/large.ts", "README.md"]));
    expect(outline.files.map(({ path }) => path)).toEqual(["src/a.ts", "src/c.ts"]);
    expect(outline.skipped).toEqual([{ path: "src/d.ts", reason: "The outline already has 3 declarations." }]);
    for (const path of ["src/b.ts", "src/large.ts", "README.md"]) expect(JSON.stringify(outline)).not.toContain(path);
  });

  test("says in its limits that the attempt hides files, and keeps the limit of the skipped files", () => {
    const outline = outlineOf({ "src/a.ts": "export const a = 1;\n", "src/b.ts": 10 }, 3, new Set(["src/b.ts"]));
    expect(skippedLimit(outline)).toBe(skippedFiles);
    expect(outline.limits.at(-1)).toBe(hiddenLimit);
  });

  test("keeps the limits of an outline without hidden files", () => {
    const outline = outlineOf({ "src/a.ts": "export const a = 1;\n" }, 3, new Set());
    expect(skippedLimit(outline)).toBe(skippedFiles);
    expect(outline.limits).not.toContain(hiddenLimit);
  });
});
