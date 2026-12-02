import { describe, expect, test } from "bun:test";
import type { SurfaceInventory, SurfaceMember } from "../../src/generated/contracts.ts";
import { savedSurface } from "../../src/interfaces-inputs.ts";
import { memberOf } from "../support/interface-packet-check.ts";
import { surfaceHeader } from "../support/surface-snapshot.ts";

// The surface inventory that interfaces check reads (CR-006, tickets I2 and I3): savedSurface
// accepts the surface.json of the attempt, and refuses a record that is not the surface
// inventory of the attempt. Check 7 reads the signature of each declaration of a member, so a
// member needs a list of declarations that each have a signature that is a text or null. Files
// of the inventory that the attempt does not hide are a.ts and b.ts.
type Json = Record<string, unknown>;
const ids = { attemptId: "interfaces-001", snapshotRef: "snapshot-check" };
const paths = new Set(["src/a.ts", "src/b.ts"]);
const member = (id: string): SurfaceMember => ({ ...memberOf(id), visibility: "public", static: false,
  declarations: [{ kind: "method", lines: [2, 3], signature: "b(): void" }], exportRoutes: [{ path: "src/a.ts", name: "A" }] });
const inventory = (components: Json[] = [{ id: "shop", files: ["src/a.ts"], members: ["src/a.ts#A", "src/a.ts#A.b"].map(member) },
  { id: "tools", files: ["src/b.ts"], members: [member("src/b.ts#B")] }]): Json =>
  ({ formatVersion: 1, ...surfaceHeader, components, skipped: [], limits: ["The inventory has no usage data."] });
// The inventory with other members of the component shop.
const shop = (...members: unknown[]): Json => inventory([{ id: "shop", files: ["src/a.ts"], members }]);
// A member with these declarations.
const declaring = (...declarations: unknown[]): Json => shop({ ...member("src/a.ts#A"), declarations });

describe("the surface inventory of interfaces check", () => {
  test("accepts the surface.json of the attempt", () => {
    const value = inventory();
    expect(savedSurface(value, ids, paths)).toBe(value as unknown as SurfaceInventory);
  });

  // A declaration without a signature has null: a class, an interface, a field. A function can have overloads.
  test("accepts a member with a declaration that has no signature, and a member with more than one signature", () => {
    const overloads = [{ kind: "function", lines: [1, 1], signature: "b(): void" },
      { kind: "function", lines: [2, 2], signature: "b(x: number): void" }];
    for (const value of [declaring({ kind: "class", lines: [1, 5], signature: null }), declaring(...overloads)])
      expect(savedSurface(value, ids, paths)).toBe(value as unknown as SurfaceInventory);
  });

  test.each<[string, Json]>([
    ["of another attempt", { ...inventory(), attemptId: "interfaces-002" }],
    ["of another snapshot", { ...inventory(), snapshotRef: "snapshot-other" }],
    ["of another format version", { ...inventory(), formatVersion: 2 }],
    ["with a field that the contract does not have", { ...inventory(), members: [] }],
    ["with components that are not a list", { ...inventory(), components: {} }],
    ["with a component without an ID", inventory([{ id: "", files: [], members: [] }])],
    ["with two components with one ID", inventory([{ id: "shop", files: [], members: [] }, { id: "shop", files: [], members: [] }])],
    ["with a member whose ID is not its path, its symbol and its member", shop({ ...member("src/a.ts#A"), id: "src/a.ts#B" })],
    ["with a member whose member path is not a text or null", shop({ ...member("src/a.ts#A"), member: 3 })],
    ["with a member without exportRoutes", shop((({ exportRoutes: _routes, ...item }) => item)(member("src/a.ts#A")))],
    ["with a member whose declarations are not a list", shop({ ...member("src/a.ts#A"), declarations: {} })],
    ["with a declaration that is not a mapping", declaring("b(): void")],
    ["with a declaration without a signature", declaring({ kind: "method", lines: [2, 3] })],
    ["with a declaration whose signature is not a text or null", declaring({ kind: "method", lines: [2, 3], signature: 3 })],
    // Ticket I4: check 9 compares the lines of each declaration with the lines of the read records.
    ["with a declaration without lines", declaring({ kind: "method", signature: null })],
    ...[["the last line before the first", [3, 2]], ["the line 0", [0, 1]], ["one line number", [2]], ["three line numbers", [1, 2, 3]],
      ["a line number that is not an integer", [1, 2.5]], ["a text", "2-3"]].map(([name, lines]): [string, Json] =>
      [`with lines of a declaration with ${String(name)}`, declaring({ kind: "method", lines, signature: null })]),
    ["with two members with one ID", shop(member("src/a.ts#A"), member("src/a.ts#A"))],
    ["with a member in a file that is hidden or that the inventory does not have", shop(member("src/c.ts#C"))],
    // Ticket D2: check 10 reads the files of each component, the visibility of each member and the kind of each declaration.
    ["with files of a component that are not a list", inventory([{ id: "shop", files: "src/a.ts", members: [] }])],
    ["with a file of a component that is hidden or that the inventory does not have",
      inventory([{ id: "shop", files: ["src/a.ts", "src/c.ts"], members: [] }])],
    ["with a file two times in a component", inventory([{ id: "shop", files: ["src/a.ts", "src/a.ts"], members: [] }])],
    ["with a file in two components", inventory([{ id: "shop", files: ["src/a.ts"], members: [] },
      { id: "tools", files: ["src/a.ts", "src/b.ts"], members: [] }])],
    ["with a member in a file of another component", inventory([{ id: "shop", files: ["src/a.ts"], members: [member("src/b.ts#B")] },
      { id: "tools", files: ["src/b.ts"], members: [] }])],
    ["with a member whose visibility is not public or protected", shop({ ...member("src/a.ts#A"), visibility: "private" })],
    ["with a declaration without a kind", declaring({ lines: [2, 3], signature: null })],
    ["with a declaration of another kind", declaring({ kind: "constructor", lines: [2, 3], signature: null })],
    ["with a member that another member holds before that member", shop(member("src/a.ts#A.b"), member("src/a.ts#A"))],
    ["with a member whose top-level member is in another component", inventory([{ id: "shop", files: [], members: [member("src/a.ts#A")] },
      { id: "tools", files: [], members: [member("src/a.ts#A.b")] }])],
  ])("refuses a record %s", (_name, value) => {
    expect(savedSurface(value, ids, paths)).toBeUndefined();
  });

  test.each([["undefined", undefined], ["a list", []], ["a text", "surface"]])("refuses %s", (_name, value) => {
    expect(savedSurface(value, ids, paths)).toBeUndefined();
  });
});
