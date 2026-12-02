import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { helperCall, producerCommands, usage } from "../../src/cli.ts";
import { producerSource } from "../support/commands.ts";

describe("producer command line mapping", () => {
  test("names the commands that operators run from the tool checkout", () => {
    expect([...producerCommands].map(([name, { helper }]) => [name, helper])).toEqual([
      ["stage-1", "stage-1-commands.ts"],
      ["components", "components-commands.ts"],
      ["interfaces", "interfaces-commands.ts"],
      ["call-graph", "call-graph-commands.ts"],
      ["comparison", "comparison-commands.ts"],
      ["save", "save-commands.ts"],
      ["baseline", "baseline-commands.ts"],
      ["duplication", "duplication-commands.mjs"],
      ["recover-capture", "recover-capture.ts"],
    ]);
  });

  test.each([...producerCommands])("%s runs its helper with the remaining arguments unchanged", (name, { helper }) => {
    const path = join(producerSource, helper);
    expect(existsSync(path)).toBe(true);
    expect(helperCall([name, "action", "--flag", "two words"], "/usr/bin/node")).toEqual({
      program: helper.endsWith(".py") ? "python3" : "/usr/bin/node",
      args: [path, "action", "--flag", "two words"],
    });
  });

  test("runs JavaScript helpers with the Node that runs the command line", () => {
    expect(helperCall(["save", "verify"])?.program).toBe(process.execPath);
  });

  test.each([[[]], [["unknown"]], [["constructor"]], [["__proto__"]], [["STAGE-1"]], [["stage-1-commands.ts"]],
    [["save-commands.ts"]], [["producer-code"]]])("has no helper for %p", (argv: string[]) => {
    expect(helperCall(argv)).toBeUndefined();
  });

  test("lists every command and its helper in the usage", () => {
    const text = usage();
    expect(text).toStartWith("Usage: producer <command> [action] [arguments...]\n");
    for (const [name, { helper }] of producerCommands)
      expect(text).toMatch(new RegExp(`^ {2}${name} +.+ \\(${helper.replaceAll(".", "\\.")}\\)$`, "m"));
  });

  test("ends with the checks that each Stage 1 or pass action makes first", () => {
    expect(usage()).toEndWith("\n\nEach Stage 1 action after start and each pass action first checks that the\n" +
      "producer code is the code that started the run. A pass action then checks\n" +
      "that the run uses the pass workflow. The cookbooks and the pass records in\n" +
      "docs/design/app-a give each command.\n");
  });

  test("says that the components command starts a component pass attempt, saves its records, checks the packet and publishes the pass",
    () => {
      expect(producerCommands.get("components")?.use).toBe("Start a component pass attempt, save the outline and the scope list " +
        "of the source files, the prompt of the worker and each read and search, check the packet of the worker, and publish and " +
        "verify the component pass.");
    });

  // Ticket I2 adds the prompt, the read actions and the check of the packet, and ticket I4 the publication with the freeze of
  // the model and its verification.
  test("says that the interfaces command starts an interface pass attempt, saves its records, checks the packet and publishes the pass",
    () => {
      expect(producerCommands.get("interfaces")?.use).toBe("Start an interface pass attempt, save the surface inventory of the " +
        "components, the prompt of the worker and each read and search, check the packet of the worker, publish the interface " +
        "pass and freeze the model, and verify the interface pass.");
    });

  // Ticket C4 adds the frozen model that each action needs, and ticket G6 the publication of the call graph and its verification.
  test("says that the call-graph command starts a call graph pass attempt on a frozen model, saves the call graph and publishes it",
    () => {
      expect(producerCommands.get("call-graph")?.use).toBe("Start a call graph pass attempt on a run with a frozen model, save the " +
        "call graph of the source files, and publish and verify the call graph.");
    });

  // Ticket L1 adds start and collect. Ticket L6 adds the actions of the worker that explains each leak group, and the publication.
  test("says that the comparison command starts a comparison attempt after the published call graph, saves its records, checks " +
    "the packet and publishes the comparison", () => {
    expect(producerCommands.get("comparison")?.use).toBe("Start a comparison attempt on a run with a frozen model and a published " +
      "call graph, save the comparison of the call graph with the frozen model, the review list of the leak groups, the prompt of " +
      "the worker and each read and search, check the packet of the worker, and publish and verify the comparison with its leak " +
      "review.");
  });

  // Ticket S1 adds the save pass: start and collect, and then finish and verify.
  test("says that the save command starts a save attempt after the published comparison, saves the candidates and publishes them",
    () => {
      expect(producerCommands.get("save")?.use).toBe("Start a save attempt on a run with a published comparison, save the candidates " +
        "of the fixed baseline, the fixed discovery result and the fixed findings record from the records of the run, and publish " +
        "and verify the fixed files.");
    });
});
