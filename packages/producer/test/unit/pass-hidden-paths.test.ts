import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PassHiddenPaths } from "../../src/generated/contracts.ts";
import { HiddenFiles, HidePatterns, type Picomatch } from "../../src/pass-hidden-paths.ts";
import { runRipgrep } from "../../src/ripgrep.ts";
import { ripgrepArgs, textSearchLimits } from "../../src/stage-3-text-search.ts";
import { TrustedModules } from "../../src/trusted-modules.ts";
import { toolsRoot, withScratch } from "../support/commands.ts";

// The hidden paths of an attempt (CR-006, ticket C6): the setting CHOOM_HIDE_PATHS, the
// paths that its patterns match with the picomatch of this checkout, the hidden field of
// a saved start record, and the ripgrep arguments that keep ripgrep from a hidden file.
const trusted = new TrustedModules(toolsRoot);
const picomatch = trusted.load("picomatch", "picomatch") as Picomatch;
const settingRefusal = 'Set CHOOM_HIDE_PATHS to a JSON list of 1 to 100 patterns, each a text, such as ["**/component.yaml"].';
const declarations = ["src/billing/component.yaml", "src/orders/component.yaml", "src/reporting/component.yaml"];
// Inventory entries of regular files, in the order of the arguments.
const inventory = (...paths: string[]) => paths.map((path) => ({ path, kind: "file", bytes: 1, sha256: "0".repeat(64) }));
const seeded = inventory("src/reporting/component.yaml", "README.md", "src/orders/orders.ts", "src/billing/component.yaml",
  "src/orders/component.yaml", ".github/component.yaml", ".env");
const hiddenOf = (value: string, files = seeded): PassHiddenPaths => HidePatterns.parse(value).hidden(files, picomatch);
const setting = (...patterns: unknown[]): string => JSON.stringify(patterns);

describe("the setting CHOOM_HIDE_PATHS", () => {
  test("is a JSON list of patterns, which start.json keeps as they are", () => {
    expect(hiddenOf(setting("src/*/component.yaml")).patterns).toEqual(["src/*/component.yaml"]);
    expect(hiddenOf(` ${setting("src/*/component.yaml", "README.md")}\n`).patterns).toEqual(["src/*/component.yaml", "README.md"]);
  });

  test("accepts 100 patterns", () => {
    const patterns = Array.from({ length: 100 }, (_, index) => (index === 0 ? "README.md" : `README.md${"*".repeat(index % 2)}`));
    expect(hiddenOf(setting(...patterns)).patterns).toHaveLength(100);
  });

  test.each<[string, string]>([
    ["a text that is not JSON", "**/component.yaml"],
    ["an empty value", ""],
    ["a JSON text", '"**/component.yaml"'],
    ["a JSON mapping", '{"patterns":["**/component.yaml"]}'],
    ["null", "null"],
    ["an empty list", "[]"],
    ["101 patterns", setting(...Array.from({ length: 101 }, () => "README.md"))],
    ["an entry that is a number", setting("README.md", 1)],
    ["an entry that is a list", setting(["README.md"])],
    ["an empty pattern", setting("")],
    ["a pattern of spaces", setting("  ")],
  ])("refuses %s with one sentence that names the setting", (_name, value) => {
    expect(() => HidePatterns.parse(value)).toThrow(new Error(settingRefusal));
  });
});

describe("the paths that the patterns hide", () => {
  test("are the regular files of the inventory that a pattern matches, in path order", () => {
    expect(hiddenOf(setting("src/**/component.yaml"))).toEqual({ patterns: ["src/**/component.yaml"], paths: declarations });
  });

  test("include a dot file and a file in a dot folder", () => {
    expect(hiddenOf(setting("**/component.yaml")).paths).toEqual([".github/component.yaml", ...declarations]);
    expect(hiddenOf(setting("*")).paths).toEqual([".env", "README.md"]);
  });

  test("hold a file that two patterns match one time", () => {
    expect(hiddenOf(setting("src/orders/**", "**/orders.ts", "src/orders/orders.ts"))).toEqual({
      patterns: ["src/orders/**", "**/orders.ts", "src/orders/orders.ts"], paths: ["src/orders/component.yaml", "src/orders/orders.ts"] });
  });

  test("do not include an entry of the inventory that is not a regular file", () => {
    const files = [...inventory("README.md"), { path: "docs/component.yaml", kind: "symlink", bytes: 0, sha256: "" }];
    expect(() => hiddenOf(setting("**/component.yaml"), files))
      .toThrow(new Error('The pattern "**/component.yaml" of CHOOM_HIDE_PATHS matches no regular file of the inventory.'));
  });

  test.each<[string, string[], string]>([
    ["a pattern that matches no file", ["**/component.yaml", "lib/**"], "lib/**"],
    ["the first of two patterns that match no file", ["src/missing.ts", "lib/**"], "src/missing.ts"],
    ["a pattern that matches only a folder", ["src/orders"], "src/orders"],
    ["a pattern that picomatch cannot read", ["x".repeat(70_000)], "x".repeat(70_000)],
  ])("refuse %s and name it", (_name, patterns, pattern) => {
    expect(() => hiddenOf(setting(...patterns)))
      .toThrow(new Error(`The pattern ${JSON.stringify(pattern)} of CHOOM_HIDE_PATHS matches no regular file of the inventory.`));
  });
});

describe("the hidden field of a saved start record", () => {
  const files = inventory(...declarations, "README.md");
  const saved = (value: unknown): boolean => HiddenFiles.saved(value, files);
  const field = { patterns: ["**/component.yaml"], paths: declarations };

  test("has the patterns and the paths of regular files of the inventory in path order", () => {
    expect(saved(field)).toBe(true);
    expect(saved({ patterns: Array.from({ length: 100 }, () => "README.md"), paths: ["README.md"] })).toBe(true);
  });

  test.each<[string, unknown]>([
    ["paths that are not in path order", { ...field, paths: [...declarations].reverse() }],
    ["a path two times", { ...field, paths: [declarations[0], ...declarations] }],
    ["a path that the inventory does not list", { ...field, paths: ["src/missing.yaml"] }],
    ["no path", { ...field, paths: [] }],
    ["a path that is not a text", { ...field, paths: [1] }],
    ["no pattern", { ...field, patterns: [] }],
    ["101 patterns", { ...field, patterns: Array.from({ length: 101 }, () => "README.md") }],
    ["a pattern that is not a text", { ...field, patterns: [""] }],
    ["another field", { ...field, files: 3 }],
    ["a list", [field]],
  ])("is refused with %s", (_name, value) => {
    expect(saved(value)).toBe(false);
  });
});

describe("a search in an attempt that hides files", () => {
  const root = "/runs/run-001/snapshot";
  const hidden = new HiddenFiles({ patterns: ["**/component.yaml"], paths: declarations });
  const none = new HiddenFiles(undefined);
  const scope = { root: "snapshot", searchedFiles: 9 };

  test("gives ripgrep an argument --glob=!/PATH for each hidden path before the end of the options", () => {
    const args = ripgrepArgs({ text: "needle", kind: "fixed-string" }, root);
    expect(hidden.ripgrepArgs(args)).toEqual([...args.slice(0, -2), ...declarations.map((path) => `--glob=!/${path}`), "--", root]);
    expect(none.ripgrepArgs(args)).toEqual(args);
  });

  // The second sentence is from ticket C7: the record does not list the exclusions above.
  test("adds the number of hidden files to the scope and one note to the notes, which says that the record lists no exclusion", () => {
    expect(hidden.searchScope(scope)).toEqual({ ...scope, hiddenFiles: 3 });
    expect(hidden.searchNotes(["A note."])).toEqual(["A note.", "ripgrep did not search the files that this attempt hides " +
      "(scope.hiddenFiles), so the record has no match and no number from a hidden file. tool.arguments does not list the " +
      "exclusions that kept ripgrep from these files."]);
  });

  test("keeps the scope and the notes of a search without hidden files", () => {
    expect(none.searchScope(scope)).toBe(scope);
    expect(none.searchNotes(["A note."])).toEqual(["A note."]);
    expect({ size: none.size, has: none.has("README.md") }).toEqual({ size: 0, has: false });
  });

  // Names with each character that a glob gives a meaning, and names that end with a white space character, which
  // ripgrep removes from the end of a glob.
  const names = ["a b/c.ts", "[x].ts", "x].ts", "{y}.ts", "}.ts", "*.ts", "q?.ts", "c,d.ts", "!e.ts", "#f.ts", "g ", "h ",
    "i\u0085", "sub/**/z.ts", ".dot/k.ts", "ü/ä.ts"];
  test("keeps the ripgrep of this checkout from each hidden file, also from a file whose name has glob characters", () => {
    withScratch((scratch) => {
      const snapshot = join(scratch, "snapshot");
      for (const path of [...names, "keep/[x].ts", "plain.ts"]) {
        mkdirSync(join(snapshot, path, ".."), { recursive: true });
        writeFileSync(join(snapshot, path), "needle\n");
      }
      const args = new HiddenFiles({ patterns: ["*"], paths: [...names].sort() })
        .ripgrepArgs(ripgrepArgs({ text: "needle", kind: "fixed-string" }, snapshot));
      const run = runRipgrep(trusted.ripgrep().program, args, snapshot, textSearchLimits);
      const messages = run.stdout.toString("utf8").split("\n").filter((line) => line !== "")
        .map((line) => JSON.parse(line) as { type: string; data: { path?: { text: string }; stats?: { searches: number } } });
      expect({ exitCode: run.exitCode, stderr: run.stderr.toString("utf8"),
        matched: messages.filter(({ type }) => type === "match").map(({ data }) => data.path?.text.slice(snapshot.length + 1)),
        searches: messages.at(-1)?.data.stats?.searches })
        .toEqual({ exitCode: 0, stderr: "", matched: ["keep/[x].ts", "plain.ts"], searches: 2 });
    });
  });
});
