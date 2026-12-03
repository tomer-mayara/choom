import { posix } from 'node:path';
import type * as Yaml from 'yaml';
import type { CallGraphFiles, ReadFile } from './call-graph-files.ts';
import type { CallGraphPackage } from './generated/contracts.ts';
import { type Fields, object, text } from './record-checks.ts';
import type { PackageLinks } from './snapshot-project.ts';
import type { Picomatch } from './stage-4-graph-profile.ts';

// The packages of a snapshot (CR-006, tickets G3 and G5), from each package.json and
// pnpm-workspace.yaml of the inventory that the call graph reads: the package names of the
// snapshot, and the workspace members that the type checker of the call graph finds by
// their names. A snapshot holds no node_modules folder, so the call graph gives the type
// checker a link for each member in the node_modules folder of the folder of its
// workspace, as a package manager does. docs/design/app-a/pass-records.md gives the rules.

// The tools of the trusted checkout that read the workspaces: picomatch matches the
// patterns, and the YAML parser reads a pnpm-workspace.yaml.
export interface WorkspaceTools { picomatch: Picomatch; parseYaml: typeof Yaml.parse }
// A package.json that is a JSON object: its path, its folder and its fields.
interface Manifest { path: string; folder: string; fields: Fields }
// A package.json whose name a link can have: its folder, its name and its version field.
interface Named { folder: string; name: string; version: unknown }
// A workspace: the file that declares it, its folder and its patterns.
interface Workspace { file: string; folder: string; patterns: string[] }
// A link: the entry of the record, the folder of the link and the version field of the member.
interface Link { entry: CallGraphPackage; folder: string; version: unknown }

const named = (name: string) => (path: string): boolean => posix.basename(path) === name;
// A file in a node_modules folder is a file of an installed package, not of the project.
const inNodeModules = (path: string): boolean => path.split('/').includes('node_modules');
// A name that a link can have: name or @scope/name, without the part . or the part ..
const packageName = /^(?:@[^/\\]+\/)?[^@/\\][^/\\]*$/;
const linkName = (name: string): boolean => packageName.test(name) && !/(?:^|\/)\.\.?$/.test(name);
// The path of a folder from the folder of a workspace, as a pattern names it. . is the folder of the workspace.
const fromWorkspace = (workspace: string, folder: string): string =>
  posix.relative(posix.join('/', workspace), posix.join('/', folder)) || '.';
const byText = (first: string, second: string): number => first < second ? -1 : Number(first > second);

// The value of a text that the parse reads, or undefined for a text that it cannot read.
function parsed(source: string, parse: (source: string) => unknown): unknown {
  try {
    return parse(source);
  } catch {
    return undefined;
  }
}

// The workspace of a file whose value has a list of patterns: the texts of the list. No
// workspace when the value is not a list.
function declared(file: string, value: unknown): Workspace[] {
  return Array.isArray(value) ? [{ file, folder: posix.dirname(file), patterns: value.filter(text) }] : [];
}

// The matcher of a pattern without its ! and without a / at its end. A pattern that
// picomatch cannot read, such as an empty pattern, matches no folder.
function matcher(picomatch: Picomatch, pattern: string): (path: string) => boolean {
  try {
    return picomatch(pattern.replace(/\/+$/, ''), { dot: false });
  } catch {
    return () => false;
  }
}

// The members of a workspace: each folder of a named package.json whose path from the
// folder of the workspace matches a pattern and no pattern that starts with !.
function members(workspace: Workspace, packages: readonly Named[], picomatch: Picomatch): Named[] {
  const matchers = (removes: boolean): ((path: string) => boolean)[] => workspace.patterns
    .filter(pattern => pattern.startsWith('!') === removes).map(pattern => matcher(picomatch, removes ? pattern.slice(1) : pattern));
  const [adds, removes] = [matchers(false), matchers(true)];
  return packages.filter(({ folder }) => {
    const path = fromWorkspace(workspace.folder, folder);
    return adds.some(match => match(path)) && !removes.some(match => match(path));
  });
}

// The links without each link whose key also names another member folder.
function unique(links: readonly Link[], key: (link: Link) => string): Link[] {
  const folders = new Map<string, Set<string>>();
  for (const link of links) folders.set(key(link), (folders.get(key(link)) ?? new Set()).add(link.entry.path));
  return links.filter(link => folders.get(key(link))?.size === 1);
}

export class SnapshotPackages {
  readonly #manifests: Manifest[];
  readonly #links: Link[];

  // `inventory` holds the paths of the indexed files.
  constructor(files: CallGraphFiles, inventory: ReadonlySet<string>, tools: WorkspaceTools) {
    this.#manifests = files.texts(named('package.json')).flatMap(({ path, text: source }) => {
      const fields = parsed(source, JSON.parse);
      return object(fields) ? [{ path, folder: posix.dirname(path), fields }] : [];
    });
    const workspaces = this.#workspaces(files.texts(path => named('pnpm-workspace.yaml')(path) && !inNodeModules(path)),
      tools.parseYaml);
    this.#links = this.#memberLinks(workspaces, tools.picomatch, inventory);
  }

  // The package names of the snapshot: the name field of each package.json of the inventory
  // that is JSON and that the call graph reads.
  names(): Set<string> {
    return new Set(this.#manifests.flatMap(({ fields: { name } }) => text(name) ? [name] : []));
  }

  // The links that the snapshot project gives to the type checker.
  links(): PackageLinks {
    return new Map(this.#links.map(({ folder, entry }) => [folder, entry.path]));
  }

  // The links as the record lists them, in the order of the names, then of the files that declare the workspaces.
  list(): CallGraphPackage[] {
    return this.#links.map(({ entry }) => entry)
      .sort((first, second) => byText(first.name, second.name) || byText(first.workspace, second.workspace));
  }

  // The workspaces that the package.json files and the pnpm-workspace.yaml files outside the node_modules folders
  // declare: the workspaces field of a package.json, as a list or as the packages list of an object, and the packages
  // list of a pnpm-workspace.yaml.
  #workspaces(yamlFiles: readonly ReadFile[], parseYaml: WorkspaceTools['parseYaml']): Workspace[] {
    const packagesOf = (value: unknown): unknown => object(value) ? value.packages : value;
    return [
      ...this.#manifests.filter(({ path }) => !inNodeModules(path))
        .flatMap(({ path, fields: { workspaces } }) => declared(path, packagesOf(workspaces))),
      ...yamlFiles.flatMap(({ path, text: source }) => {
        const value = parsed(source, yaml => parseYaml(yaml, { logLevel: 'error' }) as unknown);
        return declared(path, object(value) ? value.packages : undefined);
      }),
    ];
  }

  // The link of each member of each workspace, in the node_modules folder of the folder of the workspace. These
  // members get no link: a member whose name is not a package name, two members with one name that would get a link in
  // one folder, a member whose link folder the snapshot holds, and two members in different folders with one name and
  // one version, which TypeScript takes for one package.
  #memberLinks(workspaces: readonly Workspace[], picomatch: Picomatch, inventory: ReadonlySet<string>): Link[] {
    const packages = this.#manifests.flatMap(({ path, folder, fields: { name, version } }): Named[] =>
      !inNodeModules(path) && text(name) && linkName(name) ? [{ folder, name, version }] : []);
    const links = workspaces.flatMap(workspace => members(workspace, packages, picomatch).map(({ folder, name, version }) =>
      ({ entry: { name, path: folder, workspace: workspace.file }, folder: posix.join(workspace.folder, 'node_modules', name),
        version })));
    const paths = [...inventory];
    const held = (folder: string): boolean => paths.some(path => path === folder || path.startsWith(folder + '/'));
    return unique(unique(links, link => link.folder).filter(link => !held(link.folder)),
      ({ entry, version }) => typeof version === 'string' ? JSON.stringify([entry.name, version]) : entry.path);
  }
}
