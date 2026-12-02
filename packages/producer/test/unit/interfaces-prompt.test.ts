import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { InterfacePrompt, type InterfacePromptFacts } from "../../src/interfaces-prompt.ts";
import { PromptParts } from "../support/component-prompt-parts.ts";

// The prompt of the interface pass (CR-006, tickets I2 to I6): its parts in order, the
// sentences of the classes and of the evidence, the numbers of the surface inventory, the
// path of the component model, the example packet, the rule of the signature of an entry,
// the rule of the read references of an entry (ticket I4), the paragraph of hidden files and
// the limit of 8 KiB. Ticket I5 adds seven rules after the method steps, two rules of the
// evidence, and what the search command prints. Ticket I6 (after evaluation E5) corrects
// three of the seven rules. It also corrects the sentence about a use that the worker sees
// without a search, and it makes two rules shorter. Ticket D2 (after evaluation E3) gives the
// type rule B-same, which check 10 of interfaces check enforces, adds a file that a framework
// loads by its path to the rule of a command, and adds a document that no component owns to
// the evidence. Four other places have shorter text, so that the prompt stays at most 8 KiB.
// The manager wrote the text. The tests do not keep a copy of the full text.
const facts: InterfacePromptFacts = { runRef: "run-check", snapshotRef: "snapshot-check", attemptId: "interfaces-001",
  components: 4, members: 24, topLevel: 13, modelPath: "evidence/components-001/component-model.json", hiddenFiles: 0 };
const maxBytes = 8 * 1024;
const tooLarge = /^The interface prompt is larger than 8 KiB\.$/;
const interfacePacket = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "InterfacePacket.json" });
const textOf = (changed: Partial<InterfacePromptFacts> = {}): string => new InterfacePrompt({ ...facts, ...changed }).text();
const partsOf = (changed: Partial<InterfacePromptFacts> = {}): PromptParts => new PromptParts(textOf(changed));
const bytesOf = (changed: Partial<InterfacePromptFacts> = {}): number => Buffer.byteLength(textOf(changed));
// The YAML code block of the prompt: the example packet.
const exampleOf = (text: string): string => /\n```yaml\n([\s\S]*?)```\n/.exec(text)?.[1] ?? "";

describe("the parts of the interface prompt", () => {
  test("starts with its heading, the run, the snapshot and the attempt, and the task in one sentence", () => {
    expect(textOf()).toStartWith("# Interface pass\n\nRun: run-check\nSnapshot: snapshot-check\nAttempt: interfaces-001\n\n" +
      "For each component, decide which members other components can use.\n\n## What a member is\n");
  });

  test("has the parts of pass-records.md in their order", () => {
    expect(partsOf().headings).toEqual(["What a member is", "Method", "Evidence", "Records and commands", "Rules", "Packet"]);
  });

  test("says what a member is and gives the form of a member ID", () => {
    expect(partsOf().part("What a member is")).toBe("The surface inventory lists each member that code outside a component " +
      "can name: a top-level declaration that a file of the component exports, and each declaration that it holds, such as a " +
      "method of a class or a field of a type. A member has an `id`, such as `src/billing/invoice.ts#InvoiceStore.save`.");
  });

  test("gives four numbered method steps: the notes, the top-level members, the members that they hold, and the interfaces", () => {
    const starts = partsOf().methodSteps().map((step) => step.slice(0, step.indexOf(":") > 0 ? step.indexOf(":") + 1 : step.length));
    expect(starts).toEqual([
      "1. For each component, read its purpose, its grouping reason and the notes of its files in the component model.",
      "2. Classify each top-level member of the component:",
      "3. A member that another member holds takes the class of that member. Classify it only when its class is different, " +
        "such as an internal method of a public class.",
      "4. For each component with a public member, write its interface:",
    ]);
    expect(partsOf().methodSteps()[3]).toEndWith("a summary, and one entry with a description for each member that you " +
      "classified public.");
  });

  test.each([
    ["public", "- public: another component needs it to use the behavior in the purpose of the component."],
    ["internal", "- internal: it shows how the component does its work, such as a helper, a storage format or an intermediate " +
      "step."],
    ["unknown", "- unknown: the code and the documents do not let you decide. Give the reason."],
  ])("defines the class %s in the second method step", (_name, sentence) => {
    expect(partsOf().methodSteps()[1]).toContain(sentence);
  });
});

// Tickets I5 and I6: the rules for the cases that the method steps do not decide, in the order of pass-records.md. Ticket I6
// corrects rules 1, 2 and 4, and makes rules 5 and 6 shorter. Ticket D2 corrects rules 2 and 4.
describe("the rules of the method of the interface prompt", () => {
  const caseRules: [name: string, rule: string][] = [
    ["a member that a comment or the note of its file calls a member of other components", "A member is public when a " +
      "comment of its file or the note of its file says that other components use it, also when it is a helper. Without such " +
      "a comment, decide from the purpose: its absence is not a reason for internal."],
    ["a type of a public member inside its component", "A type is public when a public function, value or class of its " +
      "component names it in its signature or its type. A public member of such a class or value counts too. Each type of " +
      "that component in a field of such a type, or in such a type alias, is public too, at each depth. A type of another " +
      "component does not change class by this rule."],
    ["a member that a file exports only for its tests", "A member that a file exports only for its tests is internal."],
    ["a command or a file that a framework loads", "A file that other components start only as a command, or that a " +
      "framework loads by its path, such as a route handler or a page of Next.js, has no public member."],
    ["a split candidate", "A split candidate does not change a class."],
    ["a JavaScript file and its declaration file", "Give the two members of one export in a JavaScript file and its " +
      "declaration file the same class."],
    ["two possible classes", "When two classes are possible and no document decides, select unknown and give the two " +
      "readings in the reason."],
  ];

  test("gives seven rules in one list after the four method steps", () => {
    expect(partsOf().part("Method")).toContain("for each member that you classified public. These rules decide some cases: " +
      "- A member is public when");
    expect(partsOf().methodRules()).toHaveLength(caseRules.length);
  });

  test.each(caseRules.map(([name, rule], index): [string, number, string] => [name, index + 1, rule]))(
    "gives the rule of %s as rule %p", (_name, place, rule) => {
      expect(partsOf().methodRules()[place - 1]).toBe(rule);
    });

  // Ticket I6 (finding F42 of evaluation E5): the rule of a shared helper works in one direction. A comment about other
  // components makes a member public. Without such a comment, the worker decides from the purpose.
  test("says in the rule of a shared helper that a missing comment is not a reason for internal", () => {
    const rule = partsOf().methodRules()[0];
    expect(rule).toStartWith("A member is public when a comment of its file or the note of its file says that other " +
      "components use it, also when it is a helper. ");
    expect(rule).toEndWith(" Without such a comment, decide from the purpose: its absence is not a reason for internal.");
  });

  // Ticket D2 (finding F62 of evaluation E3): the type rule B-same, which the owner chose on 2026-12-01. It starts from a
  // public function, value or class and from a public member of a public class or value, as check 10 of interfaces check
  // does: the surface inventory also lists the members of an object that a value holds. Since ticket I6 the rule reads the
  // signature or the type of a member, and not its body, so it does not say declaration: the declaration of a function
  // includes its body.
  test("gives the type rule B-same: the start members, and a type that one of them names in its signature or its type", () => {
    const rule = partsOf().methodRules()[1];
    expect(rule).toStartWith("A type is public when a public function, value or class of its component names it in its " +
      "signature or its type. A public member of such a class or value counts too. ");
    expect(rule).not.toContain("declaration");
  });

  // Ticket D2: in E3 the one step of ticket I6 kept the row types of public payloads internal, and they gave 4 of the 7 leak
  // groups from production code. The rule now follows the fields of each type that it makes public, and the definition of a
  // type alias, at each depth, as check 10 does.
  test("makes public each type of the component in a field of such a type or in such a type alias, at each depth", () => {
    const rule = partsOf().methodRules()[1];
    expect(rule).toContain(" Each type of that component in a field of such a type, or in such a type alias, is public too, " +
      "at each depth. ");
    expect(rule).not.toContain("does not make other types public");
  });

  // Ticket D2: in evaluation E5, a public member of one component made a type of another component public, and the leak review
  // selected leak for each group that this hid. The rule works inside one component.
  test("says in the type rule that a type of another component does not change class by this rule", () => {
    expect(partsOf().methodRules()[1]).toEndWith(" A type of another component does not change class by this rule.");
  });

  // Ticket I6 (finding F48): the rule of a command is a rule of a file. Two workers of E5 asked how it applies to a
  // component with command files and library files.
  test("gives the rule of a command as a rule of a file, and not of a component", () => {
    const rule = partsOf().methodRules()[3];
    expect(rule).toStartWith("A file that other components start only as a command");
    expect(rule).toEndWith(" has no public member.");
    expect(rule).not.toMatch(/\bcomponent\b/);
  });

  // Ticket D2 (gap 10 of evaluation E3): two workers applied the rule of a command to the entry files of Next.js by analogy.
  test("gives the rule of a command also to a file that a framework loads by its path, such as a page of Next.js", () => {
    expect(partsOf().methodRules()[3]).toContain(" start only as a command, or that a framework loads by its path, such as a " +
      "route handler or a page of Next.js, has no public member.");
  });
});

describe("the evidence of the interface prompt", () => {
  test.each([
    ["the evidence of a decision", "Decide from the purpose of the component, its hidden decisions, its declarations and its " +
      "documents."],
    // Ticket I5: the rule of the test files comes between the evidence of a decision and the rule of the callers. Ticket D2
    // puts the rule of a document that no component owns after it.
    ["a test file of the component as one of its documents, and no test file of another component", "its declarations and " +
      "its documents. A test file of the component is one of its documents. Do not read a test file of another component. " +
      "A document that no component owns"],
    // Ticket D2 (gap 14 of evaluation E3): the four interface workers used design documents without an owner, and no rule
    // said if they could.
    ["a document that no component owns as evidence for each component that it describes", "Do not read a test file of " +
      "another component. A document that no component owns, such as a design document, is evidence for each component that " +
      "it describes. Do not decide from who calls the member."],
    ["no decision from the callers", "Do not decide from who calls the member. You do not have that information in this pass, " +
      "and you must not collect it."],
    ["the evidence that the pass cannot use", "You cannot use this evidence: an import graph, a reference list, a call graph or " +
      "the output of another analyzer. Do not request them and do not make them."],
    // Ticket D2 made the two sentences shorter. The packet rule of readRefs says which read records an entry cites.
    ["the read of each public member and no signature", "Read the declaration of each member that you mark public. Do not " +
      "write a signature: the tool supplies it."],
    ["the complete public list", "The public list is complete: after this pass, a use of any other member from outside the " +
      "component is a leak."],
  ])("gives %s", (_name, sentence) => {
    expect(partsOf().part("Evidence")).toContain(sentence);
  });

  // Ticket I5: the worker does not give such a use as the reason of a class, and says in its last message when a class
  // agrees with one. Ticket I6 adds a use that disagrees with a class. The paragraph follows the evidence that the pass
  // cannot use.
  test("names the uses that the worker sees without a search, and says what the worker does with them", () => {
    expect(partsOf().part("Evidence")).toContain("Do not request them and do not make them. You see some uses without a search: " +
      "the import lines of a file that you read, a line of a search result, and a note of a file of another component. Do " +
      "not give such a use as the reason of a class. When a class agrees or disagrees with a use that you saw, keep the " +
      "class and say so in your last message. Read the declaration of each member that you mark public");
  });

  // Ticket I6 (finding F46): a use can disagree with a class. The worker keeps the class and says so in its last message, as
  // two workers of E5 did.
  test("tells the worker to keep the class, and to say so in its last message, when a use agrees or disagrees with it", () => {
    expect(partsOf().part("Evidence")).toContain("When a class agrees or disagrees with a use that you saw, keep the class and " +
      "say so in your last message.");
  });
});

describe("the records, the commands and the rules of the interface prompt", () => {
  test("names the attempt folder, the numbers of the surface inventory and the path of the component model", () => {
    const records = partsOf({ attemptId: "interfaces-007", components: 37, members: 2136, topLevel: 829,
      modelPath: "evidence/components-003/component-model.json" }).part("Records and commands");
    expect(records).toStartWith("The records of this attempt are in the folder `evidence/interfaces-007` of the run.");
    expect(records).toContain("It has no usage data. Components: 37. Members: 2136. Top-level members: 829.");
    expect(records).toContain("- `evidence/components-003/component-model.json` is the component model of the run: the " +
      "components with their purpose and grouping reason, the owner of each file and the file notes.");
  });

  // Ticket I5: the search command prints the ID of its record and its matches, as the read command prints its lines.
  test("says what the read and the search commands print, how to cite a read record, its limits, and where a record path of " +
    "the output is", () => {
    const records = partsOf().part("Records and commands");
    expect(records).toContain("- `read-NNN.json` is a source range that you read. The read command prints its `id` and its " +
      "numbered lines. Cite it by its `id`. One read has at most 300 lines and 100 KiB of text. For a longer file, give the " +
      "first and the last line. A range can end after the last line.");
    expect(records).toContain("- `search-NNN.json` is one text search of the snapshot. The search command prints its `id` and " +
      "its matches. A match is a line of text. It is not a use.");
    expect(records).toContain("A record path in their output is a path in the run folder `CHOOM_WORK`:");
  });

  test("gives the read, the search and the check command lines of the interfaces command", () => {
    expect(textOf()).toContain("```sh\n" +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" interfaces read PATH [FIRST LAST]\n' +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" interfaces search TEXT [--pattern]\n' +
      'node "$CHOOM_TOOLS/packages/producer/src/cli.ts" interfaces check PACKET [--all]\n```\n');
  });

  test("forbids a search for the callers or the importers of a name, and a run of the target", () => {
    const rules = partsOf().part("Rules");
    expect(rules).toContain("Do not search for the callers or the importers of a file or a symbol: that list is a reference " +
      "list. Do not search the saved read records for them.");
    expect(rules).toContain("- Do not run the code, a build, a test or an install of the target.");
  });
});

describe("the packet part of the interface prompt", () => {
  test("shows an example packet with the IDs of the attempt, which the contract of the interface packet accepts", () => {
    const example = parse(exampleOf(textOf({ attemptId: "interfaces-007", snapshotRef: "snapshot-other" }))) as
      Record<string, unknown>;
    expect(interfacePacket(example)).toBe(true);
    expect(Object.keys(example)).toEqual(["formatVersion", "attemptId", "snapshotRef", "classification", "interfaces"]);
    expect([example.attemptId, example.snapshotRef]).toEqual(["interfaces-007", "snapshot-other"]);
    expect((example.classification as { class: string }[]).map((entry) => entry.class)).toEqual(["public", "internal", "unknown"]);
  });

  // Ticket I4: the public entry of the example cites two read records of the attempt, and the other entries cite none.
  test("shows read references of the attempt in the public entry of the example, and none in the other entries", () => {
    const example = parse(exampleOf(textOf({ attemptId: "interfaces-007" }))) as { classification: { readRefs?: string[] }[] };
    expect(example.classification.map((entry) => entry.readRefs)).toEqual([["interfaces-007-read-001", "interfaces-007-read-002"],
      undefined, undefined]);
  });

  test("puts each member ID and each text of more than one word of the example in double quotes", () => {
    const example = exampleOf(textOf());
    const unquoted = example.replace(/"[^"]*"/g, '""').split("\n").flatMap((line) =>
      /^[ -]*\w+: (.*)$/.exec(line)?.[1]?.replace(/^\[|\]$/g, "").split(", ") ?? []);
    expect(unquoted.filter((value) => value.includes(" ") || value.includes("#"))).toEqual([]);
    expect(example.match(/"src\/[^"]+#[^"]+"/g)).toHaveLength(7);
  });

  // Ticket D2 made the first sentence shorter.
  test("says how the check prints its problems, and how to write a text in double quotes", () => {
    expect(partsOf().part("Packet")).toContain("Run the check command on it, and correct each problem that it prints. It " +
      "prints 20 problems, or each problem with `--all`. Put a text of more than one word in double quotes: without them, YAML " +
      "ends a text at ` #`. In double quotes, write `\\\\` for a backslash and `\\\"` for a double quote. Put each member `id` " +
      "in double quotes.");
  });

  // Ticket D2 made three rules shorter. The third method step gives the class of a member that another member holds, and
  // the records part says that surface.json gives the lines of a declaration. The rule of the interface of a component and
  // the rule of its entries are one rule.
  test.each([
    ["the class of each top-level member", "- Each top-level member of `surface.json` is in one entry of `classification`. " +
      "A member is in one entry at most. The members of an entry have one class and one reason."],
    ["a member that another member holds", "- A member that another member holds needs no entry. - A text has"],
    ["the limits", "- A text has 1 to 2,000 characters. An entry of `classification` has at most 1,000 members."],
    ["the read references of an entry", "- An entry with the class `public` has `readRefs`: read records that hold each line of " +
      "each declaration of its members. Each other entry needs no `readRefs`."],
    ["the interface of a component and its entries", "- A component with a member in an entry with the class `public` has one " +
      "interface. Its `entries` have one entry for each such member, and no other entry. A component without such a member " +
      "has no interface."],
  ])("gives the rule of %s after the example", (_name, rule) => {
    expect(partsOf().part("Packet").split("```").at(-1)).toContain(rule);
  });

  test("ends with the rule of the interface of a component and its entries", () => {
    expect(textOf()).toEndWith("- A component with a member in an entry with the class `public` has one\n  interface. Its `entries` " +
      "have one entry for each such member, and no other\n  entry. A component without such a member has no interface.\n");
  });

  // Ticket I3: the check accepts a correct signature in an entry, but the prompt does not ask for one. One instruction
  // about the signature is enough: the worker writes none, and the tool supplies it.
  test("tells the worker to write no signature, and gives no rule of a signature in the packet", () => {
    expect(partsOf().part("Evidence")).toContain("Do not write a signature: the tool supplies it.");
    expect(partsOf().part("Packet")).not.toContain("signature");
  });
});

describe("the text of the interface prompt", () => {
  test("contains no absolute path, and no carriage return", () => {
    expect(textOf()).not.toMatch(/(?:^|[\s"'`(])(?:\/|~\/|[A-Za-z]:\\)/m);
    expect(textOf()).not.toContain("\r");
  });

  test("is the same text for the same facts, and replaces each placeholder one time", () => {
    expect(new InterfacePrompt({ ...facts }).text()).toBe(textOf());
    expect(textOf({ runRef: "{modelPath}", modelPath: "{runRef}" })).toStartWith("# Interface pass\n\nRun: {modelPath}\n");
    expect(textOf({ runRef: "{modelPath}", modelPath: "{runRef}" })).toContain("- `{runRef}` is the component model of the run");
  });

  test.each([0, 9_999_999])("is at most 8 KiB for long IDs, a long model path and large numbers, with %p hidden files",
    (hiddenFiles) => {
      expect(bytesOf({ runRef: `run-${"r".repeat(60)}`, snapshotRef: `snapshot-${"s".repeat(60)}`, attemptId: "interfaces-999999",
        components: 9_999_999, members: 9_999_999, topLevel: 9_999_999, hiddenFiles,
        modelPath: "evidence/components-999999/component-model.json" })).toBeLessThanOrEqual(maxBytes);
    });

  test.each([0, 1234])("refuses a text of more than 8 KiB of UTF-8, with %p hidden files", (hiddenFiles) => {
    const room = maxBytes - bytesOf({ runRef: "", hiddenFiles });
    expect(bytesOf({ runRef: "x".repeat(room), hiddenFiles })).toBe(maxBytes);
    expect(() => textOf({ runRef: "x".repeat(room + 1), hiddenFiles })).toThrow(tooLarge);
    // Each ü is two bytes of UTF-8: the text has no more characters than the limit, but more bytes.
    expect(() => textOf({ runRef: "ü".repeat(room), hiddenFiles })).toThrow(tooLarge);
  });
});

describe("the interface prompt of an attempt that hides files", () => {
  // Ticket I5 changed the lines of the last item of the list.
  const listEnd = "- `search-NNN.json` is one text search of the snapshot. The search command\n  prints its `id` and its matches. " +
    "A match is a line of text. It is not a\n  use.\n\n";
  const commandsStart = "These commands save the read records and the search records, and check the\n";
  const paragraph = "Hidden files in this attempt: 3. No member of the surface\ninventory is in a hidden file. A read of a hidden " +
    "file is refused, and a\nsearch does not see one. A hidden file can be a component declaration of the\ntarget, or a " +
    "document that repeats one. Do not look for a hidden file, and do\nnot get its content in another way.\n";

  test("gives the number of hidden files in one paragraph between the list of the records and the command lines", () => {
    expect(textOf()).toContain(listEnd + commandsStart);
    expect(textOf({ hiddenFiles: 3 })).toBe(textOf().replace(listEnd + commandsStart, listEnd + paragraph + "\n" + commandsStart));
  });

  test("has no such paragraph when the attempt hides no file", () => {
    expect(textOf()).not.toContain("Hidden files");
    expect(textOf()).not.toContain("hidden file");
  });
});
