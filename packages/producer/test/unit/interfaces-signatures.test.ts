import { describe, expect, test } from "bun:test";
import { type PassFiles } from "../support/snapshot-files.ts";
import { allMembers, nameOf, surfaceOf } from "../support/surface-snapshot.ts";

// The signatures of the surface inventory (CR-006, ticket I1), from the builder of
// interfaces collect on small snapshots in a scratch folder. A function, a method or an
// accessor has the text of its source with each run of white space as one space. Each other
// declaration has null. Each case has one row of the table of pass-records.md.

// Each member of the files as its name and the signature of each of its declarations. The component billing owns each file.
function signatures(files: PassFiles): [string, (string | null)[]][] {
  return allMembers(surfaceOf(files, { billing: Object.keys(files) }))
    .map((member) => [nameOf(member), member.declarations.map(({ signature }) => signature)]);
}
const of = (text: string): [string, (string | null)[]][] => signatures({ "src/billing/store.ts": text });

describe("the signature of a function or a method with a name", () => {
  test("is the text from its name to the end of its return type, or of its parameters, without the words before the name", () => {
    expect(of([
      "export interface Invoice {",
      "  id: string;",
      "}",
      "export function createInvoice(id: string, items: string[]): Invoice {",
      "  return { id: id + items.length };",
      "}",
      "export function refund(id: string) {",
      "  return id;",
      "}",
      "export async function loadStore(): Promise<Store> {",
      "  return new Store();",
      "}",
      "export function first<T extends object>(items: T[]): T | undefined {",
      "  return items[0];",
      "}",
      "export class Store {",
      "  async save(invoice: Invoice): Promise<void> {}",
      "  static open(): Store {",
      "    return new Store();",
      "  }",
      "  optional?(): void {}",
      "  *rows(): Generator<number> {}",
      "}",
      "export interface Saver {",
      "  save?(row: number): void;",
      "}",
      "",
    ].join("\n"))).toEqual([
      ["Invoice", [null]], ["Invoice.id", [null]],
      ["createInvoice", ["createInvoice(id: string, items: string[]): Invoice"]],
      ["refund", ["refund(id: string)"]],
      ["loadStore", ["loadStore(): Promise<Store>"]],
      ["first", ["first<T extends object>(items: T[]): T | undefined"]],
      ["Store", [null]],
      ["Store.save", ["save(invoice: Invoice): Promise<void>"]],
      ["Store.open", ["open(): Store"]],
      ["Store.optional", ["optional?(): void"]],
      ["Store.rows", ["rows(): Generator<number>"]],
      ["Saver", [null]],
      ["Saver.save", ["save?(row: number): void"]],
    ]);
  });

  test("has one signature for each overload, and each run of white space of a signature on several lines is one space", () => {
    expect(of([
      "export function parse(text: string): number;",
      "export function parse(text: number): number;",
      "export function parse(text: unknown): number {",
      "  return Number(text);",
      "}",
      "export function place(",
      "  id: string,",
      "\titems: string[],",
      "): Promise<",
      "  number",
      "> {",
      "  return Promise.resolve(items.length + id.length);",
      "}",
      "export class Reader {",
      "  read(text: string): string;",
      "  read(text: number): string;",
      "  read(text: unknown): string {",
      "    return String(text);",
      "  }",
      "}",
      "",
    ].join("\n"))).toEqual([
      ["parse", ["parse(text: string): number", "parse(text: number): number", "parse(text: unknown): number"]],
      ["place", ["place( id: string, items: string[], ): Promise< number >"]],
      ["Reader", [null]],
      ["Reader.read", ["read(text: string): string", "read(text: number): string", "read(text: unknown): string"]],
    ]);
  });
});

describe("the signature of a variable or a property whose value is a function", () => {
  test("is its name, then the text of the function from its type parameters or its parameters, and one parameter gets parentheses",
    () => {
      expect(of([
        "export const add = async <T,>(a: T, b: T): Promise<T> => a ?? b;",
        "export const inc = (x => x + 1) as (x: number) => number;",
        "export const twice = function named(n: number): number {",
        "  return n * 2;",
        "};",
        "export const api = {",
        "  load: (id: string) => id,",
        "  run() {},",
        "};",
        "export class Handler {",
        "  handle = (event: string): void => {};",
        "}",
        "",
      ].join("\n"))).toEqual([
        ["add", ["add<T,>(a: T, b: T): Promise<T>"]],
        ["inc", ["inc(x)"]],
        ["twice", ["twice(n: number): number"]],
        ["api", [null]], ["api.load", ["load(id: string)"]], ["api.run", ["run()"]],
        ["Handler", [null]], ["Handler.handle", ["handle(event: string): void"]],
      ]);
    });
});

describe("the signature of an accessor and of a default export", () => {
  test("is get or set, then the text from the name of an accessor", () => {
    expect(of([
      "export class Counter {",
      "  static get level(): number {",
      "    return 1;",
      "  }",
      "  get size(): number {",
      "    return 0;",
      "  }",
      "  set size(value: number) {}",
      "}",
      "",
    ].join("\n"))).toEqual([["Counter", [null]], ["Counter.level", ["get level(): number"]],
      ["Counter.size", ["get size(): number", "set size(value: number)"]]]);
  });

  test("is default, then the text of the function, for a default export of a function without a name", () => {
    expect(signatures({
      "src/billing/a.ts": "export default async function <T>(value: T): Promise<T> {\n  return value;\n}\n",
      "src/billing/b.ts": "export default (value: number) => value;\n",
    })).toEqual([["default", ["default<T>(value: T): Promise<T>"]], ["default", ["default(value: number)"]]]);
  });

  test("is export=, then the text of the function, for an export = of a function", () => {
    expect(signatures({ "src/billing/c.ts": "export = function (value: number): number {\n  return value;\n};\n" }))
      .toEqual([["export=", ["export=(value: number): number"]]]);
  });
});

describe("a declaration that is not a function, a method or an accessor", () => {
  test("has the signature null", () => {
    expect(of([
      "export class A {}",
      "export interface B {",
      "  x: number;",
      "  f: () => void;",
      "}",
      "export type C = (value: string) => void;",
      "export enum D {",
      "  E,",
      "}",
      "export const F = 1;",
      "export const G = { h: 1 };",
      "export namespace I {",
      "  export const J = 2;",
      "}",
      "export default [1, 2];",
      "",
    ].join("\n"))).toEqual([["A", [null]], ["B", [null]], ["B.x", [null]], ["B.f", [null]], ["C", [null]], ["D", [null]],
      ["D.E", [null]], ["F", [null]], ["G", [null]], ["G.h", [null]], ["I", [null]], ["I.J", [null]], ["default", [null]]]);
  });
});
