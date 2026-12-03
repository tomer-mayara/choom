import { describe, expect, test } from "bun:test";
import type { CallGraphEdge } from "../../src/generated/contracts.ts";
import { callers, type Expected, expectEdges, type Files, graphOf, header, settingsOf } from "../support/call-graph-snapshot.ts";

// The call graph builder of call-graph collect (CR-006, ticket G1) on small snapshots
// in a scratch folder. An edge goes from the name at a use site to a top-level
// declaration of another file. call-graph-members.test.ts has the edges to members (G2).
const invoicePath = "src/billing/invoice.ts";
const invoice = [
  "export interface Invoice { id: string }",
  "export function createInvoice(id: string): Invoice {",
  "  return { id };",
  "}",
  "export class InvoiceStore {",
  "  save(invoice: Invoice): void {}",
  "  static open(): InvoiceStore {",
  "    return new InvoiceStore();",
  "  }",
  "}",
  "export default function () {",
  "  return createInvoice('default');",
  "}",
  "",
].join("\n");
const target = (symbol: string): string => `${invoicePath}#${symbol}`;

describe("the edges of the imports", () => {
  test("follows named, default, namespace and renamed imports to the declaration, with the module name that the caller writes", () => {
    const files: Files = { [invoicePath]: invoice, "src/orders.ts": [
      "import makeDefault from './billing/invoice';",
      "import { createInvoice } from './billing/invoice.js';",
      "import { createInvoice as make } from './billing/invoice';",
      "import * as billing from './billing/invoice';",
      "",
      "export function order() {",
      "  createInvoice('named');",
      "  make('renamed');",
      "  billing.createInvoice('namespace');",
      "  billing['createInvoice']('quoted');",
      "  return makeDefault();",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    const orders = (at: string, symbol: string, written: string): Expected =>
      ({ path: "src/orders.ts", at, kind: "call", to: target(symbol), written });
    expectEdges(files, graph, [
      orders("«createInvoice»('named')", "createInvoice", "./billing/invoice.js"),
      orders("«make»('renamed')", "createInvoice", "./billing/invoice"),
      orders("billing.«createInvoice»('namespace')", "createInvoice", "./billing/invoice"),
      orders("billing[«'createInvoice'»]", "createInvoice", "./billing/invoice"),
      orders("return «makeDefault»()", "default", "./billing/invoice"),
    ]);
    expect(graph.edges.map(({ to }) => to.member)).toEqual([null, null, null, null, null]);
  });

  test("follows chains of export * and export ... from, and gives the names of the chain no edge", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/billing/index.ts": "export * from './invoice';\nexport { createInvoice as make } from './invoice';\n",
      "src/billing/api.ts": "export { make as build } from './index';\nexport * as billing from './invoice';\n",
      "src/orders.ts": "import { createInvoice, make } from './billing/index';\nimport { billing, build } from './billing/api';\n\n" +
        "createInvoice('star');\nmake('renamed');\nbuild('chain');\nbilling.createInvoice('namespace');\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/orders.ts", at: "«createInvoice»('star')", kind: "call", to: target("createInvoice"), written: "./billing/index" },
      { path: "src/orders.ts", at: "«make»('renamed')", kind: "call", to: target("createInvoice"), written: "./billing/index" },
      { path: "src/orders.ts", at: "«build»('chain')", kind: "call", to: target("createInvoice"), written: "./billing/api" },
      { path: "src/orders.ts", at: "billing.«createInvoice»('namespace')", kind: "call", to: target("createInvoice"),
        written: "./billing/api" },
    ]);
  });

  test("gives no edge to the names of an import or an export, which are routes and not uses", () => {
    const files: Files = { [invoicePath]: invoice, "src/routes.ts": [
      "import { createInvoice } from './billing/invoice';",
      "import type { Invoice } from './billing/invoice';",
      "import billing = require('./billing/invoice');",
      "",
      "export { createInvoice };",
      "export type { Invoice };",
      "export default createInvoice;",
      "export { createInvoice as make, InvoiceStore } from './billing/invoice';",
      "export * from './billing/invoice';",
      "export { billing };",
      "",
    ].join("\n") };
    expect(graphOf(files).edges).toEqual([]);
  });

  test("follows import = and the JavaScript require calls that the compiler resolves", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/required.ts": "import billing = require('./billing/invoice');\n\nexport const made = billing.createInvoice('equals');\n",
      "src/legacy.js": [
        "const { createInvoice: make } = require('./billing/invoice');",
        "const billing = require('./billing/invoice');",
        "",
        "function legacy() {",
        "  return [make('legacy'), billing.createInvoice('whole')];",
        "}",
        "module.exports = { legacy };",
        "",
      ].join("\n") };
    expectEdges(files, graphOf(files), [
      { path: "src/legacy.js", at: "«make»('legacy')", kind: "call", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/legacy.js", at: "billing.«createInvoice»('whole')", kind: "call", to: target("createInvoice"),
        written: "./billing/invoice" },
      { path: "src/required.ts", at: "billing.«createInvoice»('equals')", kind: "call", to: target("createInvoice"),
        written: "./billing/invoice" },
    ]);
  });

  test("gives a destructuring of a module object a value edge at the property name, and the local names no edge", () => {
    const files: Files = { [invoicePath]: invoice, "src/lazy.ts": [
      "export async function later() {",
      "  const { createInvoice: make } = await import('./billing/invoice');",
      "  const { createInvoice } = await import('./billing/invoice');",
      "  const billing = await import('./billing/invoice');",
      "  return [make('a'), createInvoice('b'), billing.createInvoice('c')];",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    expectEdges(files, graph, [
      { path: "src/lazy.ts", at: "{ «createInvoice»: make }", kind: "value", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/lazy.ts", at: "const { «createInvoice» } =", kind: "value", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/lazy.ts", at: "billing.«createInvoice»('c')", kind: "call", to: target("createInvoice"), written: "./billing/invoice" },
    ]);
    expect(callers(graph)).toEqual([["later", "later"], ["later", "later"], ["later", "later"]]);
  });

  test("follows a variable one step to the import that gives the name of a destructuring or a member access", () => {
    const files: Files = { [invoicePath]: invoice, "src/unpacked.ts": [
      "import * as billing from './billing/invoice';",
      "",
      "export const { createInvoice: make, InvoiceStore } = billing;",
      "const api = billing;",
      "export const made = [make('a'), api.createInvoice('b'), new InvoiceStore()];",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    expectEdges(files, graph, [
      { path: "src/unpacked.ts", at: "{ «createInvoice»: make", kind: "value", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/unpacked.ts", at: "make, «InvoiceStore» }", kind: "value", to: target("InvoiceStore"), written: "./billing/invoice" },
      { path: "src/unpacked.ts", at: "api.«createInvoice»('b')", kind: "call", to: target("createInvoice"), written: "./billing/invoice" },
    ]);
    expect(callers(graph)).toEqual([["make", null], ["InvoiceStore", null], ["made", null]]);
  });

  test("gives a global declaration of another script file an edge without a written path", () => {
    const files: Files = { "src/globals.js": "function shared() {\n  return 1;\n}\n", "src/script.js": "shared();\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/script.js", at: "«shared»();", kind: "call", to: "src/globals.js#shared", written: null },
    ]);
  });
});

describe("the kind of each edge", () => {
  test("gives new to a new expression, call to a tagged template and a decorator, and value to each other use", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/decorate.ts": "export function sealed(_target: unknown, _context: unknown): void {}\n",
      "src/uses.ts": [
        "import { createInvoice, InvoiceStore } from './billing/invoice';",
        "import { sealed } from './decorate';",
        "",
        "@sealed",
        "export class LocalStore extends InvoiceStore {}",
        "export const store = new InvoiceStore();",
        "export const opened = InvoiceStore.open();",
        "export const passed = String(createInvoice);",
        "let handler: unknown;",
        "handler = createInvoice;",
        "export const tagged = (createInvoice as any)`tag`;",
        "export const listed = [handler];",
        "",
      ].join("\n") };
    const uses = (at: string, kind: CallGraphEdge["kind"], symbol: string, to = target(symbol)): Expected =>
      ({ path: "src/uses.ts", at, kind, to, written: to.startsWith("src/decorate") ? "./decorate" : "./billing/invoice" });
    expectEdges(files, graphOf(files), [
      uses("@«sealed»", "call", "sealed", "src/decorate.ts#sealed"),
      uses("extends «InvoiceStore»", "value", "InvoiceStore"),
      uses("new «InvoiceStore»()", "new", "InvoiceStore"),
      uses("= «InvoiceStore».open()", "value", "InvoiceStore"),
      uses("= InvoiceStore.«open»()", "call", "InvoiceStore.open"),
      uses("String(«createInvoice»)", "value", "createInvoice"),
      uses("handler = «createInvoice»;", "value", "createInvoice"),
      uses("(«createInvoice» as any)`tag`", "call", "createInvoice"),
    ]);
  });

  test("gives jsx to the tag name of an opening and a self-closing JSX element, and no edge to a closing tag", () => {
    const files: Files = {
      "src/view.tsx": "export function Button() {\n  return null;\n}\nexport default function Page() {\n  return null;\n}\n",
      "src/app.tsx": "import Page, { Button } from './view';\n\nexport const app = <Page><Button /></Page>;\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/app.tsx", at: "<«Page»><Button", kind: "jsx", to: "src/view.tsx#Page", written: "./view" },
      { path: "src/app.tsx", at: "<«Button» />", kind: "jsx", to: "src/view.tsx#Button", written: "./view" },
    ]);
  });

  test("gives type to an annotation, typeof in a type, an extends and an implements clause of a type, and a type argument", () => {
    const files: Files = { [invoicePath]: invoice, "src/types.ts": [
      "import { createInvoice, InvoiceStore, type Invoice } from './billing/invoice';",
      "",
      "export interface Order extends Invoice {",
      "  total: number;",
      "}",
      "export class Saved implements Invoice {",
      "  id = 'saved';",
      "}",
      "export const made: typeof createInvoice = createInvoice;",
      "export const stores = new Map<string, InvoiceStore>();",
      "export function first(order: Invoice): Invoice {",
      "  return order;",
      "}",
      "",
    ].join("\n") };
    const types = (at: string, kind: CallGraphEdge["kind"], symbol: string): Expected =>
      ({ path: "src/types.ts", at, kind, to: target(symbol), written: "./billing/invoice" });
    expectEdges(files, graphOf(files), [
      types("Order extends «Invoice»", "type", "Invoice"),
      types("implements «Invoice»", "type", "Invoice"),
      types("typeof «createInvoice» =", "type", "createInvoice"),
      types("= «createInvoice»;", "value", "createInvoice"),
      types("Map<string, «InvoiceStore»>", "type", "InvoiceStore"),
      types("first(order: «Invoice»)", "type", "Invoice"),
      types("): «Invoice» {", "type", "Invoice"),
    ]);
  });
});

describe("the uses that have no edge", () => {
  test("gives no edge to a declaration of the same file, an unresolved import or a library type, and keeps the edges of the members", () => {
    const files: Files = { [invoicePath]: invoice, "src/local.ts": [
      "import { missing } from './missing';",
      "import { createInvoice, InvoiceStore } from './billing/invoice';",
      "",
      "function helper() {",
      "  return 1;",
      "}",
      "export function local() {",
      "  helper();",
      "  missing();",
      "  new InvoiceStore().save(createInvoice('first'));",
      "  const store = InvoiceStore.open();",
      "  store.save(createInvoice('second'));",
      "  return Promise.resolve(new Map());",
      "}",
      "",
    ].join("\n") };
    const local = (at: string, kind: CallGraphEdge["kind"], symbol: string, written: string | null = "./billing/invoice"): Expected =>
      ({ path: "src/local.ts", at, kind, to: target(symbol), written });
    expectEdges(files, graphOf(files), [
      local("new «InvoiceStore»().save", "new", "InvoiceStore"),
      local("new InvoiceStore().«save»(", "call", "InvoiceStore.save", null),
      local("«createInvoice»('first')", "call", "createInvoice"),
      local("= «InvoiceStore».open()", "value", "InvoiceStore"),
      local("= InvoiceStore.«open»()", "call", "InvoiceStore.open"),
      local("store.«save»(", "call", "InvoiceStore.save", null),
      local("«createInvoice»('second')", "call", "createInvoice"),
    ]);
  });
});

describe("the uses of CommonJS exports", () => {
  test("gives an edge to a CommonJS export of a top-level declaration, and none to a CommonJS export of an expression", () => {
    const files: Files = {
      "src/lib.js": "function legacy() {\n  return 1;\n}\nexports.named = function named() {\n  return 2;\n};\nmodule.exports.other = legacy;\n",
      "src/whole.js": "function whole() {\n  return 3;\n}\nmodule.exports = { whole };\n",
      "src/use.js": "const { named, other } = require('./lib');\nconst { whole } = require('./whole');\n\nnamed();\nother();\nwhole();\n" };
    expectEdges(files, graphOf(files), [
      { path: "src/use.js", at: "«other»();", kind: "call", to: "src/lib.js#legacy", written: "./lib" },
      { path: "src/use.js", at: "«whole»();", kind: "call", to: "src/whole.js#whole", written: "./whole" },
    ]);
  });
});

describe("the caller of each edge", () => {
  test("names the top-level declaration and the nearest function or method with a name that hold the site", () => {
    const files: Files = { [invoicePath]: invoice, "src/callers.ts": [
      "import { createInvoice } from './billing/invoice';",
      "",
      "createInvoice('module');",
      "export class Service {",
      "  run() {",
      "    return createInvoice('method');",
      "  }",
      "  handle = () => createInvoice('property');",
      "}",
      "export function outer() {",
      "  function inner() {",
      "    return createInvoice('nested');",
      "  }",
      "  return ['a'].map(() => createInvoice('callback')).concat(inner());",
      "}",
      "export const arrow = () => createInvoice('arrow'), other = 1;",
      "export const second = 2, later = () => createInvoice('second');",
      "export default function () {",
      "  return createInvoice('default');",
      "}",
      "",
    ].join("\n") };
    expect(callers(graphOf(files))).toEqual([
      [null, null],
      ["Service", "Service.run"],
      ["Service", "Service.handle"],
      ["outer", "inner"],
      ["outer", "outer"],
      ["arrow", "arrow"],
      ["later", "later"],
      ["default", null],
    ]);
  });

  test("names default and export= for the export of an expression, as the target and as the caller", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/config.ts": "import { createInvoice } from './billing/invoice';\n\nexport default { made: createInvoice('config') };\n",
      "src/legacy.ts": "import { createInvoice } from './billing/invoice';\n\nexport = { made: createInvoice('legacy') };\n",
      "src/user.ts": "import config from './config';\nimport legacy = require('./legacy');\n\nexport const both = [config, legacy];\n" };
    const graph = graphOf(files);
    expectEdges(files, graph, [
      { path: "src/config.ts", at: "«createInvoice»('config')", kind: "call", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/legacy.ts", at: "«createInvoice»('legacy')", kind: "call", to: target("createInvoice"), written: "./billing/invoice" },
      { path: "src/user.ts", at: "[«config», legacy]", kind: "value", to: "src/config.ts#default", written: "./config" },
      { path: "src/user.ts", at: "config, «legacy»]", kind: "value", to: "src/legacy.ts#export=", written: "./legacy" },
    ]);
    expect(callers(graph)).toEqual([["default", null], ["export=", null], ["both", null], ["both", null]]);
  });
});

describe("the groups, the order and the IDs", () => {
  test("gives each file to the group of its compiler settings, and each group its own type checker", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/orders.ts": "import { createInvoice } from './billing/invoice';\n\ncreateInvoice('src');\n",
      "test/orders.test.ts": "import { createInvoice } from '../src/billing/invoice';\n\ncreateInvoice('test');\n",
      "scripts/tool.ts": "import { createInvoice } from '../src/billing/invoice';\n\ncreateInvoice('tool');\n" };
    const graph = graphOf(files, settingsOf([invoicePath, "src/orders.ts", "test/orders.test.ts"], ["test/orders.test.ts"]));
    // The first configuration that selects a file gives its settings. No configuration selects the tool.
    expect(graph.groups).toEqual([
      { id: "fallback", compilerSettingsRef: null, files: ["scripts/tool.ts"] },
      { id: "compiler-1", compilerSettingsRef: "settings-001#/configs/0", files: [invoicePath, "src/orders.ts", "test/orders.test.ts"] },
    ]);
    expect(graph.edges.map(({ id, group, from }) => [id, group, from.path])).toEqual([
      ["call-graph-001-edge-1", "fallback", "scripts/tool.ts"],
      ["call-graph-001-edge-2", "compiler-1", "src/orders.ts"],
      ["call-graph-001-edge-3", "compiler-1", "test/orders.test.ts"],
    ]);
  });

  test("lists the groups in the order of their first file, and the edges in the order of the caller paths, then in source order", () => {
    const files: Files = { [invoicePath]: invoice,
      "src/b.ts": "import { createInvoice, InvoiceStore } from './billing/invoice';\n\nnew InvoiceStore();\ncreateInvoice('b');\n",
      "src/a.ts": "import { createInvoice } from './billing/invoice';\n\ncreateInvoice('a');\n",
      "test/a.test.ts": "import { createInvoice } from '../src/billing/invoice';\n\ncreateInvoice('test');\n" };
    const graph = graphOf(files, settingsOf(["test/a.test.ts"], [invoicePath, "src/b.ts", "src/a.ts"]));
    expect(graph.groups).toEqual([
      { id: "compiler-2", compilerSettingsRef: "settings-001#/configs/1", files: ["src/a.ts", "src/b.ts", invoicePath] },
      { id: "compiler-1", compilerSettingsRef: "settings-001#/configs/0", files: ["test/a.test.ts"] },
    ]);
    expect(graph.edges.map(({ id, group, from, kind }) => [id, group, from.path, from.start.line, kind])).toEqual([
      ["call-graph-001-edge-1", "compiler-2", "src/a.ts", 3, "call"],
      ["call-graph-001-edge-2", "compiler-2", "src/b.ts", 3, "new"],
      ["call-graph-001-edge-3", "compiler-2", "src/b.ts", 4, "call"],
      ["call-graph-001-edge-4", "compiler-1", "test/a.test.ts", 3, "call"],
    ]);
  });

  test("does not read a file that is not UTF-8 text or that is larger than 2 MiB, so an import of it does not resolve", () => {
    const files: Files = { [invoicePath]: invoice,
      // export const café = 1; in Latin-1.
      "src/latin1.ts": Buffer.concat([Buffer.from("export const caf"), Buffer.from([0xe9]), Buffer.from(" = 1;\n")]),
      "src/large.ts": 2 * 1024 * 1024 + 1,
      "src/orders.ts": "import { café } from './latin1';\nimport { large } from './large';\nimport { createInvoice } from './billing/invoice';\n\n" +
        "export const all = [café, large, createInvoice];\n" };
    const graph = graphOf(files);
    expect(graph.groups).toEqual([{ id: "compiler-1", compilerSettingsRef: "settings-001#/configs/0",
      files: [invoicePath, "src/orders.ts"] }]);
    expectEdges(files, graph, [
      { path: "src/orders.ts", at: "large, «createInvoice»]", kind: "value", to: target("createInvoice"), written: "./billing/invoice" },
    ]);
  });

  test("gives the record its header, its groups, its edges and its limits", () => {
    const files: Files = { [invoicePath]: invoice, "src/orders.ts": "import { createInvoice } from './billing/invoice';\n\ncreateInvoice('x');\n" };
    const { formatVersion, attemptId, snapshotRef, tool, edges, omittedEdges, packages, skipped, limits } = graphOf(files);
    // The snapshot declares no workspace, so it has no links.
    expect({ formatVersion, attemptId, snapshotRef, tool, omittedEdges, packages, skipped })
      .toEqual({ formatVersion: 1, ...header, omittedEdges: 0, packages: [], skipped: [] });
    expect(edges).toEqual([{ id: "call-graph-001-edge-1", group: "compiler-1", kind: "call",
      from: { path: "src/orders.ts", symbol: null, declaration: null, start: { line: 3, column: 1 }, end: { line: 3, column: 14 } },
      to: { path: invoicePath, symbol: "createInvoice", member: null }, writtenPath: "./billing/invoice" }]);
    expect(limits.length).toBeGreaterThan(0);
    for (const words of ["static", "same file", "export ... from", "outside the snapshot", "cannot bind", "store.save()",
      "to.member", "InvoiceStore.open()", "not UTF-8 text", "2 MiB", "lib.es5.d.ts", "first 100,000 edges", "omittedEdges",
      "coverage", "unboundCounts", "first 2,000", "unresolvedModules", "skipped", "packages lists the links", "workspace member",
      "pnpm-workspace.yaml", "exports, types and main", "preserveSymlinks", "same version", "build output in dist"])
      expect(limits.some((limit) => limit.includes(words))).toBe(true);
    // Ticket G2 added the members, ticket G3 the call sites and ticket G5 the links.
    expect(limits.filter((limit) => /\bG[235]\b/.test(limit))).toEqual([]);
  });
});
