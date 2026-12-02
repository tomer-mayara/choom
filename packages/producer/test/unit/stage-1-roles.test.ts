import { describe, expect, test } from "bun:test";
import { StageOneRoles } from "../../src/stage-1-roles.ts";

// The rule of a run for the roles of its files (CR-006, ticket C3): a role record of
// the Stage 1 review selects a file when its selector is the exact path of the file
// or a folder that holds the file. The scope list of the component pass and the
// behavior entry candidates of Stage 4 use this one rule.
const record = (selector: unknown, roles: unknown) => ({ selector, roles, basis: "observed", evidenceRefs: ["inventory-001"] });
const review = { roles: [
  record("src", ["source"]),
  record("test/", ["tests"]),
  record("src/orders/orders.ts", ["source", "configuration"]),
  record("**/*.spec.ts", ["tests"]),
  record("docs/**", ["documentation"]),
  record("./lib", ["tests"]),
  record(7, ["tests"]),
  record("scripts", "tests"),
  record("src/orders", ["unknown", "source", 3, "source"]),
  record(" ", ["tests"]),
] };
const roles = new StageOneRoles(review, "review-001");
const refs = (path: string): string[] => roles.of(path).map((found) => found.roleRef);

describe("a role record of the Stage 1 review", () => {
  test.each([
    ["its exact path", "src/orders/orders.ts", 2],
    ["a folder without a final /", "src/app.ts", 0],
    ["a folder with a final /", "test/orders.test.ts", 1],
    ["a folder below the selected folder", "test/unit/deep/orders.test.ts", 1],
  ])("selects a file by %s", (_name, path, index) => {
    expect(refs(path)).toContain(`review-001#/roles/${index}`);
  });

  test.each([
    ["a file in a folder whose name only starts with the selector", "testing/orders.test.ts"],
    ["a file that only the pattern **/*.spec.ts would select", "e2e/server.spec.ts"],
    ["a file that only the pattern docs/** would select", "docs/guide.ts"],
    ["a file below a selector that starts with ./", "lib/helpers.ts"],
    ["a file that only a record without a text selector or a list of roles would select", "scripts/build.ts"],
  ])("does not select %s", (_name, path) => {
    expect(refs(path)).toEqual([]);
  });

  test("compares a selector with a pattern as text, so it selects only a file with that exact path", () => {
    expect(refs("**/*.spec.ts")).toEqual(["review-001#/roles/3"]);
    expect(refs("docs/**/guide.ts")).toEqual(["review-001#/roles/4"]);
  });

  test("gives each record that selects a file in the order of the review, with the text roles of the record", () => {
    expect(roles.of("src/orders/orders.ts")).toEqual([
      { roleRef: "review-001#/roles/0", roles: ["source"] },
      { roleRef: "review-001#/roles/2", roles: ["source", "configuration"] },
      { roleRef: "review-001#/roles/8", roles: ["unknown", "source", "source"] },
    ]);
  });

  test.each([[{}], [{ roles: [] }], [{ roles: "src" }]])("selects no file in a review %p without role records", (value) => {
    expect(new StageOneRoles(value, "review-001").of("src/app.ts")).toEqual([]);
  });
});

// Ticket D2: stage-1 finish refuses a role record whose selector selects no file of the inventory. The sentence names the
// selector, the number of the record from 1, and the form of a selector.
describe("the check of the selectors", () => {
  const inventory = ["lib/format.ts", "lib/util/text.ts", "package.json", "test/orders.test.ts"];
  const form = "A selector is the exact path of a file or of a folder, such as lib/ or lib. It is text, not a pattern.";
  const refusal = (selector: string, number: number): string =>
    `The selector ${selector} of the role record ${number} selects no file of the inventory. ${form}`;
  const checked = (...selectors: unknown[]) => () =>
    new StageOneRoles({ roles: selectors.map((selector) => record(selector, ["tests"])) }, "review-001").refuseUnselected(inventory);

  test("accepts the exact path of a file, and a folder with or without a final /, also a folder that holds only a folder", () => {
    expect(checked("package.json", "lib", "test/", "lib/util", "lib/util/text.ts")).not.toThrow();
  });

  test.each([
    ["a pattern", "lib/**"],
    ["a pattern of files", "**/*.test.ts"],
    ["a selector that starts with ./", "./lib"],
    ["a folder whose name only starts with the selector", "li"],
    ["a file that the inventory does not have", "src/app.ts"],
  ])("refuses %s, and names the selector and the form of a selector", (_name, selector) => {
    expect(checked(selector)).toThrow(refusal(selector, 1));
  });

  test("names the first record that selects no file, with its number in the review", () => {
    expect(checked("lib", "docs/**", "src")).toThrow(refusal("docs/**", 2));
    expect(checked(7, "lib", "src")).toThrow(refusal("src", 3));
  });
});
