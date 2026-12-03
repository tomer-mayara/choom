import type { ComponentScope, ComponentScopeFile } from './generated/contracts.ts';
import { exact, text } from './record-checks.ts';
import type { SelectingRecord } from './stage-1-roles.ts';

// The scope list of the component pass (CR-006, ticket C3), which components collect
// saves as scope.json. It lists each JavaScript and TypeScript file of the inventory
// with the roles that the role records of the Stage 1 review give it
// (stage-1-roles.ts), and says if the component packet needs a note for the file: the
// packet needs a note for each production source file. The scope list copies the
// roles and does not check them. It does not list a file that the attempt hides
// (ticket C6). docs/design/app-a/pass-records.md gives the fields.

// The role records of the Stage 1 review that select a file, in the order of the review.
export interface FileRoles { of(path: string): SelectingRecord[] }
// The fields of the scope list that name the attempt, the snapshot and the Stage 1 review.
export type ScopeHeader = Pick<ComponentScope, 'attemptId' | 'snapshotRef' | 'reviewRef'>;

const scopeKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'reviewRef', 'files', 'limits'];
const fileKeys = ['path', 'roles', 'roleRefs', 'noteRequired'];
const texts = (value: unknown): value is string[] => Array.isArray(value) && value.every(text);

export class ScopeList {
  readonly #roles: FileRoles;

  constructor(roles: FileRoles) {
    this.#roles = roles;
  }

  // True for a production source file: no role record gives the file the role tests or
  // generated, and the file has the role source or no role other than unknown.
  static noteRequired(roles: readonly string[]): boolean {
    if (roles.includes('tests') || roles.includes('generated')) return false;
    return roles.includes('source') || roles.every(role => role === 'unknown');
  }

  // A scope list that an attempt saved, or undefined when `value` is not the scope list
  // of the attempt and the review of `header` whose files are each one file of the inventory.
  static saved(value: unknown, header: ScopeHeader, inventory: ReadonlySet<string>): ComponentScope | undefined {
    if (!exact(value, scopeKeys) || value.formatVersion !== 1 || value.attemptId !== header.attemptId ||
      value.snapshotRef !== header.snapshotRef || value.reviewRef !== header.reviewRef || !texts(value.limits) ||
      !Array.isArray(value.files)) return undefined;
    const paths = new Set<unknown>();
    for (const file of value.files as unknown[]) {
      if (!exact(file, fileKeys) || typeof file.path !== 'string' || !inventory.has(file.path) || paths.has(file.path) ||
        !texts(file.roles) || !texts(file.roleRefs) || typeof file.noteRequired !== 'boolean') return undefined;
      paths.add(file.path);
    }
    return value as unknown as ComponentScope;
  }

  // The scope list of the files at `paths`, in that order, in an attempt that hides the
  // paths of `hidden`. A hidden file is not in the list.
  scope(header: ScopeHeader, paths: readonly string[], hidden: ReadonlySet<string> = new Set()): ComponentScope {
    return { formatVersion: 1, ...header, files: paths.filter(path => !hidden.has(path)).map(path => this.#file(path)),
      limits: hidden.size === 0 ? limits(header.reviewRef) : [...limits(header.reviewRef), hiddenLimit] };
  }

  // The entry of a file: the roles of each role record that selects it, each role one time.
  #file(path: string): ComponentScopeFile {
    const records = this.#roles.of(path);
    const roles = [...new Set(records.flatMap(record => record.roles))];
    return { path, roles, roleRefs: records.map(record => record.roleRef), noteRequired: ScopeList.noteRequired(roles) };
  }
}

// The limit of a scope list in an attempt that hides files.
const hiddenLimit = 'The attempt hides files from the worker. A hidden file is not in files. The packet needs no note and no ' +
  'owner for a hidden file.';

// What the scope list shows and does not show.
function limits(reviewRef: string): string[] {
  return [
    'The scope list has each JavaScript and TypeScript file of the inventory, in the order of the paths. It also has a file ' +
      'that the outline did not read.',
    `The roles and the roleRefs of a file come from the role records of the Stage 1 review ${reviewRef}. A role record ` +
      'selects a file when its selector is the exact path of the file, or a folder that holds the file. The selector of a ' +
      'folder can end with /. A selector is not a pattern: src/*.ts selects only a file whose path is src/*.ts.',
    'roles has the roles of each role record that selects the file, in the order of the review, each role one time. A file ' +
      'that no role record selects has no role.',
    'noteRequired is true for a production source file: no role record gives the file the role tests or generated, and the ' +
      'file has the role source or no role other than unknown. The component packet needs a note for each such file.',
    'The role review of Stage 1 is the work of an LLM. The scope list copies the roles and does not check them.',
  ];
}
