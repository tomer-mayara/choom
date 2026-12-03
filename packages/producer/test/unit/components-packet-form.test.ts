import { describe, expect, test } from "bun:test";
import { parse } from "yaml";
import { PacketCheck } from "../../src/components-packet.ts";
import type { ComponentFileNote, ComponentPacket } from "../../src/generated/contracts.ts";
import { packet, problems, readIds, readmeRead, seededFacts } from "../support/component-packet-check.ts";

// Check 1 of components check (CR-006, ticket C3): the packet is a YAML mapping with the
// fields and the limits of docs/design/app-a/pass-records.md, and its attemptId and
// snapshotRef are those of the attempt. Each problem is one sentence that names the
// field and the item. Since ticket C8, the problem of a text or of a list of texts also
// says what the value has. Since ticket C9, a text of hides has at most 500 characters,
// and a text of words still has at most 200.
type Packet = ComponentPacket & Record<string, unknown>;
const index = "src/billing/index.ts";
const firstNote = (value: ComponentPacket): ComponentFileNote => value.fileNotes[0] as ComponentFileNote;
const textCheck = (text: string): string[] => new PacketCheck(seededFacts, (source) => parse(source)).check(text).problems;
// The packet with other values in fields of its first note, the note of src/billing/index.ts.
const withNote = (fields: Record<string, unknown>) => (value: ComponentPacket): unknown =>
  ({ ...value, fileNotes: [{ ...firstNote(value), ...fields }, ...value.fileNotes.slice(1)] });
// `count` texts of `length` characters, each different.
const many = (count: number, length: number): string[] => Array.from({ length: count }, (_, number) =>
  String(number).padStart(length, "w"));

describe("the YAML of the packet", () => {
  test("is one problem when the file is not YAML", () => {
    expect(textCheck("formatVersion: 1\nfileNotes: [\n")).toEqual([expect.stringMatching(
      /^The packet is not YAML: .+ at line \d+, column \d+\.$/) as unknown as string]);
    expect(textCheck("a: 1\na: 2\n")).toEqual(["The packet is not YAML: Map keys must be unique at line 2, column 1."]);
  });

  test.each([["a list", "- fileNotes\n"], ["a text", "packet\n"], ["an empty file", ""]])(
    "is one problem when the file is %s and not a mapping", (_name, text) => {
      expect(textCheck(text)).toEqual(["The packet is not a YAML mapping."]);
    });
});

describe("the fields of the packet", () => {
  test.each<[string, (value: Packet) => unknown, string[]]>([
    ["a field that the form does not have", (value) => ({ ...value, owners: [] }),
      ["The packet has the field owners, which the form does not have."]],
    ["another attempt ID", (value) => ({ ...value, attemptId: "components-002" }),
      ["The field attemptId of the packet must be components-001, the ID of the attempt."]],
    ["another snapshot ID", (value) => ({ ...value, snapshotRef: "snapshot-other" }),
      ["The field snapshotRef of the packet must be snapshot-check, the snapshot ID of the attempt."]],
    ["another format version", (value) => ({ ...value, formatVersion: 2 }), ["The field formatVersion of the packet must be 1."]],
    ["no format version", ({ formatVersion: _version, ...value }) => value, ["The packet needs the field formatVersion."]],
    ["declarations that are not a list", (value) => ({ ...value, declarations: {} }),
      ["The field declarations of the packet must be a list."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems((value) => change(value as Packet))).toEqual(expected);
  });

  test("names the fileNotes that are not a list, and then each file that needs a note", () => {
    expect(problems((value) => ({ ...value, fileNotes: "none" }))).toEqual(["The field fileNotes of the packet must be a list.",
      ...Object.keys(readIds).map((path) => `The file ${path} needs a note.`)]);
  });

  test("accepts a packet without the optional lists: then the file without an owner has no reason", () => {
    const { unknownOwners: _owners, splitCandidates: _candidates, ...value } = packet();
    expect(problems(() => value)).toEqual(["The file src/legacy/exporter.ts has no owner and no reason."]);
  });
});

describe("the fields of a note", () => {
  test.each<[string, (note: Record<string, unknown>) => unknown, string[]]>([
    ["a field that the form does not have", (note) => ({ ...note, owner: "billing" }),
      [`The note of ${index} has the field owner, which the form does not have.`]],
    ["the fields of both forms", (note) => ({ ...note, notRead: "The file is small." }),
      [`The note of ${index} has the fields of both forms of a note.`]],
    ["a missing field", ({ state: _state, ...note }) => note, [`The note of ${index} needs the field state.`]],
    ["no read reference", (note) => ({ ...note, readRefs: [] }),
      [`The field readRefs of the note of ${index} must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts.`]],
    ["a state that is not null or a text", (note) => ({ ...note, state: 3 }),
      [`The field state of the note of ${index} must be null or a text of 1 to 2,000 characters.`]],
    ["an unread form with another field", ({ path }) => ({ path, notRead: "Generated code.", owner: "billing" }),
      [`The note of ${index} has the field owner, which the form does not have.`]],
    ["a note that is not a mapping", () => "src/billing/index.ts", ["The note number 1 must be a mapping.",
      `The file ${index} needs a note.`]],
    ["a note without a path", ({ path: _path, ...note }) => note, ["The note number 1 needs the field path.",
      `The file ${index} needs a note.`]],
  ])("names %s", (_name, change, expected) => {
    expect(problems((value) => ({ ...value, fileNotes: [change({ ...firstNote(value) }), ...value.fileNotes.slice(1)] })))
      .toEqual(expected);
  });

  test("accepts a note of a file that the worker did not read, and a state of null", () => {
    expect(problems((value) => ({ ...value, fileNotes: [{ path: index, notRead: "It only exports the invoice file." },
      ...value.fileNotes.slice(1)] }))).toEqual([]);
    expect(firstNote(packet()).state).toBeNull();
  });
});

describe("the fields of a component, an unknown owner, a split candidate and a declaration", () => {
  // The packet with a change to the component plugins.
  const plugins = (change: (component: Record<string, unknown>) => unknown) => (value: ComponentPacket): unknown =>
    ({ ...value, components: value.components.map((item) => (item.id === "plugins" ? change({ ...item }) : item)) });

  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a component ID that is not lowercase", plugins((item) => ({ ...item, id: "Plugins" })),
      ["The field id of the component Plugins must be lowercase letters, digits and hyphens, with at most 64 characters."]],
    ["a component without a purpose", plugins(({ purpose: _purpose, ...item }) => item),
      ["The component plugins needs the field purpose."]],
    ["a component with a field that the form does not have", plugins((item) => ({ ...item, parent: "billing" })),
      ["The component plugins has the field parent, which the form does not have."]],
    ["a component that is not a mapping", (value) => ({ ...value, components: [...value.components, "shipping"] }),
      ["The component number 5 must be a mapping."]],
    ["an unknown owner without a reason", (value) => ({ ...value, unknownOwners: [{ paths: ["src/legacy/**"] }] }),
      ["The entry 1 of unknownOwners needs the field reason."]],
    ["a split candidate without parts", (value) => ({ ...value, splitCandidates: [{ component: "reporting", reason: "Two parts.",
      parts: [] }] }), ["The field parts of the split candidate of reporting must be a list of two or more parts."]],
    ["a part without a read reference", (value) => ({ ...value, splitCandidates: value.splitCandidates?.map((candidate) =>
      ({ ...candidate, parts: candidate.parts.map((part) => ({ ...part, readRefs: [] })) })) }),
    ["The field readRefs of the part PDF rendering of the split candidate of reporting must be a list of one or more texts of " +
      "1 to 2,000 characters. It has 0 texts.", "The field readRefs of the part email delivery of the split candidate of " +
      "reporting must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts."]],
    ["a declaration whose kept is not true or false", (value) => ({ ...value, declarations: [{ path: "README.md", kept: "yes",
      note: "The README names four parts.", readRefs: [readmeRead] }] }),
    ["The field kept of the declaration README.md must be true or false."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });
});

describe("the limits of the size of a value", () => {
  test.each<[string, Partial<ComponentFileNote>]>([
    ["a text of 2,000 characters", { does: "d".repeat(2000) }],
    ["a text of 2,000 characters of two bytes each", { does: "é".repeat(2000) }],
    ["100 entries of 200 characters in hides and in words", { hides: many(100, 200), words: many(100, 200) }],
    ["an entry of 500 characters in hides", { hides: ["h".repeat(500)] }],
    ["100 entries of 500 characters in hides", { hides: many(100, 500) }],
    ["empty lists of hides and words", { hides: [], words: [] }],
  ])("accepts %s", (_name, fields) => {
    expect(problems(withNote(fields))).toEqual([]);
  });

  // Ticket C8 added the last sentence of each problem: what the value has. Ticket C9 moved the limit of an entry of hides
  // from 200 to 500 characters.
  test.each<[string, Partial<ComponentFileNote>, string]>([
    ["a text of 2,001 characters", { does: "d".repeat(2001) }, "The field does of the note of src/billing/index.ts must be a " +
      "text of 1 to 2,000 characters. It has 2,001 characters."],
    ["an empty text", { does: "" }, "The field does of the note of src/billing/index.ts must be a text of 1 to 2,000 characters. " +
      "It has 0 characters."],
    ["an entry of 501 characters in hides", { hides: ["h".repeat(501)] }, "The field hides of the note of src/billing/index.ts " +
      "must be a list of at most 100 texts of 1 to 500 characters. Text 1 has 501 characters."],
    ["an entry of 201 characters in words", { words: ["w".repeat(201)] }, "The field words of the note of src/billing/index.ts " +
      "must be a list of at most 100 texts of 1 to 200 characters. Text 1 has 201 characters."],
    ["101 entries in words", { words: many(101, 3) }, "The field words of the note of src/billing/index.ts must be a list of at " +
      "most 100 texts of 1 to 200 characters. It has 101 texts."],
  ])("refuses %s", (_name, fields, expected) => {
    expect(problems(withNote(fields))).toEqual([expected]);
  });

  test("accepts a component ID of 64 characters and refuses one of 65", () => {
    const withId = (id: string) => (value: ComponentPacket): ComponentPacket => ({ ...value,
      components: value.components.map((item) => (item.id === "plugins" ? { ...item, id } : item)) });
    expect(problems(withId("p".repeat(64)))).toEqual([]);
    expect(problems(withId("p".repeat(65)))).toEqual([`The field id of the component ${"p".repeat(65)} must be lowercase ` +
      "letters, digits and hyphens, with at most 64 characters."]);
  });
});

// Ticket C8 (finding F13 of evaluation E1 on Choom): the problem of a field that must be a text, or a list of texts,
// ends with what the value has, so that the worker finds the text to change. Numbers are in the en-US form.
describe("what the value of a text or of a list of texts has", () => {
  const does = "The field does of the note of src/billing/index.ts must be a text of 1 to 2,000 characters.";
  const hides = "The field hides of the note of src/billing/index.ts must be a list of at most 100 texts of 1 to 500 characters.";
  const readRefs = "The field readRefs of the note of src/billing/index.ts must be a list of one or more texts of 1 to 2,000 " +
    "characters.";

  test.each<[string, Record<string, unknown>, string]>([
    ["the number of characters of a text", { does: "d".repeat(2350) }, `${does} It has 2,350 characters.`],
    ["the number of characters as code points, not as UTF-16 units", { does: "😀".repeat(2001) }, `${does} It has 2,001 characters.`],
    ["the number of characters of a state", { state: "s".repeat(2001) }, "The field state of the note of src/billing/index.ts " +
      "must be null or a text of 1 to 2,000 characters. It has 2,001 characters."],
    ["the number of texts of a list with too many texts", { hides: many(120, 5) }, `${hides} It has 120 texts.`],
    ["each text that breaks the rule, in the order of the list", { hides: ["A short text.", "h".repeat(530), 42, "", null] },
      `${hides} Text 2 has 530 characters. Text 3 is not a text. Text 4 has 0 characters. Text 5 is not a text.`],
    ["the place of a text in the en-US form", { readRefs: [...many(1000, 4), ""] }, `${readRefs} Text 1,001 has 0 characters.`],
  ])("names %s", (_name, fields, expected) => {
    expect(problems(withNote(fields))).toEqual([expected]);
  });

  test("accepts a text of 2,000 characters that are each two UTF-16 units", () => {
    expect(problems(withNote({ does: "😀".repeat(2000) }))).toEqual([]);
  });

  test("names each text that breaks the rule in a list of texts of a component", () => {
    const excluded = (value: ComponentPacket): unknown => ({ ...value, components: value.components.map((item) =>
      (item.id === "plugins" ? { ...item, excludePaths: ["src/plugins/old.ts", "", 7] } : item)) });
    expect(problems(excluded)).toEqual(["The field excludePaths of the component plugins must be a list of texts of 1 to 2,000 " +
      "characters. Text 2 has 0 characters. Text 3 is not a text.", "The file src/plugins/plugins.ts has no owner and no reason."]);
  });

  // A text where the rule needs a list, and a list where the rule needs a text, are values of another kind.
  test.each<[string, Record<string, unknown>, string]>([
    ["a number for a text", { does: 3 }, does],
    ["a mapping for a list of texts", { hides: { first: "A decision." } }, hides],
    ["a list for a text", { does: ["What the file does."] }, does],
    ["a text for a list of texts", { hides: "A decision that the file hides." }, hides],
  ])("adds no sentence for %s", (_name, fields, expected) => {
    expect(problems(withNote(fields))).toEqual([expected]);
  });
});
