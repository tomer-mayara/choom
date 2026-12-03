import type { ModelFreeze, ModelFreezeRecord } from './generated/contracts.ts';
import { assert, exact, type Fields, hash, object, text } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';
import { file, safe } from './stage-6-files.ts';

// The freeze of the model of a pass run (CR-006, ticket I4). interfaces finish saves the
// freeze record freeze.json: the three records of the model with their SHA-256, in this
// order: the component model, the surface inventory and the interface model. After the
// freeze, nobody changes a record of the model. Each later action that reads the model makes
// the check of the frozen model first (check): run.yaml names a published interface pass, the
// freeze record of that attempt has the SHA-256 that run.yaml registers, passes names the
// component model and the interface model of the freeze record, and each record of the freeze
// record has its SHA-256 in run.yaml and in its bytes. A difference stops the action with one
// sentence. The module imports no module of the interface pass and no module of the call
// graph, so that each later pass can use it. docs/design/app-a/pass-records.md gives the
// fields and the checks.

// The kind of a frozen record.
type FrozenKind = ModelFreezeRecord['kind'];
// The attempt of the freeze record and the snapshot of the run.
type FreezeIds = Pick<ModelFreeze, 'attemptId' | 'snapshotRef'>;
// The run that the check reads: run.yaml, and the bytes of a regular file of the run by its path in the run, or undefined when
// the run has no such file.
export interface FrozenRun { manifest: Fields; bytes(path: string): Buffer | undefined }
// A frozen record that the check found unchanged: its kind, its artifact ID and its SHA-256, and its path and its bytes in the run.
export interface FrozenRecord extends ModelFreezeRecord { path: string; bytes: Buffer }

// The kinds of the records of the freeze record, in their order, and the name of each kind in a sentence.
const kinds: readonly FrozenKind[] = ['component-model', 'surface-inventory', 'interface-model'];
const names: Record<FrozenKind, string> = { 'component-model': 'component model', 'surface-inventory': 'surface inventory',
  'interface-model': 'interface model' };
const freezeKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'records', 'limits'];
const notFrozen = 'The model of the run is not frozen: run interfaces finish.';
// What the freeze shows and does not show.
const limits = [
  'The freeze record names the three records of the model with their SHA-256: the component model, the surface inventory ' +
    'and the interface model. The component model holds the components, the owner of each file and the split candidates. The ' +
    'interface model holds the classification and the interfaces.',
  'After the freeze, nobody changes a record of the model. Each later action that reads the model compares each record, in ' +
    'run.yaml and in its bytes, with its SHA-256 in the freeze record, and stops on a difference.',
  'The freeze shows that a record did not change after interfaces finish. It does not show that a statement of the model is ' +
    'correct: each statement is a proposal of a worker.',
];

const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const parsedJson = (bytes: Buffer): unknown => {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
};
// True when `value` is the freeze record of the attempt `attemptId` and of the snapshot `snapshotRef`: the fields of the contract,
// and the three records in the order of their kinds.
const freezeRecord = (value: unknown, attemptId: string, snapshotRef: unknown): value is ModelFreeze => exact(value, freezeKeys) &&
  value.formatVersion === 1 && value.attemptId === attemptId && value.snapshotRef === snapshotRef &&
  Array.isArray(value.limits) && value.limits.every(item => typeof item === 'string') && Array.isArray(value.records) &&
  value.records.length === kinds.length && value.records.every((record: unknown, index) => exact(record, ['kind', 'ref', 'sha256']) &&
    record.kind === kinds[index] && text(record.ref) && digest(record.sha256));

export class FrozenModel {
  readonly #run: FrozenRun;

  constructor(run: FrozenRun) {
    this.#run = run;
  }

  // The check of the frozen model of the run in the run folder `work`.
  static of(work: string): FrozenModel {
    const bytes = (path: string): Buffer | undefined => {
      try {
        return file(work, path);
      } catch {
        return undefined;
      }
    };
    return new FrozenModel({ manifest: (readManifest(work) ?? {}) as Fields, bytes });
  }

  // The freeze record of the attempt: the records of the model, in the order of their kinds, each with its SHA-256.
  static record({ attemptId, snapshotRef }: FreezeIds, records: readonly ModelFreezeRecord[]): ModelFreeze {
    return { formatVersion: 1, attemptId, snapshotRef, records: records.map(({ kind, ref, sha256 }) => ({ kind, ref, sha256 })),
      limits };
  }

  // The bytes of freeze.json: the freeze record as JSON with two spaces of indent and a final line feed.
  static text(ids: FreezeIds, records: readonly ModelFreezeRecord[]): string {
    return JSON.stringify(FrozenModel.record(ids, records), null, 2) + '\n';
  }

  // Checks 1 to 4 of the frozen model. Returns the frozen records, in the order of the freeze record.
  check(): FrozenRecord[] {
    const { progress, passes } = this.#run.manifest;
    const pass = object(passes) ? passes.interfaces : undefined;
    const attemptRef = object(pass) ? pass.attemptRef : undefined;
    assert(object(progress) && progress.interfaces === 'complete' && text(attemptRef) &&
      (pass as Fields).recordRef === `${attemptRef}-file@interface-model.json`, notFrozen);
    const records = this.#records(attemptRef);
    const components = object(passes) ? passes.components : undefined;
    const [component, , model] = records as [ModelFreezeRecord, ModelFreezeRecord, ModelFreezeRecord];
    assert(object(components) && components.recordRef === component.ref, FrozenModel.#changed(component));
    assert((pass as Fields).recordRef === model.ref, FrozenModel.#changed(model));
    return records.map(record => ({ ...record, ...this.#unchanged(record) }));
  }

  // The sentence of a frozen record that changed.
  static #changed({ kind, ref }: ModelFreezeRecord): string {
    return `The ${names[kind]} ${ref} changed after the freeze of the model.`;
  }

  // Check 2: the records of the freeze record of the attempt, which has the SHA-256 that run.yaml registers.
  #records(attemptRef: string): ModelFreezeRecord[] {
    const ref = `${attemptRef}-file@freeze.json`;
    const bytes = this.#registered(ref);
    assert(bytes !== undefined, `run.yaml does not register the freeze record ${ref} with the SHA-256 of its bytes.`);
    const { snapshot } = this.#run.manifest;
    const value = parsedJson(bytes);
    assert(freezeRecord(value, attemptRef, object(snapshot) ? snapshot.id : undefined),
      `The record ${ref} is not a freeze record of the attempt ${attemptRef}.`);
    return value.records;
  }

  // Check 4: run.yaml registers the record with its SHA-256 in the freeze record, and its bytes have that SHA-256.
  #unchanged(record: ModelFreezeRecord): { path: string; bytes: Buffer } {
    const bytes = this.#registered(record.ref, record.sha256);
    assert(bytes !== undefined, FrozenModel.#changed(record));
    return { path: ((this.#run.manifest.artifacts as Fields)[record.ref] as Fields).path as string, bytes };
  }

  // The bytes of the artifact `ref` of run.yaml, when run.yaml registers it with a path in the run and with a SHA-256, and its
  // bytes have that SHA-256, which is `sha256` when it is given. Else undefined.
  #registered(ref: string, sha256?: string): Buffer | undefined {
    const { artifacts } = this.#run.manifest;
    const artifact = object(artifacts) ? artifacts[ref] : undefined;
    if (!object(artifact) || !safe(artifact.path) || !digest(artifact.sha256) || (sha256 !== undefined && artifact.sha256 !== sha256))
      return undefined;
    const bytes = this.#run.bytes(artifact.path);
    return bytes !== undefined && hash(bytes) === artifact.sha256 ? bytes : undefined;
  }
}
