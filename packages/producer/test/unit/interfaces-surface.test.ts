import { describe, expect, test } from "bun:test";
import { savedMessage } from "../../src/interfaces-surface.ts";
import { allMembers, nameOf, surfaceHeader, surfaceOf } from "../support/surface-snapshot.ts";

// The record of the surface inventory (CR-006, ticket I1), from the builder of interfaces
// collect on small snapshots in a scratch folder: the order of the components, of their files
// and of their members, the ID of a member, the files that the inventory does not read, the
// skipped files and the limit of members.

describe("the surface inventory", () => {
  test("lists the components in the order of the model, the files that each reads in path order, and their members in that order", () => {
    const files = {
      "src/orders/orders.ts": "export class OrderService {\n  place(): void {}\n}\n",
      "src/billing/invoice.ts": "export interface Item {\n  sku: string;\n}\n\nexport function createInvoice(): void {}\n",
      "src/billing/a-rates.ts": "export const rate = 2;\n",
      "lib/money.ts": "export function cents(): number {\n  return 1;\n}\n",
      "src/legacy/exporter.ts": "export function exportRow(): void {}\n",
      "test/orders.test.ts": "export const fixture = new Map<string, number>();\n",
      "README.md": "# Shop\n",
    };
    const surface = surfaceOf(files, { orders: ["src/orders/orders.ts", "test/orders.test.ts"],
      billing: ["src/billing/invoice.ts", "src/billing/a-rates.ts", "lib/money.ts"], reporting: [] }, { tests: ["test/orders.test.ts"] });
    const { components, skipped, limits, ...header } = surface;
    expect(header).toEqual({ formatVersion: 1, ...surfaceHeader });
    expect({ skipped, limits: limits.length > 0 }).toEqual({ skipped: [], limits: true });
    expect(components.map(({ id, files: paths, members }) => [id, paths, members.map((member) => member.id)])).toEqual([
      ["orders", ["src/orders/orders.ts"], ["src/orders/orders.ts#OrderService", "src/orders/orders.ts#OrderService.place"]],
      ["billing", ["lib/money.ts", "src/billing/a-rates.ts", "src/billing/invoice.ts"],
        ["lib/money.ts#cents", "src/billing/a-rates.ts#rate", "src/billing/invoice.ts#Item", "src/billing/invoice.ts#Item.sku",
          "src/billing/invoice.ts#createInvoice"]],
      ["reporting", [], []],
    ]);
    expect(allMembers(surface).find(({ id }) => id === "src/billing/invoice.ts#Item.sku")).toEqual({
      id: "src/billing/invoice.ts#Item.sku", path: "src/billing/invoice.ts", symbol: "Item", member: "sku", visibility: "public",
      static: false, declarations: [{ kind: "property", lines: [2, 2], signature: null }],
      exportRoutes: [{ path: "src/billing/invoice.ts", name: "Item" }] });
    expect(savedMessage("evidence/interfaces-001/surface.json", surface))
      .toBe("Saved evidence/interfaces-001/surface.json with 7 members of 3 components and 0 skipped files.");
  });

  test("gives the declarations of one name to one member in the place of the first, with the lines of each declaration", () => {
    const surface = surfaceOf({ "src/billing/item.ts": ["/** One item. */", "export interface Item {", "  sku: string;", "}",
      "export function make(): void {}", "", "// More fields.", "export interface Item {", "  cents: number;", "}", ""].join("\n") },
    { billing: ["src/billing/item.ts"] });
    expect(allMembers(surface).map((member) => [nameOf(member), member.declarations.map(({ lines }) => lines)])).toEqual([
      ["Item", [[2, 4], [8, 10]]], ["Item.sku", [[3, 3]]], ["Item.cents", [[9, 9]]], ["make", [[5, 5]]]]);
  });

  test("gives a name of a variable statement the lines of the statement", () => {
    const surface = surfaceOf({ "src/billing/rates.ts": "export const low = 1,\n  high = {\n    level: 2,\n  };\n" },
      { billing: ["src/billing/rates.ts"] });
    expect(allMembers(surface).map((member) => [nameOf(member), member.declarations.map(({ lines }) => lines)])).toEqual([
      ["low", [[1, 4]]], ["high", [[1, 4]]], ["high.level", [[3, 3]]]]);
  });

  test("lists a file of a component that is not UTF-8 text or that is larger than 2 MiB in skipped, and does not read it", () => {
    const surface = surfaceOf({
      "src/billing/invoice.ts": "export function createInvoice(): void {}\n",
      "src/billing/latin1.ts": Buffer.from("export const café = 'é';\n", "latin1"),
      // The builder must not read a file that is larger than 2 MiB.
      "src/billing/large.ts": 3 * 1024 * 1024,
      "src/legacy/latin1.ts": Buffer.from("export const crème = 'è';\n", "latin1"),
    }, { billing: ["src/billing/invoice.ts", "src/billing/latin1.ts", "src/billing/large.ts"] });
    expect({ skipped: surface.skipped, files: surface.components[0]?.files, members: allMembers(surface).map(({ id }) => id) }).toEqual({
      skipped: [{ path: "src/billing/large.ts", reason: "The file is larger than 2 MiB." },
        { path: "src/billing/latin1.ts", reason: "The file is not UTF-8 text." }],
      files: ["src/billing/invoice.ts"], members: ["src/billing/invoice.ts#createInvoice"] });
    expect(savedMessage("surface.json", surface)).toBe("Saved surface.json with 1 member of 1 component and 2 skipped files.");
  });

  test("refuses an inventory with more members than its limit, and holds an inventory with as many members as its limit", () => {
    const files = { "src/billing/store.ts": "export class Store {\n  save(): void {}\n  load(): void {}\n}\nexport const rate = 2;\n" };
    const owners = { billing: ["src/billing/store.ts"] };
    expect(() => surfaceOf(files, owners, { limit: 3 }))
      .toThrow("The surface inventory has more than 3 members, so interfaces collect saves no record.");
    expect(allMembers(surfaceOf(files, owners, { limit: 4 }))).toHaveLength(4);
    expect(surfaceOf(files, owners).limits.at(-1)).toBe("interfaces collect refuses an inventory of more than 100,000 members.");
  });
});
