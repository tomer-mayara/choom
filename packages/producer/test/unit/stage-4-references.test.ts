import { describe, expect, test } from "bun:test";
import { pathsAliasKey } from "../../src/stage-4-references.ts";

// The key of the paths option that a module name matches (stage-4-references.ts). The
// call graph tells a paths alias from a package name with it.
describe("pathsAliasKey", () => {
  const paths = { "@billing/invoice": ["./src/invoice.ts"], "@billing/*": ["./src/billing/*"], "@billing/old/*": ["./old/*"],
    "*.css": ["./styles/*.css"], "@two/*/*": ["./two/*/*"], "*": ["./types/*"] };

  // As TypeScript matches a non-relative module name: an exact key first, else the key with one * whose prefix is the longest.
  test.each([
    ["@billing/invoice", "@billing/invoice"],
    ["@billing/payment", "@billing/*"],
    ["@billing/old/payment", "@billing/old/*"],
    ["theme.css", "*.css"],
  ])("matches %s with the key %s", (name, key) => {
    expect(pathsAliasKey(paths, name)).toBe(key);
  });

  // A key * alone matches every package name, and a key with two * is not a pattern for TypeScript.
  test.each(["zod", "@two/a/b", "@billing"])("matches no alias for %s", (name) => {
    expect(pathsAliasKey(paths, name)).toBeUndefined();
  });
});
