import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentPrompt, type ComponentPromptFacts } from "../../src/components-prompt.ts";
import { PromptParts } from "../support/component-prompt-parts.ts";

// The prompt of the component pass (CR-006, tickets C2, C3, C6, C7, C8, C9 and C10): the
// required parts of its text and its limit of 8 KiB, also in an attempt that hides files.
// Ticket D2 (after evaluation E3) adds the rule of a search for the name of a table or a
// column, and the rule of the rows that a file writes through another file. Text at other
// places is shorter, so that the prompt stays at most 8 KiB. Ticket C10 adds the rule of a
// format to step 2 of the method and the finest division to step 4, and makes two other
// places shorter. The tests do not keep a copy of the full text.
const facts: ComponentPromptFacts = { runRef: "run-check", snapshotRef: "snapshot-check", attemptId: "components-001", files: 9,
  skipped: 2, scopeFiles: 11, noteFiles: 7, hiddenFiles: 0 };
const limit = 8 * 1024;
const refusal = /^The component prompt is larger than 8 KiB\.$/;
const packetContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComponentPacket.json" });
const prompt = (changed: Partial<ComponentPromptFacts> = {}): string => new ComponentPrompt({ ...facts, ...changed }).text();
const parts = (changed: Partial<ComponentPromptFacts> = {}): PromptParts => new PromptParts(prompt(changed));
// The text of the YAML code block of the prompt: the example of the packet.
const examplePacket = (text: string): string => /\n```yaml\n([\s\S]*?)```\n/.exec(text)?.[1] ?? "";

describe("the component prompt", () => {
  test("starts with its heading, the run, the snapshot and the attempt, and the task in one sentence", () => {
    expect(prompt()).toStartWith("# Component pass\n\nRun: run-check\nSnapshot: snapshot-check\nAttempt: components-001\n\n" +
      "Find the components of this code base by reading it.\n\n## ");
  });

  test("has its parts in order", () => {
    expect(parts().headings).toEqual(["What a component is", "Method", "Evidence", "Records and commands", "Rules", "Packet"]);
  });

  test("defines a component", () => {
    expect(parts().part("What a component is")).toBe("A component is a unit of code that owns one behavior and the " +
      "implementation decisions behind it. It can own state. It can be several files, one file or a part of a file. It does " +
      "not have to be a folder, a package or a class.");
  });

  test("gives exactly four numbered method steps in order", () => {
    const steps = parts().methodSteps();
    expect(steps.map((step) => step.slice(0, step.indexOf(".", 3) + 1))).toEqual([
      "1. Read each production source file, or record why you did not.",
      "2. Group the files by the decision that they share.",
      "3. Give each file one owner, or an unknown owner with the reason.",
      "4. When the notes show two behaviors with different reasons to change, such as different state, external systems or " +
        "policies, give each its own component.",
    ]);
  });

  // Ticket C10 (finding F19 of evaluation E1): a file that only writes, checks or reads a format through the code of the format
  // is not in the component of the format.
  test("puts a format in the second method step with the files that define or repeat its rule, and not with its callers", () => {
    expect(parts().methodSteps()[1]).toBe("2. Group the files by the decision that they share. Put two files in one component when " +
      "a change to one hidden decision must change both. The component of a format holds the files that define or repeat its " +
      "rule, and not the files that only call its code. Give each component a purpose (one behavior) and a grouping reason (the " +
      "decision that it hides).");
  });

  // Ticket C10 (open question 6): the finest division that the notes support. Step 2 keeps the files of one hidden decision in
  // one component, so only two behaviors that share such a decision get a split candidate. The test of a second behavior
  // stays. Ticket D2 made the step shorter: the rules of the packet say that each part of a split candidate names its files.
  test("gives two behaviors with different reasons to change two components, and a split candidate only for a shared hidden " +
    "decision", () => {
    expect(parts().methodSteps()[3]).toBe("4. When the notes show two behaviors with different reasons to change, such as " +
      "different state, external systems or policies, give each its own component. Mark a split candidate instead when the " +
      "two share a hidden decision. Do not propose a redesign.");
  });

  test("names the evidence that the pass cannot use, and what is not a grouping reason", () => {
    const evidence = parts().part("Evidence");
    expect(evidence).toContain("You cannot use this evidence: an import graph, a reference list, a call graph or the output of " +
      "another analyzer. Do not request them and do not make them.");
    expect(evidence).toContain("A folder name, a file name or an import alone is not a grouping reason.");
  });

  // Ticket C10 removed the sentence on the read records of the notes, the components and the parts, so that the prompt stays at
  // most 8 KiB. The contract of the packet requires these read records, the check refuses a packet without them, and the
  // example shows them.
  test("ends the part Evidence with the rule of a component declaration, and does not say to cite a read record there", () => {
    const evidence = parts().part("Evidence");
    expect(evidence).not.toContain("Cite a read record");
    expect(evidence).toEndWith("A component declaration in the target is a claim. Compare it with the code and record if you " +
      "kept it.");
  });

  test("names the attempt folder by its path in the run, and the numbers of files of the outline and of the scope list", () => {
    const records = parts({ attemptId: "components-007", files: 1234, skipped: 0, scopeFiles: 1240, noteFiles: 1001 })
      .part("Records and commands");
    expect(records).toStartWith("The records of this attempt are in the folder `evidence/components-007` of the run.");
    // Ticket D2 made the first sentence shorter, and removed the sentence about the skipped list: the outline has it.
    expect(records).toContain("- `outline.json` lists the top-level declarations of each JavaScript and TypeScript file: their " +
      "names, kinds, lines, exports and members. It lists no import, no caller and no reference. Files in the outline: 1234. " +
      "Files that the outline did not read: 0. - `scope.json`");
    expect(records).toContain("`scope.json` lists each JavaScript and TypeScript file with its roles from Stage 1. A file with " +
      "`noteRequired: true` is a production source file. Files in the scope list: 1240. Files that need a note: 1001.");
  });

  // Ticket C8 (findings F12 and F16 of evaluation E1 on Choom). Ticket C9 made the last sentence shorter.
  test("says what the read command prints, that a range can end after the last line, and where a record path of the output is", () => {
    const records = parts().part("Records and commands");
    expect(records).toContain("- `read-NNN.json` is a source range that you read. The read command prints its `id` and its " +
      "numbered lines. Cite it by its `id`. One read has at most 300 lines and 100 KiB of text. For a longer file, give the " +
      "first and the last line. A range can end after the last line.");
    expect(records).toContain("Run them with the `CHOOM_TOOLS`, `CHOOM_WORK` and `CHOOM_ATTEMPT_ID` settings of this attempt. " +
      "A record path in their output is a path in the run folder `CHOOM_WORK`:");
  });

  // Ticket C8 (finding F18): a search of the saved read records also gives a list of the files that use a name.
  test("says not to search for the callers or the importers of a name, also not in the saved read records", () => {
    expect(parts().part("Rules")).toContain("- Search for a domain word, a setting name or a data name. Do not search for the " +
      "callers or the importers of a file or a symbol: that list is a reference list. Do not search the saved read records " +
      "for them.");
  });

  // Ticket D2 (gap 12 of evaluation E3): a search for the name of a table lists the files that write and read the table, which
  // is near a reference list. Three reading workers said so. The rule follows the rule of the search words.
  test("permits a search for the name of a table or a column for the file that defines the table, and not to group files", () => {
    expect(parts().part("Rules")).toContain("Do not search the saved read records for them. - You can search for the name of a " +
      "table or a column, as evidence for the file that defines the table. The other files of its result are not a reason to " +
      "group files. - Do not run the code");
  });

  // Ticket D2 made the rule shorter: the records part says that each read is a saved record.
  test("says to read a file of the snapshot only with the read command", () => {
    expect(parts().part("Rules")).toContain("- Read a file of the snapshot only with the read command. - Search for");
  });

  test("gives the read, the search and the check command lines with the tool checkout as $CHOOM_TOOLS", () => {
    expect(prompt()).toContain("```sh\n" +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components read PATH [FIRST LAST]\n' +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components search TEXT [--pattern]\n' +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components check PACKET [--all]\n' +
      "```\n");
  });

  test("shows an example packet in YAML with the IDs of the attempt, which the contract of the packet accepts", () => {
    const example = parse(examplePacket(prompt({ attemptId: "components-007", snapshotRef: "snapshot-other" }))) as
      Record<string, unknown>;
    expect(packetContract(example)).toBe(true);
    expect(Object.keys(example)).toEqual(["formatVersion", "attemptId", "snapshotRef", "fileNotes", "components", "unknownOwners",
      "splitCandidates", "declarations"]);
    expect({ attemptId: example.attemptId, snapshotRef: example.snapshotRef })
      .toEqual({ attemptId: "components-007", snapshotRef: "snapshot-other" });
    expect(JSON.stringify(example.fileNotes)).toContain('"readRefs":["components-007-read-001"]');
  });

  // Ticket C7: the example shows excludePaths, which takes files out of the paths of the component.
  test("shows excludePaths in the first component of the example, after its paths", () => {
    const example = parse(examplePacket(prompt())) as { components: Record<string, unknown>[] };
    expect(Object.keys(example.components[0] ?? {})).toEqual(["id", "name", "purpose", "groupingReason", "paths", "excludePaths",
      "readRefs"]);
    expect(example.components[0]).toMatchObject({ paths: ["src/billing/**", "test/billing.test.ts"],
      excludePaths: ["src/billing/vendor/**"] });
    expect(examplePacket(prompt())).toContain("    paths: [src/billing/**, test/billing.test.ts]\n" +
      "    excludePaths: [src/billing/vendor/**]\n    readRefs: [components-001-read-001]\n");
  });

  test("gives the rules of the packet after the example", () => {
    const packet = parts().part("Packet");
    expect(packet).toStartWith("Write your result as one YAML file, the packet. Run the check command on it, and correct each " +
      "problem that it prints.");
    for (const rule of ["Write one note for each file of `scope.json` that needs a note.",
      "Each file of `scope.json` has one owner: one component, or one entry of `unknownOwners`.",
      "The `readRefs` of a component name read records of files that it owns."]) expect(packet).toContain(rule);
  });

  // Ticket C9 (finding F23 of evaluation E2 on Choom): the check prints 20 problems, and the option --all prints each problem.
  // Ticket D2 made the first sentence shorter.
  test("says that the check prints 20 problems, or each problem with the option --all", () => {
    expect(parts().part("Packet")).toContain("Run the check command on it, and correct each problem that it prints. It prints " +
      "20 problems, or each problem with `--all`. Put a text of more than one word in double quotes:");
  });

  // Ticket C8 (finding F15): YAML ends a text without quotes at " #", and the check cannot find the lost text.
  test("puts each text of more than one word of the example in double quotes, and says why", () => {
    expect(parts().part("Packet")).toContain("Put a text of more than one word in double quotes: without them, YAML ends a text " +
      "at ` #`.");
    // The values of the example without their quoted texts, each entry of a list alone.
    const values = examplePacket(prompt()).replace(/"[^"]*"/g, '""').split("\n")
      .flatMap((line) => /^[ -]*\w+: (.*)$/.exec(line)?.[1]?.replace(/^\[|\]$/g, "").split(", ") ?? []);
    expect(values.length).toBeGreaterThan(20);
    expect(values.filter((value) => value.includes(" "))).toEqual([]);
  });

  // Ticket C8: in double quotes, YAML reads \t as a tab and refuses \d, and a double quote ends the text.
  test("says how to write a backslash and a double quote in a text in double quotes", () => {
    expect(parts().part("Packet")).toContain("at ` #`. In double quotes, write `\\\\` for a backslash and `\\\"` for a double " +
      "quote.");
    const escaped = parse('does: "It splits at \\\\d and prints \\"name (id)\\"."') as { does: string };
    expect(escaped.does).toBe('It splits at \\d and prints "name (id)".');
  });

  // Ticket C8 (finding F13): the limits of the check, so that the worker does not shorten the texts after a check. Ticket C9
  // (finding F22): a text of hides has at most 500 characters, and a text of words has at most 200.
  test("gives the limits of a text, of the entries of hides and words, and of the ID of a component", () => {
    expect(parts().part("Packet")).toContain("- A text has 1 to 2,000 characters. `hides` and `words` have at most 100 texts " +
      "each: 1 to 500 characters in `hides`, 1 to 200 in `words`. The `id` of a component has at most 64 lowercase letters, " +
      "digits and hyphens.");
  });

  // Ticket C8 (finding F14): the state of a view, a fixed table and a cache in an object. Ticket C9 (finding F24) gives six
  // more cases of what is not state, and says to write null, not a text, for a file that keeps no state. Ticket D2 adds the
  // rows that a file writes through another file, and makes the list shorter.
  test("says what the state of a file is and what it is not, and to write state null for a file that keeps none", () => {
    expect(parts().part("Packet")).toContain("- The state of a file is the data that its code keeps and changes between two " +
      "calls: a variable of the module or of an object (such as a cache or an open connection), the state of a view, and a " +
      "file that the code writes. These are not state: a constant, a fixed table, a value that is set one time or lives during " +
      "one call, a memoized value, a file that the code only reads, an object that another file makes, and rows that the code " +
      "writes through another file. Such rows are the state of the component that defines their table. Write `state: null`, " +
      "not a text, for a file that keeps none.");
  });

  // Ticket D2 (gap 13 of evaluation E3): one reading worker wrote a state text for the rows that a file writes through the
  // helper of another file, and two wrote null.
  test("says that the rows that a file writes through another file are the state of the component that defines their table", () => {
    expect(parts().part("Packet")).toContain(" an object that another file makes, and rows that the code writes through another " +
      "file. Such rows are the state of the component that defines their table. ");
  });

  // Ticket C8 (finding F17): the first lines of a test, and the owner of a shared test helper and of a configuration file.
  // Ticket C9 made the first sentences shorter, and ticket D2 the second sentence.
  test("says how a file that needs no note gets its owner, and which files get an unknown owner", () => {
    expect(parts().part("Packet")).toContain("- A file that needs no note, such as a test file, gets the owner of the code that " +
      "it tests. Take the owner from its name, its place or its first lines. A file that serves several components, such as a " +
      "shared test helper or a configuration file, gets an unknown owner. When you are not sure, give the file an unknown " +
      "owner.");
  });

  // Ticket C8 (finding F17). Check 7 of the packet has no rule for the files of the component that no part names.
  test("says that the parts of a split candidate do not have to hold each file of the component", () => {
    expect(parts().part("Packet")).toContain("- A split candidate has two or more parts. Each part names files of its component, " +
      "and no file is in two parts. The parts do not have to hold each file of the component. The `readRefs` of a part name " +
      "read records of its files.");
  });

  // Ticket D2 made the rule shorter.
  test("says to write an empty list of declarations when the worker finds none", () => {
    expect(parts().part("Packet").endsWith("- `declarations` has one entry for each component declaration of the target, or " +
      "it is an empty list.")).toBe(true);
  });

  // The rule of a path selector names `/**`, the end of a folder selector, which is not an absolute path.
  test("contains no absolute path", () => {
    expect(prompt()).toContain("a folder with `/**` for each file");
    expect(prompt()).not.toMatch(/(?:^|[\s"'`(])(?:\/(?!\*\*`)|~\/|[A-Za-z]:\\)/m);
  });

  test("gives the same text for the same facts", () => {
    expect(new ComponentPrompt({ ...facts }).text()).toBe(new ComponentPrompt({ ...facts }).text());
  });

  test("replaces each placeholder one time, so that a fact keeps a text in braces", () => {
    expect(prompt({ runRef: "{attemptId}" })).toStartWith("# Component pass\n\nRun: {attemptId}\n");
  });

  test("uses line feeds only and ends with one line feed", () => {
    const text = prompt();
    expect(text).not.toContain("\r");
    expect(text).toEndWith(".\n");
  });

  test("is at most 8 KiB for the facts of a normal run", () => {
    expect(Buffer.byteLength(prompt())).toBeLessThanOrEqual(limit);
  });

  // Ticket C7 made the text longer: it must still hold the longest IDs and the largest numbers, with and without hidden files.
  test("is at most 8 KiB for long IDs and large numbers, with and without hidden files", () => {
    const largest = { runRef: `run-${"r".repeat(60)}`, snapshotRef: `snapshot-${"s".repeat(60)}`, attemptId: "components-999999",
      files: 9_999_999, skipped: 9_999_999, scopeFiles: 9_999_999, noteFiles: 9_999_999 };
    for (const hiddenFiles of [0, 9_999_999]) expect(Buffer.byteLength(prompt({ ...largest, hiddenFiles }))).toBeLessThanOrEqual(limit);
  });

  test("refuses a text that is larger than 8 KiB of UTF-8", () => {
    const free = limit - Buffer.byteLength(prompt({ runRef: "" }));
    expect(Buffer.byteLength(prompt({ runRef: "r".repeat(free) }))).toBe(limit);
    expect(() => prompt({ runRef: "r".repeat(free + 1) })).toThrow(refusal);
    // Each é is two bytes of UTF-8, so this text has 8192 characters and more than 8192 bytes.
    expect(() => prompt({ runRef: "é".repeat(free) })).toThrow(refusal);
  });
});

describe("the component prompt of an attempt that hides files", () => {
  // Ticket C8 (finding F11): a hidden file can be a declaration, so the worker does not look for one. Ticket C9 (finding
  // F25): a hidden file is not in the outline and not in the scope list.
  const hiddenPart = "Hidden files in this attempt: 3. They are not in the outline or\nthe scope list. A read of a hidden file is " +
    "refused, and a search does not see\none. A hidden file can be a component declaration of the target, or a document\nthat " +
    "repeats one. Do not look for a hidden file, and do not get its content in\nanother way.\n";
  // The end of the list of the records, and the first line of the paragraph before the command lines. Ticket C10 made its first
  // sentence shorter.
  const records = "- `search-NNN.json` is one text search of the snapshot. A match is a line of\n  text. It is not a use.\n\n";
  const commands = "These commands save the records and check the packet. Run them with the\n";

  test("gives the number of hidden files in one paragraph between the list of the records and the command lines", () => {
    expect(prompt()).toContain(records + commands);
    expect(prompt({ hiddenFiles: 3 })).toBe(prompt().replace(records + commands, records + hiddenPart + "\n" + commands));
    expect(parts({ hiddenFiles: 3 }).part("Records and commands")).toContain("It is not a use. Hidden files in this attempt: 3. " +
      "They are not in the outline or the scope list. A read of a hidden file is refused, and a search does not see one. A " +
      "hidden file can be a component declaration of the target, or a document that repeats one. Do not look for a hidden " +
      "file, and do not get its content in another way. These commands save");
  });

  test("has no such paragraph when the attempt hides no file", () => {
    expect(prompt({ hiddenFiles: 0 })).not.toContain("Hidden files");
  });

  test("is at most 8 KiB with the paragraph, and refuses a larger text", () => {
    expect(Buffer.byteLength(prompt({ hiddenFiles: 1234 }))).toBeLessThanOrEqual(limit);
    const free = limit - Buffer.byteLength(prompt({ runRef: "", hiddenFiles: 1234 }));
    expect(Buffer.byteLength(prompt({ runRef: "r".repeat(free), hiddenFiles: 1234 }))).toBe(limit);
    expect(() => prompt({ runRef: "r".repeat(free + 1), hiddenFiles: 1234 })).toThrow(refusal);
  });
});
