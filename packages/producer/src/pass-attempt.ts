import { lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PassAttemptStart, PassHiddenPaths } from './generated/contracts.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { assert, exact, hash, object, text } from './record-checks.ts';
import { readManifest, WorkflowGuard } from './run-workflow.ts';
import type { InventoryFile } from './stage-1-settings.ts';
import { file, safe } from './stage-6-files.ts';

// One attempt of a pass command (CR-006). Each pass command (components,
// interfaces, call-graph, comparison and save) works in an attempt that
// CHOOM_ATTEMPT_ID names: the folder evidence/<attempt ID> of the run in
// CHOOM_WORK, with the tool checkout in CHOOM_TOOLS. The start action makes the
// folder and saves start.json; each later action reads start.json and the run again.
// The finish action of a pass registers each file of the attempt in run.yaml
// (pass-publication.ts). Then the attempt is published and closed: an action that
// saves a record refuses it. An attempt can hide files of the snapshot from the worker:
// start.json then has the hidden paths (pass-hidden-paths.ts). docs/design/app-a/pass-records.md
// gives the checks. A failed check throws an error with one plain sentence, except the
// checks of the producer code and the workflow, which end the process with exit code 1
// (run-workflow.ts).

// The run, the snapshot and the inventory that run.yaml names after Stage 1.
interface RunFacts { runRef: string; snapshotRef: string; inventoryRef: string; inventoryPath: string; inventorySha256: string }
// The start record of a started attempt and the files of its checked inventory.
export interface StartedAttempt { start: PassAttemptStart; files: InventoryFile[] }

const plainId = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const startKeys: (keyof PassAttemptStart)[] = ['formatVersion', 'command', 'attemptId', 'runRef', 'snapshotRef', 'inventoryRef',
  'inventorySha256', 'startedAt'];
const indexedFile = (value: unknown): value is InventoryFile => object(value) && safe(value.path) && value.kind === 'file' &&
  Number.isSafeInteger(value.bytes) && (value.bytes as number) >= 0 && digest(value.sha256);
// A start record of the attempt `id`, as the start action saves it. started() checks the hidden field with the inventory.
const startRecord = (value: unknown, id: string): value is PassAttemptStart =>
  (exact(value, startKeys) || exact(value, [...startKeys, 'hidden'])) &&
  value.formatVersion === 1 && typeof value.command === 'string' && plainId.test(value.command) && value.attemptId === id &&
  text(value.runRef) && text(value.snapshotRef) && text(value.inventoryRef) && digest(value.inventorySha256) &&
  text(value.startedAt);

// The canonical folder that a setting names, or undefined.
function canonicalFolder(path: string | undefined): string | undefined {
  if (path === undefined || !isAbsolute(path)) return undefined;
  return lstatSync(path, { throwIfNoEntry: false })?.isDirectory() && realpathSync(path) === path ? path : undefined;
}

// The bytes of a canonical regular file below `root`, or undefined when there is no such file.
function savedBytes(root: string, path: string, limit?: number): Buffer | undefined {
  try {
    return file(root, path, limit);
  } catch {
    return undefined;
  }
}

function parsedJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
}

export class PassAttempt {
  readonly command: string;
  readonly id: string;
  readonly work: string;
  readonly tools: string;
  // The attempt folder as a path in the run: evidence/<attempt ID>.
  readonly folder: string;
  readonly snapshotRoot: string;

  private constructor(command: string, id: string, work: string, tools: string) {
    this.command = command;
    this.id = id;
    this.work = work;
    this.tools = tools;
    this.folder = 'evidence/' + id;
    this.snapshotRoot = join(work, 'snapshot');
  }

  // The attempt of `command` that the settings name. `helper` is the import.meta.url
  // of the command helper, which must run from the tool checkout. Then the guard makes
  // checks 1 and 2: the producer code started the run, and the run uses the pass workflow.
  static open(command: string, helper: string): PassAttempt {
    const { CHOOM_ATTEMPT_ID: id = '', CHOOM_TOOLS, CHOOM_WORK } = process.env;
    assert(plainId.test(id), 'Set CHOOM_ATTEMPT_ID to an ID of lowercase letters, digits and hyphens, such as ' + command + '-001.');
    const work = canonicalFolder(CHOOM_WORK);
    assert(work !== undefined, 'Set CHOOM_WORK to the canonical path of the run folder.');
    const tools = canonicalFolder(CHOOM_TOOLS);
    assert(tools !== undefined, 'Set CHOOM_TOOLS to the canonical path of the tool checkout.');
    const self = fileURLToPath(helper);
    assert(self === join(tools, 'packages/producer/src', basename(self)) && realpathSync(self) === self,
      'Use the ' + command + ' helper in the trusted checkout.');
    assert(work !== tools && !tools.startsWith(work + '/'), 'Keep the tool checkout out of the run folder.');
    new WorkflowGuard(command).refuseAfterProducerCode(work, tools);
    return new PassAttempt(command, id, work, tools);
  }

  // The start action: checks 3 to 5, then the attempt folder and start.json. After check 4,
  // `hide` gives the hidden paths of the attempt from the files of the inventory, or
  // refuses; start.json then has the field hidden, unless `hide` gives undefined (an
  // attempt of the interface pass after a component pass that hid no file). Returns the
  // path of start.json in the run.
  start(hide?: (files: readonly InventoryFile[]) => PassHiddenPaths | undefined): string {
    const run = this.#runFacts();
    const bytes = this.#inventoryBytes(run, `The inventory ${run.inventoryPath} does not have the SHA-256 that run.yaml registers.`);
    const hidden = hide?.(this.#inventoryFiles(bytes, run));
    assert(!lstatSync(join(this.work, this.folder), { throwIfNoEntry: false }), `The attempt folder ${this.folder} already exists.`);
    const start: PassAttemptStart = { formatVersion: 1, command: this.command, attemptId: this.id, runRef: run.runRef,
      snapshotRef: run.snapshotRef, inventoryRef: run.inventoryRef, inventorySha256: run.inventorySha256,
      startedAt: new Date().toISOString(), ...hidden && { hidden } };
    mkdirSync(join(this.work, this.folder));
    return this.save('start.json', start);
  }

  // The checks of a later action after checks 1 and 2: the attempt has a start record
  // of this command, and the run still names the inventory of the start record, with
  // the same SHA-256. The hidden paths of the start record are regular files of that inventory.
  started(): StartedAttempt {
    const bytes = savedBytes(this.work, this.folder + '/start.json');
    assert(bytes !== undefined, `The attempt ${this.id} has no start.json.`);
    const start = parsedJson(bytes);
    const refusal = `${this.folder}/start.json is not a start record of the attempt ${this.id}.`;
    assert(startRecord(start, this.id), refusal);
    assert(start.command === this.command, `The attempt ${this.id} is an attempt of ${start.command}, not of ${this.command}.`);
    const run = this.#runFacts();
    const changed = `The inventory ${run.inventoryPath} changed after ${this.command} start.`;
    assert(run.runRef === start.runRef && run.snapshotRef === start.snapshotRef && run.inventoryRef === start.inventoryRef &&
      run.inventorySha256 === start.inventorySha256, changed);
    const files = this.#inventoryFiles(this.#inventoryBytes(run, changed), run);
    assert(start.hidden === undefined || HiddenFiles.saved(start.hidden, files), refusal);
    return { start, files };
  }

  // The bytes of an artifact that run.yaml registers, such as the settings record
  // settings-001 of Stage 1, checked against the SHA-256 that run.yaml registers.
  registeredBytes(ref: string): Buffer {
    const { artifacts } = (readManifest(this.work) ?? {}) as Record<string, unknown>;
    const artifact = object(artifacts) ? artifacts[ref] : undefined;
    assert(object(artifact) && safe(artifact.path) && digest(artifact.sha256), `run.yaml does not register ${ref}.`);
    return this.#checkedBytes(artifact.path, artifact.sha256,
      `The artifact ${ref} (${artifact.path}) does not have the SHA-256 that run.yaml registers.`);
  }

  // The bytes of an indexed snapshot file, checked against its size and SHA-256 in the inventory.
  snapshotBytes(indexed: InventoryFile): Buffer {
    const bytes = savedBytes(this.snapshotRoot, indexed.path, indexed.bytes);
    assert(bytes !== undefined && bytes.length === indexed.bytes && hash(bytes) === indexed.sha256,
      `The snapshot file ${indexed.path} changed after Stage 1.`);
    return bytes;
  }

  // True when the attempt folder has an entry with this name.
  has(name: string): boolean {
    return Boolean(lstatSync(join(this.work, this.folder, name), { throwIfNoEntry: false }));
  }

  // Refuses a record that the attempt already has.
  refuseSaved(name: string): void {
    assert(!this.has(name), `The attempt ${this.id} already has ${name}.`);
  }

  // The artifact ID of a file of the attempt folder in run.yaml, such as components-001-file@component-model.json.
  fileRef(name: string): string {
    return `${this.id}-file@${encodeURIComponent(name)}`;
  }

  // The artifact IDs of run.yaml that register a file of the attempt: the ID of a file of the
  // attempt, or a path in the attempt folder. The finish action of the pass registers them.
  registeredRefs(): string[] {
    const { artifacts } = (readManifest(this.work) ?? {}) as Record<string, unknown>;
    return Object.entries(object(artifacts) ? artifacts : {}).filter(([ref, artifact]) => ref.startsWith(this.id + '-file@') ||
      (object(artifact) && typeof artifact.path === 'string' && artifact.path.startsWith(this.folder + '/'))).map(([ref]) => ref);
  }

  // A published attempt is closed: an action that saves a record refuses an attempt that run.yaml registers.
  refusePublished(): void {
    assert(this.registeredRefs().length === 0, `The attempt ${this.id} is published. Start a new attempt.`);
  }

  // The bytes of the regular file of the attempt with this name, or undefined when the attempt has no such file.
  savedFile(name: string): Buffer | undefined {
    return this.runFile(this.folder + '/' + name);
  }

  // The bytes of the canonical regular file of the run at `path`, such as a working draft, or undefined when the run has no such
  // file.
  runFile(path: string): Buffer | undefined {
    return savedBytes(this.work, path);
  }

  // The names of the entries of the attempt folder, in order.
  names(): string[] {
    return readdirSync(join(this.work, this.folder)).sort();
  }

  // The value of a JSON record of the attempt, or undefined when the attempt has no
  // regular file with this name or when the file is not JSON.
  savedJson(name: string): unknown {
    const bytes = this.savedFile(name);
    return bytes === undefined ? undefined : parsedJson(bytes);
  }

  // Saves a record in the attempt folder as JSON with two spaces of indent and a final
  // newline. The write refuses a file that exists. Returns the path of the record in the run.
  save(name: string, record: unknown): string {
    return this.saveText(name, JSON.stringify(record, null, 2) + '\n');
  }

  // Saves a text in the attempt folder as UTF-8, such as the Markdown file of a prompt, or
  // the bytes of a file. The write refuses a file that exists. Returns the path of the file in the run.
  saveText(name: string, text: string | Buffer): string {
    const path = this.folder + '/' + name;
    writeFileSync(join(this.work, path), text, { flag: 'wx' });
    return path;
  }

  // Check 3: run.yaml records a complete Stage 1 and names the snapshot and its inventory.
  #runFacts(): RunFacts {
    const { id, progress, snapshot, artifacts } = (readManifest(this.work) ?? {}) as Record<string, unknown>;
    const inventoryRef = object(snapshot) ? snapshot.inventoryRef : undefined;
    const inventory = object(artifacts) && typeof inventoryRef === 'string' ? artifacts[inventoryRef] : undefined;
    assert(text(id) && object(progress) && progress.inventory === 'complete' && object(snapshot) && text(snapshot.id) &&
      snapshot.root === 'snapshot' && text(inventoryRef) && object(inventory) && safe(inventory.path) && digest(inventory.sha256),
    'run.yaml does not record a complete Stage 1.');
    return { runRef: id, snapshotRef: snapshot.id, inventoryRef, inventoryPath: inventory.path, inventorySha256: inventory.sha256 };
  }

  // Check 4: the bytes of the inventory file have the SHA-256 that run.yaml registers.
  #inventoryBytes(run: RunFacts, refusal: string): Buffer {
    return this.#checkedBytes(run.inventoryPath, run.inventorySha256, refusal);
  }

  // The bytes of a file of the run that have the SHA-256, else the refusal.
  #checkedBytes(path: string, sha256: string, refusal: string): Buffer {
    const bytes = savedBytes(this.work, path);
    assert(bytes !== undefined && hash(bytes) === sha256, refusal);
    return bytes;
  }

  // The indexed regular files of the inventory of the snapshot, each path one time.
  #inventoryFiles(bytes: Buffer, run: RunFacts): InventoryFile[] {
    const inventory = parsedJson(bytes);
    const files = object(inventory) && Array.isArray(inventory.files) ? inventory.files as unknown[] : [];
    const paths = new Set(files.map(item => object(item) ? item.path : undefined));
    assert(object(inventory) && inventory.formatVersion === 1 && inventory.snapshotId === run.snapshotRef &&
      Array.isArray(inventory.files) && files.every(indexedFile) && paths.size === files.length,
    `The inventory ${run.inventoryPath} does not list the files of the snapshot ${run.snapshotRef}.`);
    return files;
  }
}
