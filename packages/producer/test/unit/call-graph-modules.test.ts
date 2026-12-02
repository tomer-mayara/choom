import { describe, expect, test } from "bun:test";
import { savedMessage } from "../../src/call-graph.ts";
import { bundlerOptions as bundler, coverageOf, type Files, graphOf, settingsWith } from "../support/call-graph-snapshot.ts";

// The module names that do not resolve, the files that the call graph did not read and
// the limits of size of the record (CR-006, ticket G3), from the call graph builder of
// call-graph collect on small snapshots in a scratch folder.
const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");

describe("the module names that do not resolve", () => {
  test("list each name with its kind and the number of its loads, in the order of the names", () => {
    const files: Files = {
      "packages/shared/package.json": JSON.stringify({ name: "@shop/shared" }),
      "src/theme.css": "body {}\n",
      "src/loads.ts": [
        "import './side-effect.js';",
        "import { a } from './missing.js';",
        "export { b } from './missing.js';",
        "import c = require('./missing.js');",
        "export type D = import('./missing.js').D;",
        "export const e = () => import('./missing.js');",
        "export const f = (name: string) => import(name);",
        "export const g = require('./required.js');",
        "import './theme.css';",
        "import { h } from '@shop/shared';",
        "import { i } from 'node:test';",
        "import { j } from '#internal';",
        "export const all = [a, c, h, i, j];",
        "",
      ].join("\n"),
      "src/loads.js": "const k = require('./missing.js');\nconst l = require.resolve('./missing.js');\nmodule.exports = { k, l };\n",
    };
    // A require call of a TypeScript file and a computed name are not loads. A name of a file that is not source code is not listed.
    expect(graphOf(files).unresolvedModules).toEqual([
      { name: "#internal", kind: "alias", imports: 1 },
      { name: "./missing.js", kind: "relative", imports: 6 },
      { name: "./side-effect.js", kind: "relative", imports: 1 },
      { name: "@shop/shared", kind: "snapshot-package", imports: 1 },
      { name: "node:test", kind: "external", imports: 1 },
    ]);
  });

  test("give a name one entry for each kind, when the settings of two groups give it two kinds", () => {
    const files: Files = { "src/a.ts": "import { x } from '@app/missing';\nexport const a = x;\n",
      "test/b.ts": "import { x } from '@app/missing';\nexport const b = x;\n" };
    const graph = graphOf(files, settingsWith([{ ...bundler, paths: { "@app/*": ["./src/*"] }, pathsBasePath: "/repo" }, ["src/a.ts"]],
      [bundler, ["test/b.ts"]]));
    expect(graph.unresolvedModules).toEqual([
      { name: "@app/missing", kind: "alias", imports: 1 },
      { name: "@app/missing", kind: "external", imports: 1 },
    ]);
  });
});

describe("the files that the call graph did not read", () => {
  test("list each source file and each file that the type checker reads that is not UTF-8 text or larger than 2 MiB, " +
    "and do not stop for a package.json that is not UTF-8 text", () => {
    const nodeNext = { target: 99, module: 199, moduleResolution: 99, resolveJsonModule: true };
    const files: Files = {
      // The type checker reads the package.json of a file for its module format.
      "package.json": latin1("{ \"name\": \"café\", \"type\": \"module\" }\n"),
      // The call graph reads no other file, so it never reads the bytes of this image.
      "assets/logo.png": 3 * 1024 * 1024,
      "src/data.json": latin1("{ \"name\": \"café\" }\n"),
      "src/latin1.ts": latin1("export const café = 1;\n"),
      "src/large.ts": 2 * 1024 * 1024 + 1,
      "src/orders.ts": "import { café } from './latin1.js';\nimport { large } from './large.js';\n" +
        "import data from './data.json' with { type: 'json' };\n\nexport const all = [café, large, data];\n",
    };
    const graph = graphOf(files, settingsWith([nodeNext, ["src/latin1.ts", "src/large.ts", "src/orders.ts"]]));
    expect(graph.skipped).toEqual([
      { path: "package.json", reason: "The file is not UTF-8 text." },
      { path: "src/data.json", reason: "The file is not UTF-8 text." },
      { path: "src/large.ts", reason: "The file is larger than 2 MiB." },
      { path: "src/latin1.ts", reason: "The file is not UTF-8 text." },
    ]);
    expect(graph.groups.map(({ files: paths }) => paths)).toEqual([["src/orders.ts"]]);
    // The type checker does not see a skipped file, so an import of it does not resolve.
    expect(graph.unresolvedModules).toEqual([
      { name: "./large.js", kind: "relative", imports: 1 },
      { name: "./latin1.js", kind: "relative", imports: 1 },
    ]);
  });
});

describe("the limits of size", () => {
  test("hold the first edges and the first unbound call sites of each reason, and count the others", () => {
    const files: Files = {
      "src/billing.ts": "export function createInvoice(id: string) {\n  return { id };\n}\n",
      "src/many.ts": [
        "import { createInvoice } from './billing';",
        "declare const data: any;",
        "declare const handlers: Record<string, () => void>;",
        "",
        "createInvoice('a');",
        "createInvoice('b');",
        "createInvoice('c');",
        "handlers[String(1)]();",
        "data.run();",
        "handlers[String(2)]();",
        "",
      ].join("\n") };
    const graph = graphOf(files, undefined, { edges: 2, unboundSites: 1 });
    expect(graph.edges.map(({ id, from }) => [id, from.start.line])).toEqual([["call-graph-001-edge-1", 5], ["call-graph-001-edge-2", 6]]);
    expect(graph.omittedEdges).toBe(1);
    expect(graph.unbound.map(({ id, reason, expression }) => [id, reason, expression])).toEqual([
      ["call-graph-001-unbound-1", "computed-member", "handlers[String(1)]"],
      ["call-graph-001-unbound-2", "untyped-value", "data.run"],
    ]);
    expect(graph.unboundCounts).toEqual([
      { reason: "computed-member", sites: 2, saved: 1 }, { reason: "computed-callee", sites: 0, saved: 0 },
      { reason: "untyped-value", sites: 1, saved: 1 }, { reason: "unresolved-type", sites: 0, saved: 0 },
      { reason: "unknown-member", sites: 0, saved: 0 }, { reason: "unresolved-import", sites: 0, saved: 0 },
    ]);
    // The coverage counts each call site: the limits apply only to the lists.
    expect(coverageOf(graph)).toEqual([["src/billing.ts", 0, 0, 0, 0], ["src/many.ts", 8, 3, 2, 3]]);
    // call-graph collect prints a second line when the record omits edges.
    expect(savedMessage("evidence/call-graph-001/call-graph.json", graph)).toBe("Saved evidence/call-graph-001/call-graph.json " +
      "with 1 compiler group, 2 edges, 8 call sites, 3 unbound call sites and 0 skipped files.\nThe record omits 1 edge after the first 2.");
  });
});
