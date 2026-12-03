import { describe, expect, test } from "bun:test";
import { ScopeList } from "../../src/components-scope.ts";
import type { ComponentScope } from "../../src/generated/contracts.ts";
import type { SelectingRecord } from "../../src/stage-1-roles.ts";

// The scope list of the component pass (CR-006, ticket C3): each JavaScript and
// TypeScript file with the roles of the Stage 1 role records that select it, and
// whether the packet needs a note for it. The role records are a stub of the Stage 1
// review: the records that select each path.
const records: Record<string, SelectingRecord[]> = {
  "src/app.ts": [{ roleRef: "review-001#/roles/0", roles: ["source"] }],
  "src/gen/model.ts": [{ roleRef: "review-001#/roles/0", roles: ["source"] },
    { roleRef: "review-001#/roles/4", roles: ["generated", "source"] }],
  "test/app.test.ts": [{ roleRef: "review-001#/roles/1", roles: ["tests"] }],
};
const roles = { of: (path: string): SelectingRecord[] => records[path] ?? [] };
const header = { attemptId: "components-001", snapshotRef: "snapshot-check", reviewRef: "review-001" };
const paths = ["lib/util.ts", "src/app.ts", "src/gen/model.ts", "test/app.test.ts"];
const scope = (): ComponentScope => new ScopeList(roles).scope(header, paths);
const inventory = new Set([...paths, "README.md"]);

describe("the scope list", () => {
  test("lists each file in the given order with its roles, its role records and whether it needs a note", () => {
    const { files, limits, ...fields } = scope();
    expect(fields).toEqual({ formatVersion: 1, ...header });
    expect(files).toEqual([
      { path: "lib/util.ts", roles: [], roleRefs: [], noteRequired: true },
      { path: "src/app.ts", roles: ["source"], roleRefs: ["review-001#/roles/0"], noteRequired: true },
      { path: "src/gen/model.ts", roles: ["source", "generated"], roleRefs: ["review-001#/roles/0", "review-001#/roles/4"],
        noteRequired: false },
      { path: "test/app.test.ts", roles: ["tests"], roleRefs: ["review-001#/roles/1"], noteRequired: false },
    ]);
    expect(limits.length).toBeGreaterThan(0);
    for (const limit of limits) expect(limit).toMatch(/^\S.*\.$/);
  });

  test.each<[string, string[], boolean]>([
    ["no role record", [], true],
    ["the role unknown", ["unknown"], true],
    ["the role source", ["source"], true],
    ["the roles source and configuration", ["source", "configuration"], true],
    ["the role tests", ["tests"], false],
    ["the role generated", ["generated"], false],
    ["the roles source and tests", ["source", "tests"], false],
    ["the role configuration alone", ["configuration"], false],
    ["the roles unknown and documentation", ["unknown", "documentation"], false],
  ])("needs a note for a file with %s: %p", (_name, fileRoles, needed) => {
    expect(ScopeList.noteRequired(fileRoles)).toBe(needed);
  });
});

describe("the scope list of an attempt that hides files", () => {
  // Ticket C8: the outline does not list a hidden file, so the limit names only the scope list.
  const hiddenLimit = "The attempt hides files from the worker. A hidden file is not in files. The packet needs no note and no " +
    "owner for a hidden file.";

  test("leaves a hidden file out of files, and says so in its limits", () => {
    const value = new ScopeList(roles).scope(header, paths, new Set(["src/gen/model.ts", "src/app.yaml"]));
    expect(value.files.map(({ path }) => path)).toEqual(["lib/util.ts", "src/app.ts", "test/app.test.ts"]);
    expect(value.limits).toEqual([...scope().limits, hiddenLimit]);
  });

  test("keeps the files and the limits of a scope list without hidden files", () => {
    expect(new ScopeList(roles).scope(header, paths, new Set())).toEqual(scope());
    expect(scope().limits).not.toContain(hiddenLimit);
  });
});

describe("a saved scope list", () => {
  const saved = (value: unknown): ComponentScope | undefined => ScopeList.saved(value, header, inventory);
  const changed = (change: (value: ComponentScope) => unknown): ComponentScope | undefined =>
    saved(change(structuredClone(scope())));

  test("is the scope list that the attempt saved", () => {
    expect(saved(JSON.parse(JSON.stringify(scope())))).toEqual(scope());
  });

  test.each<[string, (value: ComponentScope) => unknown]>([
    ["another attempt", (value) => ({ ...value, attemptId: "components-002" })],
    ["another snapshot", (value) => ({ ...value, snapshotRef: "snapshot-other" })],
    ["another format version", (value) => ({ ...value, formatVersion: 2 })],
    ["a field that the record does not have", (value) => ({ ...value, extra: true })],
    ["no limits", ({ limits: _limits, ...value }) => value],
    ["a file that the inventory does not list", (value) => ({ ...value, files: [...value.files,
      { path: "src/missing.ts", roles: [], roleRefs: [], noteRequired: true }] })],
    ["two entries of one file", (value) => ({ ...value, files: [...value.files, value.files[0]] })],
    ["a file without noteRequired", (value) => ({ ...value, files: [{ path: "lib/util.ts", roles: [], roleRefs: [] }] })],
    ["a role that is not a text", (value) => ({ ...value, files: [{ path: "lib/util.ts", roles: [1], roleRefs: [],
      noteRequired: true }] })],
    ["a list instead of a record", (value) => [value]],
  ])("is refused for %s", (_name, change) => {
    expect(changed(change)).toBeUndefined();
  });
});
