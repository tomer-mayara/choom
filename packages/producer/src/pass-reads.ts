import type { PassRead, PassSearch } from './generated/contracts.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { PassSources } from './pass-sources.ts';
import { assert, exact, object } from './record-checks.ts';
import { runRipgrep } from './ripgrep.ts';
import { readManifest } from './run-workflow.ts';
import {
  type CaptureExclusions, captureExclusions, ripgrepArgs, ripgrepResult, searchFields, searchOutcome, searchScope, textQuery,
  textSearchLimits, textSearchNotes,
} from './stage-3-text-search.ts';
import { TrustedModules } from './trusted-modules.ts';

// The read actions of an LLM pass command (CR-006): components, and later interfaces and
// comparison. read PATH [FIRST LAST] saves read-NNN.json, a source range that the worker
// read. search TEXT [--pattern] saves search-NNN.json, one text search of the snapshot
// with the query, the ripgrep call, the scope, the limits and the notes of the text
// search (stage-3-text-search.ts). Each kind of record has its own numbers from 001, and a packet of the
// pass cites a record by its ID. Both actions work in a started attempt, before and
// after collect, and read no outline and no call graph. In an attempt that hides files
// (pass-hidden-paths.ts), read refuses a hidden path, and ripgrep does not search a
// hidden file. A refusal saves no file. The check of a packet reads the saved read
// records again (saved). Ticket C8 ends a range at the last line of the file, prints
// the ID and the text of a read record, and refuses a hidden path with the sentence of
// a path that the inventory does not have. Ticket I4 gives the check of the interface packet
// the lines of each saved read record (ranges). Ticket I5 prints the ID of a search record and
// each match of the record, so that the worker does not open the record (searchLines). Ticket L7
// gives the check of the leak review packet the IDs of the saved search records (searches).
// docs/design/app-a/pass-records.md gives the fields, the limits, the refusals and the lines
// that the actions print.

// The attempt that the read actions use: the attempt of a pass command after PassAttempt.open.
export type ReadAttempt = Pick<PassAttempt, 'id' | 'work' | 'tools' | 'folder' | 'snapshotRoot' | 'started' | 'refusePublished' |
  'snapshotBytes' | 'registeredBytes' | 'save' | 'names' | 'savedJson'>;
// The first and the last line of a range, from 1.
export type LineRange = [first: number, last: number];
// The file of a read record and the lines that the record holds.
export interface ReadRange { path: string; lines: LineRange }

// True when the ranges hold each line from the first to the last line of `lines` together (ticket I4). The checks of the
// interface packet and of the leak review packet (ticket L6) read the lines of the read records with it.
export function held(ranges: readonly LineRange[], [first, last]: LineRange): boolean {
  let next = first;
  for (const [start, end] of [...ranges].sort((one, other) => one[0] - other[0])) {
    if (start > next) break;
    next = Math.max(next, end + 1);
  }
  return next > last;
}

const maxLines = 300;
const maxTextBytes = 100 * 1024;
const lineNumber = /^[1-9][0-9]*$/;
const counted = (count: number): string => (count === 1 ? '1 line' : `${count} lines`);
const matching = (count: number): string => (count === 1 ? '1 matching line' : `${count} matching lines`);
// The most characters of the text of a match that search prints (ticket I5). A character is a code point, as in the
// check of a packet. The record keeps the line up to its own limit of 4,096 UTF-16 code units.
const maxPrintedCharacters = 240;
// The text of a match as search prints it: the text, or its first 240 characters and three dots when it is longer.
const printed = (text: string): string => {
  const characters = [...text];
  return characters.length > maxPrintedCharacters ? characters.slice(0, maxPrintedCharacters).join('') + '...' : text;
};
// The file name of a read record and of a search record, with its number.
const recordNames = { read: /^read-([0-9]{3,})\.json$/, search: /^search-([0-9]{3,})\.json$/ };
const readKeys: (keyof PassRead)[] = ['formatVersion', 'id', 'attemptId', 'snapshotRef', 'path', 'sha256', 'lines', 'totalLines',
  'text'];
const searchKeys: (keyof PassSearch)[] = ['formatVersion', 'id', 'attemptId', 'snapshotRef', 'query', 'outcome', 'tool', 'scope',
  'limits', 'matchedLines', 'matches', 'filesAtMatchLimit', 'notes'];
// True when `value` has the fields of a record of the kind with the ID `id` of the attempt: the format version 1, the ID, and
// the attempt ID and the snapshot ID of the start record.
const recordOf = (value: unknown, keys: readonly string[], id: string, { start }: StartedAttempt): value is Record<string, unknown> =>
  exact(value, keys) && value.formatVersion === 1 && value.id === id && value.attemptId === start.attemptId &&
  value.snapshotRef === start.snapshotRef;
// True when `path` and `sha256` name a file of the inventory with its SHA-256 there.
const indexed = (path: unknown, sha256: unknown, { files }: StartedAttempt): boolean =>
  files.some(file => file.path === path && file.sha256 === sha256);
// A read record with the ID `id` of the attempt, as the read action saves it, of a file
// of the inventory with its SHA-256 there.
const readRecord = (value: unknown, id: string, started: StartedAttempt): value is PassRead =>
  recordOf(value, readKeys, id, started) && indexed(value.path, value.sha256, started) &&
  Array.isArray(value.lines) && value.lines.length === 2 && value.lines.every(Number.isSafeInteger) &&
  Number.isSafeInteger(value.totalLines) && typeof value.text === 'string';
// A search record with the ID `id` of the attempt, as the search action saves it (ticket L7): the fields of the contract, and
// each match in a file of the inventory with its SHA-256 there. The search action does not search a file that the attempt
// hides, so a record with a match of a hidden file is not a record of the attempt.
const searchRecord = (value: unknown, id: string, started: StartedAttempt, hidden: HiddenFiles): value is PassSearch =>
  recordOf(value, searchKeys, id, started) && Array.isArray(value.matches) && value.matches.every(match => object(match) &&
    typeof match.path === 'string' && !hidden.has(match.path) && indexed(match.path, match.sha256, started));

// The numbered lines of a range of a file, as a read record holds them.
export class SourceRange {
  readonly #path: string;
  // The lines as the outline counts them (lineLookup in snapshot-project.ts): CRLF, CR
  // and LF end a line, and a line break at the end of the text starts no line.
  readonly #lines: string[];

  // `text` is the text of the file at `path`, as the parser reads it.
  constructor(path: string, text: string) {
    this.#path = path;
    this.#lines = text === '' ? [] : text.split(/\r\n|\r|\n/);
    if (/[\r\n]$/.test(text)) this.#lines.pop();
  }

  // The range FIRST LAST of a command line. Refuses a value that is not a line number from 1.
  static requested(path: string, first: string, last: string): LineRange {
    const range: LineRange = [Number(first), Number(last)];
    assert(lineNumber.test(first) && lineNumber.test(last) && range.every(Number.isSafeInteger),
      `The range ${first} to ${last} of ${path} does not use line numbers from 1.`);
    return range;
  }

  // The fields of the read record of `range`, or of the whole file without a range. A range
  // that ends after the last line of the file ends at the last line (ticket C8): the record
  // has the lines that the action read, and the limits are for these lines. Each refusal
  // names the number of lines of the file.
  read(range?: LineRange): Pick<PassRead, 'lines' | 'totalLines' | 'text'> {
    const [first, last] = range === undefined ? this.#whole() : this.#inFile(range);
    const text = this.#lines.slice(first - 1, last).map((line, index) => `${first + index}: ${line}`).join('\n');
    assert(Buffer.byteLength(text) <= maxTextBytes, range === undefined
      ? `The numbered text of ${this.#file()} is larger than 100 KiB, so give a smaller range.`
      : `The numbered text of the range ${first} to ${last} of ${this.#file()} is larger than 100 KiB.`);
    return { lines: [first, last], totalLines: this.#lines.length, text };
  }

  // The range of the whole file. Refuses a file without lines and a file of more than 300 lines.
  #whole(): LineRange {
    const total = this.#lines.length;
    assert(total > 0, `The file ${this.#path} has 0 lines, so it has no range to read.`);
    assert(total <= maxLines, `The file ${this.#path} has ${total} lines, so give a range of at most ${maxLines} lines.`);
    return [1, total];
  }

  // The lines of a range that the action reads: the range, up to the last line of the file.
  // Refuses a range whose first line is after its last line or after the last line of the
  // file, and a range of more than 300 lines that the action would read. The sentence of
  // that limit names these lines.
  #inFile([first, last]: LineRange): LineRange {
    assert(first <= last, `The first line of the range ${first} to ${last} of ${this.#file()} is after its last line.`);
    assert(first >= 1 && first <= this.#lines.length, `The range ${first} to ${last} is not in ${this.#file()}.`);
    const end = Math.min(last, this.#lines.length);
    assert(end - first < maxLines, `The range ${first} to ${end} of ${this.#file()} has more than ${maxLines} lines.`);
    return [first, end];
  }

  // The path and the number of lines of the file, as a refusal names them.
  #file(): string {
    return `${this.#path} (${counted(this.#lines.length)})`;
  }
}

export class PassReads {
  readonly #attempt: ReadAttempt;

  constructor(attempt: ReadAttempt) {
    this.#attempt = attempt;
  }

  // True when `action` is a read action with its arguments: read PATH [FIRST LAST] or
  // search TEXT [--pattern].
  static accepts(action: string | undefined, args: readonly string[]): boolean {
    if (action === 'read') return args.length === 1 || args.length === 3;
    return action === 'search' && (args.length === 1 || (args.length === 2 && args[1] === '--pattern'));
  }

  // read PATH [FIRST LAST]: saves the lines of a regular file of the inventory, from its
  // checked bytes, and returns the message to print: the line of the saved record, the ID
  // of the record with the number of lines of the file, and the numbered lines (ticket
  // C8). Refuses a published attempt. It checks the path before the range, and before it
  // reads the file. In an attempt that hides files, a hidden path and a path that the
  // inventory does not have get one sentence, so that a refusal does not show that a
  // hidden file exists.
  read([path = '', first, last]: readonly string[]): string {
    const { start, files } = this.#attempt.started();
    this.#attempt.refusePublished();
    const hidden = new HiddenFiles(start.hidden);
    const file = hidden.has(path) ? undefined : files.find(item => item.path === path);
    assert(file !== undefined, `The path ${path} is not a regular file of the inventory` +
      (hidden.size === 0 ? '.' : ', or this attempt hides it.'));
    const range = first === undefined ? undefined : SourceRange.requested(path, first, last ?? '');
    const text = new PassSources(indexed => this.#attempt.snapshotBytes(indexed)).text(file);
    const fields = new SourceRange(path, text).read(range);
    const saved = this.#saveNext('read', (id): PassRead => ({ formatVersion: 1, id, attemptId: this.#attempt.id,
      snapshotRef: start.snapshotRef, path, sha256: file.sha256, ...fields }));
    return [`Saved ${saved.path} with lines ${fields.lines.join(' to ')} of ${path}.`,
      `The ID of the record is ${saved.id}. The file has ${counted(fields.totalLines)}.`, fields.text].join('\n');
  }

  // search TEXT [--pattern]: runs the ripgrep program of the tool checkout on the snapshot,
  // saves the search and returns the message to print: the line of the saved record with
  // the outcome, and then the lines of searchLines (ticket I5). ripgrep must search each
  // indexed file that the attempt does not hide, and each such file must still have its
  // inventory digest after the search. ripgrep gets an argument that excludes each hidden
  // file, and the result has no hidden file: a match or a search of a hidden file is
  // refused, as a file that the inventory does not list. The record keeps the arguments of
  // the search without these exclusions (CR-006, ticket C7), so that no field of it names a
  // hidden path. Thus no printed line names a hidden file. Refuses a published attempt.
  search(args: readonly string[]): string {
    const { start, files } = this.#attempt.started();
    this.#attempt.refusePublished();
    const query = textQuery(args);
    const ripgrep = new TrustedModules(this.#attempt.tools).ripgrep();
    const exclusions = this.#captureExclusions();
    const root = this.#attempt.snapshotRoot;
    const hidden = new HiddenFiles(start.hidden);
    const recordedArguments = ripgrepArgs(query, root);
    const run = runRipgrep(ripgrep.program, hidden.ripgrepArgs(recordedArguments), root, textSearchLimits);
    const indexed = new Map(files.filter(file => !hidden.has(file.path)).map(file => [file.path, file]));
    const search = ripgrepResult(run, root, indexed);
    const scope = searchScope({ root: 'snapshot' as const, inventoryRef: start.inventoryRef, files: indexed,
      check: file => this.#attempt.snapshotBytes(file) }, search.searchedFiles, exclusions);
    const fields = searchFields({ tool: ripgrep.tool, args: recordedArguments, exitCode: run.exitCode,
      scope: hidden.searchScope(scope), search });
    const outcome = searchOutcome(search);
    const saved = this.#saveNext('search', (id): PassSearch => ({ formatVersion: 1, id, attemptId: this.#attempt.id,
      snapshotRef: start.snapshotRef, query, outcome, ...fields, notes: hidden.searchNotes(textSearchNotes) }));
    return [`Saved ${saved.path}. The outcome is ${outcome}, and ripgrep searched ${scope.searchedFiles} files.`,
      ...PassReads.searchLines({ id: saved.id, matchedLines: fields.matchedLines, matches: fields.matches })].join('\n');
  }

  // The lines that search prints after the line of the saved record (ticket I5). The first line gives the ID of the
  // record, the number of its matches and the number of matching lines that ripgrep reported. The record keeps at most
  // 200 matches, so the first number can be smaller. Then each match of the record gets one line, in the order of the
  // record: the path, the line number and the text. A text of more than 240 characters prints as its first 240
  // characters and three dots.
  static searchLines({ id, matchedLines, matches }: Pick<PassSearch, 'id' | 'matchedLines' | 'matches'>): string[] {
    return [`The ID of the record is ${id}. The record holds ${matches.length} of ${matching(matchedLines)}.`,
      ...matches.map(({ path, line, text }) => `${path}:${line}: ${printed(text)}`)];
  }

  // The read records that the attempt saved: the path of the file of each record, by the
  // ID of the record. Refuses a file read-NNN.json that is not the read record NNN of the
  // attempt, of a file of the inventory with its SHA-256 there. The read action refuses a
  // hidden path, so a read record of a hidden file is not a record of the attempt.
  saved(started: StartedAttempt): Map<string, string> {
    return new Map([...this.ranges(started)].map(([id, { path }]) => [id, path]));
  }

  // The read records that the attempt saved, as saved gives them, each with the lines that it holds (ticket I4).
  ranges(started: StartedAttempt): Map<string, ReadRange> {
    const hidden = new HiddenFiles(started.start.hidden);
    const reads = this.#records('read', (value, id): value is PassRead => readRecord(value, id, started) && !hidden.has(value.path));
    return new Map([...reads].map(([id, { path, lines }]) => [id, { path, lines: [lines[0] as number, lines[1] as number] }]));
  }

  // The IDs of the search records that the attempt saved (ticket L7). Refuses a file search-NNN.json that is not the search
  // record NNN of the attempt, with matches in files of the inventory with their SHA-256 there, and in no hidden file.
  searches(started: StartedAttempt): Set<string> {
    const hidden = new HiddenFiles(started.start.hidden);
    return new Set(this.#records('search', (value, id): value is PassSearch => searchRecord(value, id, started, hidden)).keys());
  }

  // The records of the kind that the attempt saved, by ID: each file read-NNN.json or search-NNN.json of the attempt, in the
  // order of the names. Refuses a file of the kind that `accepted` does not take as the record NNN of the attempt.
  #records<Saved>(kind: 'read' | 'search', accepted: (value: unknown, id: string) => value is Saved): Map<string, Saved> {
    const records = new Map<string, Saved>();
    for (const name of this.#attempt.names()) {
      const number = recordNames[kind].exec(name)?.[1];
      if (number === undefined) continue;
      const value = this.#attempt.savedJson(name);
      const id = `${this.#attempt.id}-${kind}-${number}`;
      assert(accepted(value, id), `${this.#attempt.folder}/${name} is not a ${kind} record of the attempt ${this.#attempt.id}.`);
      records.set(id, value);
    }
    return records;
  }

  // The capture exclusion rules that run.yaml names in snapshot.exclusions, from the
  // artifacts that run.yaml registers with that path, each checked by its SHA-256.
  #captureExclusions(): CaptureExclusions {
    const { snapshot, artifacts } = (readManifest(this.#attempt.work) ?? {}) as Record<string, unknown>;
    const path = object(snapshot) ? snapshot.exclusions : undefined;
    const registered = Object.entries(object(artifacts) ? artifacts : {}).flatMap(([ref, artifact]) =>
      object(artifact) && typeof path === 'string' && artifact.path === path
        ? [{ ref, path, bytes: this.#attempt.registeredBytes(ref) }] : []);
    return captureExclusions(path, registered);
  }

  // Saves the record of `kind` under the first free number from 001: read-001.json,
  // read-002.json and so on. The write of the attempt refuses a file that exists, so a
  // saved record keeps its number. Returns the path of the record in the run and its ID.
  #saveNext<Saved>(kind: 'read' | 'search', record: (id: string) => Saved): { path: string; id: string } {
    for (let number = 1; ; number++) {
      const name = kind + '-' + String(number).padStart(3, '0');
      const id = this.#attempt.id + '-' + name;
      try {
        return { path: this.#attempt.save(name + '.json', record(id)), id };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
    }
  }
}
