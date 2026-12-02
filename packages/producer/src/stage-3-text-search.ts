import type { RipgrepRun } from './ripgrep.ts';
import { assert, type Fields, hash, object } from './record-checks.ts';
import { captureExclusionRules } from './stage-1-exclusions.ts';
import { type IndexedFile, type RegisteredArtifact, safePath } from './stage-3-inputs.ts';

// The text search of the saved snapshot: ripgrep searches the text of the snapshot.
// The search action of a pass command (pass-reads.ts) takes the query, the arguments,
// the scope, the limits, the outcome and the notes from this module, and saves a record
// of each search. A search with no match records its scope in the same way. In a run of
// the six stages, the Stage 3 helper also saved one tool-call record for each search,
// with the digests of the raw output. The six stages are retired (CR-006, ticket R1),
// and that record went with them.
export interface TextQuery { text: string; kind: 'fixed-string' | 'pattern' }
interface TextMatch { path: string; sha256: string; line: number; text: string; truncated: boolean; validUtf8: boolean }
export interface TextSearch { matches: TextMatch[]; matchedLines: number; searchedFiles: number; filesAtMatchLimit: string[] }
export type TextSearchOutcome = 'match' | 'no-match' | 'truncated';
// The fields that record the ripgrep program: its version, its path and its SHA-256.
export interface RipgrepTool { version: string; program: string; sha256: string }
export interface CaptureExclusions { ref: string; path: string; sha256: string; rules: string[] }
export interface SearchScope<Root = unknown, Ref = unknown> {
  root: Root; inventoryRef: Ref; indexedRegularFiles: number; searchedFiles: number; symbolicLinks: number;
  captureExclusions: CaptureExclusions;
}
// The snapshot that a search covers: the root and the inventory that run.yaml names, the
// files of the inventory, and the check that an indexed regular file still has its
// inventory size and digest.
interface SearchedSnapshot<Root, Ref> extends Pick<SearchScope<Root, Ref>, 'root' | 'inventoryRef'> {
  files: ReadonlyMap<string, IndexedFile>;
  check(file: IndexedFile): void;
}
// The ripgrep call and the result of one search.
interface SearchCall<Scope> { tool: RipgrepTool; args: string[]; exitCode: number | null; scope: Scope; search: TextSearch }
interface RipgrepMessage { type: string; data: Fields }

// The bounds of one search. ripgrep stops each file at maxMatchesPerFile matching
// lines; the record keeps the first maxMatches matches and cuts each line at
// maxLineCodeUnits UTF-16 code units.
export const textSearchLimits = {
  maxMatchesPerFile: 20, maxMatches: 200, maxLineCodeUnits: 4096, maxOutputBytes: 16 * 1024 * 1024, timeoutMs: 120_000,
} as const;
export type TextSearchLimits = typeof textSearchLimits;
const maxQueryLength = 1000;

// The operator's query: the text, then --pattern for a ripgrep pattern.
export function textQuery(args: readonly string[]): TextQuery {
  const [text = ''] = args;
  assert(text.length >= 1 && text.length <= maxQueryLength && !/[\u0000-\u001f\u007f]/.test(text),
    'Use a search text of 1 to ' + maxQueryLength + ' characters without line breaks or other control characters.');
  return { text, kind: args[1] === '--pattern' ? 'pattern' : 'fixed-string' };
}

// ripgrep reads no configuration file, prints JSON, and searches every file below
// the snapshot root, also hidden files and files that ignore files name. It does
// not follow symbolic links and does not decompress files; these are its defaults,
// and the arguments say so. --sort=path makes the order of the matches fixed. The
// query is the value of --regexp, so a query that starts with a dash is not an option.
export function ripgrepArgs(query: TextQuery, snapshotRoot: string): string[] {
  return ['--no-config', '--json', '--hidden', '--no-ignore', '--no-follow', '--no-search-zip', '--case-sensitive',
    '--line-number', '--sort=path', '--max-count=' + textSearchLimits.maxMatchesPerFile,
    ...(query.kind === 'fixed-string' ? ['--fixed-strings'] : []), '--regexp=' + query.text, '--', snapshotRoot];
}

function messages(stdout: string): RipgrepMessage[] {
  return stdout.split('\n').filter(line => line !== '').map((line, index) => {
    let value: unknown;
    try { value = JSON.parse(line); } catch { value = undefined; }
    assert(object(value) && typeof value.type === 'string' && object(value.data),
      'Ripgrep printed an unexpected line ' + (index + 1) + '.');
    return value as unknown as RipgrepMessage;
  });
}

// ripgrep gives a path or a line as text when it is valid UTF-8, and otherwise as base64 bytes.
function decoded(value: unknown): { text: string; validUtf8: boolean } {
  const { text, bytes } = (object(value) ? value : {}) as { text?: unknown; bytes?: unknown };
  if (typeof text === 'string') return { text, validUtf8: true };
  assert(typeof bytes === 'string', 'Ripgrep printed a path or a line without text.');
  return { text: Buffer.from(bytes, 'base64').toString('utf8'), validUtf8: false };
}

function indexedFile(value: unknown, root: string, files: ReadonlyMap<string, IndexedFile>): IndexedFile {
  const { text, validUtf8 } = decoded(value);
  const inside = text.startsWith(root + '/');
  const path = inside ? text.slice(root.length + 1) : text;
  const file = inside && validUtf8 && safePath(path) ? files.get(path) : undefined;
  assert(file?.kind === 'file', 'Ripgrep matched a path that is not an indexed regular file: ' + path);
  return file;
}

// The line without its line ending, cut at the limit but not inside a surrogate pair.
function lineText(value: unknown, limit: number): Pick<TextMatch, 'text' | 'truncated' | 'validUtf8'> {
  const { text, validUtf8 } = decoded(value);
  const line = text.replace(/\r?\n$/, '');
  if (line.length <= limit) return { text: line, truncated: false, validUtf8 };
  const high = line.charCodeAt(limit - 1);
  return { text: line.slice(0, high >= 0xd800 && high <= 0xdbff ? limit - 1 : limit), truncated: true, validUtf8 };
}

function addMatch(search: TextSearch, data: Fields, root: string, files: ReadonlyMap<string, IndexedFile>,
  limits: TextSearchLimits): void {
  const file = indexedFile(data.path, root, files);
  const line = data.line_number;
  assert(typeof line === 'number' && Number.isSafeInteger(line) && line >= 1, 'Ripgrep printed a match without a line number.');
  search.matchedLines += 1;
  if (search.matches.length < limits.maxMatches)
    search.matches.push({ path: file.path, sha256: file.sha256, line, ...lineText(data.lines, limits.maxLineCodeUnits) });
}

// The matches of ripgrep --json output. Each match must be in an indexed regular file.
export function parseRipgrepJson(stdout: string, root: string, files: ReadonlyMap<string, IndexedFile>,
  limits: TextSearchLimits = textSearchLimits): TextSearch {
  const all = messages(stdout);
  const summary = all.at(-1);
  assert(summary?.type === 'summary' && all.filter(({ type }) => type === 'summary').length === 1,
    'Ripgrep output has no summary.');
  const search: TextSearch = { matches: [], matchedLines: 0, searchedFiles: 0, filesAtMatchLimit: [] };
  for (const { type, data } of all.slice(0, -1)) {
    if (type === 'match') addMatch(search, data, root, files, limits);
    else if (type === 'end') {
      const file = indexedFile(data.path, root, files);
      const stats = data.stats as Fields | undefined;
      if (Number(stats?.matched_lines) >= limits.maxMatchesPerFile) search.filesAtMatchLimit.push(file.path);
    } else assert(type === 'begin', 'Unexpected ripgrep message: ' + type);
  }
  const stats = summary.data.stats as Fields | undefined;
  assert(typeof stats?.searches === 'number' && Number.isSafeInteger(stats.searches) &&
    stats.matched_lines === search.matchedLines, 'The ripgrep summary does not match its output.');
  search.searchedFiles = stats.searches;
  return search;
}

// A partial list cannot show that a text is absent, so a cut list is truncated.
export function searchOutcome(search: TextSearch): TextSearchOutcome {
  if (search.matchedLines > search.matches.length || search.filesAtMatchLimit.length > 0) return 'truncated';
  return search.matchedLines > 0 ? 'match' : 'no-match';
}

function checkRun({ exitCode, signal, errorCode, errorMessage, stderr }: RipgrepRun, limits: TextSearchLimits): void {
  assert(errorCode !== 'ENOBUFS', 'Ripgrep output exceeds ' + limits.maxOutputBytes / 1024 / 1024 + ' MiB. ' +
    'Search for a longer text or a narrower pattern.');
  assert(errorCode !== 'ETIMEDOUT', 'Ripgrep did not finish in ' + limits.timeoutMs / 1000 + ' seconds.');
  assert(errorMessage === null, 'Cannot run ripgrep: ' + errorMessage);
  assert(signal === null, 'Ripgrep stopped with signal ' + signal + '.');
  assert(exitCode === 0 || exitCode === 1,
    'Ripgrep failed with exit code ' + exitCode + ': ' + stderr.toString('utf8').trim().slice(0, 500));
}

// The checked result of a ripgrep run: exit code 0 with matches, or 1 without.
export function ripgrepResult(run: RipgrepRun, root: string, files: ReadonlyMap<string, IndexedFile>,
  limits: TextSearchLimits = textSearchLimits): TextSearch {
  checkRun(run, limits);
  const search = parseRipgrepJson(run.stdout.toString('utf8'), root, files, limits);
  assert((run.exitCode === 0) === (search.matchedLines > 0), 'Ripgrep exit code ' + run.exitCode + ' does not match its output.');
  return search;
}

// The capture exclusion rules that run.yaml names in snapshot.exclusions (`path`) and
// that Stage 1 registered: the one registered artifact with that path.
export function captureExclusions(path: unknown, artifacts: Iterable<RegisteredArtifact>): CaptureExclusions {
  const records = [...artifacts].filter(record => record.path === path);
  assert(safePath(path) && records.length === 1, 'The run names no registered capture exclusion rules (snapshot.exclusions in run.yaml).');
  const record = records[0] as RegisteredArtifact;
  return { ref: record.ref, path, sha256: hash(record.bytes), rules: captureExclusionRules(record.bytes.toString('utf8')) };
}

// The searched scope. ripgrep must have searched as many files as the inventory
// lists, and each indexed file must still have its inventory digest after the search.
export function searchScope<Root, Ref>(snapshot: SearchedSnapshot<Root, Ref>, searchedFiles: number,
  exclusions: CaptureExclusions): SearchScope<Root, Ref> {
  const regular = [...snapshot.files.values()].filter(file => file.kind === 'file');
  assert(searchedFiles === regular.length, 'Ripgrep searched ' + searchedFiles + ' files, but the inventory lists ' +
    regular.length + ' regular files. The snapshot does not match its inventory.');
  for (const file of regular) snapshot.check(file);
  return { root: snapshot.root, inventoryRef: snapshot.inventoryRef, indexedRegularFiles: regular.length,
    searchedFiles, symbolicLinks: snapshot.files.size - regular.length, captureExclusions: exclusions };
}

const { maxMatchesPerFile, maxMatches, maxLineCodeUnits } = textSearchLimits;
// What each search covers and what it does not, in the words of the record.
export const textSearchNotes = [
  'ripgrep searched every regular file below the snapshot root, also hidden files and files that ignore files such as ' +
    '.gitignore name (--hidden --no-ignore). The capture exclusions decided which files the snapshot holds.',
  'ripgrep does not follow symbolic links and does not decompress files (its defaults; --no-follow --no-search-zip). ' +
    'scope.symbolicLinks counts the symbolic links that the inventory lists; their targets were not searched.',
  'ripgrep reads each file in blocks and stops at the first block that has a NUL byte (its rule for binary files). ' +
    'It reports only the matches in the blocks before that one, so a small file with a NUL byte has no match.',
  'The match is case-sensitive and does not span lines. A fixed-string query matches its text exactly; a pattern ' +
    'uses the ripgrep regular expression syntax. ripgrep reads UTF-8, and UTF-16 with a byte order mark. ' +
    'A line that is not valid UTF-8 has U+FFFD in place of each invalid byte (validUtf8: false).',
  'At most ' + maxMatchesPerFile + ' matching lines per file and ' + maxMatches + ' matches in the record. A file with ' +
    maxMatchesPerFile + ' matching lines can have more; the outcome is then truncated, and a truncated list is partial.',
  'A line longer than ' + maxLineCodeUnits + ' UTF-16 code units is cut, and the match can be after the cut (truncated: true).',
  'A no-match outcome covers only this query and this scope. A text match is not a resolved reference, an import or a use.',
];

// The fields of the pass record of a search, in the order of the record: the ripgrep
// call, the scope, the limits and the matches. The Stage 3 record of a run of the six
// stages had the same fields in the same order.
export function searchFields<Scope>({ tool, args, exitCode, scope, search }: SearchCall<Scope>) {
  return {
    tool: { name: 'ripgrep' as const, ...tool, arguments: args, removedEnvironment: ['RIPGREP_CONFIG_PATH'], exitCode },
    scope, limits: textSearchLimits, matchedLines: search.matchedLines, matches: search.matches,
    filesAtMatchLimit: search.filesAtMatchLimit,
  };
}
