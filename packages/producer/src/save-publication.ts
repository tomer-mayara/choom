import { lstatSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import type * as Yaml from 'yaml';
import type { RunCoverage, SaveFinish, SaveFixedFile } from './generated/contracts.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { counted } from './pass-packet-problems.ts';
import { PassPublication } from './pass-publication.ts';
import { assert, type Fields, hash, object } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';
import { PassRunSummary } from './run-summary.ts';
import { collectLines, type FixedBytes, type MadeCandidates, SaveCandidates } from './save-candidates.ts';
import type { SaveInputs, SaveRunCheck } from './save-inputs.ts';
import { candidateNames, collectedNames, discoveryRef, findingsRef, finishName, finishRecord, fixedFiles, jsonBytes }
  from './save-records.ts';
import type { SaveSources } from './save-sources.ts';
import { ensureDirectory, present } from './stage-6-files.ts';
import { TrustedModules } from './trusted-modules.ts';

// The actions of the save pass that make and publish its records (CR-006, pass 6, tickets S1 and
// S3), after the checks of start.json and of the inventory and after the checks of the save pass
// (save-inputs.ts). collect makes the six records of the attempt from the records of the run
// (save-candidates.ts) and saves them: the four candidates, not-assessed.json and save.json.
// finish makes them again, and the saved files must have their bytes: thus no record that the
// save pass read changed after collect. Then finish checks that run.yaml registers no file of the
// attempt and no fixed file, and that the path of each fixed file is free or has the bytes of its
// candidate. It holds the publication lock of the run (pass-publication.ts) and writes in this
// order: finish.json, each of the four fixed files one time, the working drafts baseline.yaml and
// discovery.yaml, and run.yaml last, as the marker of the publication. Each fixed file, working
// draft and run.yaml is written to a new file that then gets its name, so its path never has a
// part of the file. A finish that stops before it writes run.yaml can run again: it removes only
// a new file that a stopped finish left, a file with the bytes that finish writes stays, and
// finish.json keeps the time of the first finish. After finish, the run is complete, and start and
// collect refuse it. verify checks the complete run and writes nothing.
// docs/design/app-a/pass-records.md gives the rules.

// A fixed file: its entry of finish.json, and the bytes of its candidate.
interface FixedFile extends SaveFixedFile { bytes: Buffer }
// The records that an action made from the records of the run: the sources of the builders and the six records.
interface MadeRecords { sources: SaveSources; made: MadeCandidates }

// The working drafts of the run folder, and the kinds of the fixed files whose bytes they get.
const workingDrafts: readonly (readonly [name: string, kind: 'baseline' | 'discovery'])[] = [['baseline.yaml', 'baseline'],
  ['discovery.yaml', 'discovery']];

// True when `value` is a time of UTC in the form that Date.prototype.toISOString gives.
const utcTime = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export class SavePublication {
  readonly #attempt: PassAttempt;
  readonly #inputs: SaveInputs;
  #yaml: typeof Yaml | undefined;
  #pass: PassPublication | undefined;

  constructor(attempt: PassAttempt, inputs: SaveInputs) {
    this.#attempt = attempt;
    this.#inputs = inputs;
  }

  // collect: checks 1 to 5 of the save pass, then refuses a published attempt and an attempt that has one of its six records.
  // It makes the six records before it saves one, so a refusal saves no file. Returns the five lines to print.
  collect(started: StartedAttempt): string {
    const checked = this.#inputs.checked('collect', true);
    this.#attempt.refusePublished();
    for (const name of collectedNames) this.#attempt.refuseSaved(name);
    const { made } = this.#records('collect', started, checked);
    for (const [name, bytes] of made.files) this.#attempt.saveText(name, bytes);
    return collectLines(this.#attempt.folder, made);
  }

  // finish: checks 1 to 5 of the save pass and checks 1 to 4 of finish, and then the four writes while it holds the publication
  // lock. Returns the line to print.
  finish(started: StartedAttempt): string {
    const { id } = this.#attempt;
    const checked = this.#inputs.checked('finish', true);
    for (const name of collectedNames)
      assert(this.#attempt.has(name), `Run save collect before save finish: the attempt ${id} has no ${name}.`);
    const records = this.#records('finish', started, checked);
    this.#compare(records.made, name => this.#attempt.savedFile(name));
    const fixed = this.#fixed(records.made);
    this.#refuseRegistered(fixed);
    this.#refuseOtherFiles(fixed);
    const { warning } = this.#publication().locked(() => this.#write(started, records, fixed));
    const paths = fixed.map(({ path }) => path);
    return `Published the fixed files of ${id}: ${paths.slice(0, -1).join(', ')} and ${paths.at(-1) as string}. The run ` +
      `${started.start.runRef} is complete. Run save verify.` + (warning ? '\n' + warning : '');
  }

  // verify: checks 1 to 3 of the save pass, and then the six checks of verify, in their order. A finish.json that has the time
  // of check 1 must also be the record of the fixed files, after the check of the records that the tool makes again. verify
  // writes nothing. Returns the line to print.
  verify(started: StartedAttempt): string {
    const { id } = this.#attempt;
    const checked = this.#inputs.checked('verify', false);
    const records = this.#records('verify', started, checked);
    const fixed = this.#fixed(records.made);
    const run = (readManifest(this.#attempt.work) ?? {}) as Fields;
    this.#verifyManifest(run, fixed);
    const registered = this.#publication().registered();
    const files = this.#verifyFixed(run, fixed);
    this.#compare(records.made, name => this.#attempt.savedFile(name));
    this.#savedFinish(fixed);
    new SaveCandidates(this.#parser(), this.#attempt.folder).accept(files);
    this.#verifyCoverage(run, this.#summary(started, records));
    return `Verified the complete run ${started.start.runRef}: ${counted(registered, 'registered file')} of ${id}, the ` +
      `${fixed.length} fixed files have their SHA-256, and the ${checked.frozen.length} frozen records have their SHA-256.`;
  }

  // The six records that the tool makes from the records of the run, as collect makes them.
  #records(action: string, started: StartedAttempt, checked: SaveRunCheck): MadeRecords {
    const yaml = this.#parser();
    const { sources, inputs } = this.#inputs.read(action, started, checked, yaml);
    return { sources, made: new SaveCandidates(yaml, this.#attempt.folder).make(sources, inputs) };
  }

  // Check 2 of finish and check 4 of verify: the six records that the tool made again have the bytes of the saved files, which
  // `saved` gives. Thus no record that the save pass read changed after collect.
  #compare({ files }: MadeCandidates, saved: (name: string) => Buffer | undefined): void {
    const candidates = new Set(Object.values(candidateNames));
    for (const [name, bytes] of files)
      assert(saved(name)?.equals(bytes) === true, `The file ${this.#attempt.folder}/${name} is not the ` +
        `${candidates.has(name) ? 'candidate' : 'record'} that save collect makes from the records of the run.`);
  }

  // The four fixed files of the records, in the order of finish.json, with the bytes of their candidates.
  #fixed({ files, record }: MadeCandidates): FixedFile[] {
    return fixedFiles(record).map(item => ({ ...item, bytes: files.get(candidateNames[item.kind]) as Buffer }));
  }

  // The saved finish.json of the attempt, or undefined when the attempt has none. A saved finish.json is the record of the
  // fixed files that finish writes, with a time of UTC: the time of the first finish of the attempt.
  #savedFinish(fixed: readonly FixedFile[]): SaveFinish | undefined {
    if (!this.#attempt.has(finishName)) return undefined;
    const completedAt = this.#finishTime();
    const record = completedAt === undefined ? undefined : finishRecord(this.#attempt.id, completedAt, fixed);
    assert(record !== undefined && this.#attempt.savedFile(finishName)?.equals(jsonBytes(record)) === true, this.#notFinish());
    return record;
  }

  // The time of UTC in the saved finish.json of the attempt, or undefined when the attempt has no such record.
  #finishTime(): string | undefined {
    const value = this.#attempt.savedJson(finishName);
    return object(value) && utcTime(value.completedAt) ? value.completedAt : undefined;
  }

  // The sentence of a finish.json that is not the record of the fixed files.
  #notFinish(): string {
    return `The file ${this.#attempt.folder}/${finishName} is not the record of the fixed files of the attempt ${this.#attempt.id}.`;
  }

  // The summary of the complete run: the inventory of the attempt, the component model, and the numbers of the fixed discovery
  // result and of the fixed findings record.
  #summary({ files }: StartedAttempt, { sources: { refs }, made: { record } }: MadeRecords): RunCoverage {
    return new PassRunSummary({ inventory: { files }, componentModelRef: refs.componentModel, discoveryRef: discoveryRef(record),
      discovery: record.discovery, findingsRef: findingsRef(record), findings: record.findings }).coverage();
  }

  // The publication of the save pass in run.yaml, with the publication lock of the run.
  #publication(): PassPublication {
    this.#pass ??= new PassPublication(this.#attempt, { key: 'save', name: 'save pass' }, this.#parser());
    return this.#pass;
  }

  // The YAML module of the trusted checkout. An action loads it when it first needs it.
  #parser(): typeof Yaml {
    this.#yaml ??= new TrustedModules(this.#attempt.tools).load('yaml', 'YAML') as typeof Yaml;
    return this.#yaml;
  }

  // The four writes of finish while it holds the lock, after the checks of the save pass and checks 3 and 4 of finish again.
  #write(started: StartedAttempt, records: MadeRecords, fixed: readonly FixedFile[]): { warning?: string } {
    const publication = this.#publication();
    this.#inputs.checked('finish', true);
    this.#refuseRegistered(fixed);
    this.#refuseOtherFiles(fixed);
    const finish = this.#savedFinish(fixed) ?? this.#saveFinish(fixed);
    for (const item of fixed) this.#writeFixed(item);
    for (const [name, kind] of workingDrafts) {
      const { bytes } = fixed.find(item => item.kind === kind) as FixedFile;
      if (this.#attempt.runFile(name)?.equals(bytes) !== true) publication.replace(name, bytes);
    }
    const added = publication.artifacts(publication.attemptFiles());
    publication.rewrite(run => this.#completed(run, added, fixed, finish, this.#summary(started, records)));
    return {};
  }

  // Check 3 of finish: run.yaml registers no file of the attempt, and no artifact with the ID of a fixed file.
  #refuseRegistered(fixed: readonly FixedFile[]): void {
    this.#attempt.refusePublished();
    const { artifacts } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    for (const { ref } of fixed)
      assert(!(object(artifacts) && Object.hasOwn(artifacts, ref)), `run.yaml already registers ${ref}, which is the artifact ID of a ` +
        'fixed file.');
  }

  // Check 4 of finish: the path of each fixed file is free, or it has a file with the bytes of its candidate. Each folder of the
  // path that exists is a folder, and not a file or a link.
  #refuseOtherFiles(fixed: readonly FixedFile[]): void {
    for (const { path, bytes } of fixed) {
      for (const folder of this.#folders(path)) {
        const entry = lstatSync(join(this.#attempt.work, folder), { throwIfNoEntry: false });
        assert(entry === undefined || entry.isDirectory(), `The fixed file ${path} cannot be written: ${folder} is not a folder.`);
      }
      assert(!present(join(this.#attempt.work, path)) || this.#attempt.runFile(path)?.equals(bytes) === true,
        `The fixed file ${path} exists with other bytes.`);
    }
  }

  // The folders of a path in the run, from the first: baselines and baselines/baseline-check for baselines/baseline-check/baseline.yaml.
  #folders(path: string): string[] {
    const parts = path.split('/');
    return parts.slice(1).map((_part, index) => parts.slice(0, index + 1).join('/'));
  }

  // Write 1: finish.json with the time of completion and the four fixed files.
  #saveFinish(fixed: readonly FixedFile[]): SaveFinish {
    const record = finishRecord(this.#attempt.id, new Date().toISOString(), fixed);
    this.#attempt.saveText(finishName, jsonBytes(record));
    return record;
  }

  // Write 2: a fixed file, one time, with the bytes of its candidate, in new folders when the run has none. The bytes go to the
  // new file .<file name>.next in the folder of the fixed file, such as runs/run-check/.report.md.next, which then gets the name
  // of the fixed file. A new file that a stopped finish left is removed first. A fixed file with these bytes stays.
  #writeFixed({ path, bytes }: FixedFile): void {
    if (this.#attempt.runFile(path)?.equals(bytes) === true) return;
    for (const folder of this.#folders(path)) ensureDirectory(join(this.#attempt.work, folder));
    this.#publication().replaceAt(path, join(dirname(path), `.${basename(path)}.next`), bytes);
  }

  // Check 1 of verify: run.yaml has status: completed and baselineRecovery: complete, passes.save names this attempt and the
  // fixed findings record, the four references name the fixed files, and completedAt is the time of finish.json.
  #verifyManifest(run: Fields, fixed: readonly FixedFile[]): void {
    const { id, folder } = this.#attempt;
    const [baseline, discovery, findings, report] = fixed as [FixedFile, FixedFile, FixedFile, FixedFile];
    assert(run.status === 'completed', 'run.yaml does not have status: completed.');
    assert(object(run.progress) && run.progress.baselineRecovery === 'complete', 'run.yaml does not have baselineRecovery: complete in ' +
      'progress.');
    assert(same(object(run.passes) ? run.passes.save : undefined, { attemptRef: id, recordRef: findings.ref }),
      `run.yaml does not have the entry save in passes with the attempt ${id} and the record ${findings.ref}.`);
    for (const [field, { ref }] of [['baselineRef', baseline], ['discoveryRef', discovery], ['findingsRef', findings],
      ['reportRef', report]] as const)
      assert(run[field] === ref, `run.yaml does not have ${field}: ${ref}.`);
    const completedAt = this.#finishTime();
    assert(completedAt !== undefined, this.#notFinish());
    assert(run.completedAt === completedAt, `run.yaml does not have completedAt: ${completedAt}, the time of ${folder}/${finishName}.`);
  }

  // Check 3 of verify: each fixed file has the SHA-256 of run.yaml and the bytes of its candidate in the attempt, and the working
  // drafts have the bytes of the fixed files. Returns the bytes of each fixed file, with its path.
  #verifyFixed({ artifacts }: Fields, fixed: readonly FixedFile[]): FixedBytes {
    const files = new Map(fixed.map(({ kind, ref, path }) => {
      const artifact = object(artifacts) ? artifacts[ref] : undefined;
      const bytes = this.#attempt.runFile(path);
      assert(object(artifact) && artifact.path === path && bytes !== undefined && hash(bytes) === artifact.sha256,
        `The fixed file ${path} does not have the SHA-256 of run.yaml.`);
      const candidate = `${this.#attempt.folder}/${candidateNames[kind]}`;
      assert(this.#attempt.runFile(candidate)?.equals(bytes) === true, `The fixed file ${path} does not have the bytes of its ` +
        `candidate ${candidate}.`);
      return [kind, { path, bytes }];
    }));
    for (const [name, kind] of workingDrafts) {
      const { path, bytes } = files.get(kind) as { path: string; bytes: Buffer };
      assert(this.#attempt.runFile(name)?.equals(bytes) === true, `The working draft ${name} does not have the bytes of the fixed ` +
        `file ${path}.`);
    }
    return Object.fromEntries(files) as FixedBytes;
  }

  // Check 6 of verify: coverage has the three texts of the summary of the complete run, and no other text.
  #verifyCoverage({ coverage }: Fields, summary: RunCoverage): void {
    const expected: Fields = { ...summary };
    const saved = object(coverage) ? coverage : {};
    const changed = [...new Set([...Object.keys(expected), ...Object.keys(saved)])].find(key => saved[key] !== expected[key]);
    assert(changed === undefined, `run.yaml does not have the summary of the complete run in coverage.${changed as string}.`);
  }

  // run.yaml of the complete run: status, progress, coverage and passes change at their places, artifacts gets the files of the
  // attempt and then the four fixed files, and the five new keys follow artifacts, with reportRef last.
  #completed(run: Fields, added: Fields, fixed: readonly FixedFile[], { completedAt }: SaveFinish, coverage: RunCoverage): Fields {
    const [baseline, discovery, findings, report] = fixed as [FixedFile, FixedFile, FixedFile, FixedFile];
    const mapping = (value: unknown): Fields => (object(value) ? value : {});
    const fixedArtifacts = Object.fromEntries(fixed.map(({ ref, path, sha256 }) => [ref, { path, sha256 }]));
    const changed: Fields = { status: 'completed', progress: { ...mapping(run.progress), baselineRecovery: 'complete' }, coverage,
      passes: { ...mapping(run.passes), save: { attemptRef: this.#attempt.id, recordRef: findings.ref } },
      artifacts: { ...mapping(run.artifacts), ...added, ...fixedArtifacts } };
    const kept = Object.entries(run).map(([field, value]) => [field, Object.hasOwn(changed, field) ? changed[field] : value]);
    return { ...Object.fromEntries(kept), baselineRef: baseline.ref, discoveryRef: discovery.ref, completedAt, findingsRef: findings.ref,
      reportRef: report.ref };
  }
}
