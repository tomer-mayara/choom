import { describe, expect, test } from "bun:test";
import type { CallGraphUnboundSite } from "../../src/generated/contracts.ts";
import { bundlerOptions, coverageOf, type ExpectedSite, expectUnbound, expectEdges, type Files, graphOf, settingsOf, settingsWith }
  from "../support/call-graph-snapshot.ts";

// The call sites of each file and the call sites that the type checker cannot bind
// (CR-006, ticket G3), from the call graph builder of call-graph collect on small
// snapshots in a scratch folder. « and » mark the name of the member that a site calls,
// or its callee, in the text of the caller file.
const billingPath = "src/billing.ts";
const billing = "export function createInvoice(id: string) {\n  return { id };\n}\n";
// An expected unbound call site of a file.
const siteOf = (path: string) => (at: string, reason: CallGraphUnboundSite["reason"], expression: string,
  written: string | null = null, kind: CallGraphUnboundSite["kind"] = "call"): ExpectedSite =>
  ({ path, at, kind, reason, expression, written });

describe("the unbound call sites", () => {
  test("list each site with its reason, the name of the member or the callee, the expression and the written path", () => {
    const files: Files = { [billingPath]: billing, "src/plugins.ts": [
      "import { load } from './missing.js';",
      "import { expect } from 'vitest';",
      "import * as billing from './billing';",
      "",
      "type Handler = () => void;",
      "const handlers: Record<string, Handler> = {};",
      "const pick = (kind: string): Handler => handlers[kind];",
      "declare const data: any;",
      "declare const value: unknown;",
      "class Store {",
      "  save(): void {}",
      "}",
      "",
      "export function run(name: string, store: Store) {",
      "  handlers[name]();",
      "  pick(name)();",
      "  data.run();",
      "  value.run();",
      "  expect(name).toBe('x');",
      "  store.missing();",
      "  billing.missing();",
      "  load();",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    const site = siteOf("src/plugins.ts");
    // A call through an element access with a name, or of the value of a call, has no name of a member.
    expectUnbound(files, graph, [
      site("«handlers[name]»()", "computed-member", "handlers[name]"),
      site("«pick(name)»()", "computed-callee", "pick(name)"),
      site("data.«run»()", "untyped-value", "data.run"),
      site("value.«run»()", "untyped-value", "value.run"),
      site("expect(name).«toBe»", "unresolved-type", "expect(name).toBe"),
      site("store.«missing»()", "unknown-member", "store.missing"),
      site("billing.«missing»()", "unknown-member", "billing.missing", "./billing"),
      site("«load»();", "unresolved-import", "load", "./missing.js"),
    ]);
    expect(new Set(graph.unbound.map(({ group, from }) => [group, from.symbol, from.declaration].join(" "))))
      .toEqual(new Set(["compiler-1 run run"]));
    // pick(name) is bound to the local function, and expect(name) starts with a name of an external package.
    expect(coverageOf(graph)).toEqual([[billingPath, 0, 0, 0, 0], ["src/plugins.ts", 10, 1, 1, 8]]);
    expect(graph.unboundCounts).toEqual([
      { reason: "computed-member", sites: 1, saved: 1 }, { reason: "computed-callee", sites: 1, saved: 1 },
      { reason: "untyped-value", sites: 2, saved: 2 }, { reason: "unresolved-type", sites: 1, saved: 1 },
      { reason: "unknown-member", sites: 2, saved: 2 }, { reason: "unresolved-import", sites: 1, saved: 1 },
    ]);
  });

  test("tell the type that the type checker cannot resolve, which TypeScript marks with an internal name, from the type any", () => {
    // TypeScript gives the error type to a value of a class of a package that the snapshot does not hold.
    const files: Files = { "src/client.ts": [
      "import { Client } from 'pg';",
      "",
      "export function connect() {",
      "  const client = new Client();",
      "  client.connect();",
      "  (client as any).connect();",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    const site = siteOf("src/client.ts");
    expectUnbound(files, graph, [
      site("client.«connect»();", "unresolved-type", "client.connect"),
      site("(client as any).«connect»", "untyped-value", "(client as any).connect"),
    ]);
    expect(coverageOf(graph)).toEqual([["src/client.ts", 3, 0, 1, 2]]);
  });

  test("give a site of a name of an import that does not resolve the reason that the kind of its module name gives", () => {
    const files: Files = {
      "packages/shared/package.json": JSON.stringify({ name: "@shop/shared" }),
      "packages/broken/package.json": "{ \"name\": \"broken\"",
      "src/app/theme.css": "body {}\n",
      "src/uses.tsx": [
        "import { load } from './missing.js';",
        "import { Missing } from '../lib/missing';",
        "import { alias } from '@app/missing';",
        "import { hashed } from '#internal/missing';",
        "import { shared } from '@shop/shared/api';",
        "import { broken } from 'broken';",
        "import { theme } from './app/theme.css';",
        "import { other } from '@app/theme.css';",
        "import assert from 'node:assert/strict';",
        "import { Widget } from './widgets';",
        "",
        "export function uses() {",
        "  load();",
        "  new Missing();",
        "  alias.run();",
        "  hashed();",
        "  shared();",
        "  broken();",
        "  theme.apply();",
        "  other();",
        "  assert.strict.equal(1, 1);",
        "  return <Widget />;",
        "}",
        "",
      ].join("\n") };
    const graph = graphOf(files, settingsWith([{ ...bundlerOptions, paths: { "@app/*": ["./src/app/*"] }, pathsBasePath: "/repo" },
      ["src/uses.tsx"]]));
    const site = siteOf("src/uses.tsx");
    // A package.json that is not JSON gives no package name. A name of a file that is not source code is outside.
    expectUnbound(files, graph, [
      site("«load»();", "unresolved-import", "load", "./missing.js"),
      site("new «Missing»()", "unresolved-import", "Missing", "../lib/missing", "new"),
      site("alias.«run»()", "unresolved-import", "alias.run", "@app/missing"),
      site("«hashed»();", "unresolved-import", "hashed", "#internal/missing"),
      site("«shared»();", "unresolved-import", "shared", "@shop/shared/api"),
      site("<«Widget» />", "unresolved-import", "Widget", "./widgets", "jsx"),
    ]);
    expect(coverageOf(graph)).toEqual([["src/uses.tsx", 10, 0, 4, 6]]);
  });
});

describe("the names that a file of the snapshot exports from another module", () => {
  test("give outside to a call of a name that a file of the snapshot exports from an external package through a paths alias", () => {
    // The case of the Choom snapshot: the alias @/lib/utils resolves, and utils.ts exports cn from the package cn.
    const files: Files = { "src/lib/utils.ts": "export { cn } from \"cn\";\n",
      "src/components/ui/button.tsx": "import { cn } from \"@/lib/utils\";\n\nexport function Button() {\n  return cn('button');\n}\n" };
    const graph = graphOf(files, settingsWith([{ ...bundlerOptions, paths: { "@/*": ["./src/*"] }, pathsBasePath: "/repo" },
      Object.keys(files)]));
    expect(graph.unbound).toEqual([]);
    expect(coverageOf(graph)).toEqual([["src/components/ui/button.tsx", 1, 0, 1, 0], ["src/lib/utils.ts", 0, 0, 0, 0]]);
  });

  test("follow the chain of exports to the first module name that does not resolve, and take its kind for the file that " +
    "writes it", () => {
    const files: Files = {
      "src/lib/theme.css": "body {}\n",
      "src/lib/utils.ts": [
        "export { cn } from 'cn';",
        "export { cn as join } from 'cn';",
        "export { load } from './missing.js';",
        "export { load as start } from './missing.js';",
        "export { theme } from './theme.css';",
        "",
      ].join("\n"),
      "src/lib/chain.ts": "export { cn as chained, load as chainedLoad } from './utils';\n",
      // An export list entry without a module name, of a name that the file imports.
      "src/lib/local.ts": "import { cn } from 'cn';\n\nexport { cn as local };\n",
      // The type checker cannot say which module gives a name of export * from a module that does not resolve.
      "src/lib/star.ts": "export * from 'cn';\n",
      "src/use.ts": [
        "import { cn, join, load, start, theme } from './lib/utils';",
        "import { chained, chainedLoad } from './lib/chain';",
        "import { local } from './lib/local';",
        "import { cn as starred } from './lib/star';",
        "",
        "export function use() {",
        "  cn('a');",
        "  join('b');",
        "  theme();",
        "  chained('c');",
        "  local('e');",
        "  load();",
        "  start();",
        "  chainedLoad();",
        "  starred('d');",
        "}",
        "",
      ].join("\n"),
    };
    const graph = graphOf(files);
    const site = siteOf("src/use.ts");
    // ./theme.css names a file of utils.ts that is not source code. writtenPath is the module name that the caller writes.
    expectUnbound(files, graph, [
      site("«load»();", "unresolved-import", "load", "./lib/utils"),
      site("«start»();", "unresolved-import", "start", "./lib/utils"),
      site("«chainedLoad»();", "unresolved-import", "chainedLoad", "./lib/chain"),
      site("«starred»('d')", "unresolved-import", "starred", "./lib/star"),
    ]);
    expect(coverageOf(graph).find(([path]) => path === "src/use.ts")).toEqual(["src/use.ts", 9, 0, 5, 4]);
  });
});

describe("the call sites whose target is outside the snapshot", () => {
  test("count a declaration of a library, a name of an external package also through a member path, and a name that no " +
    "file declares, and list none of them", () => {
    const files: Files = { "src/outside.ts": [
      "import assert from 'node:assert/strict';",
      "import { test } from 'node:test';",
      "",
      "export function check(rows: string[]) {",
      "  rows.map((row) => row.trim());",
      "  JSON.stringify(rows);",
      "  new Map();",
      "  assert.ok(rows);",
      "  assert.strict.equal(1, 1);",
      "  test('x', () => {});",
      "  process.exit(1);",
      "  undeclared();",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    expect(graph.unbound).toEqual([]);
    expect(coverageOf(graph)).toEqual([["src/outside.ts", 9, 0, 9, 0]]);
  });
});

describe("the bound call sites", () => {
  test("bind a call to a declaration of another file or of the same file, a method through this, a parameter that holds " +
    "a callback, and a function or a class in place", () => {
    const files: Files = { [billingPath]: billing, "src/bound.ts": [
      "import { createInvoice } from './billing';",
      "",
      "function helper() {",
      "  return 1;",
      "}",
      "export class Service {",
      "  run(handler: () => void) {",
      "    createInvoice('other file');",
      "    helper();",
      "    this.flush();",
      "    handler();",
      "    (() => 1)();",
      "    new (class {})();",
      "    (function named() {})();",
      "  }",
      "  flush() {}",
      "}",
      "",
    ].join("\n") };
    const graph = graphOf(files);
    expect(coverageOf(graph)).toEqual([[billingPath, 0, 0, 0, 0], ["src/bound.ts", 7, 7, 0, 0]]);
    // Only the declaration of another file has an edge.
    expectEdges(files, graph, [
      { path: "src/bound.ts", at: "«createInvoice»('other file')", kind: "call", to: `${billingPath}#createInvoice`, written: "./billing" },
    ]);
  });
});

describe("the forms of a call site", () => {
  test("count a decorator, a tagged template and a JSX element of a component, the call of @Component() one time, and not " +
    "super(...), import(...) or an element of the host", () => {
    const files: Files = {
      "src/view.tsx": [
        "export function Page() {",
        "  return null;",
        "}",
        "export function sealed(_target: unknown, _context: unknown) {}",
        "export function Component() {",
        "  return sealed;",
        "}",
        "export function tag(parts: TemplateStringsArray) {",
        "  return parts;",
        "}",
        "",
      ].join("\n"),
      "src/forms.tsx": [
        "import { Component, Page, sealed, tag } from './view';",
        "",
        "class Base {}",
        "@sealed",
        "@Component()",
        "export class Shop extends Base {",
        "  constructor() {",
        "    super();",
        "  }",
        "  render() {",
        "    void import('./view');",
        "    tag`receipt`;",
        "    return <div><Page /></div>;",
        "  }",
        "}",
        "",
      ].join("\n") };
    const graph = graphOf(files);
    expect(coverageOf(graph)).toEqual([["src/forms.tsx", 4, 4, 0, 0], ["src/view.tsx", 0, 0, 0, 0]]);
  });
});

describe("the order of the unbound call sites", () => {
  test("follows the caller paths, then the source order in a file, and numbers the sites in that order", () => {
    const files: Files = {
      "src/b.ts": "declare const data: any;\nexport function b() {\n  data.second();\n  data.first();\n}\n",
      "src/a.ts": "declare const data: any;\ndata.top();\nexport const nested = () => data.outer(data.inner());\n",
      "test/a.test.ts": "declare const data: any;\ndata.test();\nexport {};\n" };
    const graph = graphOf(files, settingsOf(["test/a.test.ts"], ["src/a.ts", "src/b.ts"]));
    expect(graph.unbound.map(({ id, group, from, expression }) => [id, group, from.path, from.symbol, from.declaration, expression]))
      .toEqual([
        ["call-graph-001-unbound-1", "compiler-2", "src/a.ts", null, null, "data.top"],
        ["call-graph-001-unbound-2", "compiler-2", "src/a.ts", "nested", "nested", "data.outer"],
        ["call-graph-001-unbound-3", "compiler-2", "src/a.ts", "nested", "nested", "data.inner"],
        ["call-graph-001-unbound-4", "compiler-2", "src/b.ts", "b", "b", "data.second"],
        ["call-graph-001-unbound-5", "compiler-2", "src/b.ts", "b", "b", "data.first"],
        ["call-graph-001-unbound-6", "compiler-1", "test/a.test.ts", null, null, "data.test"],
      ]);
    // One entry for each file of a group, in path order, and callSites is the sum of the three classes.
    expect(coverageOf(graph)).toEqual([["src/a.ts", 3, 0, 0, 3], ["src/b.ts", 2, 0, 0, 2], ["test/a.test.ts", 1, 0, 0, 1]]);
    expect(graph.coverage.every(({ callSites, bound, outside, unbound }) => callSites === bound + outside + unbound)).toBe(true);
  });
});
