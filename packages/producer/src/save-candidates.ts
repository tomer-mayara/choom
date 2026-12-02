import { isDeepStrictEqual as same } from 'node:util';
import type { BaselineV6, DiscoveryResult, Findings } from '@choom/baseline-model/contracts';
import { validateDiscoveryResult } from '@choom/baseline-model/discovery-result';
import { type FindingsBaseline, validateFindings } from '@choom/baseline-model/findings';
import type * as Yaml from 'yaml';
import type { SaveInput, SaveRecord } from './generated/contracts.ts';
import { counted } from './pass-packet-problems.ts';
import { checkBaselineDocument } from './record-baseline.ts';
import { assert, type Fields, hash } from './record-checks.ts';
import { type SaveLimits, sharedLimits } from './save-accesses.ts';
import { type FixedBaseline, FixedBaselineBuilder } from './save-baseline.ts';
import { type BaselineFile, type FixedDiscovery, FixedDiscoveryBuilder } from './save-discovery.ts';
import { type FixedFindings, FixedFindingsBuilder } from './save-findings.ts';
import { type CandidateKind, candidateNames, jsonBytes, notAssessedName, notAssessedRecord, saveName, saveRecord }
  from './save-records.ts';
import { FixedReportBuilder } from './save-report.ts';
import type { SaveSources } from './save-sources.ts';
import { fixedDiscoveryYaml, readBaselineYaml, readFixedDiscoveryYaml } from './stage-6-records.ts';

// The six records of save collect (CR-006, pass 6, tickets S1 and S3), made from the sources of
// the run before a file is saved: the candidates of the fixed baseline, of the fixed discovery
// result and of the fixed findings record as YAML text without aliases, written with the YAML
// module of the trusted checkout, the candidate of the report as Markdown text, and
// not-assessed.json and save.json as JSON. The first three candidates pass their checks first:
// the baseline passes the shared model, the producer profile and the display limits of the
// viewer, and the bounded YAML reader of the viewer reads its bytes back to the same baseline.
// The discovery result passes validateDiscoveryResult with the bytes of the baseline, and the
// bounded reader reads its bytes back. The findings record passes validateFindings with the
// baseline, and the YAML parser reads its bytes back. Then the report is made from these three
// candidates (save-report.ts). A problem stops the action with one sentence that names the
// candidate and the first problem. No clock and no random value: the same sources give the same
// bytes. save finish and save verify make the records again and compare their bytes, and save
// verify makes the three checks on the bytes of the fixed files and makes the report again from
// the values that the readers give for them (accept). docs/design/app-a/pass-records.md gives the
// rules.

// The six records by file name, in the order in which collect saves them, the candidates with their numbers, and the text of
// the report.
export interface MadeCandidates {
  files: ReadonlyMap<string, Buffer>;
  record: SaveRecord;
  baseline: FixedBaseline;
  discovery: FixedDiscovery;
  findings: FixedFindings;
  report: string;
}
// The bytes of each fixed file, by kind, with its path in the run.
export type FixedBytes = Readonly<Record<CandidateKind, { path: string; bytes: Buffer }>>;

export class SaveCandidates {
  readonly #yaml: typeof Yaml;
  readonly #folder: string;
  readonly #limits: SaveLimits;

  // `yaml` is the YAML module of the trusted checkout, and `folder` the path of the attempt folder in the run, which a sentence
  // names. A test can give smaller limits of the shared model.
  constructor(yaml: typeof Yaml, folder: string, limits: SaveLimits = sharedLimits) {
    this.#yaml = yaml;
    this.#folder = folder;
    this.#limits = limits;
  }

  // The six records of the sources. `inputs` are the records that the save pass read, with their SHA-256.
  make(sources: SaveSources, inputs: readonly SaveInput[]): MadeCandidates {
    const baseline = new FixedBaselineBuilder(sources, this.#limits).build();
    const baselineBytes = this.#baselineBytes(baseline.baseline);
    const file: BaselineFile = { id: baseline.baseline.id, sha256: hash(baselineBytes) };
    const discovery = new FixedDiscoveryBuilder(sources).build(file);
    const discoveryBytes = this.#discoveryBytes(discovery.discovery, file);
    const findings = new FixedFindingsBuilder(sources).build(file);
    const findingsBytes = this.#findingsBytes(findings.findings, baseline.baseline, file);
    const report = this.#checked(this.#candidate('report'), () => new FixedReportBuilder({ baseline: baseline.baseline,
      discovery: discovery.discovery, findings: findings.findings }).build());
    const reportBytes = Buffer.from(report);
    const record = saveRecord(sources.run, inputs, { baseline: file.sha256, discovery: hash(discoveryBytes),
      findings: hash(findingsBytes), report: hash(reportBytes) }, { baseline: baseline.numbers, discovery: discovery.numbers,
      findings: findings.numbers });
    return { files: new Map([[candidateNames.baseline, baselineBytes], [candidateNames.discovery, discoveryBytes],
      [candidateNames.findings, findingsBytes], [candidateNames.report, reportBytes],
      [notAssessedName, jsonBytes(notAssessedRecord(sources.run))], [saveName, jsonBytes(record)]]), record, baseline, discovery,
    findings, report };
  }

  // Check 5 of save verify: the three checks of collect accept the bytes of the fixed baseline, of the fixed discovery result and
  // of the fixed findings record. The bounded YAML reader of the viewer reads the baseline and the discovery result, and the
  // YAML parser reads the findings record. Then the fixed report must have the bytes of the report of the values that the
  // checks accepted. A problem stops the action with one sentence that names the fixed file and the first problem.
  accept({ baseline, discovery, findings, report }: FixedBytes): void {
    const label = (path: string): string => `The fixed file ${path}`;
    const value = this.#checked(label(baseline.path), () => checkBaselineDocument(readBaselineYaml(baseline.bytes, this.#yaml)));
    const file: BaselineFile = { id: value.id, sha256: hash(baseline.bytes) };
    const result = this.#checked(label(discovery.path), () => this.#validDiscovery(readFixedDiscoveryYaml(discovery.bytes, this.#yaml),
      file));
    const record = this.#checked(label(findings.path), () => this.#validFindings(this.#yaml.parse(findings.bytes.toString('utf8')),
      value.components, file));
    const text = this.#checked(label(report.path), () => {
      assert(value.formatVersion === 6, 'The report reads a baseline of format version 6.');
      return new FixedReportBuilder({ baseline: value, discovery: result, findings: record }).build();
    });
    assert(report.bytes.equals(Buffer.from(text)), `${label(report.path)} is not the report of the three fixed records.`);
  }

  #baselineBytes(baseline: BaselineV6): Buffer {
    return this.#checked(this.#candidate('baseline'), () => {
      checkBaselineDocument(baseline);
      const bytes = this.#text(baseline);
      assert(same(readBaselineYaml(bytes, this.#yaml), baseline), 'The bounded YAML reader of the viewer reads other values from ' +
        'the YAML text of the baseline.');
      return bytes;
    });
  }

  #discoveryBytes(discovery: DiscoveryResult, file: BaselineFile): Buffer {
    return this.#checked(this.#candidate('discovery'), () => {
      this.#validDiscovery(discovery, file);
      return fixedDiscoveryYaml(discovery as unknown as Fields, this.#yaml);
    });
  }

  #findingsBytes(findings: Findings, { components }: BaselineV6, file: BaselineFile): Buffer {
    return this.#checked(this.#candidate('findings'), () => {
      this.#validFindings(findings, components, file);
      const bytes = this.#text(findings);
      assert(same(this.#yaml.parse(bytes.toString('utf8')), findings), 'The YAML parser reads other values from the YAML text of the ' +
        'findings record.');
      return bytes;
    });
  }

  // validateDiscoveryResult accepts the discovery result for the bytes of the baseline. Returns the result that it accepted.
  #validDiscovery(discovery: unknown, { id, sha256 }: BaselineFile): DiscoveryResult {
    const checked = validateDiscoveryResult(discovery, { baseline: { id }, sha256 });
    if (checked.status === 'valid') return checked.result;
    throw new Error('The viewer could not open the fixed discovery result. ' + (checked.status === 'invalid' ? checked.message : ''));
  }

  // validateFindings accepts the findings record for the baseline with these components and bytes. Returns the record that it
  // accepted.
  #validFindings(findings: unknown, components: FindingsBaseline['baseline']['components'], { id, sha256 }: BaselineFile): Findings {
    const checked = validateFindings(findings, { baseline: { id, components }, sha256 });
    if (checked.status === 'valid') return checked.findings;
    throw new Error(checked.status === 'invalid' ? checked.message : '');
  }

  // The YAML text of a candidate, without aliases, which the viewer refuses.
  #text(value: unknown): Buffer {
    return Buffer.from(this.#yaml.stringify(value, { aliasDuplicateObjects: false }));
  }

  // The start of the sentence of a problem of a candidate: its path in the run.
  #candidate(kind: CandidateKind): string {
    return `The candidate ${this.#folder}/${candidateNames[kind]}`;
  }

  // The value that `make` gives, or the sentence that starts with `label` and names the first problem.
  #checked<Value>(label: string, make: () => Value): Value {
    try {
      return make();
    } catch (error) {
      throw new Error(`${label} has a problem: ${(error as Error).message}`);
    }
  }
}

// The five lines of collect: the numbers of each candidate, and the two records of the attempt. The report has one section for
// each component of the baseline, and its lines are its line feeds.
export function collectLines(folder: string, { baseline: { numbers: base }, discovery, findings, report }: MadeCandidates): string {
  const { accesses } = base;
  const kept = accesses.leakSites.kept + accesses.useGroups.kept + accesses.unownedUses.kept;
  const { questions, gaps } = discovery.numbers;
  const { leakGroups, splitCandidates, proposals } = findings.numbers;
  return [`Saved ${folder}/${candidateNames.baseline}: ${counted(base.components, 'component')}, ${counted(base.interfaces, 'interface')} ` +
    `with ${counted(base.entries, 'entry', 'entries')}, ${counted(base.publicOperations + base.privateOperations, 'operation')} and ` +
    `${counted(kept, 'access', 'accesses')}.`,
  `Saved ${folder}/${candidateNames.discovery}: ${counted(questions, 'question')} and ${counted(gaps, 'gap')}.`,
  `Saved ${folder}/${candidateNames.findings}: ${counted(leakGroups, 'leak group')}, ${counted(splitCandidates, 'split candidate')} and ` +
    `${counted(proposals, 'proposal')}.`,
  `Saved ${folder}/${candidateNames.report}: the report of ${counted(base.components, 'component')}, in ` +
    `${counted(report.split('\n').length - 1, 'line')}.`,
  `Saved ${folder}/${notAssessedName} and ${folder}/${saveName}.`].join('\n');
}
