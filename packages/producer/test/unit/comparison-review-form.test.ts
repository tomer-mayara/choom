import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { parse } from "yaml";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { LeakReviewPacketCheck } from "../../src/comparison-review-packet.ts";
import type { ComparisonPacketNotExplained, ComparisonReviewPacket } from "../../src/generated/contracts.ts";
import { leakPacket, reviewProblems as problems, reviewSearchId, seededReviewFacts, withExplanation, withoutPublicMember }
  from "../support/leak-review-check.ts";

// Check 1 of comparison check (CR-006, pass 5, tickets L6 and L7), the form of the leak review
// packet, on changed copies of the reviewed packet of the seeded repository. The sentences are
// those of the component packet, with the sentences of the new fields: selection, owner and
// groups. Ticket L7 adds two optional fields of an entry of explanations: publicMember, a text,
// and searchRefs, a list of one or more texts. A value that breaks the form takes no part in the
// later checks.
type Change = (value: ComparisonReviewPacket) => unknown;
const packetContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComparisonReviewPacket.json" });
const long = "x".repeat(2350);
// The packet with the entry 1 of notExplained after a change.
const withNotExplained = (change: (entry: ComparisonPacketNotExplained) => unknown): Change => (value) =>
  ({ ...value, notExplained: (value.notExplained ?? []).map((entry, index) => (index === 0 ? change(entry) : entry)) });

describe("the form of the leak review packet", () => {
  test("accepts the reviewed packet, which the contract of the packet accepts", () => {
    expect(packetContract(leakPacket())).toBe(true);
    expect(problems((value) => value)).toEqual([]);
  });

  test.each([["a list", "- one\n- two\n"], ["a text", "one packet\n"], ["an empty file", ""]])(
    "refuses %s with one problem", (_name, text) => {
      expect(new LeakReviewPacketCheck(seededReviewFacts, (source) => parse(source)).check(text).problems)
        .toEqual(["The packet is not a YAML mapping."]);
    });

  test("refuses a text that is not YAML with one problem", () => {
    const [problem = ""] = new LeakReviewPacketCheck(seededReviewFacts, (source) => parse(source)).check("a: [\n").problems;
    expect(problem).toStartWith("The packet is not YAML: ");
  });

  test.each<[string, Change, string[]]>([
    ["another format version and attempt", (value) => ({ ...value, formatVersion: 2, attemptId: "comparison-002" }), [
      "The field formatVersion of the packet must be 1.",
      "The field attemptId of the packet must be comparison-001, the ID of the attempt."]],
    ["another snapshot", (value) => ({ ...value, snapshotRef: "snapshot-other" }),
      ["The field snapshotRef of the packet must be snapshot-check, the snapshot ID of the attempt."]],
    ["no explanations", ({ explanations: _explanations, ...value }) => value,
      ["The packet needs the field explanations.", ...[1, 2].map((number) => `The leak group comparison-001-leak-${number} has no ` +
        "explanation, and no entry of notExplained names it.")]],
    ["explanations and notExplained that are not lists", (value) => ({ ...value, explanations: "none", notExplained: {} }), [
      "The field explanations of the packet must be a list.", "The field notExplained of the packet must be a list.",
      ...[1, 2, 3].map((number) => `The leak group comparison-001-leak-${number} has no explanation, and no entry of notExplained ` +
        "names it.")]],
    ["a field that the form does not have", (value) => ({ ...value, proposals: [] }),
      ["The packet has the field proposals, which the form does not have."]],
  ])("refuses a packet with %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // notExplained is optional: a packet without it gets no problem of the form, and check 3 names the group from test code.
  test("takes a packet without notExplained, whose only problem is the leak group that no entry names", () => {
    expect(problems((value) => ({ ...value, notExplained: undefined }))).toEqual(["The leak group comparison-001-leak-3 has no " +
      "explanation, and no entry of notExplained names it."]);
  });
});

describe("the form of an entry of explanations", () => {
  test.each<[string, Change, string[]]>([
    ["a selection that is not one of the four", withExplanation(1, (entry) => ({ ...entry, selection: "public" })),
      ["The field selection of the entry 1 of explanations must be leak, interface-too-narrow, wrong-owner or unclear."]],
    ["an owner that is not caller or member", withExplanation(1, (entry) => ({ ...withoutPublicMember(entry), selection: "wrong-owner",
      owner: "Billing" })), ["The field owner of the entry 1 of explanations must be caller or member."]],
    ["an explanation of 2,350 characters", withExplanation(2, (entry) => ({ ...entry, explanation: long })),
      ["The field explanation of the entry 2 of explanations must be a text of 1 to 2,000 characters. It has 2,350 characters."]],
    ["a group that is not a text", withExplanation(2, (entry) => ({ ...entry, group: 2 })), [
      "The field group of the entry 2 of explanations must be a text of 1 to 2,000 characters.",
      "The leak group comparison-001-leak-2 has no explanation, and no entry of notExplained names it."]],
    ["an empty list of read references", withExplanation(2, (entry) => ({ ...entry, readRefs: [] })),
      ["The field readRefs of the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts."]],
    ["a read reference that is not a text", withExplanation(2, (entry) => ({ ...entry, readRefs: [entry.readRefs[0], 3] })),
      ["The field readRefs of the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters. Text 2 is " +
        "not a text."]],
    ["no read references and no explanation", withExplanation(1, ({ readRefs: _refs, explanation: _text, ...entry }) => entry), [
      "The entry 1 of explanations needs the field explanation.", "The entry 1 of explanations needs the field readRefs."]],
    ["a field that the form does not have", withExplanation(1, (entry) => ({ ...entry, reason: "Why." })),
      ["The entry 1 of explanations has the field reason, which the form does not have."]],
    ["an entry that is not a mapping", (value) => ({ ...value, explanations: [value.explanations[0], "formatLine"] }), [
      "The entry 2 of explanations must be a mapping.",
      "The leak group comparison-001-leak-2 has no explanation, and no entry of notExplained names it."]],
  ])("refuses %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // A value that breaks the form takes no part in the later checks: the read records of an entry with an empty readRefs are
  // not read by checks 6 and 7.
  test("gives the checks of the read records no entry whose read references break the form", () => {
    expect(problems(withExplanation(1, (entry) => ({ ...entry, readRefs: "comparison-001-read-001" })))).toEqual(["The field " +
      "readRefs of the entry 1 of explanations must be a list of one or more texts of 1 to 2,000 characters."]);
  });
});

// Ticket L7: publicMember is a text, and searchRefs is a list of one or more texts, each with the sentences of those forms.
describe("the form of the public member and of the search references of an entry of explanations", () => {
  test.each<[string, Change, string[]]>([
    ["a public member of 2,350 characters", withExplanation(1, (entry) => ({ ...entry, publicMember: long })),
      ["The field publicMember of the entry 1 of explanations must be a text of 1 to 2,000 characters. It has 2,350 characters."]],
    ["an empty public member", withExplanation(1, (entry) => ({ ...entry, publicMember: "" })),
      ["The field publicMember of the entry 1 of explanations must be a text of 1 to 2,000 characters. It has 0 characters."]],
    ["a public member that is not a text", withExplanation(1, (entry) => ({ ...entry, publicMember: ["src/billing/invoice.ts#Item"] })),
      ["The field publicMember of the entry 1 of explanations must be a text of 1 to 2,000 characters."]],
    ["an empty list of search references", withExplanation(2, (entry) => ({ ...entry, searchRefs: [] })),
      ["The field searchRefs of the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts."]],
    ["a search reference that is not a text", withExplanation(2, (entry) => ({ ...entry, searchRefs: [reviewSearchId(1), 3] })),
      ["The field searchRefs of the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters. Text 2 is " +
        "not a text."]],
    ["search references that are not a list", withExplanation(2, (entry) => ({ ...entry, searchRefs: reviewSearchId(9) })),
      ["The field searchRefs of the entry 2 of explanations must be a list of one or more texts of 1 to 2,000 characters."]],
  ])("refuses %s, and gives that value to no later check", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test("accepts an entry without a public member and without search references", () => {
    expect(problems(withExplanation(1, withoutPublicMember))).toEqual([]);
    expect(problems(withExplanation(2, ({ searchRefs: _searchRefs, ...entry }) => entry))).toEqual([]);
  });

  test("gives the problems of the fields of an entry in the order of the contract", () => {
    expect(problems(withExplanation(1, ({ readRefs: _readRefs, ...entry }) => ({ searchRefs: [""], readRefs: [], ...entry,
      publicMember: 5 })))).toEqual([
      "The field publicMember of the entry 1 of explanations must be a text of 1 to 2,000 characters.",
      "The field readRefs of the entry 1 of explanations must be a list of one or more texts of 1 to 2,000 characters. It has 0 texts.",
      "The field searchRefs of the entry 1 of explanations must be a list of one or more texts of 1 to 2,000 characters. Text 1 has " +
        "0 characters.",
    ]);
  });
});

describe("the form of an entry of notExplained", () => {
  test.each<[string, Change, string[]]>([
    ["an empty list of groups", withNotExplained((entry) => ({ ...entry, groups: [] })), [
      "The field groups of the entry 1 of notExplained must be a list of 1 to 1,000 texts of 1 to 2,000 characters. It has 0 texts.",
      "The leak group comparison-001-leak-3 has no explanation, and no entry of notExplained names it."]],
    ["1,001 groups", withNotExplained((entry) => ({ ...entry, groups: Array.from({ length: 1001 }, () => "comparison-001-leak-3") })), [
      "The field groups of the entry 1 of notExplained must be a list of 1 to 1,000 texts of 1 to 2,000 characters. It has 1,001 texts.",
      "The leak group comparison-001-leak-3 has no explanation, and no entry of notExplained names it."]],
    ["a group of 2,350 characters", withNotExplained((entry) => ({ ...entry, groups: ["comparison-001-leak-3", long] })), [
      "The field groups of the entry 1 of notExplained must be a list of 1 to 1,000 texts of 1 to 2,000 characters. Text 2 has " +
        "2,350 characters.",
      "The leak group comparison-001-leak-3 has no explanation, and no entry of notExplained names it."]],
    ["no reason", withNotExplained(({ reason: _reason, ...entry }) => entry), ["The entry 1 of notExplained needs the field reason."]],
    ["a selection", withNotExplained((entry) => ({ ...entry, selection: "leak" })),
      ["The entry 1 of notExplained has the field selection, which the form does not have."]],
    ["an entry that is not a mapping", (value) => ({ ...value, notExplained: [["comparison-001-leak-3"]] }), [
      "The entry 1 of notExplained must be a mapping.",
      "The leak group comparison-001-leak-3 has no explanation, and no entry of notExplained names it."]],
  ])("refuses %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test("puts the problems of the form of explanations before those of notExplained", () => {
    const changed = (value: ComparisonReviewPacket): unknown => ({ ...withNotExplained((entry) => ({ ...entry, reason: "" }))(value) as
      object, explanations: [value.explanations[0], { ...value.explanations[1], explanation: "" }] });
    expect(problems(changed)).toEqual([
      "The field explanation of the entry 2 of explanations must be a text of 1 to 2,000 characters. It has 0 characters.",
      "The field reason of the entry 1 of notExplained must be a text of 1 to 2,000 characters. It has 0 characters."]);
  });
});
