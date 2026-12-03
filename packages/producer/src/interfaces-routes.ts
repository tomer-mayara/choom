import type * as TsMorph from 'ts-morph';
import type { SurfaceExportRoute } from './generated/contracts.ts';
import type { DeclarationName, DeclarationNames } from './snapshot-declarations.ts';
import { snapshotPath } from './snapshot-project.ts';
import { type Checking, declared } from './snapshot-references.ts';

// The export routes of the surface inventory (CR-006, ticket I1). An export route is a file of
// a component that exports a top-level declaration of a file of the same component, with the
// export name. The type checker of the snapshot project gives the exports of each file: it
// follows a renamed export, an export list, a default export, export * from and
// export { } from. A route goes only through the files of the component that the inventory
// reads: the walk follows each step of the export to the declaration, and a step through
// another file must stay in the component. A name that export * as gives names a module, and
// a CommonJS export names no top-level declaration, so they give no route. The module reads
// and writes no file. docs/design/app-a/pass-records.md gives the rules.
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type TsSymbol = TsMorph.ts.Symbol;

// A route of a file, and the top-level declaration that it exports.
export interface FoundRoute { name: DeclarationName; route: SurfaceExportRoute }
// The step of a walk: the files and the export names that it saw, and the paths of the files of the component.
interface Walk { component: ReadonlySet<string>; seen: Set<string> }

const sameName = (first: DeclarationName | undefined, second: DeclarationName): boolean =>
  first !== undefined && first.path === second.path && first.symbol === second.symbol && first.member === second.member;

export class ExportRoutes {
  readonly #checking: Checking;
  readonly #names: DeclarationNames;
  // The export names of each module, and the top-level declaration that each names.
  readonly #exports = new Map<TsSymbol, Map<string, DeclarationName | undefined>>();

  // `names` names the declarations of the program of `checking`.
  constructor(checking: Checking, names: DeclarationNames) {
    this.#checking = checking;
    this.#names = names;
  }

  // The routes of a file of a component, in the order of the type checker. `component` has the
  // paths of the files of the component that the inventory reads.
  of(source: SourceFile, component: ReadonlySet<string>): FoundRoute[] {
    const module = this.#checking.checker.getSymbolAtLocation(source);
    if (module === undefined) return [];
    const path = snapshotPath(source.fileName);
    return [...this.#exported(module)].flatMap(([name, target]) => target !== undefined && component.has(target.path) &&
      this.#reaches(source, name, target, { component, seen: new Set() }) ? [{ name: target, route: { path, name } }] : []);
  }

  // The export names of a module and the top-level declaration that each names, or undefined
  // for another declaration. A module with export = exports only that name.
  #exported(module: TsSymbol): Map<string, DeclarationName | undefined> {
    const known = this.#exports.get(module);
    if (known !== undefined) return known;
    const { ts, checker } = this.#checking;
    const exportEquals = module.exports?.get(ts.escapeLeadingUnderscores('export='));
    const symbols: [string, TsSymbol][] = exportEquals !== undefined ? [['export=', exportEquals]]
      : checker.getExportsOfModule(module).map(symbol => [symbol.name, symbol]);
    const exported = new Map(symbols.map(([name, symbol]) => [name, this.#topLevel(symbol)]));
    this.#exports.set(module, exported);
    return exported;
  }

  // The top-level declaration that an export names: the name of the first declaration of the
  // declared symbol that has a name, as the call graph names the target of an edge. Undefined
  // when that name is a member, or when no declaration has a name.
  #topLevel(symbol: TsSymbol): DeclarationName | undefined {
    for (const declaration of declared(this.#checking, symbol)?.declarations ?? []) {
      const name = this.#names.of(declaration);
      if (name !== undefined) return name.member === null ? name : undefined;
    }
    return undefined;
  }

  // Whether the export `name` of a file reaches the declaration only through files of the component.
  #reaches(source: SourceFile, name: string, target: DeclarationName, walk: Walk): boolean {
    const { ts, checker } = this.#checking;
    const key = snapshotPath(source.fileName) + '#' + name;
    if (!walk.component.has(snapshotPath(source.fileName)) || walk.seen.has(key)) return false;
    walk.seen.add(key);
    const own = checker.getSymbolAtLocation(source)?.exports?.get(ts.escapeLeadingUnderscores(name));
    if (own === undefined) return this.#throughStar(source, name, target, walk);
    if ((own.flags & ts.SymbolFlags.Alias) === 0) return sameName(this.#topLevel(own), target);
    return (own.declarations ?? []).some(declaration => this.#throughAlias(declaration, target, walk));
  }

  // Whether a name that a file gets from export * from reaches the declaration through one of
  // its modules. export * from does not give the default export.
  #throughStar(source: SourceFile, name: string, target: DeclarationName, walk: Walk): boolean {
    const ts = this.#checking.ts;
    return name !== 'default' && source.statements.some(statement => ts.isExportDeclaration(statement) &&
      statement.exportClause === undefined && statement.moduleSpecifier !== undefined &&
      this.#throughModule(statement.moduleSpecifier, name, target, walk, true));
  }

  // Whether the export of an export list entry, an export list entry with a module, or a
  // default export or export = of a name reaches the declaration.
  #throughAlias(declaration: Node, target: DeclarationName, walk: Walk): boolean {
    const { ts, checker } = this.#checking;
    if (ts.isExportSpecifier(declaration)) {
      const { moduleSpecifier } = declaration.parent.parent;
      const local = (declaration.propertyName ?? declaration.name).text;
      return moduleSpecifier !== undefined ? this.#throughModule(moduleSpecifier, local, target, walk)
        : this.#throughLocal(checker.getExportSpecifierLocalTargetSymbol(declaration), target, walk);
    }
    return ts.isExportAssignment(declaration) && ts.isIdentifier(declaration.expression) &&
      this.#throughLocal(checker.getSymbolAtLocation(declaration.expression), target, walk);
  }

  // Whether a local name of a file reaches the declaration: a declaration of the file, or the
  // name of an import, which reaches the declaration through its module. A namespace import
  // names a module, so it reaches no top-level declaration.
  #throughLocal(local: TsSymbol | undefined, target: DeclarationName, walk: Walk): boolean {
    const ts = this.#checking.ts;
    if (local === undefined) return false;
    if ((local.flags & ts.SymbolFlags.Alias) === 0) return sameName(this.#topLevel(local), target);
    const [declaration] = local.declarations ?? [];
    if (declaration === undefined) return false;
    if (ts.isImportSpecifier(declaration)) return this.#throughModule(declaration.parent.parent.parent.moduleSpecifier,
      (declaration.propertyName ?? declaration.name).text, target, walk);
    if (ts.isImportClause(declaration)) return this.#throughModule(declaration.parent.moduleSpecifier, 'default', target, walk);
    return ts.isImportEqualsDeclaration(declaration) && ts.isExternalModuleReference(declaration.moduleReference) &&
      this.#throughModule(declaration.moduleReference.expression, 'export=', target, walk);
  }

  // Whether the export `name` of the module of a module name reaches the declaration. With
  // `star`, the export must name the declaration, because export * from gives only such names.
  #throughModule(specifier: Node, name: string, target: DeclarationName, walk: Walk, star = false): boolean {
    const { ts, checker } = this.#checking;
    const module = checker.getSymbolAtLocation(specifier);
    const file = module?.valueDeclaration;
    if (module === undefined || file === undefined || !ts.isSourceFile(file)) return false;
    return (!star || sameName(this.#exported(module).get(name), target)) && this.#reaches(file, name, target, walk);
  }
}
