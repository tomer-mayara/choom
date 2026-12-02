import { describe, expect, test } from "bun:test";
import { allMembers, nameOf, surfaceOf } from "../support/surface-snapshot.ts";

// The members of the surface inventory (CR-006, ticket I1), from the builder of interfaces
// collect on small snapshots in a scratch folder: what each kind of top-level declaration
// holds, the declarations that are not members, and the default exports. The component
// billing owns each file of a case, and each case exports its declarations.
const path = "src/billing/store.ts";
// A member as its name in the file, the kinds of its declarations, its visibility and static.
type Row = [string, string, "public" | "protected", boolean];

// The members of one file, in the order of the record.
function rows(text: string, file = path): Row[] {
  return allMembers(surfaceOf({ [file]: text }, { billing: [file] }))
    .map((member) => [nameOf(member), member.declarations.map(({ kind }) => kind).join(" "), member.visibility, member.static]);
}
// A public member that is not static.
const plain = (name: string, kinds: string): Row => [name, kinds, "public", false];

describe("the members of a class", () => {
  test("are its methods, properties, accessors, static members and parameter properties, and not a private member or a constructor",
    () => {
      expect(rows([
        "export class Store {",
        "  static count = 0;",
        "  readonly name: string = 'store';",
        "  protected cache = new Map<string, number>();",
        "  private rows: number[] = [];",
        "  #secret = 1;",
        "  constructor(public readonly id: string, private key: string, protected kind: number) {}",
        "  get size(): number {",
        "    return this.rows.length + this.#secret + this.key.length;",
        "  }",
        "  set size(value: number) {}",
        "  static open(): Store {",
        "    return new Store('a', 'b', 1);",
        "  }",
        "  save(row: number): void {}",
        "  protected flush(): void {}",
        "  private drop(): void {}",
        "  #hide(): void {}",
        "}",
        "",
      ].join("\n"))).toEqual([
        plain("Store", "class"),
        ["Store.count", "property", "public", true],
        plain("Store.name", "property"),
        ["Store.cache", "property", "protected", false],
        plain("Store.id", "property"),
        ["Store.kind", "property", "protected", false],
        plain("Store.size", "accessor accessor"),
        ["Store.open", "method", "public", true],
        plain("Store.save", "method"),
        ["Store.flush", "method", "protected", false],
      ]);
    });

  test("gives the visibility protected to each declaration that a protected member holds, and leaves out what a private member holds",
    () => {
      expect(rows([
        "export class Settings {",
        "  protected options = { retries: 3, backoff: { factor: 2 } };",
        "  private secrets = { token: 'x' };",
        "  public limits: { calls: number } = { calls: 1 };",
        "}",
        "",
      ].join("\n"))).toEqual([
        plain("Settings", "class"),
        ["Settings.options", "property", "protected", false],
        ["Settings.options.retries", "property", "protected", false],
        ["Settings.options.backoff", "property", "protected", false],
        ["Settings.options.backoff.factor", "property", "protected", false],
        plain("Settings.limits", "property"),
        plain("Settings.limits.calls", "property property"),
      ]);
    });
});

describe("the members of the other declarations", () => {
  test("are the members of an interface, without its call, construct and index signatures", () => {
    expect(rows([
      "export interface Saver {",
      "  save(row: number): void;",
      "  readonly name: string;",
      "  optional?(): void;",
      "  get value(): number;",
      "  (call: number): void;",
      "  new (value: string): Saver;",
      "  [key: string]: unknown;",
      "}",
      "",
    ].join("\n"))).toEqual([plain("Saver", "interface"), plain("Saver.save", "method"), plain("Saver.name", "property"),
      plain("Saver.optional", "method"), plain("Saver.value", "accessor")]);
  });

  test("are the members of an enum, also with a name that is a text", () => {
    expect(rows("export enum Status {\n  Open,\n  Closed = 'closed',\n  'Half open' = 'half',\n}\n")).toEqual([plain("Status", "enum"),
      plain("Status.Open", "enum-member"), plain("Status.Closed", "enum-member"), plain("Status.Half open", "enum-member")]);
  });

  test("are the exported declarations of a namespace at each depth, and each declaration of an ambient namespace", () => {
    expect(rows([
      "export namespace Billing {",
      "  export const rate = 2;",
      "  export function total(): number {",
      "    return rate;",
      "  }",
      "  export class Inner {",
      "    run(): void {}",
      "  }",
      "  function hidden(): void {}",
      "  export namespace Deep {",
      "    export type Id = string;",
      "  }",
      "}",
      "export namespace Outer.Middle {",
      "  export const depth = 2;",
      "}",
      "export declare namespace Ambient {",
      "  function check(): void;",
      "  const level: number;",
      "}",
      "",
    ].join("\n"))).toEqual([
      plain("Billing", "namespace"), plain("Billing.rate", "variable"), plain("Billing.total", "function"),
      plain("Billing.Inner", "class"), plain("Billing.Inner.run", "method"), plain("Billing.Deep", "namespace"),
      plain("Billing.Deep.Id", "type"), plain("Outer", "namespace"), plain("Outer.Middle", "namespace"),
      plain("Outer.Middle.depth", "variable"), plain("Ambient", "namespace"), plain("Ambient.check", "function"),
      plain("Ambient.level", "variable"),
    ]);
  });

  test("are the members of an object type that is the type of a type alias or of a property, at each depth", () => {
    expect(rows([
      "export type Row = { key: string; value: number; nested: { deep: boolean } };",
      "export type Pair = [string, number];",
      "export type Wrapped = ({ inner: string });",
      "export interface Config {",
      "  server: { port: number; host?: string };",
      "}",
      "",
    ].join("\n"))).toEqual([
      plain("Row", "type"), plain("Row.key", "property"), plain("Row.value", "property"), plain("Row.nested", "property"),
      plain("Row.nested.deep", "property"), plain("Pair", "type"), plain("Wrapped", "type"),
      plain("Wrapped.inner", "property"), plain("Config", "interface"), plain("Config.server", "property"),
      plain("Config.server.port", "property"), plain("Config.server.host", "property"),
    ]);
  });

  // A union of object types is the usual form of a value with several cases. A name that two cases have is one member.
  test("are the members of each object type of a union or of an intersection, and one name of two object types is one member", () => {
    expect(rows([
      "export type Check = { status: 'ok' } | ({ status: 'failed'; message: string });",
      "export type Both = { first: 1 } & { second: { deep: 2 } | null };",
      "export type Rows = { key: string }[];",
      "export type Later = Promise<{ value: number }>;",
      "export type Format = (row: { key: string }) => { text: string };",
      "",
    ].join("\n"))).toEqual([
      plain("Check", "type"), plain("Check.status", "property property"), plain("Check.message", "property"),
      plain("Both", "type"), plain("Both.first", "property"), plain("Both.second", "property"), plain("Both.second.deep", "property"),
      plain("Rows", "type"), plain("Later", "type"), plain("Format", "type"),
    ]);
  });

  test("are the members of an object literal or of a class expression that is the value of a variable or of a property", () => {
    expect(rows([
      "const KEY = 'computed';",
      "const rest = { spread: 1 };",
      "const count = 1;",
      "export const api = {",
      "  load(): void {},",
      "  name: 'api',",
      "  count,",
      "  get size(): number {",
      "    return 1;",
      "  },",
      "  nested: { deep: true },",
      "  ...rest,",
      "  [KEY]: 1,",
      "  'quoted key': 2,",
      "};",
      "export const frozen = { level: 1 } as const;",
      "export const Store = class {",
      "  save(): void {}",
      "};",
      "export class Outer {",
      "  static Inner = class Inner {",
      "    run(): void {}",
      "  };",
      "}",
      "",
    ].join("\n"))).toEqual([
      plain("api", "variable"), plain("api.load", "method"), plain("api.name", "property"), plain("api.count", "property"),
      plain("api.size", "accessor"), plain("api.nested", "property"), plain("api.nested.deep", "property"),
      plain("api.quoted key", "property"), plain("frozen", "variable"), plain("frozen.level", "property"), plain("Store", "variable"),
      plain("Store.save", "method"), plain("Outer", "class"), ["Outer.Inner", "property", "public", true],
      plain("Outer.Inner.run", "method"),
    ]);
  });

  // The call graph names such a member with the member '', so its ID ends with a dot.
  test("give a member whose name is an empty text its own member, apart from the declaration that holds it", () => {
    expect(rows("export const labels = { '': 'none', short: 's' };\n")).toEqual([plain("labels", "variable"),
      plain("labels.", "property"), plain("labels.short", "property")]);
  });
});

describe("a default export", () => {
  test("with a name is the declaration with its name, and without a name it is default", () => {
    const files = {
      "src/billing/named.ts": "export default class Named {\n  run(): void {}\n}\n",
      "src/billing/anonymous.ts": "export default function (value: number): number {\n  return value;\n}\n",
      "src/billing/object.ts": "export default {\n  load(): void {},\n};\n",
      "src/billing/class.ts": "export default class {\n  run(): void {}\n}\n",
      "src/billing/value.ts": "const value = { level: 1 };\nexport default value;\n",
    };
    const surface = surfaceOf(files, { billing: Object.keys(files) });
    expect(allMembers(surface).map((member) => [member.id, member.declarations.map(({ kind }) => kind).join(" "),
      member.exportRoutes.map(({ path: file, name }) => `${file} ${name}`).join(", ")])).toEqual([
      ["src/billing/anonymous.ts#default", "function", "src/billing/anonymous.ts default"],
      ["src/billing/class.ts#default", "class", "src/billing/class.ts default"],
      ["src/billing/class.ts#default.run", "method", "src/billing/class.ts default"],
      ["src/billing/named.ts#Named", "class", "src/billing/named.ts default"],
      ["src/billing/named.ts#Named.run", "method", "src/billing/named.ts default"],
      ["src/billing/object.ts#default", "expression", "src/billing/object.ts default"],
      ["src/billing/object.ts#default.load", "method", "src/billing/object.ts default"],
      ["src/billing/value.ts#value", "variable", "src/billing/value.ts default"],
      ["src/billing/value.ts#value.level", "property", "src/billing/value.ts default"],
    ]);
  });
});

describe("the declarations that are not members", () => {
  test("are a member whose name is computed and is not a text, and each declaration that it holds", () => {
    expect(rows([
      "const KEY = 'key';",
      "export class Keyed {",
      "  [KEY](): void {}",
      "  ['text'](): void {}",
      "  static [Symbol.iterator] = 1;",
      "}",
      "export const table = { [KEY]: { inner: 1 }, 2: 'two' };",
      "",
    ].join("\n"))).toEqual([plain("Keyed", "class"), plain("Keyed.text", "method"), plain("table", "variable"),
      plain("table.2", "property")]);
  });

  test("are the declarations in the body of a function or of a method", () => {
    expect(rows([
      "export function make() {",
      "  class Local {",
      "    save(): void {}",
      "  }",
      "  return { local: new Local(), run(): void {} };",
      "}",
      "export const build = () => ({ run(): void {} });",
      "export class Factory {",
      "  create() {",
      "    return { made: true };",
      "  }",
      "}",
      "",
    ].join("\n"))).toEqual([plain("make", "function"), plain("build", "variable"), plain("Factory", "class"),
      plain("Factory.create", "method")]);
  });
});
