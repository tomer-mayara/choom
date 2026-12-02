import type * as TsMorph from 'ts-morph';
import { CallerFile, leftmost, literal } from './call-graph-caller.ts';
import { CallGraphFiles } from './call-graph-files.ts';
import { type CallGraphLimits, callGraphLimits } from './call-graph-limits.ts';
import { ModuleNames } from './call-graph-modules.ts';
import { SnapshotPackages, type WorkspaceTools } from './call-graph-packages.ts';
import { type FileCallSites, FileSites, SiteList } from './call-graph-sites.ts';
import { settingsGroups } from './compiler-settings.ts';
import type { CallGraph, CallGraphEdge, CallGraphGroup, CallGraphTarget } from './generated/contracts.ts';
import { assert, type Fields } from './record-checks.ts';
import { DeclarationNames } from './snapshot-declarations.ts';
import { type PassView, type ProjectTools, virtualRoot } from './snapshot-project.ts';
import { type Checking, declared, destructuring, referenceProgram, siteName, siteOf, symbolAt } from './snapshot-references.ts';
import type { InventoryFile, SnapshotFiles } from './stage-1-settings.ts';
import { queryProject } from './stage-4-references.ts';

// The call graph of a snapshot (CR-006, pass 4), which call-graph collect saves as
// call-graph.json. No LLM takes part. Each JavaScript and TypeScript file of the
// inventory that the pass reads gets the compiler settings of the settings record. The
// files with the same settings are one group with its own type checker. An edge goes
// from the name at a use site to the declaration of another snapshot file that the type
// checker binds the name to: a top-level declaration, or a member that a top-level
// declaration holds. snapshot-declarations.ts names the target, as the surface inventory
// names a member. The record also counts the call sites of each file, lists the call sites
// that the type checker cannot bind, the module names that do not resolve, the links of the
// workspace members and the files that the call graph did not read.
// docs/design/app-a/pass-records.md gives the fields.
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type TsSymbol = TsMorph.ts.Symbol;
type Edge = Omit<CallGraphEdge, 'id'>;

// What the call graph reads: ts-morph, picomatch and the YAML parser from the trusted
// checkout, the inventory files in the snapshot folder, the registered settings record, and
// the checked bytes of an indexed file.
export interface CallGraphSources extends WorkspaceTools {
  tsMorph: ProjectTools;
  snapshot: SnapshotFiles;
  settings: Fields;
  bytes(file: InventoryFile): Buffer;
}
// The fields of the call graph that name the attempt, the snapshot and the type checker.
export type CallGraphHeader = Pick<CallGraph, 'attemptId' | 'snapshotRef' | 'tool'>;
// The edges and the call sites of one file of a group.
interface FileGraph { path: string; edges: Edge[]; sites: FileCallSites }

const defaultLimits: CallGraphLimits = { edges: 100_000, unboundSites: 2_000 };

// The edges of one file of a group, in source order.
class FileEdges {
  readonly #checking: Checking;
  readonly #source: SourceFile;
  readonly #group: string;
  readonly #targets: DeclarationNames;
  readonly #caller: CallerFile;
  readonly #found: { offset: number; edge: Edge }[] = [];

  constructor(checking: Checking, source: SourceFile, group: string, targets: DeclarationNames) {
    this.#checking = checking;
    this.#source = source;
    this.#group = group;
    this.#targets = targets;
    this.#caller = new CallerFile(checking, source);
  }

  edges(): Edge[] {
    const { ts } = this.#checking;
    const visit = (node: Node): void => {
      if (this.#destructuring(node, visit)) return;
      const name = siteName(ts, node);
      if (name !== undefined) this.#use(name);
      ts.forEachChild(node, visit);
    };
    visit(this.#source);
    return this.#found.sort((first, second) => first.offset - second.offset).map(({ edge }) => edge);
  }

  // A binding element that takes a declaration or a member from an object, such as a
  // module object or a value: one value edge at its property name. Its default value is
  // visited, its names are not. False for another node.
  #destructuring(node: Node, visit: (node: Node) => void): boolean {
    const { ts } = this.#checking;
    const found = destructuring(this.#checking, node);
    if (found === undefined || !ts.isBindingElement(node)) return false;
    const to = this.#target(found.taken);
    if (to !== undefined) this.#add(node.propertyName ?? node.name, 'value', to, this.#caller.writtenModule(node, true));
    if (node.initializer !== undefined) visit(node.initializer);
    return true;
  }

  // A name that the type checker binds to a top-level declaration or a member of another
  // file. The site has an edge unless it is the declaration itself, or the name of an
  // import or an export, which is a route and not a use.
  #use(name: Node & { text: string }): void {
    const { ts } = this.#checking;
    const symbol = declared(this.#checking, symbolAt(this.#checking, name));
    const to = this.#target(symbol);
    if (to === undefined || symbol?.declarations?.some(item => ts.getNameOfDeclaration(item) === name)) return;
    const site = siteOf(this.#checking, this.#source, name);
    if (site === undefined || site.kind === 'import' || site.kind === 're-export') return;
    this.#add(name, site.kind, to, this.#writtenPath(site.node));
  }

  // The target of the first declaration of a symbol that has one, or undefined when no
  // declaration has a target or when that declaration is in this file.
  #target(symbol: TsSymbol | undefined): CallGraphTarget | undefined {
    for (const declaration of symbol?.declarations ?? []) {
      const target = this.#targets.of(declaration);
      if (target !== undefined) return declaration.getSourceFile() === this.#source ? undefined : target;
    }
    return undefined;
  }

  #add(name: Node, kind: CallGraphEdge['kind'], to: CallGraphTarget, writtenPath: string | null): void {
    this.#found.push({ offset: name.getStart(this.#source),
      edge: { group: this.#group, kind, from: this.#caller.site(name), to, writtenPath } });
  }

  // The module name, as this file writes it, of the import that gives a name expression
  // its name: the import type that holds it, the import that gives the value of the
  // destructuring whose property it names, else the import of its first name. Null when
  // no import of this file gives the name.
  #writtenPath(expression: Node): string | null {
    const { ts } = this.#checking;
    let top = expression;
    while (ts.isQualifiedName(top.parent)) top = top.parent;
    const holder = top.parent;
    if (ts.isImportTypeNode(holder) && holder.qualifier === top)
      return ts.isLiteralTypeNode(holder.argument) ? literal(ts, holder.argument.literal) : null;
    if (ts.isBindingElement(holder) && holder.propertyName === top) return this.#caller.writtenModule(holder, true);
    return this.#caller.nameModule(leftmost(ts, top), true);
  }
}

// Makes the call graph of the JavaScript and TypeScript files of a snapshot. The record
// holds at most `limits.edges` edges, and `limits.unboundSites` unbound call sites of each reason.
export class CallGraphBuilder {
  readonly #sources: CallGraphSources;
  readonly #limits: CallGraphLimits;

  constructor(sources: CallGraphSources, limits = defaultLimits) {
    this.#sources = sources;
    this.#limits = limits;
  }

  graph(header: CallGraphHeader): CallGraph {
    const { tsMorph, snapshot } = this.#sources;
    const files = new CallGraphFiles(snapshot.files, file => this.#sources.bytes(file));
    const scope = files.scope();
    const groups = settingsGroups(this.#sources.settings, scope);
    const inventory = new Set(snapshot.files.filter(file => file.kind === 'file').map(file => file.path));
    const packages = new SnapshotPackages(files, inventory, this.#sources);
    const modules = new ModuleNames(inventory, packages.names());
    // The type checker does not see a file that the call graph does not read, and it finds a workspace member by its name.
    const view: PassView = { unread: file => files.unread(file), links: packages.links() };
    const found = new Map<string, FileGraph>();
    for (const [id, group] of groups) {
      const project = queryProject(snapshot, group.settings, tsMorph, group.files.map(file => file.path), view);
      const program = referenceProgram(project);
      const checking: Checking = { ts: tsMorph.ts, checker: program.getTypeChecker() };
      const targets = new DeclarationNames(tsMorph.ts);
      const names = modules.of(project);
      for (const file of group.files) {
        const source = program.getSourceFile(virtualRoot + '/' + file.path);
        assert(source, 'The program of the group ' + id + ' does not hold ' + file.path + '.');
        names.add(source);
        found.set(file.path, { path: file.path, edges: new FileEdges(checking, source, id, targets).edges(),
          sites: new FileSites(checking, source, id, names).sites() });
      }
    }
    return { formatVersion: 1, ...header,
      groups: [...groups].map(([id, group]): CallGraphGroup =>
        ({ id, compilerSettingsRef: group.settings.ref, files: group.files.map(file => file.path) })),
      ...this.#lists(header.attemptId, scope.map(file => found.get(file.path) as FileGraph)),
      unresolvedModules: modules.list(), packages: packages.list(), skipped: files.skipped(), limits: callGraphLimits(this.#limits) };
  }

  // The edges and the call sites of the files in path order, in the limits of size of the record.
  #lists(attemptId: string, files: readonly FileGraph[]):
    Pick<CallGraph, 'edges' | 'omittedEdges' | 'coverage' | 'unbound' | 'unboundCounts'> {
    const all = files.flatMap(file => file.edges);
    const edges = all.slice(0, this.#limits.edges)
      .map((edge, index): CallGraphEdge => ({ id: `${attemptId}-edge-${index + 1}`, ...edge }));
    const sites = new SiteList(attemptId, this.#limits.unboundSites);
    for (const file of files) sites.add(file.path, file.sites);
    return { edges, omittedEdges: all.length - edges.length, ...sites.fields() };
  }
}

const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

// The message of call-graph collect for the call graph that it saved at `path`: one line,
// and a second line when the record omits edges.
export function savedMessage(path: string, graph: CallGraph): string {
  const sum = (field: 'callSites' | 'unbound'): number => graph.coverage.reduce((total, file) => total + file[field], 0);
  const saved = `Saved ${path} with ${counted(graph.groups.length, 'compiler group')}, ${counted(graph.edges.length, 'edge')}, ` +
    `${counted(sum('callSites'), 'call site')}, ${counted(sum('unbound'), 'unbound call site')} and ` +
    `${counted(graph.skipped.length, 'skipped file')}.`;
  return graph.omittedEdges === 0 ? saved : saved + '\nThe record omits ' + counted(graph.omittedEdges, 'edge') +
    ' after the first ' + graph.edges.length.toLocaleString('en-US') + '.';
}
