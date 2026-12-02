import { describe, expect, test } from "bun:test";
import type { CallGraph, CallGraphPackage } from "../../src/generated/contracts.ts";
import { expectUnbound, type Files, graphOf } from "../support/call-graph-snapshot.ts";

// The workspace members that the type checker of the call graph finds by their names
// (CR-006, ticket G5), and the packages list of the record, from the call graph builder of
// call-graph collect on small snapshots in a scratch folder. call-graph-packages.test.ts
// has the imports through the exports, types and main fields of a member.
const json = (value: unknown): string => JSON.stringify(value, null, 2) + "\n";
const latin1 = (text: string): Buffer => Buffer.from(text, "latin1");
// A package folder: its package.json, with the name, the exports of src/index.ts and other
// fields, and src/index.ts, which declares the function `declared`.
const pack = (folder: string, name: string, declared: string, fields: Record<string, unknown> = {}): Files => ({
  [`${folder}/package.json`]: json({ name, exports: "./src/index.ts", ...fields }),
  [`${folder}/src/index.ts`]: `export function ${declared}(): number {\n  return 1;\n}\n`,
});
// A file that imports a function from each package by the name of the package, and calls it.
const caller = (path: string, imports: [string, string][]): Files => ({
  [path]: imports.map(([declared, name]) => `import { ${declared} } from '${name}';\n`).join("") +
    `\nexport const all = [${imports.map(([declared]) => declared + "()").join(", ")}];\n` });
const appPath = "packages/app/src/app.ts";

// The edges of a call graph as the caller path and the target, the module names that do not resolve with their kinds,
// and the links.
function imports(graph: CallGraph): { edges: string[][]; unresolved: string[]; packages: CallGraphPackage[] } {
  return { edges: graph.edges.map(({ from, to }) => [from.path, `${to.path}#${to.symbol}`]),
    unresolved: graph.unresolvedModules.map(({ name, kind }) => `${name} ${kind}`), packages: graph.packages };
}

describe("the workspace members", () => {
  test.each<[string, Files, string]>([
    ["the workspaces list of a package.json", { "package.json": json({ name: "shop", workspaces: ["packages/*"] }) }, "package.json"],
    ["the packages list of the workspaces object of a package.json",
      { "package.json": json({ name: "shop", workspaces: { packages: ["packages/*"], nohoist: ["**/react"] } }) }, "package.json"],
    ["a pnpm-workspace.yaml", { "package.json": json({ name: "shop" }), "pnpm-workspace.yaml": "packages:\n  - 'packages/*'\n" },
      "pnpm-workspace.yaml"],
  ])("are the named packages that a pattern of %s matches", (_name, declaration, workspace) => {
    const files: Files = { ...declaration, ...pack("packages/model", "@shop/model", "priceOf"), ...caller(appPath, [["priceOf", "@shop/model"]]) };
    expect(imports(graphOf(files))).toEqual({ edges: [[appPath, "packages/model/src/index.ts#priceOf"]], unresolved: [],
      packages: [{ name: "@shop/model", path: "packages/model", workspace }] });
  });

  test("include the folder of the workspace for the pattern .", () => {
    const files: Files = { "pnpm-workspace.yaml": "packages:\n  - '.'\n", "package.json": json({ name: "shop", exports: "./src/index.ts" }),
      "src/index.ts": "export function open(): number {\n  return 1;\n}\n", ...caller(appPath, [["open", "shop"]]) };
    expect(imports(graphOf(files))).toEqual({ edges: [[appPath, "src/index.ts#open"]], unresolved: [],
      packages: [{ name: "shop", path: ".", workspace: "pnpm-workspace.yaml" }] });
  });

  test("do not include a folder that a pattern with ! removes, in any order of the patterns", () => {
    // A ./ at the start and a / at the end do not change a pattern. An entry that is not a text, and a pattern that
    // picomatch cannot read, such as an empty pattern, match no folder.
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["!packages/legacy", "./packages/*/", "tools/*", "/", "!", 7] }),
      ...pack("packages/model", "@shop/model", "priceOf"), ...pack("packages/legacy", "@shop/legacy", "old"), ...pack("tools/build", "build", "build"),
      ...caller(appPath, [["priceOf", "@shop/model"], ["old", "@shop/legacy"], ["build", "build"]]) };
    expect(imports(graphOf(files))).toEqual({ edges: [[appPath, "packages/model/src/index.ts#priceOf"], [appPath, "tools/build/src/index.ts#build"]],
      unresolved: ["@shop/legacy snapshot-package"], packages: [{ name: "@shop/model", path: "packages/model", workspace: "package.json" },
        { name: "build", path: "tools/build", workspace: "package.json" }] });
  });

  test("of a package.json below the root are found only from the files in its folder and below it", () => {
    // The folder examples/demo has a named package.json, but no pattern of the root matches it.
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["packages/*"] }),
      "examples/demo/package.json": json({ name: "demo", workspaces: ["libs/*"] }), ...pack("examples/demo/libs/util", "@demo/util", "util"),
      ...caller("examples/demo/src/main.ts", [["util", "@demo/util"]]), ...caller(appPath, [["util", "@demo/util"]]) };
    const graph = graphOf(files);
    expect(imports(graph)).toEqual({ edges: [["examples/demo/src/main.ts", "examples/demo/libs/util/src/index.ts#util"]],
      unresolved: ["@demo/util snapshot-package"],
      packages: [{ name: "@demo/util", path: "examples/demo/libs/util", workspace: "examples/demo/package.json" }] });
    expectUnbound(files, graph, [{ path: appPath, at: "[«util»()]", kind: "call", reason: "unresolved-import", expression: "util",
      written: "@demo/util" }]);
  });
});

describe("the packages that get no link", () => {
  test("are two members of one workspace with one name, and a package that is not a workspace member", () => {
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["packages/*"] }),
      ...pack("packages/model", "@shop/model", "priceOf"), ...pack("packages/copy", "@shop/model", "priceOf"),
      ...pack("examples/demo", "@shop/demo", "demo"), ...caller(appPath, [["priceOf", "@shop/model"], ["demo", "@shop/demo"]]) };
    expect(imports(graphOf(files)))
      .toEqual({ edges: [], unresolved: ["@shop/demo snapshot-package", "@shop/model snapshot-package"], packages: [] });
  });

  test("are two members of different workspaces with one name and one version, which TypeScript takes for one package", () => {
    const workspace = (folder: string, version: string): Files => ({
      [`${folder}/package.json`]: json({ name: folder, workspaces: ["packages/*"] }),
      ...pack(`${folder}/packages/model`, "@shop/model", "priceOf", { version }),
      ...caller(`${folder}/${appPath}`, [["priceOf", "@shop/model"]]) });
    // With two versions, the caller of each workspace binds to the member of its own workspace.
    expect(imports(graphOf({ ...workspace("a", "1.0.0"), ...workspace("b", "2.0.0") })).edges).toEqual([
      [`a/${appPath}`, "a/packages/model/src/index.ts#priceOf"], [`b/${appPath}`, "b/packages/model/src/index.ts#priceOf"]]);
    expect(imports(graphOf({ ...workspace("a", "1.0.0"), ...workspace("b", "1.0.0") })))
      .toEqual({ edges: [], unresolved: ["@shop/model snapshot-package"], packages: [] });
  });

  test("are a member whose name is not name or @scope/name", () => {
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["packages/*"] }), ...pack("packages/model", "@shop/model", "priceOf"),
      ...pack("packages/up", "../up", "up"), ...pack("packages/scope", "@scope", "scope"), ...pack("packages/deep", "a/b", "deep") };
    expect(graphOf(files).packages.map(({ name }) => name)).toEqual(["@shop/model"]);
  });

  test("are a member whose link folder the snapshot holds, and a package in a node_modules folder", () => {
    // The snapshot holds a copy of @shop/model in node_modules. A package.json in a node_modules folder is not a member and
    // declares no workspace, and the call graph does not read a pnpm-workspace.yaml in a node_modules folder.
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["packages/*", "vendor/**"] }),
      ...pack("packages/model", "@shop/model", "priceOf"), ...pack("node_modules/@shop/model", "@shop/model", "priceOf"),
      ...pack("vendor/node_modules/kit", "kit", "kit"),
      "node_modules/tool/package.json": json({ name: "tool", workspaces: ["../../packages/*"] }),
      "node_modules/tool/pnpm-workspace.yaml": latin1("packages:\n  - 'caf\xe9/*'\n"),
      ...caller(appPath, [["priceOf", "@shop/model"], ["kit", "kit"]]) };
    const graph = graphOf(files);
    // The type checker finds the copy that the snapshot holds, as before.
    expect({ ...imports(graph), skipped: graph.skipped }).toEqual({ edges: [[appPath, "node_modules/@shop/model/src/index.ts#priceOf"]],
      unresolved: ["kit snapshot-package"], packages: [], skipped: [] });
  });
});

describe("the workspace files", () => {
  test("declare no workspace with a workspaces field that is not a list, or with a pnpm-workspace.yaml that is not YAML or " +
    "not UTF-8 text", () => {
    const files: Files = { "package.json": json({ name: "shop", workspaces: "packages/*" }),
      "pnpm-workspace.yaml": latin1("packages:\n  - 'caf\xe9/*'\n  - 'packages/*'\n"),
      "a/pnpm-workspace.yaml": "packages: [packages/*\n", "b/pnpm-workspace.yaml": "packages: packages/*\n",
      ...pack("packages/model", "@shop/model", "priceOf"), ...pack("a/packages/model", "@a/model", "a"), ...pack("b/packages/model", "@b/model", "b") };
    const graph = graphOf(files);
    expect({ packages: graph.packages, skipped: graph.skipped }).toEqual({ packages: [],
      skipped: [{ path: "pnpm-workspace.yaml", reason: "The file is not UTF-8 text." }] });
  });

  test("give packages each link in the order of the names, then of the files that declare the workspaces", () => {
    // The package.json and the pnpm-workspace.yaml of the root declare one workspace, so its members get one link each.
    const files: Files = { "package.json": json({ name: "shop", workspaces: ["packages/*"] }), "pnpm-workspace.yaml": "packages: ['packages/*']\n",
      ...pack("packages/b", "b", "fromRoot"), ...pack("packages/a", "@shop/a", "a"),
      "examples/shop/package.json": json({ name: "example", workspaces: ["packages/*"] }), ...pack("examples/shop/packages/b", "b", "fromExample"),
      ...caller(appPath, [["fromRoot", "b"], ["a", "@shop/a"]]), ...caller("examples/shop/src/main.ts", [["fromExample", "b"]]) };
    expect(imports(graphOf(files))).toEqual({ unresolved: [], edges: [
      ["examples/shop/src/main.ts", "examples/shop/packages/b/src/index.ts#fromExample"],
      [appPath, "packages/b/src/index.ts#fromRoot"], [appPath, "packages/a/src/index.ts#a"]],
    packages: [
      { name: "@shop/a", path: "packages/a", workspace: "package.json" },
      { name: "@shop/a", path: "packages/a", workspace: "pnpm-workspace.yaml" },
      { name: "b", path: "examples/shop/packages/b", workspace: "examples/shop/package.json" },
      { name: "b", path: "packages/b", workspace: "package.json" },
      { name: "b", path: "packages/b", workspace: "pnpm-workspace.yaml" },
    ] });
  });
});
