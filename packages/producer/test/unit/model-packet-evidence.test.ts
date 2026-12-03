import { describe, expect, test } from "bun:test";
import type { ComponentPacket } from "../../src/generated/contracts.ts";
import { problems as componentProblems, readIds, readmeRead } from "../support/component-packet-check.ts";
import { interfaceProblems, readId, withEntries } from "../support/interface-packet-check.ts";

// The kinds of evidence that a packet of the component pass or of the interface pass can cite
// (CR-006, ticket C4). A packet of these two passes can cite only a read record of its attempt.
// Each other reference is a problem whose sentence names the reference: a search record of the
// attempt, a read record of another attempt, and the call graph as an artifact ID, as a path in
// the run, as the graph record of the six stages and as an edge. The checks of tickets C3, C5
// and I4 have this rule. Each case adds one reference to a field that holds read references in
// the reviewed packet of the seeded repository, after the read records that the field cites.
type Kind = [name: string, ref: string];

// The references that are not a read record of the attempt of the pass. A read record of another attempt of the interface pass is
// a read record of the component pass.
const references = (pass: "components" | "interfaces"): Kind[] => [
  ["a search record of the attempt", `${pass}-001-search-001`],
  ["a read record of another attempt", pass === "components" ? "components-002-read-001" : "components-001-read-003"],
  ["the artifact ID of the call graph", "call-graph-001-file@call-graph.json"],
  ["the path of the call graph in the run", "evidence/call-graph-001/call-graph.json"],
  ["the dependency graph file of the six stages", "graph-results.json"],
  ["an edge of the call graph", "call-graph-001-edge-1"],
];
const notRecord = (field: string, ref: string): string => `${field} cites ${ref}, which is not a read record of this attempt.`;
const invoice = "src/billing/invoice.ts";
// The reviewed packet has no declaration. This declaration of the README cites the read record of the README in the attempt.
const readme = { path: "README.md", kept: true, note: "The README names the four components.", readRefs: [readmeRead] };

// A field of the component packet that holds read references: its name, the change that adds a reference to it, a read record
// of the attempt that it can cite, and the start of the sentence of its problem.
type ComponentField = [name: string, cite: (value: ComponentPacket, ref: string) => unknown, own: string, sentence: string];
const componentFields: ComponentField[] = [
  ["the note of a file", (value, ref) => ({ ...value, fileNotes: value.fileNotes.map((note) =>
    (note.path === invoice && "readRefs" in note ? { ...note, readRefs: [...note.readRefs, ref] } : note)) }),
  readIds[invoice] as string, `The note of ${invoice}`],
  ["a component", (value, ref) => ({ ...value, components: value.components.map((item) =>
    (item.id === "billing" ? { ...item, readRefs: [...item.readRefs, ref] } : item)) }), readIds[invoice] as string,
  "The component billing"],
  ["a part of a split candidate", (value, ref) => ({ ...value, splitCandidates: value.splitCandidates?.map((candidate) => ({
    ...candidate, parts: candidate.parts.map((part, index) => (index === 0 ? { ...part, readRefs: [...part.readRefs, ref] } : part)) })) }),
  readIds["src/reporting/pdf.ts"] as string, "The part PDF rendering of the split candidate of reporting"],
  ["a declaration", (value, ref) => ({ ...value, declarations: [{ ...readme, readRefs: [...readme.readRefs, ref] }] }), readmeRead,
    "The declaration README.md"],
];

describe.each(componentFields)("a reference in %s of the component packet", (_name, cite, own, sentence) => {
  test("is no problem when it is a read record of the attempt", () => {
    expect(componentProblems((value) => cite(value, own))).toEqual([]);
  });

  test.each(references("components"))("names %s: %s", (_kind, ref) => {
    expect(componentProblems((value) => cite(value, ref))).toEqual([notRecord(sentence, ref)]);
  });
});

// The entries of classification of the reviewed interface packet that the cases change: the public entry and the internal entry
// of billing, by their number from 1. The public entry cites the read record of the declaration of each of its members.
describe.each([["the public entry", 1], ["the internal entry", 2]])("a reference in %s %p of classification of the interface packet",
  (_name, number) => {
    const cite = (ref: string) => withEntries((entries) => entries.map((entry, index) =>
      (index === number - 1 ? { ...entry, readRefs: [...entry.readRefs ?? [], ref] } : entry)));

    test("is no problem when it is a read record of the attempt", () => {
      expect(interfaceProblems(cite(readId(1)))).toEqual([]);
    });

    test.each(references("interfaces"))("names %s: %s", (_kind, ref) => {
      expect(interfaceProblems(cite(ref))).toEqual([notRecord(`The entry ${number} of classification`, ref)]);
    });
  });
