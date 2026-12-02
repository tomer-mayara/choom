import { describe, expect, test } from "bun:test";
import { type PassSummaryRecords, PassRunSummary, RunSummary, type SummaryRecords } from "../../src/run-summary.ts";

// The summary of a run in run.yaml (DB4): the file count of the selected inventory,
// the selected review, and the record counts of the questions and gaps. The state of
// each stage is in `progress`, not in the summary. Every input is a plain value from a
// saved record, so RunSummary has no other component to replace with a mock.
const file = (path: string, kind = "file") => ({ path, kind, bytes: 1, sha256: "a".repeat(64) });
const question = (id: string) => ({ id, subjectRefs: ["app.ts"], text: "Which command starts it?", evidenceRefs: ["e"] });
const gap = (id: string, subject = "app.ts") =>
  ({ id, kind: "entry", subjectRefs: [subject], reason: "The start path is unknown.", evidenceRefs: ["e"] });

function records(change: Partial<SummaryRecords> = {}): SummaryRecords {
  return { inventory: { files: [file("app.ts"), file("cli.ts"), file("http.ts")] },
    reviewRef: "review-001", issuesRef: "discovery-001", issues: { questions: [question("q-1")], gaps: [gap("g-1"), gap("g-2", "g-1")] },
    ...change };
}

describe("RunSummary", () => {
  test("makes the summary of a run from its selected records", () => {
    expect(new RunSummary(records()).coverage()).toEqual({
      inventoried: "3 regular files in the selected capture scope.",
      inspected: "review-001#/reviewedFiles lists the source ranges that the selected review read. Earlier reviews keep " +
        "their own ranges. Tool reads are not LLM inspection.",
      recorded: "discovery-001 records 1 question and 2 gaps, with history and linked notes.",
    });
  });

  test("counts only the regular files of the inventory, and gives one file, question or gap in the singular", () => {
    const summary = new RunSummary(records({ inventory: { files: [file("app.ts"), file("link.ts", "symlink")] },
      issues: { questions: [], gaps: [gap("g-1")] } })).coverage();
    expect([summary.inventoried, summary.recorded]).toEqual(["1 regular file in the selected capture scope.",
      "discovery-001 records 0 questions and 1 gap, with history and linked notes."]);
  });

  test.each([
    ["the inventory has no file list", { inventory: {} }, "Missing inventory file list."],
    ["the questions are not a list", { issues: { questions: 1, gaps: [] } }, "Missing question list."],
    ["the gaps are not a list", { issues: { questions: [] } }, "Missing gap list."],
  ])("refuses records in which %s", (_name, change, message) => {
    expect(() => new RunSummary(records(change)).coverage()).toThrow(new Error(message));
  });
});

// The summary has three fields. `progress` is the one place for the state of each stage,
// so no text of the summary names a stage as pending, and none keeps a claim that a
// completed stage made obsolete.
describe("the texts of RunSummary", () => {
  test("have the fields inventoried, inspected and recorded only, and name no pending stage", () => {
    const summary = new RunSummary(records()).coverage();
    expect(Object.keys(summary)).toEqual(["inventoried", "inspected", "recorded"]);
    expect(Object.values(summary).join("\n")).not.toMatch(/pending|\bstages? [0-9]|unresolved|not yet recovered/i);
  });
});

// The summary of a complete pass run (CR-006, ticket S1), which save finish writes: the file count of the inventory, which
// does not change after Stage 1, the file notes of the component model, and the record counts of the fixed discovery result
// and of the fixed findings record.
function passRecords(change: Partial<PassSummaryRecords> = {}): PassSummaryRecords {
  return { inventory: { files: [file("app.ts"), file("cli.ts"), file("http.ts")] },
    componentModelRef: "components-001-file@component-model.json", discoveryRef: "save-001-discovery",
    discovery: { questions: 5, gaps: 6 }, findingsRef: "save-001-findings", findings: { leakGroups: 3, splitCandidates: 1, proposals: 2 },
    ...change };
}

describe("PassRunSummary", () => {
  test("makes the summary of a complete pass run from its fixed records", () => {
    expect(new PassRunSummary(passRecords()).coverage()).toEqual({
      inventoried: "3 regular files in the selected capture scope.",
      inspected: "components-001-file@component-model.json#/fileNotes lists the production source files that the workers of the " +
        "component pass read, with their read records. The read records of the interface pass and of the comparison have the other " +
        "source ranges that a worker read. Tool reads are not LLM inspection.",
      recorded: "save-001-discovery records 5 questions and 6 gaps. save-001-findings records 3 leak groups, 1 split candidate and 2 " +
        "proposals.",
    });
  });

  test("keeps the inventoried text of Stage 1", () => {
    const records = passRecords({ inventory: { files: [file("app.ts"), file("link.ts", "symlink")] } });
    expect(new PassRunSummary(records).coverage().inventoried).toBe(new RunSummary({ ...passRecords(), inventory: records.inventory,
      reviewRef: "review-001", issuesRef: "discovery-001", issues: { questions: [], gaps: [] } }).coverage().inventoried);
  });

  test.each<[string, Pick<PassSummaryRecords, "discovery" | "findings">, string]>([
    ["one record of each kind", { discovery: { questions: 1, gaps: 1 }, findings: { leakGroups: 1, splitCandidates: 1, proposals: 1 } },
      "save-001-discovery records 1 question and 1 gap. save-001-findings records 1 leak group, 1 split candidate and 1 proposal."],
    ["several records of each kind", { discovery: { questions: 2, gaps: 24 }, findings: { leakGroups: 49, splitCandidates: 17,
      proposals: 3 } }, "save-001-discovery records 2 questions and 24 gaps. save-001-findings records 49 leak groups, 17 split " +
      "candidates and 3 proposals."],
    ["no record", { discovery: { questions: 0, gaps: 0 }, findings: { leakGroups: 0, splitCandidates: 0, proposals: 0 } },
      "save-001-discovery records 0 questions and 0 gaps. save-001-findings records 0 leak groups, 0 split candidates and 0 " +
      "proposals."],
  ])("gives the counts with %s, with the singular for a count of one", (_name, counts, recorded) => {
    expect(new PassRunSummary(passRecords(counts)).coverage().recorded).toBe(recorded);
  });

  test("has the fields inventoried, inspected and recorded only, and names no pending stage", () => {
    const summary = new PassRunSummary(passRecords()).coverage();
    expect(Object.keys(summary)).toEqual(["inventoried", "inspected", "recorded"]);
    expect(Object.values(summary).join("\n")).not.toMatch(/pending|\bstages? [0-9]|unresolved|not yet recovered/i);
  });
});
