import { describe, expect, test } from "bun:test";
import { runCli, toolsRoot } from "../support/commands.ts";

describe("producer command line", () => {
  test("prints the usage and exits 1 when the command is missing or unknown", () => {
    const missing = runCli([]);
    expect({ status: missing.status, stdout: missing.stdout }).toEqual({ status: 1, stdout: "" });
    expect(missing.stderr).toStartWith("Usage: producer <command> [action] [arguments...]\n");
    const unknown = runCli(["stage-7", "start"]);
    expect({ status: unknown.status, stdout: unknown.stdout }).toEqual({ status: 1, stdout: "" });
    expect(unknown.stderr).toStartWith("Unknown producer command: stage-7\n\nUsage: producer");
  });

  test("prints the usage on request and exits 0", () => {
    const help = runCli(["--help"]);
    expect({ status: help.status, stderr: help.stderr }).toEqual({ status: 0, stderr: "" });
    expect(help.stdout).toContain("  save");
  });

  test("passes the helper's output and exit code through", () => {
    const save = runCli(["save"], { CHOOM_TOOLS: toolsRoot, CHOOM_ATTEMPT_ID: "save-cli" });
    expect(save.status).toBe(1);
    expect(save.stderr).toContain("Use save start, save collect, save finish, or save verify.");
  });
});
