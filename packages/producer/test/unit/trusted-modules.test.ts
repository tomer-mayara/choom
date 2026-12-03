import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { rgPath } from "@vscode/ripgrep";
import { TrustedModules } from "../../src/trusted-modules.ts";
import { toolsRoot, withScratch } from "../support/commands.ts";
import { writeFiles } from "../support/stage-1-run.ts";

// The ripgrep program that a pass search runs (CR-006, ticket C1b): the trusted tool
// checkout must hold it, in the package of this platform.
describe("the ripgrep program of the tool checkout", () => {
  test("is the program of this checkout, with the record that the Stage 3 text search saves", () => {
    expect(new TrustedModules(toolsRoot).ripgrep()).toEqual({ program: rgPath, tool: { version: "ripgrep 15.0.0 (rev 3a612f88b8)",
      program: relative(join(toolsRoot, "node_modules"), rgPath), sha256: createHash("sha256").update(readFileSync(rgPath)).digest("hex") } });
  });

  test("refuses a @vscode/ripgrep that names a program outside the checkout", () => {
    withScratch((tools) => {
      writeFiles(tools, {
        "node_modules/@vscode/ripgrep/package.json": JSON.stringify({ name: "@vscode/ripgrep", type: "module", main: "./lib/index.js" }),
        "node_modules/@vscode/ripgrep/lib/index.js": `export const rgPath = ${JSON.stringify(rgPath)};\n`,
      });
      expect(() => new TrustedModules(tools).ripgrep()).toThrow("Use @vscode/ripgrep from the trusted checkout.");
    });
  });
});
