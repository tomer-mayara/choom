import type * as TsMorph from 'ts-morph';
import { settingsGroups } from './compiler-settings.ts';
import type { ComponentModelFile, ComponentScopeFile, SurfaceComponent, SurfaceExportRoute, SurfaceInventory, SurfaceMember,
  SurfaceSkippedFile } from './generated/contracts.ts';
import { surfaceLimits } from './interfaces-limits.ts';
import { FileMembers, type FoundDeclaration } from './interfaces-members.ts';
import { ExportRoutes, type FoundRoute } from './interfaces-routes.ts';
import { counted } from './pass-packet-problems.ts';
import { PassSources } from './pass-sources.ts';
import { assert, type Fields } from './record-checks.ts';
import { type DeclarationName, DeclarationNames } from './snapshot-declarations.ts';
import { type ProjectTools, virtualRoot } from './snapshot-project.ts';
import { type Checking, referenceProgram } from './snapshot-references.ts';
import type { InventoryFile, SnapshotFiles } from './stage-1-settings.ts';
import { queryProject } from './stage-4-references.ts';

// The surface inventory of the interface pass (CR-006, ticket I1), which interfaces collect
// saves as surface.json. For each component of the published component model, it lists each
// member that code outside the component can name: each top-level declaration of a file of
// the component that has an export route (interfaces-routes.ts), and each declaration that
// it holds (interfaces-members.ts). It has no usage data. The inventory reads the
// JavaScript and TypeScript files that a component owns, less the files with the Stage 1 role
// tests. Files with the same compiler settings are one group with its own type checker, as in
// the call graph. docs/design/app-a/pass-records.md gives the fields.

// What the inventory reads: ts-morph from the trusted checkout, the inventory files in the
// snapshot folder, the registered settings record, and the checked bytes of an indexed file.
export interface SurfaceSources { tsMorph: ProjectTools; snapshot: SnapshotFiles; settings: Fields; bytes(file: InventoryFile): Buffer }
// The fields of the inventory that name the attempt, the snapshot, the component model and the type checker.
export type SurfaceHeader = Pick<SurfaceInventory, 'attemptId' | 'snapshotRef' | 'componentModelRef' | 'componentModelSha256' | 'tool'>;
// What the component pass gives: the components of the model in its order, the owner of each
// file in the model, and the Stage 1 roles of each file in the scope list.
export interface SurfaceScope {
  components: readonly { id: string }[];
  owners: readonly Pick<ComponentModelFile, 'path' | 'owner'>[];
  roles: readonly Pick<ComponentScopeFile, 'path' | 'roles'>[];
}
// The declarations and the routes of one file that the inventory read.
interface ReadFile { declarations: FoundDeclaration[]; routes: FoundRoute[] }
// The program of one group of compiler settings: its type checker, the names of its declarations, and the syntax tree of each
// file of the group that the inventory reads.
export interface SurfaceProgram { checking: Checking; names: DeclarationNames; files: { file: InventoryFile; source: TsMorph.ts.SourceFile }[] }

const identity = ({ path, symbol }: Pick<DeclarationName, 'path' | 'symbol'>): string => `${path}#${symbol}`;
const byText = (first: string, second: string): number => first < second ? -1 : Number(first > second);
const byRoute = (first: SurfaceExportRoute, second: SurfaceExportRoute): number =>
  byText(first.path, second.path) || byText(first.name, second.name);

// The programs of the files that the inventory reads, in the order of the paths: one type checker for each group of compiler
// settings, as in the call graph. The type checker can read the other files of the snapshot to resolve the module names, but
// it does not see a file that is not UTF-8 text or that is larger than 2 MiB. Check 10 of interfaces check reads the types of
// the declarations with the same programs (ticket D2). The generator makes one program at a time.
export function* surfacePrograms(sources: SurfaceSources, files: readonly InventoryFile[]): Generator<SurfaceProgram> {
  const { tsMorph, snapshot, settings } = sources;
  const reader = new PassSources(file => sources.bytes(file));
  const sorted = [...files].sort((first, second) => byText(first.path, second.path));
  for (const [id, group] of settingsGroups(settings, sorted)) {
    const project = queryProject(snapshot, group.settings, tsMorph, group.files.map(file => file.path),
      { unread: file => reader.unread(file) });
    const program = referenceProgram(project);
    yield { checking: { ts: tsMorph.ts, checker: program.getTypeChecker() }, names: new DeclarationNames(tsMorph.ts),
      files: group.files.map(file => {
        const source = program.getSourceFile(virtualRoot + '/' + file.path);
        assert(source, 'The program of the group ' + id + ' does not hold ' + file.path + '.');
        return { file, source };
      }) };
  }
}

// One member from its declarations. The member is protected when each declaration is
// protected, and static when each declaration is a static member of a class.
function member(found: readonly FoundDeclaration[], exportRoutes: readonly SurfaceExportRoute[]): SurfaceMember {
  const { path, symbol, member: name } = (found[0] as FoundDeclaration).name;
  return { id: identity({ path, symbol }) + (name === null ? '' : '.' + name), path, symbol, member: name,
    visibility: found.every(item => item.protected) ? 'protected' : 'public', static: found.every(item => item.static),
    declarations: found.map(item => item.declaration), exportRoutes: [...exportRoutes] };
}

// The members of one file: each top-level declaration with an export route, in the order of its
// first declaration, and after it each declaration that it holds, in the order of its first
// declaration. The declarations of one name are one member. The key of the top-level
// declaration is null, so that a member whose name is an empty text stays a member of its own.
function fileMembers(declarations: readonly FoundDeclaration[], routes: ReadonlyMap<string, SurfaceExportRoute[]>): SurfaceMember[] {
  const symbols = new Map<string, Map<string | null, FoundDeclaration[]>>();
  for (const found of declarations) {
    const names = symbols.get(found.name.symbol) ?? new Map<string | null, FoundDeclaration[]>();
    symbols.set(found.name.symbol, names);
    names.set(found.name.member, [...names.get(found.name.member) ?? [], found]);
  }
  return [...symbols.values()].flatMap(names => {
    const top = names.get(null);
    const exportRoutes = top === undefined ? undefined : routes.get(identity((top[0] as FoundDeclaration).name));
    if (top === undefined || exportRoutes === undefined) return [];
    return [member(top, exportRoutes), ...[...names].filter(([key]) => key !== null).map(([, found]) => member(found, exportRoutes))];
  });
}

export class SurfaceBuilder {
  readonly #sources: SurfaceSources;
  readonly #memberLimit: number;

  // The inventory holds at most `memberLimit` members.
  constructor(sources: SurfaceSources, memberLimit = 100_000) {
    this.#sources = sources;
    this.#memberLimit = memberLimit;
  }

  // The inventory of the components. A file that a component owns and that is not UTF-8 text or
  // that is larger than 2 MiB is in skipped. Refuses an inventory with more members than the limit.
  inventory(header: SurfaceHeader, scope: SurfaceScope): SurfaceInventory {
    const reader = new PassSources(file => this.#sources.bytes(file));
    const tests = new Set(scope.roles.filter(file => file.roles.includes('tests')).map(file => file.path));
    const owners = new Map(scope.owners.map(({ path, owner }) => [path, owner]));
    const read = new Map<string, InventoryFile[]>(scope.components.map(({ id }) => [id, []]));
    const skipped: SurfaceSkippedFile[] = [];
    for (const file of reader.files(this.#sources.snapshot.files)) {
      const owner = owners.get(file.path);
      const files = owner === null || owner === undefined || tests.has(file.path) ? undefined : read.get(owner);
      const reason = files === undefined ? undefined : reader.unread(file);
      if (reason !== undefined) skipped.push({ path: file.path, reason });
      else files?.push(file);
    }
    const found = this.#read(read);
    return { formatVersion: 1, ...header, components: this.#components(read, found), skipped,
      limits: surfaceLimits(this.#memberLimit) };
  }

  // Reads the files of the components with the programs of the inventory (surfacePrograms).
  #read(read: ReadonlyMap<string, InventoryFile[]>): Map<string, ReadFile> {
    const component = new Map<string, ReadonlySet<string>>();
    for (const files of read.values()) {
      const paths = new Set(files.map(file => file.path));
      for (const path of paths) component.set(path, paths);
    }
    const found = new Map<string, ReadFile>();
    for (const { checking, names, files } of surfacePrograms(this.#sources, [...read.values()].flat())) {
      const routes = new ExportRoutes(checking, names);
      for (const { file, source } of files) found.set(file.path, { declarations: new FileMembers(checking.ts, names, source).declarations(),
        routes: routes.of(source, component.get(file.path) as ReadonlySet<string>) });
    }
    return found;
  }

  // The components in the order of the model, each with the files that the inventory read and
  // their members, in the order of the paths. The routes of a top-level declaration can come
  // from each file of its component.
  #components(read: ReadonlyMap<string, InventoryFile[]>, found: ReadonlyMap<string, ReadFile>): SurfaceComponent[] {
    const routes = new Map<string, SurfaceExportRoute[]>();
    for (const { routes: fileRoutes } of found.values())
      for (const { name, route } of fileRoutes) routes.set(identity(name), [...routes.get(identity(name)) ?? [], route]);
    for (const list of routes.values()) list.sort(byRoute);
    let members = 0;
    const limit = this.#memberLimit.toLocaleString('en-US');
    return [...read].map(([id, files]) => {
      const component = { id, files: files.map(file => file.path),
        members: files.flatMap(file => fileMembers((found.get(file.path) as ReadFile).declarations, routes)) };
      members += component.members.length;
      assert(members <= this.#memberLimit, `The surface inventory has more than ${limit} members, so interfaces collect saves no record.`);
      return component;
    });
  }
}

// The line of interfaces collect for the inventory that it saved at `path`.
export function savedMessage(path: string, surface: SurfaceInventory): string {
  const members = surface.components.reduce((total, component) => total + component.members.length, 0);
  return `Saved ${path} with ${counted(members, 'member')} of ${counted(surface.components.length, 'component')} and ` +
    `${counted(surface.skipped.length, 'skipped file')}.`;
}
