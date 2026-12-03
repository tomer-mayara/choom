import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewPrompt, type LeakReviewPromptFacts } from "../../src/comparison-review-prompt.ts";
import { PromptParts } from "../support/component-prompt-parts.ts";

// The prompt of the leak review (CR-006, pass 5, tickets L6 and L7): its parts in order, the
// five method steps with the four selections, the six rules of the method, the evidence, the
// numbers of the review list, the paths of the records of the run, the command lines of the
// comparison command, the example packet with its rules, the paragraph of hidden files and the
// limit of 8 KiB. The manager wrote the text. The tests do not keep a copy of the full text.
// Ticket L7 adds the step of the owner of the files, the public member of a leak, the internal
// types of a signature, the rule for whole files, the rule of a group from test code, the search
// references, and two packet rules. It removes two packet rules. Ticket D2 (after evaluation E3)
// adds the rule of a test file that checks two components, and makes two other places shorter,
// so that the prompt stays at most 8 KiB.
const facts: LeakReviewPromptFacts = { runRef: "run-check", snapshotRef: "snapshot-check", attemptId: "comparison-001", groups: 3,
  production: 2, test: 1, other: 0, componentModelPath: "evidence/components-001/component-model.json",
  interfaceModelPath: "evidence/interfaces-001/interface-model.json", callGraphPath: "evidence/call-graph-001/call-graph.json",
  hiddenFiles: 0 };
const packetContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComparisonReviewPacket.json" });
const promptOf = (changed: Partial<LeakReviewPromptFacts> = {}): string => new LeakReviewPrompt({ ...facts, ...changed }).text();
const parts = (changed: Partial<LeakReviewPromptFacts> = {}): PromptParts => new PromptParts(promptOf(changed));
const size = (changed: Partial<LeakReviewPromptFacts> = {}): number => Buffer.byteLength(promptOf(changed));
// The numbered steps of the Method part, each with its lines joined.
const methodSteps = (): string[] => {
  const method = parts().part("Method");
  return method.slice(method.indexOf("1. "), method.indexOf(" These rules decide some cases:")).split(/ (?=\d\. )/);
};
// The items of the list after the example packet, each with its lines joined and without its "- ".
const packetRules = (): string[] => {
  const packet = promptOf();
  return packet.slice(packet.lastIndexOf("```\n") + 4).split(/^- /m).slice(1).map((rule) => rule.replace(/\s+/g, " ").trim());
};

describe("the parts of the leak review prompt", () => {
  test("starts with its heading, the run, the snapshot and the attempt, and the task in one sentence", () => {
    expect(promptOf()).toStartWith("# Leak review\n\nRun: run-check\nSnapshot: snapshot-check\nAttempt: comparison-001\n\n" +
      "Explain each leak group of the comparison.\n\n## What a leak group is\n");
  });

  test("has the parts of pass-records.md in their order", () => {
    expect(parts().headings).toEqual(["What a leak group is", "Method", "Evidence", "Records and commands", "Rules", "Packet"]);
  });

  test("says that a leak is a use against the interface that a worker proposed, and not a rule violation", () => {
    expect(parts().part("What a leak group is")).toContain("A leak group is one member with the class internal, and one other " +
      "component that uses it. A leak is a use against the interface that a worker proposed. It is not a rule violation.");
  });

  // The Method part starts with one line before its numbered steps, and its rules follow the steps.
  test("gives five method steps, and the four selections in the last step", () => {
    expect(parts().part("Method")).toStartWith("For each leak group: 1. ");
    const steps = methodSteps();
    expect(steps.map((step) => step.slice(0, 3))).toEqual(["1. ", "2. ", "3. ", "4. ", "5. "]);
    expect(steps[0]).toBe("1. Read each declaration of the member, and the reason of its class.");
    expect(steps[4]?.split(" - ").slice(1).map((selection) => selection.slice(0, selection.indexOf(":")))).toEqual(["leak",
      "interface-too-narrow", "wrong-owner", "unclear"]);
  });

  // Ticket L7 (finding F51 of evaluation E6): the worker asks if each file is in the correct component before it selects.
  test("asks for the notes of the files and for the owner of each file in step 4, before the selection", () => {
    expect(methodSteps()[3]).toBe("4. Read the notes of the caller files and of the file of the member. Is each file in the " +
      "correct component?");
  });

  // Ticket L7 (findings F52 and F54): a leak names a public member that gives the caller the same thing, and a member that
  // belongs in the public list names each internal type of its signature.
  test("tells the worker to name a public member in publicMember for a leak, and each internal type for interface-too-narrow", () => {
    const [, leak, narrow] = methodSteps()[4]?.split(" - ") ?? [];
    expect(leak).toBe("leak: the caller depends on an implementation detail. Name the detail and what the caller needs from it. " +
      "When a public member gives the caller the same thing, read it and name it in `publicMember`.");
    expect(narrow).toBe("interface-too-narrow: the member belongs in the public list. Name the behavior in the purpose of the " +
      "component that the member gives to another component, and each internal type in its signature.");
  });

  test("gives six rules for the cases that the steps do not decide, with the rule that a use alone is not a reason", () => {
    const rules = parts().methodRules();
    expect(rules).toHaveLength(6);
    expect(rules[0]).toBe("A use shows what the caller needs. It does not show that the member is the correct way to give it. " +
      "Do not select interface-too-narrow only because one component or many components use the member.");
    expect(rules[4]).toBe("The groups of one member get selections that agree: not `leak` for one group and " +
      "`interface-too-narrow` for another.");
  });

  // Ticket L7 (finding F51): a part of a caller file that does the work of the other component is not a reason for wrong-owner.
  test("says that the selection wrong-owner is for whole files", () => {
    expect(parts().methodRules()[3]).toStartWith("Select wrong-owner when the caller files do the work of the component that owns " +
      "the member, or the file of the member does the work of the caller component. It is for whole files, and not for a part " +
      "of a file. ");
  });

  // Ticket D2 (gap 16 of evaluation E3): two groups came from a test file that checks two components. A move of such a file
  // only turns its uses around.
  test("gives wrong-owner to a test file that checks two components only when each use of the file goes to the other component",
    () => {
      expect(parts().methodRules()[3]).toEndWith(" A test file that checks two components gets wrong-owner only when each use of " +
        "the file goes to the other component.");
    });

  // Ticket L7 (finding F53): the worker of evaluation E6 explained each group from test code, because no text gave a preference.
  test("puts a group from test code or from other code in notExplained, unless its member has a group from production code", () => {
    expect(parts().methodRules()[5]).toBe("Explain each group from production code. Put a group from test code or from other " +
      "code in `notExplained` with the reason. But explain it when its member also has a group from production code, or when " +
      "the manager asks.");
  });

  test("tells the worker to decide also from the notes, to change no record of the model, and that the tool makes the proposals", () => {
    expect(parts().part("Evidence")).toBe("Decide from the code of the member, the code of the use sites, and the purposes, the " +
      "notes and the interfaces of the model. You can search for the other users of a member: the model is frozen, and a search " +
      "does not change it. Do not change the model, and do not write a new one. The tool makes a proposal from your selection, " +
      "in a separate record.");
  });
});

describe("the records and the commands of the leak review prompt", () => {
  test("names the attempt folder, the numbers of the review list for each caller role and the paths of the records", () => {
    const records = parts({ attemptId: "comparison-007", groups: 1234, production: 1000, test: 200, other: 34,
      componentModelPath: "evidence/components-003/component-model.json", interfaceModelPath: "evidence/interfaces-004/interface-model.json",
      callGraphPath: "evidence/call-graph-005/call-graph.json" }).part("Records and commands");
    expect(records).toStartWith("The records of this attempt are in the folder `evidence/comparison-007` of the run.");
    expect(records).toContain("Leak groups: 1234. From production code: 1000. From test code: 200. From other code: 34.");
    for (const path of ["evidence/components-003/component-model.json", "evidence/interfaces-004/interface-model.json",
      "evidence/call-graph-005/call-graph.json"]) expect(records).toContain(`- \`${path}\` is the `);
  });

  test("gives the read, the search and the check command lines of the comparison command", () => {
    expect(promptOf()).toContain("```sh\n" + ["read PATH [FIRST LAST]", "search TEXT [--pattern]", "check PACKET [--all]"].map((action) =>
      `node "$CHOOM_TOOLS/packages/producer/src/cli.ts" comparison ${action}\n`).join("") + "```\n");
  });

  // Ticket L7: the explanation with the selection leak names a public member and cites a search record of the attempt.
  test("shows an example packet with the IDs of the attempt, a public member and a search reference, which the contract accepts",
    () => {
      const example = parse(/\n```yaml\n([\s\S]*?)```\n/.exec(promptOf({ attemptId: "comparison-007",
        snapshotRef: "snapshot-other" }))?.[1] ?? "") as { attemptId: string; snapshotRef: string; explanations: Record<string, unknown>[] };
      expect(packetContract(example)).toBe(true);
      expect([example.attemptId, example.snapshotRef]).toEqual(["comparison-007", "snapshot-other"]);
      expect(example.explanations.map(({ selection, publicMember, searchRefs }) => [selection, publicMember, searchRefs])).toEqual([
        ["leak", "src/billing/invoice.ts#Item", ["comparison-007-search-001"]], ["interface-too-narrow", undefined, undefined],
        ["wrong-owner", undefined, undefined]]);
    });

  // Ticket L7 (finding F58): notExplained can be empty, and readRefs can hold more read records than the check asks for. The
  // limit of 1,000 groups of an entry is not in the prompt, because the check gives its sentence, and the rule of agreement is
  // a rule of the method only. Ticket D2 made the rule of readRefs shorter: the records part says that leak-groups.json gives
  // the lines of the declarations and of the use sites.
  test("gives five packet rules after the example, with the rules of publicMember and searchRefs, and ends with the owner", () => {
    expect(packetRules()).toEqual([
      "Each leak group of `leak-groups.json` is in one entry of `explanations` or in one entry of `notExplained`, one time. " +
        "`notExplained` can be empty.",
      "A text has 1 to 2,000 characters.",
      "The `readRefs` of an explanation are read records that hold each line of each declaration of the member, and the line of " +
        "one or more use sites of the group. More records are permitted.",
      "`publicMember` and `searchRefs` are optional. Only an explanation with the selection `leak` has a `publicMember`: the `id` " +
        "of a member with the class public. `searchRefs` are search records of this attempt.",
      "Only an explanation with the selection `wrong-owner` has an `owner`: `caller` when the caller files belong to the " +
        "component of the member, and `member` when the file of the member belongs to the caller component.",
    ]);
    expect(promptOf()).not.toContain("1,000");
    expect(promptOf()).not.toContain("do not have both");
  });

  // Ticket D2 made the first sentence shorter.
  test("tells the worker to run the check command on the packet, and says how the check prints its problems", () => {
    expect(parts().part("Packet")).toStartWith("Write your result as one YAML file, the packet. Run the check command on it, and " +
      "correct each problem that it prints. It prints 20 problems, or each problem with `--all`.");
  });
});

describe("the text of the leak review prompt", () => {
  test("contains no absolute path and no carriage return, and is the same text for the same facts", () => {
    expect(promptOf()).not.toMatch(/(?:^|[\s"'`(])(?:\/|~\/|[A-Za-z]:\\)/m);
    expect(promptOf()).not.toContain("\r");
    expect(new LeakReviewPrompt({ ...facts }).text()).toBe(promptOf());
  });

  test("replaces each placeholder one time", () => {
    const text = promptOf({ runRef: "{callGraphPath}", callGraphPath: "{runRef}" });
    expect(text).toStartWith("# Leak review\n\nRun: {callGraphPath}\n");
    expect(text).toContain("- `{runRef}` is the call graph, with each edge.");
  });

  test.each([0, 9_999_999])("is at most 8 KiB for long IDs, long paths and large numbers, with %p hidden files", (hiddenFiles) => {
    expect(size({ runRef: `run-${"r".repeat(60)}`, snapshotRef: `snapshot-${"s".repeat(60)}`, attemptId: "comparison-999999",
      groups: 9_999_999, production: 9_999_999, test: 9_999_999, other: 9_999_999, hiddenFiles,
      componentModelPath: "evidence/components-999999/component-model.json",
      interfaceModelPath: "evidence/interfaces-999999/interface-model.json", callGraphPath: "evidence/call-graph-999999/call-graph.json",
    })).toBeLessThanOrEqual(8 * 1024);
  });

  test("refuses a text of more than 8 KiB of UTF-8, with and without hidden files", () => {
    for (const hiddenFiles of [0, 42]) {
      const free = 8 * 1024 - size({ runRef: "", hiddenFiles });
      expect(size({ runRef: "r".repeat(free), hiddenFiles })).toBe(8 * 1024);
      // Each é is two bytes of UTF-8, so the second text has the characters of the limit and more bytes.
      for (const runRef of ["r".repeat(free + 1), "é".repeat(free)])
        expect(() => promptOf({ runRef, hiddenFiles })).toThrow(/^The leak review prompt is larger than 8 KiB\.$/);
    }
  });
});

describe("the leak review prompt of an attempt that hides files", () => {
  const listEnd = "  prints its `id` and its matches. A match is a line of text.\n\n";
  const commands = "These commands save the read records and the search records, and check the\n";
  const paragraph = "Hidden files in this attempt: 3. No leak group names a hidden file. A\nread of a hidden file is refused, and a " +
    "search does not see one. A hidden\nfile can be a component declaration of the target, or a document that repeats\none. Do " +
    "not look for a hidden file, and do not get its content in another\nway.\n";

  test("gives the number of hidden files in one paragraph between the list of the records and the command lines", () => {
    expect(promptOf()).toContain(listEnd + commands);
    expect(promptOf({ hiddenFiles: 3 })).toBe(promptOf().replace(listEnd + commands, listEnd + paragraph + "\n" + commands));
  });

  test("has no such paragraph when the attempt hides no file", () => {
    expect(promptOf()).not.toContain("Hidden files");
    expect(promptOf()).not.toContain("hidden file");
  });
});
