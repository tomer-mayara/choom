import { describe, expect, test } from "bun:test";
import type { SurfaceInventory } from "../../src/generated/contracts.ts";
import { type PassFiles } from "../support/snapshot-files.ts";
import { allMembers, type Owners, surfaceOf } from "../support/surface-snapshot.ts";

// The export routes of the surface inventory (CR-006, ticket I1), from the builder of
// interfaces collect on small snapshots in a scratch folder. A route is a file of the
// component that exports a top-level declaration, with the export name. The type checker
// follows each step of an export, and a route goes only through files of the component.

// Each member of the inventory as its ID and its routes, each route as its path and its name.
function routes(surface: SurfaceInventory): [string, string[]][] {
  return allMembers(surface).map(({ id, exportRoutes }) => [id, exportRoutes.map(({ path, name }) => `${path} ${name}`)]);
}
const routesOf = (files: PassFiles, owners: Owners, tests: string[] = []): [string, string[]][] =>
  routes(surfaceOf(files, owners, { tests }));

describe("the export routes", () => {
  test("go through export * from, a renamed export, an export list, a default export and export { } from", () => {
    const files = {
      "src/billing/invoice.ts": ["export function createInvoice(): void {}", "export function formatLine(): void {}",
        "function helper(): void {}", "export { helper, helper as assist };", "export default function (): void {}", ""].join("\n"),
      "src/billing/index.ts": "export * from './invoice';\nexport { formatLine as format, default as makeInvoice } from './invoice';\n",
      "src/billing/aliases.ts": ["import { createInvoice as make } from './invoice';", "import makeDefault from './invoice';",
        "export { make as create, makeDefault };", "export type { Row } from './rows';", ""].join("\n"),
      "src/billing/rows.ts": "export interface Row {\n  key: string;\n}\n",
    };
    const invoice = (name: string): string => `src/billing/invoice.ts ${name}`;
    const index = (name: string): string => `src/billing/index.ts ${name}`;
    expect(routesOf(files, { billing: Object.keys(files) })).toEqual([
      ["src/billing/invoice.ts#createInvoice", ["src/billing/aliases.ts create", index("createInvoice"), invoice("createInvoice")]],
      ["src/billing/invoice.ts#formatLine", [index("format"), index("formatLine"), invoice("formatLine")]],
      ["src/billing/invoice.ts#helper", [index("assist"), index("helper"), invoice("assist"), invoice("helper")]],
      // export * from does not give the default export, so the barrel exports it with an export { } from.
      ["src/billing/invoice.ts#default", ["src/billing/aliases.ts makeDefault", index("makeInvoice"), invoice("default")]],
      ["src/billing/rows.ts#Row", ["src/billing/aliases.ts Row", "src/billing/rows.ts Row"]],
      ["src/billing/rows.ts#Row.key", ["src/billing/aliases.ts Row", "src/billing/rows.ts Row"]],
    ]);
  });

  test("do not go through a file of another component or a file without an owner", () => {
    const files = {
      "src/billing/invoice.ts": "export function createInvoice(): void {}\n",
      "src/billing/index.ts": "export * from '../orders/barrel';\nexport * from '../shared/again';\n",
      "src/orders/barrel.ts": "export * from '../billing/invoice';\n",
      "src/shared/again.ts": "export { createInvoice as again } from '../billing/invoice';\n",
    };
    const surface = surfaceOf(files, { billing: ["src/billing/index.ts", "src/billing/invoice.ts"], orders: ["src/orders/barrel.ts"] });
    expect(routes(surface)).toEqual([["src/billing/invoice.ts#createInvoice", ["src/billing/invoice.ts createInvoice"]]]);
    // The barrel of orders exports a declaration of billing, which is not a member of orders.
    expect(surface.components.map(({ id, files: paths, members }) => [id, paths, members.length]))
      .toEqual([["billing", ["src/billing/index.ts", "src/billing/invoice.ts"], 1], ["orders", ["src/orders/barrel.ts"], 0]]);
  });

  test("do not go through a test file, which has no members", () => {
    const files = { "src/billing/invoice.ts": "export function createInvoice(): void {}\n",
      "test/billing.test.ts": "export { createInvoice as fromTest } from '../src/billing/invoice';\nexport const fixture = 1;\n" };
    const surface = surfaceOf(files, { billing: Object.keys(files) }, { tests: ["test/billing.test.ts"] });
    expect(routes(surface)).toEqual([["src/billing/invoice.ts#createInvoice", ["src/billing/invoice.ts createInvoice"]]]);
    expect(surface.components[0]?.files).toEqual(["src/billing/invoice.ts"]);
  });

  test("give no route to a name of export * as, and a top-level declaration without a route is not a member", () => {
    expect(routesOf({
      "src/billing/invoice.ts": ["export function createInvoice(): void {}", "function local(): number {", "  return 1;", "}",
        "const table = { entry: 1 };", "export const used = local() + table.entry;", ""].join("\n"),
      "src/billing/index.ts": "export * as billing from './invoice';\n",
    }, { billing: ["src/billing/index.ts", "src/billing/invoice.ts"] })).toEqual([
      ["src/billing/invoice.ts#createInvoice", ["src/billing/invoice.ts createInvoice"]],
      ["src/billing/invoice.ts#used", ["src/billing/invoice.ts used"]],
    ]);
  });

  test("go through an import that a file exports again, with a default import and a renamed import", () => {
    expect(routesOf({
      "src/billing/store.ts": "export class Store {}\nexport default function open(): Store {\n  return new Store();\n}\n",
      "src/billing/index.ts": "import open, { Store as Kept } from './store';\n\nexport { open, Kept };\nexport default Kept;\n",
    }, { billing: ["src/billing/index.ts", "src/billing/store.ts"] })).toEqual([
      ["src/billing/store.ts#Store", ["src/billing/index.ts Kept", "src/billing/index.ts default", "src/billing/store.ts Store"]],
      ["src/billing/store.ts#open", ["src/billing/index.ts open", "src/billing/store.ts default"]],
    ]);
  });
});
