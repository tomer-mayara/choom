import type { PassHiddenPaths } from './generated/contracts.ts';
import { assert, exact, text } from './record-checks.ts';
import type { InventoryFile } from './stage-1-settings.ts';

// The files of the snapshot that an attempt of a pass hides from the worker (CR-006,
// ticket C6). CHOOM_HIDE_PATHS of components start is a JSON list of 1 to 100 patterns.
// picomatch of the trusted checkout matches each pattern with the snapshot path of each
// regular file of the inventory, also for a dot file, and start.json keeps the patterns
// and the hidden paths (HidePatterns). In the attempt, the read action refuses a hidden
// path, ripgrep does not search a hidden file, and collect leaves a hidden file out of
// the outline and the scope list (HiddenFiles). The module reads and writes no file.
// docs/design/app-a/pass-records.md gives the rules.

type Matcher = (path: string) => boolean;
// picomatch of the trusted checkout: the matcher of a pattern.
export type Picomatch = (pattern: string, options: { dot: boolean }) => Matcher;

const maxPatterns = 100;
// 1 to 100 patterns, each a text.
const patternList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length >= 1 && value.length <= maxPatterns && value.every(text);
// The matcher of a pattern. A pattern that picomatch cannot read matches no path. The
// matcher of picomatch takes a second argument, so the matcher gives it only the path.
function matcher(picomatch: Picomatch, pattern: string): Matcher {
  try {
    const matches = picomatch(pattern, { dot: true });
    return path => matches(path) === true;
  } catch {
    return () => false;
  }
}
// A path as a ripgrep glob that matches only that path: a backslash before each character
// that has a meaning in a glob. ripgrep removes white space at the end of a glob, so a
// white space character at the end goes in braces.
const literalGlob = (path: string): string => path.replace(/[\\*?[\]{},]/g, '\\$&').replace(/[\s\u0085]$/u, '{$&}');

// The patterns of CHOOM_HIDE_PATHS for the start action.
export class HidePatterns {
  readonly #patterns: string[];

  private constructor(patterns: string[]) {
    this.#patterns = patterns;
  }

  // The patterns of a value of CHOOM_HIDE_PATHS. Refuses a value that is not a JSON list of
  // 1 to 100 patterns, each a text.
  static parse(value: string): HidePatterns {
    let patterns: unknown;
    try {
      patterns = JSON.parse(value);
    } catch {
      patterns = undefined;
    }
    assert(patternList(patterns), 'Set CHOOM_HIDE_PATHS to a JSON list of 1 to 100 patterns, each a text, such as ' +
      '["**/component.yaml"].');
    return new HidePatterns(patterns);
  }

  // The hidden field of start.json for the files of the inventory: the patterns, and the
  // paths of the regular files that a pattern matches, in path order, each one time.
  // Refuses a pattern that matches no file, and names the first such pattern.
  hidden(files: readonly InventoryFile[], picomatch: Picomatch): PassHiddenPaths {
    const regular = files.filter(file => file.kind === 'file').map(file => file.path);
    const paths = new Set<string>();
    for (const pattern of this.#patterns) {
      const matched = regular.filter(matcher(picomatch, pattern));
      assert(matched.length > 0, `The pattern ${JSON.stringify(pattern)} of CHOOM_HIDE_PATHS matches no regular file of ` +
        'the inventory.');
      for (const path of matched) paths.add(path);
    }
    return { patterns: [...this.#patterns], paths: [...paths].sort() };
  }
}

// The hidden files of a started attempt, from the hidden field of its start record. An
// attempt without the field hides no file.
export class HiddenFiles {
  readonly paths: ReadonlySet<string>;

  constructor(hidden: PassHiddenPaths | undefined) {
    this.paths = new Set(hidden?.paths ?? []);
  }

  // True when `value` is the hidden field of a start record of the inventory `files`: 1 to
  // 100 patterns, each a text, and the paths of one or more regular files of the
  // inventory, in path order, each one time.
  static saved(value: unknown, files: readonly InventoryFile[]): value is PassHiddenPaths {
    if (!exact(value, ['patterns', 'paths']) || !patternList(value.patterns) || !Array.isArray(value.paths)) return false;
    const regular = new Set(files.filter(file => file.kind === 'file').map(file => file.path));
    const paths = value.paths as unknown[];
    return paths.length >= 1 && paths.every((path, index) => typeof path === 'string' && regular.has(path) &&
      (index === 0 || (paths[index - 1] as string) < path));
  }

  get size(): number {
    return this.paths.size;
  }

  has(path: string): boolean {
    return this.paths.has(path);
  }

  // The arguments of a ripgrep search that does not search a hidden file: --glob=!/PATH for
  // each hidden path, before the end of the options. ripgrep runs in the snapshot root, so
  // a glob that starts with / names a path from that root. Only the call has these
  // arguments: the search record keeps `args`, so that it names no hidden path.
  ripgrepArgs(args: readonly string[]): string[] {
    const end = args.lastIndexOf('--');
    assert(end >= 0, 'The ripgrep arguments have no end of the options.');
    return [...args.slice(0, end), ...[...this.paths].map(path => '--glob=!/' + literalGlob(path)), ...args.slice(end)];
  }

  // The scope of a search record, with the number of hidden files when the attempt hides files.
  searchScope<Scope extends object>(scope: Scope): Scope & { hiddenFiles?: number } {
    return this.size === 0 ? scope : { ...scope, hiddenFiles: this.size };
  }

  // The notes of a search record, with one more note when the attempt hides files. The note
  // says that the record does not list the exclusions that ripgrep got (ripgrepArgs).
  searchNotes(notes: readonly string[]): string[] {
    return this.size === 0 ? [...notes] : [...notes, 'ripgrep did not search the files that this attempt hides ' +
      '(scope.hiddenFiles), so the record has no match and no number from a hidden file. tool.arguments does not list the ' +
      'exclusions that kept ripgrep from these files.'];
  }
}
