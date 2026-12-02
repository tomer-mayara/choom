import { describe, expect, test } from "bun:test";
import type { CallGraphEdge } from "../../src/generated/contracts.ts";
import { callers, type Expected, expectEdges, type Files, graphOf } from "../support/call-graph-snapshot.ts";

// The edges to the members of the declarations of another file (CR-006, ticket G2), from
// the call graph builder of call-graph collect on small snapshots in a scratch folder.
// to.member is the path of the member in its top-level declaration, such as save for
// InvoiceStore.save. « and » mark the name at the site in the text of the caller file.
const storePath = "src/billing/store.ts";
const store = [
  "export interface Saver {",
  "  save(invoice: { id: string }): void;",
  "}",
  "export class InvoiceStore implements Saver {",
  "  save(invoice: { id: string }): void {}",
  "  static open(): InvoiceStore {",
  "    return new InvoiceStore();",
  "  }",
  "}",
  "export function makeStore(): InvoiceStore {",
  "  return new InvoiceStore();",
  "}",
  "export async function loadStore(): Promise<InvoiceStore> {",
  "  return new InvoiceStore();",
  "}",
  "export enum Status { Open, Closed }",
  "export type Row = { key: string; value: number };",
  "export const api = { load(): void {}, billing: { load(): void {} } };",
  "export namespace Billing {",
  "  export class Inner {",
  "    run(): void {}",
  "  }",
  "}",
  "export default { load(): void {} };",
  "",
].join("\n");
// The target in the store file: a top-level declaration, or a member such as InvoiceStore.save.
const target = (path: string): string => `${storePath}#${path}`;
// An expected edge from the caller file to the store file, with the module name that the caller writes.
const edgeOf = (path: string) => (at: string, kind: CallGraphEdge["kind"], to: string, written: string | null = "./billing/store"):
  Expected => ({ path, at, kind, to: target(to), written });

describe("the edges to the members of a value", () => {
  test("go from a constructor result, a declared return type, a typed parameter and an awaited value to the method of the class", () => {
    const files: Files = { [storePath]: store, "src/orders.ts": [
      "import { InvoiceStore, loadStore, makeStore } from './billing/store';",
      "",
      "export async function place(given: InvoiceStore) {",
      "  new InvoiceStore().save({ id: 'made' });",
      "  makeStore().save({ id: 'returned' });",
      "  given.save({ id: 'parameter' });",
      "  const loaded = await loadStore();",
      "  loaded.save({ id: 'awaited' });",
      "}",
      "",
    ].join("\n") };
    const orders = edgeOf("src/orders.ts");
    const graph = graphOf(files);
    // No import gives the member of a value, so its edge has no written path.
    expectEdges(files, graph, [
      orders("given: «InvoiceStore»", "type", "InvoiceStore"),
      orders("new «InvoiceStore»().save", "new", "InvoiceStore"),
      orders("().«save»({ id: 'made' })", "call", "InvoiceStore.save", null),
      orders("«makeStore»().save", "call", "makeStore"),
      orders("makeStore().«save»(", "call", "InvoiceStore.save", null),
      orders("given.«save»(", "call", "InvoiceStore.save", null),
      orders("await «loadStore»()", "call", "loadStore"),
      orders("loaded.«save»(", "call", "InvoiceStore.save", null),
    ]);
    expect(new Set(callers(graph).map((caller) => caller.join(" ")))).toEqual(new Set(["place place"]));
  });

  test("go from a value with an interface type to the member of the interface", () => {
    const files: Files = { [storePath]: store,
      "src/keep.ts": "import type { Saver } from './billing/store';\n\nexport function keep(saver: Saver) {\n  saver.save({ id: 'kept' });\n}\n" };
    const keep = edgeOf("src/keep.ts");
    expectEdges(files, graphOf(files), [
      keep("saver: «Saver»", "type", "Saver"),
      keep("saver.«save»(", "call", "Saver.save", null),
    ]);
  });

  test("go from an element access with a text literal and from optional chaining", () => {
    const files: Files = { [storePath]: store, "src/access.ts": [
      "import type { InvoiceStore } from './billing/store';",
      "",
      "export function access(given: InvoiceStore, maybe?: InvoiceStore) {",
      "  given['save']({ id: 'quoted' });",
      "  maybe?.save({ id: 'optional' });",
      "}",
      "",
    ].join("\n") };
    const access = edgeOf("src/access.ts");
    expectEdges(files, graphOf(files), [
      access("given: «InvoiceStore»,", "type", "InvoiceStore"),
      access("maybe?: «InvoiceStore»)", "type", "InvoiceStore"),
      access("given[«'save'»]", "call", "InvoiceStore.save", null),
      access("maybe?.«save»(", "call", "InvoiceStore.save", null),
    ]);
  });

  test("go to the class that declares an inherited member", () => {
    const files: Files = {
      "src/billing/base.ts": "export class BaseStore {\n  flush(): void {}\n}\n",
      "src/billing/derived.ts": "import { BaseStore } from './base';\n\nexport class DerivedStore extends BaseStore {\n  close(): void {\n" +
        "    super.flush();\n  }\n}\n",
      "src/flush.ts": "import { DerivedStore } from './billing/derived';\n\nnew DerivedStore().flush();\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/billing/derived.ts", at: "extends «BaseStore»", kind: "value", to: "src/billing/base.ts#BaseStore", written: "./base" },
      { path: "src/billing/derived.ts", at: "super.«flush»()", kind: "call", to: "src/billing/base.ts#BaseStore.flush", written: null },
      { path: "src/flush.ts", at: "new «DerivedStore»()", kind: "new", to: "src/billing/derived.ts#DerivedStore",
        written: "./billing/derived" },
      { path: "src/flush.ts", at: "().«flush»()", kind: "call", to: "src/billing/base.ts#BaseStore.flush", written: null },
    ]);
  });
});

describe("the edges to the members of an imported name", () => {
  test("go from a static member of an imported class with the module name of the import, and keep the value edge of the class", () => {
    const files: Files = { [storePath]: store, "src/open.ts": [
      "import { InvoiceStore } from './billing/store';",
      "import * as billing from './billing/store';",
      "",
      "export const opened = [InvoiceStore.open(), billing.InvoiceStore.open()];",
      "",
    ].join("\n") };
    const open = edgeOf("src/open.ts");
    expectEdges(files, graphOf(files), [
      open("[«InvoiceStore».open()", "value", "InvoiceStore"),
      open("[InvoiceStore.«open»()", "call", "InvoiceStore.open"),
      open("billing.«InvoiceStore».open()", "value", "InvoiceStore"),
      open("billing.InvoiceStore.«open»()", "call", "InvoiceStore.open"),
    ]);
  });

  test("go from a member of an imported object literal, also nested, and from a member of a default export of an object", () => {
    const files: Files = { [storePath]: store,
      "src/load.ts": "import defaults, { api } from './billing/store';\n\napi.load();\napi.billing.load();\ndefaults.load();\n" };
    const load = edgeOf("src/load.ts");
    expectEdges(files, graphOf(files), [
      load("«api».load()", "value", "api"),
      load("api.«load»()", "call", "api.load"),
      load("«api».billing", "value", "api"),
      load("api.«billing».load", "value", "api.billing"),
      load("api.billing.«load»()", "call", "api.billing.load"),
      load("«defaults».load()", "value", "default"),
      load("defaults.«load»()", "call", "default.load"),
    ]);
  });

  test("go from an enum member and from a member of a type alias of an object type", () => {
    const files: Files = { [storePath]: store, "src/read.ts": [
      "import { Status, type Row } from './billing/store';",
      "",
      "export function read(row: Row) {",
      "  return [Status.Open, row.key];",
      "}",
      "",
    ].join("\n") };
    const read = edgeOf("src/read.ts");
    expectEdges(files, graphOf(files), [
      read("row: «Row»", "type", "Row"),
      read("[«Status».Open", "value", "Status"),
      read("Status.«Open»", "value", "Status.Open"),
      read("row.«key»", "value", "Row.key", null),
    ]);
  });

  test("name the path of a member of a nested declaration, with the kinds new and type for a member of a namespace", () => {
    const files: Files = { [storePath]: store,
      "src/billing/outer.ts": "export class Outer {\n  static Inner = class Inner {\n    run(): void {}\n  };\n}\n",
      "src/nested.ts": [
        "import { Billing } from './billing/store';",
        "import { Outer } from './billing/outer';",
        "",
        "export const ran = new Billing.Inner().run();",
        "export let kept: Billing.Inner | undefined;",
        "export const other = new Outer.Inner().run();",
        "",
      ].join("\n") };
    const nested = edgeOf("src/nested.ts");
    const outer = (at: string, kind: CallGraphEdge["kind"], to: string, written: string | null = "./billing/outer"): Expected =>
      ({ path: "src/nested.ts", at, kind, to: `src/billing/outer.ts#${to}`, written });
    expectEdges(files, graphOf(files), [
      nested("new «Billing».Inner()", "value", "Billing"),
      nested("new Billing.«Inner»()", "new", "Billing.Inner"),
      nested("Billing.Inner().«run»()", "call", "Billing.Inner.run", null),
      // The first name of a qualified name in a type has the kind that G1 gives it.
      nested("kept: «Billing».Inner", "value", "Billing"),
      nested("kept: Billing.«Inner»", "type", "Billing.Inner"),
      // The class expression in the property Inner adds no name.
      outer("new «Outer».Inner()", "value", "Outer"),
      outer("new Outer.«Inner»()", "new", "Outer.Inner"),
      outer("Outer.Inner().«run»()", "call", "Outer.Inner.run", null),
    ]);
  });

  test("name the path of a member through a function and an object without a name, and through a class in a function", () => {
    const files: Files = {
      "src/billing/factory.ts": [
        "export function makeLocal() {",
        "  class Local {",
        "    save(): void {}",
        "  }",
        "  return { local: new Local(), run(): void {} };",
        "}",
        "",
      ].join("\n"),
      "src/use.ts": "import { makeLocal } from './billing/factory';\n\nmakeLocal().run();\nmakeLocal().local.save();\n" };
    const use = (at: string, kind: CallGraphEdge["kind"], to: string, written: string | null): Expected =>
      ({ path: "src/use.ts", at, kind, to: `src/billing/factory.ts#${to}`, written });
    expectEdges(files, graphOf(files), [
      use("«makeLocal»().run()", "call", "makeLocal", "./billing/factory"),
      use("makeLocal().«run»()", "call", "makeLocal.run", null),
      use("«makeLocal»().local", "call", "makeLocal", "./billing/factory"),
      use("makeLocal().«local».save()", "value", "makeLocal.local", null),
      use("local.«save»()", "call", "makeLocal.Local.save", null),
    ]);
  });

  test("give jsx to a member of an object at a JSX tag, and no edge to a JSX attribute", () => {
    const files: Files = { "src/view.tsx": "export const ui = { Button: (props: { label: string }) => null };\n",
      "src/app.tsx": "import { ui } from './view';\n\nexport const app = <ui.Button label=\"pay\" />;\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/app.tsx", at: "<«ui».Button", kind: "value", to: "src/view.tsx#ui", written: "./view" },
      { path: "src/app.tsx", at: "<ui.«Button» label", kind: "jsx", to: "src/view.tsx#ui.Button", written: "./view" },
    ]);
  });
});

describe("the destructurings that take a member", () => {
  test("give a value edge at the property name, with the module name of the import that gives the object", () => {
    const files: Files = { [storePath]: store, "src/unpack.ts": [
      "import { api, InvoiceStore } from './billing/store';",
      "",
      "const made = new InvoiceStore();",
      "export const { save } = made;",
      "export const { open } = InvoiceStore;",
      "export const { billing: { load } } = api;",
      "export function keep({ save: kept }: InvoiceStore) {",
      "  return kept;",
      "}",
      "",
    ].join("\n") };
    const unpack = edgeOf("src/unpack.ts");
    expectEdges(files, graphOf(files), [
      unpack("new «InvoiceStore»()", "new", "InvoiceStore"),
      unpack("{ «save» } = made", "value", "InvoiceStore.save", null),
      unpack("{ «open» } = InvoiceStore", "value", "InvoiceStore.open"),
      unpack("{ open } = «InvoiceStore»;", "value", "InvoiceStore"),
      unpack("{ «billing»: { load } }", "value", "api.billing"),
      unpack("{ billing: { «load» } }", "value", "api.billing.load"),
      unpack("} = «api»;", "value", "api"),
      unpack("{ «save»: kept }", "value", "InvoiceStore.save", null),
      unpack("}: «InvoiceStore»)", "type", "InvoiceStore"),
    ]);
  });
});

describe("the member uses that have no edge", () => {
  test("give no edge to a member of the same file, a library member, a property of an object literal, a computed member " +
    "or a member of an untyped value", () => {
    const files: Files = { [storePath]: store, "src/none.ts": [
      "import type { InvoiceStore } from './billing/store';",
      "",
      "class Local {",
      "  run(): void {}",
      "}",
      "export function none(given: InvoiceStore, name: 'save', rows: string[], untyped: any) {",
      "  new Local().run();",
      "  given[name]({ id: rows.map(row => row.length).join() });",
      "  return untyped.save();",
      "}",
      "",
    ].join("\n") };
    expectEdges(files, graphOf(files), [edgeOf("src/none.ts")("given: «InvoiceStore»", "type", "InvoiceStore")]);
  });

  test("give no edge to a member with a computed name that is not a text, or to a member that no top-level declaration holds", () => {
    const files: Files = {
      "src/keyed.ts": "const KEY = 'save';\n\nexport class Keyed {\n  [KEY](): void {}\n}\n",
      "src/legacy.js": "export function Legacy() {}\nLegacy.prototype.save = function () {};\n",
      "src/use.ts": "import { Keyed } from './keyed';\nimport { Legacy } from './legacy.js';\n\nnew Keyed().save();\nnew Legacy().save();\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/use.ts", at: "new «Keyed»()", kind: "new", to: "src/keyed.ts#Keyed", written: "./keyed" },
      { path: "src/use.ts", at: "new «Legacy»()", kind: "new", to: "src/legacy.js#Legacy", written: "./legacy.js" },
    ]);
  });
});
