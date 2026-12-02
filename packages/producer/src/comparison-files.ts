import type { CallGraphFileCoverage, ComparisonCallSites, ComparisonRole, ComponentModelFile, ComponentScopeFile }
  from './generated/contracts.ts';

// The files of the comparison (CR-006, pass 5, tickets L3 and L4). The component model gives
// each file its owner, or no owner with a reason. A file that the component model does not
// list has no owner. The scope list of the component pass gives each file its role, the first
// of these that applies: test for a file with the Stage 1 role tests, production for a
// production source file, and other for each other file and for a file that the scope list
// does not have. docs/design/app-a/pass-records.md gives the rules.

// A file of the component model and a file of the scope list, with the fields that the comparison reads.
export type ModelFile = Pick<ComponentModelFile, 'path' | 'owner' | 'reason'>;
export type ScopeFile = Pick<ComponentScopeFile, 'path' | 'roles' | 'noteRequired'>;

// The role of a file of the scope list.
const roleOf = ({ roles, noteRequired }: ScopeFile): ComparisonRole => {
  if (roles.includes('tests')) return 'test';
  return noteRequired ? 'production' : 'other';
};

export class ComparisonFiles {
  readonly #model: ReadonlyMap<string, ModelFile>;
  readonly #roles: ReadonlyMap<string, ComparisonRole>;

  constructor(model: readonly ModelFile[], scope: readonly ScopeFile[]) {
    this.#model = new Map(model.map(file => [file.path, file]));
    this.#roles = new Map(scope.map(file => [file.path, roleOf(file)]));
  }

  // The owner of a file, or null for a file without an owner and for a file that the component model does not list.
  owner(path: string): string | null {
    return this.#model.get(path)?.owner ?? null;
  }

  // The reason of the component model for a file without an owner, or null for a file that the component model does not list.
  reason(path: string): string | null {
    return this.#model.get(path)?.reason ?? null;
  }

  // The role of a file: other for a file that the scope list does not have.
  role(path: string): ComparisonRole {
    return this.#roles.get(path) ?? 'other';
  }
}

// Adds the call sites of a file of the coverage of the call graph record to a count, and the call sites that the type checker
// did not bind.
export function addCallSites(count: ComparisonCallSites | undefined, { callSites, unbound }: CallGraphFileCoverage): void {
  if (count === undefined) return;
  count.total += callSites;
  count.unbound += unbound;
}
