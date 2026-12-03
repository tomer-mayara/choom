import { lstatSync, realpathSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type * as Yaml from 'yaml';
import type { RunPasses, RunPublishedPass } from './generated/contracts.ts';
import { checkLlmReview } from './llm-response.ts';
import type { PassAttempt } from './pass-attempt.ts';
import { packetText, utf8Text } from './pass-packet-file.ts';
import { assert, type Fields, hash, object } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';
import { file, present, withLock } from './stage-6-files.ts';

// The publication of a pass attempt (CR-006). The finish action of a pass reads the files
// of its review folder, checks them and makes its record. Then publish saves the files in
// the attempt folder and writes run.yaml last, as the marker of the publication. It
// changes three fields of run.yaml and no other field: one new entry of artifacts for
// each file of the attempt folder, the key of the pass in progress, and the entry of the
// pass in passes. While it writes, it holds the publication lock of the run, the folder
// .app-a-publish.lock, as the publisher of Stages 4 and 5 did. It writes the new run.yaml
// to a new file and then gives that file the name run.yaml, so a reader sees the old
// manifest or the new one. A finish that stops before it writes run.yaml can run again:
// a file that the attempt already has must have the bytes that finish saves. verify
// checks the registration of the published attempt and writes nothing. Ticket I4 moved the
// review folder here from the component pass, so that interfaces finish reads its review
// folder in the same way (ReviewFolder). The save pass (ticket S1) changes more fields of
// run.yaml and writes the fixed files, so it uses the parts of the publication one by one:
// the lock, the files of the attempt and their artifact entries, the write of a file of the
// run through a new file, and the check of the registration. docs/design/app-a/pass-records.md
// gives the rules.

// The pass of a publication: its key in progress and in passes of run.yaml, and its name in a sentence.
export interface PublishedPass { key: keyof RunPasses; name: string }
// The result of a publication: the number of registered files of the attempt, and a warning when the lock stays.
interface Published { registered: number; warning?: string }

const maxReviewBytes = 4 * 1024 * 1024;
const lockName = '.app-a-publish.lock';
// The files of the review folder, in the order in which finish saves them.
const reviewNames = ['packet.yaml', 'llm-response.md', 'llm-call.yaml'];
// UTF-8 text, as the YAML parser reads it. A decode of bytes that are not UTF-8 text fails.
const utf8 = new TextDecoder('utf-8', { fatal: true });

// The value of a YAML text with the YAML parser of the trusted checkout, or undefined when the bytes are not UTF-8 or
// the text is not YAML. With `logLevel: error`, the parser prints no warning.
export function parsedYaml(bytes: Buffer, yaml: typeof Yaml): unknown {
  try {
    return yaml.parse(utf8.decode(bytes), { logLevel: 'error' });
  } catch {
    return undefined;
  }
}

// The canonical path of the folder at `path`, or undefined when there is no folder.
function realFolder(path: string): string | undefined {
  try {
    const real = realpathSync(path);
    return lstatSync(real).isDirectory() ? real : undefined;
  } catch {
    return undefined;
  }
}

// The files of the review folder of a finish action, by name. `folder` is the absolute path
// of a folder outside the run folder `work`, and each file is a regular file of at most 4 MiB.
function reviewFiles(folder: string, work: string): Map<string, Buffer> {
  assert(isAbsolute(folder), `The review folder ${folder} is not an absolute path.`);
  const real = realFolder(folder);
  assert(real !== undefined, `The review folder ${folder} is not a folder.`);
  assert(real !== work && !real.startsWith(work + '/'),
    `The review folder ${folder} is in the run folder. Use a folder outside the run folder.`);
  return new Map(reviewNames.map((name): [string, Buffer] => {
    const entry = lstatSync(join(real, name), { throwIfNoEntry: false });
    assert(entry !== undefined && entry.isFile(), `The review folder has no regular file ${name}.`);
    assert(entry.size <= maxReviewBytes, `The file ${name} of the review folder is larger than 4 MiB.`);
    // The checked read refuses a file that changes, or that a link replaces, while the action reads it.
    return [name, file(real, name, maxReviewBytes)];
  }));
}

// The review folder of the finish action of an LLM pass: packet.yaml with the packet of the worker, llm-response.md with
// its complete visible response, and llm-call.yaml with the call record. The packet is UTF-8 text.
export class ReviewFolder {
  // The bytes of the three files, by name, in the order in which finish saves them, and the text of the packet.
  readonly files: ReadonlyMap<string, Buffer>;
  readonly packet: string;

  // `folder` is the absolute path of the review folder, outside the run folder `work`.
  constructor(folder: string, work: string) {
    this.files = reviewFiles(folder, work);
    this.packet = packetText(this.files.get('packet.yaml') as Buffer, join(folder, 'packet.yaml'));
  }

  // The checks of the response and of the call record, after the check of the packet. The response is UTF-8 text. The rules
  // of the call record, of an empty file and of a hidden reasoning block are those of the Stage 1 review (llm-response.ts).
  // The response is the last report of the worker, which wrote the packet as a file: it does not have to hold the packet.
  // `yaml` is the YAML module of the trusted checkout, which reads the call record.
  checkResponse(yaml: typeof Yaml): void {
    const response = utf8Text(this.files.get('llm-response.md') as Buffer, 'llm-response.md is not UTF-8 text.');
    checkLlmReview({ files: [...this.files.values()], call: parsedYaml(this.files.get('llm-call.yaml') as Buffer, yaml),
      callFile: 'llm-call.yaml', response, responseFile: 'llm-response.md' });
  }
}

export class PassPublication {
  readonly #attempt: PassAttempt;
  readonly #pass: PublishedPass;
  readonly #yaml: typeof Yaml;

  // `yaml` is the YAML module of the trusted checkout, which writes run.yaml.
  constructor(attempt: PassAttempt, pass: PublishedPass, yaml: typeof Yaml) {
    this.#attempt = attempt;
    this.#pass = pass;
    this.#yaml = yaml;
  }

  // The check of finish that the run has no published pass of this kind, and that run.yaml registers no file of the attempt.
  refusePublished(): void {
    const { key, name } = this.#pass;
    const { progress, passes } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    assert(!(object(progress) && Object.hasOwn(progress, key)) && !(object(passes) && Object.hasOwn(passes, key)),
      `The run already has a published ${name}.`);
    this.#attempt.refusePublished();
  }

  // Saves the files in the attempt folder and then writes run.yaml, while it holds the
  // publication lock. `record` is the file of the record that the later passes read. The
  // checks of refusePublished and of the saved files come first, again under the lock.
  publish(files: ReadonlyMap<string, Buffer>, record: string): Published {
    return this.locked((): Published => {
      this.refusePublished();
      const saved = this.attemptFiles();
      for (const [name, bytes] of files)
        assert(saved.get(name)?.equals(bytes) ?? true, `The attempt ${this.#attempt.id} already has ${name} with other bytes.`);
      for (const [name, bytes] of files) {
        if (saved.has(name)) continue;
        this.#attempt.saveText(name, bytes);
        saved.set(name, bytes);
      }
      this.#writeManifest(saved, record);
      return { registered: saved.size };
    });
  }

  // Checks 1 and 2 of verify: run.yaml has the key of the pass in progress, and its entry in
  // passes names the attempt and the record. Then the check of the registration of the files
  // of the attempt (registered). Returns the number of files.
  verify(record: string): number {
    const { id } = this.#attempt;
    const { key, name } = this.#pass;
    const { progress, passes } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    const entry = object(passes) ? passes[key] : undefined;
    assert(object(progress) && progress[key] === 'complete' && object(entry) && entry.attemptRef === id &&
      entry.recordRef === this.#attempt.fileRef(record), `The run has no published ${name} of the attempt ${id}.`);
    return this.registered();
  }

  // Check 2 of verify: each file of the attempt folder is registered with its path, run.yaml registers no other file of the
  // attempt, and each registered file of the attempt has its SHA-256. Returns the number of files.
  registered(): number {
    const { folder } = this.#attempt;
    const { artifacts } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    const names = this.#attempt.names();
    for (const saved of names) {
      const artifact = object(artifacts) ? artifacts[this.#attempt.fileRef(saved)] : undefined;
      assert(object(artifact) && artifact.path === `${folder}/${saved}`, `The file ${folder}/${saved} is not registered in run.yaml.`);
    }
    const refs = new Set(names.map(saved => this.#attempt.fileRef(saved)));
    for (const ref of this.#attempt.registeredRefs()) {
      assert(refs.has(ref), `run.yaml registers ${ref}, which is not a file of the attempt folder.`);
      this.#attempt.registeredBytes(ref);
    }
    return names.length;
  }

  // Runs `write` while it holds the publication lock of the run, the folder .app-a-publish.lock, and refuses a run that has
  // this folder. When the lock cannot be removed afterwards, it stays, and the result has a warning.
  locked<Result extends { warning?: string }>(write: () => Result): Result {
    return withLock(join(this.#attempt.work, lockName), write);
  }

  // The bytes of each file of the attempt folder, by name. Refuses an entry that is not a regular file.
  attemptFiles(): Map<string, Buffer> {
    return new Map(this.#attempt.names().map((name): [string, Buffer] => {
      const bytes = this.#attempt.savedFile(name);
      assert(bytes !== undefined, `${this.#attempt.folder}/${name} is not a regular file.`);
      return [name, bytes];
    }));
  }

  // The new entries of artifacts in run.yaml for the files of the attempt, in the order of the names: the artifact ID of each
  // file, with its path in the run and the SHA-256 of its bytes.
  artifacts(files: ReadonlyMap<string, Buffer>): Fields {
    const { folder } = this.#attempt;
    return Object.fromEntries([...files.keys()].sort().map(name =>
      [this.#attempt.fileRef(name), { path: `${folder}/${name}`, sha256: hash(files.get(name) as Buffer) }]));
  }

  // Writes the bytes to a new file in the run folder that then gets the name `name`, such as run.yaml, so that a reader sees
  // the old file or the new one. The new file of run.yaml is .run.next.yaml. A new file that a stopped action left is removed.
  replace(name: string, bytes: string | Buffer): void {
    this.replaceAt(name, `.${name.replace(/\.yaml$/, '')}.next.yaml`, bytes);
  }

  // Writes the bytes to the new file `next` of the run, which then gets the path `path` of the run, as `replace` writes a file
  // of the run folder. Thus the path never has a part of the bytes. A new file that a stopped action left at `next` is removed
  // first. The save pass writes each fixed file in this way (ticket S3).
  replaceAt(path: string, next: string, bytes: string | Buffer): void {
    const { work } = this.#attempt;
    const temporary = join(work, next);
    if (present(temporary)) unlinkSync(temporary);
    writeFileSync(temporary, bytes, { flag: 'wx' });
    renameSync(temporary, join(work, path));
  }

  // Writes run.yaml again with the fields that `change` gives for its fields, as `replace` writes a file. The YAML module of
  // the trusted checkout reads and writes run.yaml.
  rewrite(change: (run: Fields) => Fields): void {
    const run = this.#yaml.parse(file(this.#attempt.work, 'run.yaml').toString('utf8')) as Fields;
    this.replace('run.yaml', this.#yaml.stringify(change(run)));
  }

  // Writes run.yaml with the three changed fields: the files of the attempt in artifacts, in
  // the order of the names, the key of the pass in progress, and the entry of the pass in
  // passes. A new passes field comes before artifacts, as in the contract.
  #writeManifest(files: ReadonlyMap<string, Buffer>, record: string): void {
    const { id } = this.#attempt;
    const { key } = this.#pass;
    const added = this.artifacts(files);
    const entry: RunPublishedPass = { attemptRef: id, recordRef: this.#attempt.fileRef(record) };
    const mapping = (value: unknown): Fields => (object(value) ? value : {});
    this.rewrite((run) => {
      const next: Fields = {};
      for (const [field, value] of Object.entries(run)) {
        if (field === 'artifacts' && !Object.hasOwn(run, 'passes')) next.passes = { [key]: entry };
        if (field === 'progress') next[field] = { ...mapping(value), [key]: 'complete' };
        else if (field === 'passes') next[field] = { ...mapping(value), [key]: entry };
        else if (field === 'artifacts') next[field] = { ...mapping(value), ...added };
        else next[field] = value;
      }
      return next;
    });
  }
}
