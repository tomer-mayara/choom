import { describe, expect, test } from "bun:test";
import { pathOwners } from "../../src/code-units.ts";

// The components whose path selectors select a file: an exact path or a subtree,
// less the excluded paths.
describe("pathOwners", () => {
  const memberships = (entries: Record<string, { paths: string[]; excludePaths?: string[] }>) => new Map(Object.entries(entries));

  test("are the components whose path selectors select the file", () => {
    expect(pathOwners("src/billing.ts", memberships({ billing: { paths: ["src/billing.ts"] }, pricing: { paths: [] } })))
      .toEqual(["billing"]);
    expect(pathOwners("src/billing.ts", memberships({ app: { paths: ["src/**"], excludePaths: ["src/pricing/**"] } })))
      .toEqual(["app"]);
  });

  test("are none when an excluded path takes the file out", () => {
    expect(pathOwners("src/billing.ts", memberships({ app: { paths: ["src/**"], excludePaths: ["src/billing.ts"] },
      pricing: { paths: [] } }))).toEqual([]);
  });

  test("are all the components whose path selectors select the file, in the order of the memberships", () => {
    expect(pathOwners("src/billing.ts", memberships({ app: { paths: ["src/**"] }, billing: { paths: ["src/billing.ts"] } })))
      .toEqual(["app", "billing"]);
  });
});
