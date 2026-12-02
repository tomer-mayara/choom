import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import * as yaml from "yaml";
import type { SaveInput } from "../../src/generated/contracts.ts";
import { collectLines, SaveCandidates } from "../../src/save-candidates.ts";
import { FixedReportBuilder, type ReportRecords } from "../../src/save-report.ts";
import type { SaveSources } from "../../src/save-sources.ts";
import { saveSources } from "../support/save-sources.ts";

// The six records of save collect (CR-006, tickets S1 and S3) on the small pass run of
// save-sources.ts: the three candidates as YAML text without aliases, the candidate of the report
// as Markdown text, and the two records of the attempt as JSON. The three checks of collect run
// on each of the first three candidates: the shared model, the producer profile and the display
// limits for the baseline, and the bounded YAML reader of the viewer for its bytes;
// validateDiscoveryResult for the discovery result; and validateFindings for the findings record.
// Then the report is the report of these three candidates. A problem gives one sentence that
// names the candidate.
const folder = "evidence/save-001";
const inputs: SaveInput[] = [{ kind: "stage-1-inputs", ref: "s1-file@evidence%2Fstage1-inputs.json", sha256: "1".repeat(64) }];
const made = (sources: SaveSources = saveSources()) => new SaveCandidates(yaml, folder).make(sources, inputs);
const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
const report = (records: ReportRecords): string => new FixedReportBuilder(records).build();
// The file names of the four candidates, in the order of save.json.
const candidateNames = { baseline: "baseline.candidate.yaml", discovery: "discovery.candidate.yaml",
  findings: "findings.candidate.yaml", report: "report.candidate.md" };

describe("the six records", () => {
  const result = made();
  const text = (name: string): string => result.files.get(name)?.toString("utf8") ?? "";

  test("are the three candidates as YAML, the report as Markdown and the two records as JSON, in the order of collect", () => {
    expect([...result.files.keys()]).toEqual([...Object.values(candidateNames), "not-assessed.json", "save.json"]);
    expect(yaml.parse(text("baseline.candidate.yaml"))).toEqual(result.baseline.baseline);
    expect(yaml.parse(text("findings.candidate.yaml"))).toEqual(result.findings.findings);
    expect(text("save.json")).toBe(JSON.stringify(result.record, null, 2) + "\n");
    // The YAML module names an anchor and an alias a1, a2 and so on. The text has none.
    for (const name of ["baseline.candidate.yaml", "discovery.candidate.yaml", "findings.candidate.yaml"])
      expect(text(name)).not.toMatch(/[&*]a[0-9]+\b/);
  });

  test("have the report of the values of the baseline, the discovery result and the findings record as the fourth candidate", () => {
    const records = { baseline: result.baseline.baseline, discovery: result.discovery.discovery, findings: result.findings.findings };
    expect(text("report.candidate.md")).toBe(report(records));
    expect(text("report.candidate.md")).toStartWith("# Architecture report of the run run-check\n\n");
    expect(text("report.candidate.md")).toContain(`, with the SHA-256 \`${sha256(result.files.get("baseline.candidate.yaml") as Buffer)}\``);
  });

  test("bind the discovery result, the findings record and save.json to the bytes of the baseline candidate", () => {
    const baselineSha = sha256(result.files.get("baseline.candidate.yaml") as Buffer);
    expect(result.discovery.discovery.baselineDigest).toBe(baselineSha);
    expect(result.findings.findings.baselineDigest).toBe(baselineSha);
    expect(result.record.candidates.map(({ kind, name, sha256: digest }) => [kind, name, digest])).toEqual(Object.entries(candidateNames)
      .map(([kind, name]) => [kind, name, sha256(result.files.get(name) as Buffer)]));
    expect(result.record.inputs).toEqual(inputs);
  });

  test("have the same bytes for the same sources", () => {
    expect(made().files).toEqual(result.files);
  });

  // The report of the small run has 156 lines: 156 line feeds. Ticket S4 added the line of the unbound call sites.
  test("give the five lines of collect", () => {
    expect(text("report.candidate.md").split("\n")).toHaveLength(157);
    expect(collectLines(folder, result)).toBe([
      "Saved evidence/save-001/baseline.candidate.yaml: 3 components, 3 interfaces with 5 entries, 8 operations and 9 accesses.",
      "Saved evidence/save-001/discovery.candidate.yaml: 4 questions and 6 gaps.",
      "Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 0 split candidates and 2 proposals.",
      "Saved evidence/save-001/report.candidate.md: the report of 3 components, in 156 lines.",
      "Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.",
    ].join("\n"));
  });

  test("give the noun for one item in the line of the report of 1 component in 1 line", () => {
    const one = { ...result, baseline: { ...result.baseline, numbers: { ...result.baseline.numbers, components: 1 } },
      report: "# Architecture report of the run run-check\n" };
    expect(collectLines(folder, one).split("\n")[3]).toBe("Saved evidence/save-001/report.candidate.md: the report of 1 component, " +
      "in 1 line.");
  });
});

describe("the checks of the candidates", () => {
  test("refuse a baseline that the shared model refuses, with the candidate and the first problem", () => {
    const sources = saveSources();
    const [billing, ...others] = sources.components.components;
    sources.components.components = [{ ...billing, name: " " } as never, ...others];
    expect(() => made(sources)).toThrow("The candidate evidence/save-001/baseline.candidate.yaml has a problem: The baseline is invalid " +
      "at components.0.name (component billing): Expected nonblank text.");
  });

  test("refuse a discovery result that validateDiscoveryResult refuses", () => {
    const sources = saveSources();
    const [gap] = sources.stageOne.gaps;
    sources.stageOne = { ...sources.stageOne, gaps: [{ ...gap, subjectRefs: Array.from({ length: 101 }, () => "package.json") } as never] };
    expect(() => made(sources)).toThrow("The candidate evidence/save-001/discovery.candidate.yaml has a problem: The viewer could not " +
      "open the fixed discovery result. The discovery result exceeds a limit at gaps.0.subjectRefs: The limit is 100 subject " +
      "references for each question or gap.");
  });

  // The question and the 4,992 gaps of Stage 1, the three questions of the leak groups and the five gaps of the save pass.
  test("refuse more than 5,000 questions and gaps together in the discovery result, with the questions of the findings", () => {
    const sources = saveSources();
    const [gap] = sources.stageOne.gaps;
    const gaps = Array.from({ length: 4992 }, (_value, index) => ({ ...gap, id: `s1-gap-${index + 1}` }) as never);
    sources.stageOne = { ...sources.stageOne, gaps };
    expect(() => made(sources)).toThrow("The candidate evidence/save-001/discovery.candidate.yaml has a problem: The viewer could not " +
      "open the fixed discovery result. The discovery result has 5001 questions and gaps. The limit is 5000 together.");
  });

  test("refuse a findings record that validateFindings refuses", () => {
    const sources = saveSources();
    sources.review = { ...sources.review, groups: sources.review.groups.map((group) => ({ ...group, explanation: " " })) };
    expect(() => made(sources)).toThrow("The candidate evidence/save-001/findings.candidate.yaml has a problem: The findings record is " +
      "invalid at leakGroups.0.explanation: Expected nonblank text.");
  });
});

// Check 5 of save verify: the three checks of collect on the bytes of the first three fixed files, and then the fixed report is
// the report of the values that the readers give for these files. A problem gives one sentence that names the fixed file.
describe("the checks of the fixed files", () => {
  const result = made();
  const paths = { baseline: "baselines/baseline-check/baseline.yaml", discovery: "runs/run-check/discovery.yaml",
    findings: "runs/run-check/findings.yaml", report: "runs/run-check/report.md" };
  const kinds = ["baseline", "discovery", "findings", "report"] as const;
  const fixed = (change: Partial<Record<keyof typeof paths, string>> = {}) => Object.fromEntries(kinds.map((kind) => [kind,
    { path: paths[kind], bytes: change[kind] === undefined ? result.files.get(candidateNames[kind]) as Buffer : Buffer.from(change[kind]) }]),
  ) as Record<keyof typeof paths, { path: string; bytes: Buffer }>;
  const text = (name: string): string => result.files.get(name)?.toString("utf8") ?? "";
  const notReport = "The fixed file runs/run-check/report.md is not the report of the three fixed records.";

  test("accept the bytes of the candidates", () => {
    expect(() => new SaveCandidates(yaml, folder).accept(fixed())).not.toThrow();
  });

  test.each<[string, string]>([["a line more", `${text("report.candidate.md")}One more line.\n`],
    ["no final line feed", text("report.candidate.md").replace(/\n$/, "")], ["no text", ""]])(
    "refuse a fixed report with other bytes: %s", (_name, bytes) => {
      expect(() => new SaveCandidates(yaml, folder).accept(fixed({ report: bytes }))).toThrow(notReport);
    });

  // The findings record has another explanation of the first leak group, which validateFindings accepts. The report of the
  // candidates is not the report of these records, and the report of these records is.
  test("make the report from the values that the readers give for the three fixed files", () => {
    const findings = text("findings.candidate.yaml").replace("Orders reads the stored rows.", "Orders reads each stored row.");
    expect(findings).not.toBe(text("findings.candidate.yaml"));
    const records = { baseline: result.baseline.baseline, discovery: result.discovery.discovery, findings: yaml.parse(findings) };
    expect(() => new SaveCandidates(yaml, folder).accept(fixed({ findings }))).toThrow(notReport);
    expect(() => new SaveCandidates(yaml, folder).accept(fixed({ findings, report: report(records) }))).not.toThrow();
  });

  test.each<[string, Partial<Record<keyof typeof paths, string>>, string]>([
    ["a baseline that the bounded YAML reader refuses", { baseline: "id: [baseline-check\n" },
      "The fixed file baselines/baseline-check/baseline.yaml has a problem: Baseline must contain valid YAML."],
    ["a baseline that the shared model refuses", { baseline: text("baseline.candidate.yaml").replace("name: Billing", "name: \" \"") },
      "The fixed file baselines/baseline-check/baseline.yaml has a problem: The baseline is invalid at components.0.name (component " +
        "billing): Expected nonblank text."],
    ["a discovery result that names other bytes of the baseline", { baseline: `${text("baseline.candidate.yaml")}# One more line.\n` },
      "The fixed file runs/run-check/discovery.yaml has a problem: The viewer could not open the fixed discovery result. "],
    ["a findings record that validateFindings refuses", { findings: text("findings.candidate.yaml").replace("formatVersion: 1",
      "formatVersion: 2") }, "The fixed file runs/run-check/findings.yaml has a problem: The findings record "],
  ])("refuse %s, with the fixed file and the first problem", (_name, change, message) => {
    expect(() => new SaveCandidates(yaml, folder).accept(fixed(change))).toThrow(message);
  });
});
