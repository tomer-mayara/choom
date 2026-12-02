import { ScopeList } from './components-scope.ts';
import type { ComponentModel, ComponentScope, SurfaceInventory, SurfaceMember } from './generated/contracts.ts';
import type { PassAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { assert, exact, type Fields, hash, object, text } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';
import { stageOneReviewRef } from './stage-1-roles.ts';
import type { InventoryFile } from './stage-1-settings.ts';

// The published component pass that the interface pass reads (CR-006, ticket I1): the
// component model that passes.components of run.yaml names, and the scope list of the
// attempt of the component pass. The pass reads each record with the SHA-256 that
// run.yaml registers. A run.yaml that names no published component pass, and a record
// that is not a component model of the snapshot of the run or not the scope list of the
// attempt, get a refusal of one sentence. Ticket I2 adds the path of the component model in
// the run, and the surface inventory of the attempt that interfaces check reads. Ticket I3
// adds the form of the signature of each declaration of a member of that inventory, and
// ticket I4 the form of its lines. The comparison (ticket L1) reads the component model with
// the same rules. docs/design/app-a/pass-records.md gives the rules.

const modelKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'packetRef', 'components', 'files', 'fileNotes', 'unknownOwners',
  'splitCandidates', 'declarations', 'limits'];
const listKeys = ['fileNotes', 'unknownOwners', 'splitCandidates', 'declarations', 'limits'];
const fileKeys = ['path', 'owner', 'reason'];
const surfaceKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'componentModelRef', 'componentModelSha256', 'tool', 'components',
  'skipped', 'limits'];
const memberKeys = ['id', 'path', 'symbol', 'member', 'visibility', 'static', 'declarations', 'exportRoutes'];

// The kinds of a declaration of a member.
const declarationKinds: readonly unknown[] = ['function', 'class', 'interface', 'type', 'enum', 'variable', 'namespace', 'expression',
  'method', 'property', 'accessor', 'enum-member'];
// True when `value` is the first and the last line of a declaration, from 1, and the first line is not after the last line.
const lineRange = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every(Number.isSafeInteger) &&
  (value[0] as number) >= 1 && (value[0] as number) <= (value[1] as number);
// True when `value` is the list of the declarations of a member, each a mapping with its kind, a signature that is a text or
// null, and its lines. Check 7 of interfaces check reads the signature of each declaration (ticket I3), check 9 its lines
// (ticket I4), and check 10 its kind (ticket D2).
const declarationList = (value: unknown): boolean => Array.isArray(value) && value.every(item => object(item) &&
  declarationKinds.includes(item.kind) && (item.signature === null || text(item.signature)) && lineRange(item.lines));

// True when `value` is a member of a surface inventory in a file of `files`, with the fields of the contract, whose ID is
// made of its path, its symbol and its member path, whose visibility is public or protected, and whose declarations have
// their kind and a signature that is a text or null.
const surfaceMember = (value: unknown, files: ReadonlySet<unknown>): value is SurfaceMember => exact(value, memberKeys) &&
  typeof value.path === 'string' && files.has(value.path) && text(value.symbol) &&
  (value.member === null || typeof value.member === 'string') && (value.visibility === 'public' || value.visibility === 'protected') &&
  declarationList(value.declarations) && value.id === `${value.path}#${value.symbol}` + (value.member === null ? '' : `.${value.member as string}`);

// The files of a component of a surface inventory, or undefined when `value` is not a list of files of `paths` that no other
// component of `read` has. Check 10 of interfaces check reads these files with the type checker (ticket D2).
function componentFiles(value: unknown, paths: ReadonlySet<string>, read: Set<unknown>): ReadonlySet<unknown> | undefined {
  if (!Array.isArray(value) || !value.every(path => typeof path === 'string' && paths.has(path) && !read.has(path))) return undefined;
  const files = new Set<unknown>(value);
  for (const path of files) read.add(path);
  return files.size === value.length ? files : undefined;
}

// The surface inventory that interfaces check reads (tickets I2, I3 and D2), or undefined when `value` is
// not the surface inventory of the attempt `attemptId` and of the snapshot `snapshotRef`: the
// fields of the contract, components with an ID each and with files of `paths`, each file in one
// component, and members with an ID each in the files of their component, with the kind and the
// signature of each declaration. A member that another member holds comes after the top-level
// member of its symbol, in the same component.
export function savedSurface(value: unknown, { attemptId, snapshotRef }: Pick<SurfaceInventory, 'attemptId' | 'snapshotRef'>,
  paths: ReadonlySet<string>): SurfaceInventory | undefined {
  if (!exact(value, surfaceKeys) || value.formatVersion !== 1 || value.attemptId !== attemptId ||
    value.snapshotRef !== snapshotRef || !Array.isArray(value.components)) return undefined;
  const components = new Set<string>();
  const members = new Set<string>();
  const read = new Set<unknown>();
  for (const component of value.components as unknown[]) {
    if (!exact(component, ['id', 'files', 'members']) || !text(component.id) || components.has(component.id) ||
      !Array.isArray(component.members)) return undefined;
    components.add(component.id);
    const files = componentFiles(component.files, paths, read);
    if (files === undefined) return undefined;
    const own = new Set<string>();
    for (const member of component.members as unknown[]) {
      if (!surfaceMember(member, files) || members.has(member.id) ||
        (member.member !== null && !own.has(`${member.path}#${member.symbol}`))) return undefined;
      members.add(member.id);
      own.add(member.id);
    }
  }
  return value as unknown as SurfaceInventory;
}

function parsedJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
}

// The surface inventory of the bytes of surface.json, as savedSurface reads it, or undefined when there are no bytes (ticket I4).
export const surfaceOfBytes = (bytes: Buffer | undefined, ids: Pick<SurfaceInventory, 'attemptId' | 'snapshotRef'>,
  paths: ReadonlySet<string>): SurfaceInventory | undefined => (bytes === undefined ? undefined : savedSurface(parsedJson(bytes), ids, paths));

// True when each item of `files` is an owner entry of the component model: a file of the inventory, each path one time, a
// component of `owners` or null, and a reason or null.
function ownerEntries(files: unknown[], owners: ReadonlySet<string>, inventory: ReadonlySet<string>): boolean {
  const paths = new Set<string>();
  return files.every(file => {
    if (!exact(file, fileKeys) || typeof file.path !== 'string' || !inventory.has(file.path) || paths.has(file.path)) return false;
    paths.add(file.path);
    return (file.owner === null || (typeof file.owner === 'string' && owners.has(file.owner))) &&
      (file.reason === null || typeof file.reason === 'string');
  });
}

// True when `value` is a component model of the attempt `attemptRef` and of the snapshot `snapshotRef`, whose files and
// hidden paths are files of the inventory: the fields of the contract, components with an ID each, and an owner entry for
// each file. The interface pass uses the components, the owners and the hidden paths.
function componentModel(value: unknown, attemptRef: string, snapshotRef: unknown, files: readonly InventoryFile[]):
  value is ComponentModel {
  if (!(exact(value, modelKeys) || exact(value, [...modelKeys, 'hidden'])) || value.formatVersion !== 1 ||
    value.attemptId !== attemptRef || value.snapshotRef !== snapshotRef || !text(value.packetRef) ||
    !listKeys.every(key => Array.isArray(value[key])) || !Array.isArray(value.components) || !Array.isArray(value.files) ||
    (Object.hasOwn(value, 'hidden') && !HiddenFiles.saved(value.hidden, files))) return false;
  const ids = (value.components as unknown[]).map(component => object(component) ? component.id : undefined);
  const owners = new Set(ids.filter(text));
  return owners.size === ids.length && ownerEntries(value.files as unknown[], owners, new Set(files.map(file => file.path)));
}

export class PublishedComponents {
  // The attempt of the component pass, the artifact ID of its component model in run.yaml, the path of the model in the
  // run that run.yaml registers (ticket I2), and the SHA-256 of the model.
  readonly attemptRef: string;
  readonly recordRef: string;
  readonly recordPath: string;
  readonly sha256: string;
  readonly model: ComponentModel;
  readonly #snapshotRef: string;

  private constructor(entry: { attemptRef: string; recordRef: string; recordPath: string }, bytes: Buffer, model: ComponentModel) {
    this.attemptRef = entry.attemptRef;
    this.recordRef = entry.recordRef;
    this.recordPath = entry.recordPath;
    this.sha256 = hash(bytes);
    this.model = model;
    this.#snapshotRef = model.snapshotRef;
  }

  // The published component pass of the run of the attempt, for the action `action` of the
  // command of the attempt, such as interfaces or comparison (ticket L1), with the files of the
  // inventory of the run. Refuses a run.yaml that names no published component pass: progress
  // has components: complete, and passes has the entry components with the attempt and the record.
  static read(attempt: PassAttempt, action: string, files: readonly InventoryFile[]): PublishedComponents {
    const { progress, passes, snapshot, artifacts } = (readManifest(attempt.work) ?? {}) as Fields;
    const entry = object(passes) ? passes.components : undefined;
    assert(object(progress) && progress.components === 'complete' && object(entry) && text(entry.attemptRef) &&
      text(entry.recordRef), `Run components finish before ${attempt.command} ${action}: run.yaml names no published component pass.`);
    const bytes = attempt.registeredBytes(entry.recordRef);
    // registeredBytes refuses an artifact without a path in the run, so the record has one.
    const recordPath = ((artifacts as Fields)[entry.recordRef] as Fields).path as string;
    const snapshotRef = object(snapshot) ? snapshot.id : undefined;
    const model = parsedJson(bytes);
    assert(componentModel(model, entry.attemptRef, snapshotRef, files),
      `The record ${entry.recordRef} is not a component model of the snapshot ${String(snapshotRef)}.`);
    return new PublishedComponents({ attemptRef: entry.attemptRef, recordRef: entry.recordRef, recordPath }, bytes, model);
  }

  // The scope list of the attempt of the component pass, scope.json, with the SHA-256 that run.yaml registers. Its files
  // are files of the inventory `files`.
  scope(attempt: PassAttempt, files: readonly InventoryFile[]): ComponentScope {
    return this.scopeRecord(attempt, files).scope;
  }

  // The scope list as scope() reads it, with its artifact ID in run.yaml and the SHA-256 of its bytes. The comparison names
  // the scope list as one of its inputs (ticket L3).
  scopeRecord(attempt: PassAttempt, files: readonly InventoryFile[]): { scope: ComponentScope; ref: string; sha256: string } {
    const ref = `${this.attemptRef}-file@scope.json`;
    const bytes = attempt.registeredBytes(ref);
    const scope = ScopeList.saved(parsedJson(bytes),
      { attemptId: this.attemptRef, snapshotRef: this.#snapshotRef, reviewRef: stageOneReviewRef }, new Set(files.map(file => file.path)));
    assert(scope !== undefined, `The record ${ref} is not the scope list of the attempt ${this.attemptRef}.`);
    return { scope, ref, sha256: hash(bytes) };
  }
}
