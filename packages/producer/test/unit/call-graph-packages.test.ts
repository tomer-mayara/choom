import { describe, expect, test } from "bun:test";
import type { CallGraph } from "../../src/generated/contracts.ts";
import { bundlerOptions, coverageOf, type Expected, expectEdges, expectUnbound, type Files, graphOf, settingsWith }
  from "../support/call-graph-snapshot.ts";

// The imports of a workspace member by the name of its package (CR-006, ticket G5), from
// the call graph builder of call-graph collect on small snapshots in a scratch folder.
// The type checker finds a member by its name as through a link in the node_modules
// folder of the folder of the workspace, and TypeScript reads the exports, types and main
// fields of the package.json of the member. call-graph-workspaces.test.ts has the rules of
// the members.
const json = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";
const root = json({ name: "shop", private: true, workspaces: ["packages/*"] });
const app = json({ name: "@shop/app", private: true });
const checkoutPath = "packages/app/src/checkout.ts";
const prices = "export function priceOf(cents: number): string {\n  return String(cents);\n}\nexport interface Price {\n  cents: number;\n}\n";
// An expected edge from the checkout of the package app.
const checkout = (at: string, to: string, written: string, kind: Expected["kind"] = "call"): Expected =>
  ({ path: checkoutPath, at, kind, to, written });
const sourcePaths = (files: Files): string[] => Object.keys(files).filter((path) => /\.[jt]s$/.test(path));

describe("an import by the name of a workspace member", () => {
  test("resolves through the exports of the member to its source files, also for a subpath and a name without a scope", () => {
    const files: Files = { "package.json": root, "packages/app/package.json": app,
      "packages/model/package.json": json({ name: "@shop/model", exports: { ".": "./src/index.ts", "./prices": "./src/prices.ts" } }),
      "packages/model/src/index.ts": "export { priceOf } from './prices';\n",
      "packages/model/src/prices.ts": prices,
      "packages/format/package.json": json({ name: "format", exports: "./src/format.ts" }),
      "packages/format/src/format.ts": "export function format(text: string): string {\n  return text.trim();\n}\n",
      [checkoutPath]: "import { priceOf } from '@shop/model';\nimport { priceOf as price } from '@shop/model/prices';\n" +
        "import { format } from 'format';\n\nexport function checkout(cents: number): string {\n" +
        "  return format(priceOf(cents) + price(cents));\n}\n" };
    const graph = graphOf(files);
    expectEdges(files, graph, [
      checkout("return «format»(", "packages/format/src/format.ts#format", "format"),
      checkout("format(«priceOf»(cents)", "packages/model/src/prices.ts#priceOf", "@shop/model"),
      checkout("+ «price»(cents)", "packages/model/src/prices.ts#priceOf", "@shop/model/prices"),
    ]);
    expect(coverageOf(graph).find(([path]) => path === checkoutPath)).toEqual([checkoutPath, 3, 3, 0, 0]);
    expect({ unresolvedModules: graph.unresolvedModules, packages: graph.packages }).toEqual({ unresolvedModules: [], packages: [
      { name: "@shop/app", path: "packages/app", workspace: "package.json" },
      { name: "@shop/model", path: "packages/model", workspace: "package.json" },
      { name: "format", path: "packages/format", workspace: "package.json" },
    ] });
  });

  test("resolves through a types condition that names a source file when the import condition names build output " +
    "that the snapshot does not hold", () => {
    const files: Files = { "package.json": root, "packages/app/package.json": app,
      "packages/model/package.json": json({ name: "@shop/model", type: "module",
        exports: { ".": { types: "./src/index.ts", import: "./dist/index.js" } } }),
      "packages/model/src/index.ts": prices,
      [checkoutPath]: "import { priceOf } from '@shop/model';\n\nexport const total = priceOf(1);\n" };
    const graph = graphOf(files);
    expectEdges(files, graph, [checkout("= «priceOf»(1)", "packages/model/src/index.ts#priceOf", "@shop/model")]);
    expect(graph.unresolvedModules).toEqual([]);
  });

  test("reads the types field and the main field of a member without exports, also for a JavaScript file", () => {
    const files: Files = { "package.json": root, "packages/app/package.json": app,
      "packages/typed/package.json": json({ name: "@shop/typed", types: "./src/index.ts", main: "./dist/index.js" }),
      "packages/typed/src/index.ts": prices,
      "packages/plain/package.json": json({ name: "@shop/plain", main: "./lib/plain.js" }),
      "packages/plain/lib/plain.js": "export function plain() {\n  return 1;\n}\n",
      [checkoutPath]: "import { priceOf } from '@shop/typed';\nimport { plain } from '@shop/plain';\n\n" +
        "export const both = [priceOf(1), plain()];\n" };
    expectEdges(files, graphOf(files), [
      checkout("[«priceOf»(1)", "packages/typed/src/index.ts#priceOf", "@shop/typed"),
      checkout("«plain»()]", "packages/plain/lib/plain.js#plain", "@shop/plain"),
    ]);
  });

  test("gives a type-only import from a member a type edge", () => {
    const files: Files = { "package.json": root, "packages/app/package.json": app,
      "packages/model/package.json": json({ name: "@shop/model", exports: "./src/index.ts" }),
      "packages/model/src/index.ts": prices,
      [checkoutPath]: "import type { Price } from '@shop/model';\n\nexport const free: Price = { cents: 0 };\n" };
    expectEdges(files, graphOf(files), [checkout("free: «Price»", "packages/model/src/index.ts#Price", "@shop/model", "type")]);
  });

  test("does not resolve when the only entry point of the member is build output that the snapshot does not hold", () => {
    const files: Files = { "package.json": root, "packages/app/package.json": app,
      "packages/model/package.json": json({ name: "@shop/model", exports: { ".": "./dist/index.js" } }),
      "packages/model/src/index.ts": prices,
      "packages/legacy/package.json": json({ name: "@shop/legacy", main: "dist/legacy.js" }),
      "packages/legacy/src/legacy.ts": "export function old(): number {\n  return 1;\n}\n",
      [checkoutPath]: "import { priceOf } from '@shop/model';\nimport { old } from '@shop/legacy';\n\n" +
        "export const both = [priceOf(1), old()];\n" };
    const graph = graphOf(files);
    // The members have their links, but the type checker finds no file at their entry points.
    expect({ edges: graph.edges, unresolvedModules: graph.unresolvedModules, packages: graph.packages.map(({ name }) => name) })
      .toEqual({ edges: [], packages: ["@shop/app", "@shop/legacy", "@shop/model"], unresolvedModules: [
        { name: "@shop/legacy", kind: "snapshot-package", imports: 1 }, { name: "@shop/model", kind: "snapshot-package", imports: 1 }] });
    expectUnbound(files, graph, [
      { path: checkoutPath, at: "[«priceOf»(1)", kind: "call", reason: "unresolved-import", expression: "priceOf", written: "@shop/model" },
      { path: checkoutPath, at: "«old»()]", kind: "call", reason: "unresolved-import", expression: "old", written: "@shop/legacy" },
    ]);
  });
});

describe("the files of a workspace member", () => {
  // The member model, whose own file total.ts calls priceOf, and the package app, which calls it by the name of the package.
  const files: Files = { "package.json": root, "packages/app/package.json": app,
    "packages/model/package.json": json({ name: "@shop/model", exports: { ".": "./src/prices.ts" } }),
    "packages/model/src/prices.ts": prices,
    "packages/model/src/total.ts": "import { priceOf } from './prices';\n\nexport function total(cents: number): string {\n" +
      "  return priceOf(cents);\n}\n",
    [checkoutPath]: "import { priceOf } from '@shop/model';\n\nexport const shown = priceOf(1);\n" };
  const expectOneFile = (graph: CallGraph): void => expectEdges(files, graph, [
    checkout("= «priceOf»(1)", "packages/model/src/prices.ts#priceOf", "@shop/model"),
    { path: "packages/model/src/total.ts", at: "return «priceOf»(cents)", kind: "call", to: "packages/model/src/prices.ts#priceOf",
      written: "./prices" },
  ]);

  test("keep their snapshot paths: a caller in the member and a caller in another package bind to the same declaration", () => {
    expectOneFile(graphOf(files));
  });

  test("keep their snapshot paths also when the compiler settings preserve the links", () => {
    expectOneFile(graphOf(files, settingsWith([{ ...bundlerOptions, preserveSymlinks: true }, sourcePaths(files)])));
  });
});
