import { isDeepStrictEqual as same } from 'node:util';
import type * as Yaml from 'yaml';
import { type CheckedRun, ComparisonInputs, type ComparisonRun } from './comparison-inputs.ts';
import { FrozenModel, type FrozenRecord } from './frozen-model.ts';
import type { Comparison, ComparisonInput, ComparisonReview, SaveInput } from './generated/contracts.ts';
import { PublishedComponents } from './interfaces-inputs.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { parsedYaml } from './pass-publication.ts';
import { assert, type Fields, hash, object, text } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';
import { comparisonRecord, leakReviewRecord, modelInterfaces, readRecord, stageOneDiscovery, stageOneInputs } from './save-forms.ts';
import { readRecordRef, type SaveSources, type SourceRead } from './save-sources.ts';

// The inputs of the save pass (CR-006, pass 6, ticket S1). save start makes five checks after
// check 4 and before check 5 of the start checks, in this order: the check of the frozen model
// (frozen-model.ts), a published call graph, a published comparison, a run that is not complete,
// and a run without a reference baseline. Each later action makes checks 1 to 3 again after its
// checks of start.json and of the inventory, and collect and finish also make checks 4 and 5
// (checked). collect then reads eleven records, each with the SHA-256 that run.yaml registers
// (read): the Stage 1 inputs record and discovery result, the inventory, the freeze record and
// the three records of the frozen model, the scope list, the call graph, and the comparison record
// with the leak review of the published comparison. It reads the records of the model and the
// call graph as the comparison reads them (comparison-inputs.ts), and it also needs unboundCounts
// of the call graph in the form of the contract (ticket S4). The comparison record must name
// the records of the model and the call graph with their SHA-256, and the leak review must name the
// comparison record and review its leak groups. For the scope notes, collect also reads the first
// read record of each component, and save.json lists these read records after the eleven records.
// A record that does not have the form that the save pass reads stops the action with the
// sentence of its kind. finish and verify read the records again. docs/design/app-a/pass-records.md
// gives the rules.

// The result of the checks: the checks of the comparison, and the published comparison.
export interface SaveRunCheck extends CheckedRun { comparison: { attemptRef: string; recordRef: string } }
// The sources of the builders of the candidates, and the records that the save pass read, in the order of save.json.
export interface SaveRecords { sources: SaveSources; inputs: SaveInput[] }

// The artifact IDs of the two records of Stage 1.
const stageOneInputsRef = 's1-file@evidence%2Fstage1-inputs.json';
const stageOneDiscoveryRef = 'discovery-001';
// The fields of run.yaml that save finish adds. A run with one of them is complete (check 4).
const fixedRefs = ['baselineRef', 'discoveryRef', 'findingsRef', 'reportRef', 'completedAt'];

// The published pass of an entry of passes in run.yaml, or undefined.
const published = (passes: unknown, key: string): { attemptRef: string; recordRef: string } | undefined => {
  const entry = object(passes) ? passes[key] : undefined;
  return object(entry) && text(entry.attemptRef) && text(entry.recordRef) ? { attemptRef: entry.attemptRef, recordRef: entry.recordRef }
    : undefined;
};
const parsedJson = (bytes: Buffer): unknown => {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
};

export class SaveInputs {
  readonly #attempt: PassAttempt;

  constructor(attempt: PassAttempt) {
    this.#attempt = attempt;
  }

  // Checks 1 to 3 of the action `action`, and checks 4 and 5 when `open` is true: the run is not complete and has no reference
  // baseline. Returns the frozen records, the attempt of the interface pass, the published call graph and the published comparison.
  checked(action: string, open: boolean): SaveRunCheck {
    const frozen = FrozenModel.of(this.#attempt.work).check();
    const { id, status, progress, passes, referenceBaseline, ...manifest } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    const callGraph = published(passes, 'callGraph');
    assert(object(progress) && progress.callGraph === 'complete' && callGraph !== undefined,
      `Run call-graph finish before save ${action}: run.yaml names no published call graph.`);
    const comparison = published(passes, 'comparison');
    assert(progress.comparison === 'complete' && comparison !== undefined,
      `Run comparison finish before save ${action}: run.yaml names no published comparison.`);
    if (open) {
      assert(status === 'in-progress' && progress.baselineRecovery === 'pending' && !fixedRefs.some(key => Object.hasOwn(manifest, key)),
        `The run ${String(id)} is complete: run.yaml names its fixed files.`);
      assert(referenceBaseline === null, `The save pass has no support for a reference baseline, and the run ${String(id)} names one.`);
    }
    // The check of the frozen model found the attempt of the interface pass in passes.
    const interfacesRef = (published(passes, 'interfaces') as { attemptRef: string }).attemptRef;
    return { frozen, interfacesRef, callGraph, comparison };
  }

  // The eleven records of the run that collect reads after its checks, with the read records of the scope notes. `yaml` is the
  // YAML module of the trusted checkout, which reads the Stage 1 discovery result.
  read(action: string, started: StartedAttempt, checked: SaveRunCheck, yaml: typeof Yaml): SaveRecords {
    const { start, files } = started;
    const stageOne = this.#registered(stageOneInputsRef, parsedJson);
    assert(stageOneInputs(stageOne.value, start), `The record ${stageOneInputsRef} is not the inputs record of Stage 1 of the run ` +
      `${start.runRef}.`);
    const discovery = this.#registered(stageOneDiscoveryRef, bytes => parsedYaml(bytes, yaml));
    assert(stageOneDiscovery(discovery.value, start), `The record ${stageOneDiscoveryRef} is not the discovery result of Stage 1 of the ` +
      `run ${start.runRef}.`);
    const run = new ComparisonInputs(this.#attempt).sources(action, started, checked);
    const { unboundCounts } = run;
    assert(unboundCounts !== undefined, `The record ${checked.callGraph.recordRef} is not a call graph of the snapshot ` +
      `${start.snapshotRef}.`);
    const components = PublishedComponents.read(this.#attempt, action, files);
    const model = this.#frozen(checked, 'interface-model');
    const interfaces = modelInterfaces(parsedJson(model.bytes));
    assert(interfaces !== undefined, `The record ${model.ref} is not an interface model of the component model ${components.recordRef}.`);
    const comparison = this.#comparison(checked, run, start.snapshotRef);
    const review = this.#review(checked, comparison.record, comparison.ref, start.snapshotRef);
    const inventory = new Map(files.map(({ path, sha256 }) => [path, sha256]));
    const reads = this.#reads(components, start, inventory);
    const sources: SaveSources = { run: { runRef: start.runRef, snapshotRef: start.snapshotRef, attemptId: this.#attempt.id,
      baselineId: stageOne.value.baselineId, projectKey: stageOne.value.projectKey },
    refs: { componentModel: components.recordRef, interfaceModel: model.ref, callGraph: checked.callGraph.recordRef,
      comparison: comparison.ref, leakReview: checked.comparison.recordRef },
    inventory: { sha256: start.inventorySha256, files: inventory },
    stageOne: { questions: discovery.value.questions, gaps: discovery.value.gaps }, components: components.model,
    scope: run.sources.scope, surface: run.list.members, interfaces: { ...interfaces, members: [...run.sources.members] },
    edges: new Map(run.sources.graph.edges.map(({ id, group, to }) => [id, { group, to }])), unboundCounts,
    comparison: comparison.record, review: review.record, reads: reads.ranges };
    const header = new Map(run.sources.header.inputs.map(({ kind, ref, sha256 }) => [kind, { kind, ref, sha256 }]));
    const input = (kind: ComparisonInput['kind']): SaveInput => header.get(kind) as ComparisonInput;
    const surface = this.#frozen(checked, 'surface-inventory');
    return { sources, inputs: [{ kind: 'stage-1-inputs', ref: stageOneInputsRef, sha256: stageOne.sha256 },
      { kind: 'stage-1-discovery', ref: stageOneDiscoveryRef, sha256: discovery.sha256 },
      { kind: 'inventory', ref: start.inventoryRef, sha256: start.inventorySha256 }, input('model-freeze'), input('component-model'),
      { kind: 'surface-inventory', ref: surface.ref, sha256: surface.sha256 }, input('interface-model'), input('scope-list'),
      input('call-graph'), { kind: 'comparison', ref: comparison.ref, sha256: comparison.sha256 },
      { kind: 'leak-review', ref: checked.comparison.recordRef, sha256: review.sha256 }, ...reads.inputs] };
  }

  // The value and the SHA-256 of the bytes of a record that run.yaml registers with its SHA-256.
  #registered<Value>(ref: string, parse: (bytes: Buffer) => Value): { value: Value; sha256: string } {
    const bytes = this.#attempt.registeredBytes(ref);
    return { value: parse(bytes), sha256: hash(bytes) };
  }

  // The frozen record of the kind. The check of the frozen model gives each kind one time.
  #frozen({ frozen }: CheckedRun, kind: FrozenRecord['kind']): FrozenRecord {
    return frozen.find(record => record.kind === kind) as FrozenRecord;
  }

  // The comparison record of the published comparison, which names the five records that the save pass read as the comparison
  // reads them, each with the SHA-256 of its bytes.
  #comparison({ comparison: { attemptRef } }: SaveRunCheck, run: ComparisonRun, snapshotRef: string):
    { record: Comparison; ref: string; sha256: string } {
    const ref = `${attemptRef}-file@comparison.json`;
    const { value, sha256 } = this.#registered(ref, parsedJson);
    assert(comparisonRecord(value, attemptRef, snapshotRef), `The record ${ref} is not a comparison record of the snapshot ${snapshotRef}.`);
    for (const input of run.sources.header.inputs)
      assert(value.inputs.some(item => same(item, input)), `The comparison record ${ref} does not name the record ${input.ref} with its ` +
        'SHA-256.');
    assert(same(value.inputs, run.sources.header.inputs), `The record ${ref} is not a comparison record of the snapshot ${snapshotRef}.`);
    return { record: value, ref, sha256 };
  }

  // The leak review of the published comparison, which names the comparison record and reviews each of its leak groups.
  #review({ comparison: { attemptRef, recordRef } }: SaveRunCheck, comparison: Comparison, comparisonRef: string, snapshotRef: string):
    { record: ComparisonReview; sha256: string } {
    const { value, sha256 } = this.#registered(recordRef, parsedJson);
    assert(leakReviewRecord(value, attemptRef, snapshotRef), `The record ${recordRef} is not a leak review of the snapshot ${snapshotRef}.`);
    assert(value.comparisonRef === comparisonRef, `The leak review ${recordRef} does not name the comparison record ${comparisonRef}.`);
    const groups = comparison.leakGroups.map(({ id, component, member, callerComponent, callerRole, sites }) =>
      [id, component, member, callerComponent, callerRole, sites.length]);
    assert(same(value.groups.map(({ group, component, member, callerComponent, callerRole, sites }) =>
      [group, component, member, callerComponent, callerRole, sites]), groups),
    `The leak review ${recordRef} does not review the leak groups of the comparison record ${comparisonRef}.`);
    return { record: value, sha256 };
  }

  // The first read record of each component of the component model, for its scope note: its source range by its artifact ID,
  // and its input of save.json with the kind read-record. The inputs are in the order of the components, and a read record that
  // an earlier component names has no second input.
  #reads({ model, recordRef }: PublishedComponents, start: StartedAttempt['start'], inventory: ReadonlyMap<string, string>):
    { ranges: Map<string, SourceRead>; inputs: SaveInput[] } {
    const ranges = new Map<string, SourceRead>();
    const inputs: SaveInput[] = [];
    for (const { readRefs: [first] } of model.components) {
      assert(text(first), `The record ${recordRef} is not a component model of the snapshot ${start.snapshotRef}.`);
      const ref = readRecordRef(first);
      if (ranges.has(ref)) continue;
      const { value, sha256 } = this.#registered(ref, parsedJson);
      assert(readRecord(value, first, model.attemptId, start, inventory), `The record ${ref} is not a read record of the attempt ` +
        `${model.attemptId}.`);
      ranges.set(ref, { path: value.path, lines: [value.lines[0] as number, value.lines[1] as number] });
      inputs.push({ kind: 'read-record', ref, sha256 });
    }
    return { ranges, inputs };
  }
}
