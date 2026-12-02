import type * as TsMorph from 'ts-morph';
import type { CallGraphModuleKind, CallGraphUnresolvedModule } from './generated/contracts.ts';
import type { Fields } from './record-checks.ts';
import { type SnapshotProject, snapshotPath } from './snapshot-project.ts';
import { moduleResolver } from './snapshot-references.ts';
import { compilerLoad, localModuleName, moduleNameOf } from './stage-4-references.ts';
import { fileSites } from './stage-4-source-sites.ts';

// The module names that the files of the call graph load (CR-006, ticket G3): the kind of
// a module name, and each module name that the compiler settings of a group do not resolve
// to a file. docs/design/app-a/pass-records.md gives the kinds.
type Kind = CallGraphModuleKind;
// The kind of a module name that a file writes, or undefined for a relative name or an
// alias that names a file of the snapshot that is not source code.
type ModuleKindOf = (path: string, name: string) => Kind | undefined;
// The module names of the files of one group: their kinds with the compiler settings of
// the group, whether the settings resolve a module name of a file of the program to a
// file, and the loads of a file whose module name the settings do not resolve.
export interface GroupModules {
  kind: ModuleKindOf;
  resolves(name: TsMorph.ts.StringLiteralLike): boolean;
  add(source: TsMorph.ts.SourceFile): void;
}

// The kinds in the order of the contract. A name gets the first kind that applies.
const kinds: readonly Kind[] = ['relative', 'alias', 'snapshot-package', 'external'];

// The package name of a module name: its first part, or its first two parts when it starts with @.
const packageName = (name: string): string => name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');

export class ModuleNames {
  readonly #inventory: ReadonlySet<string>;
  readonly #packages: ReadonlySet<string>;
  // The module names that do not resolve, by kind and name.
  readonly #found = new Map<string, CallGraphUnresolvedModule>();

  // `inventory` holds the paths of the indexed files, and `packages` the package names of the snapshot.
  constructor(inventory: ReadonlySet<string>, packages: ReadonlySet<string>) {
    this.#inventory = inventory;
    this.#packages = packages;
  }

  // The module names of the files of one group, with the compiler settings of its project.
  of(project: SnapshotProject): GroupModules {
    const options = project.project.compilerOptions.get() as Fields;
    const resolves = moduleResolver(project);
    const kind: ModuleKindOf = (path, name) => this.#kind(path, name, options);
    return { kind, resolves, add: source => this.#add(project.ts, source, kind, resolves) };
  }

  // The module names that do not resolve, in the order of the names. When the settings of
  // two groups give one name two kinds, the name has one entry for each kind.
  list(): CallGraphUnresolvedModule[] {
    return [...this.#found.values()].sort((first, second) => first.name < second.name ? -1
      : first.name > second.name ? 1 : kinds.indexOf(first.kind) - kinds.indexOf(second.kind));
  }

  #kind(path: string, name: string, options: Readonly<Fields>): Kind | undefined {
    const local = localModuleName(path, name, this.#inventory, options);
    if (local !== undefined) return local.dataFile ? undefined : local.kind;
    if (name.startsWith('#')) return 'alias';
    return this.#packages.has(packageName(name)) ? 'snapshot-package' : 'external';
  }

  // Counts each load of a file whose module name does not resolve: an import, an export ... from, an import =, an
  // import type, a dynamic import with a literal name, or a require call with a literal name in a JavaScript file.
  #add(ts: typeof TsMorph.ts, source: TsMorph.ts.SourceFile, kind: ModuleKindOf,
    resolves: (name: TsMorph.ts.StringLiteralLike) => boolean): void {
    const path = snapshotPath(source.fileName);
    for (const { node, site: [loading] } of fileSites(ts, source)) {
      const name = compilerLoad(path, loading) ? moduleNameOf(ts, node) : undefined;
      const found = name === undefined || resolves(name) ? undefined : kind(path, name.text);
      if (name === undefined || found === undefined) continue;
      const key = found + ' ' + name.text;
      const entry = this.#found.get(key) ?? { name: name.text, kind: found, imports: 0 };
      entry.imports++;
      this.#found.set(key, entry);
    }
  }
}
