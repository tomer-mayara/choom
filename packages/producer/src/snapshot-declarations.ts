import type * as TsMorph from 'ts-morph';
import { topLevelNames } from './snapshot-exports.ts';
import { snapshotPath, virtualRoot } from './snapshot-project.ts';

// The names of the declarations of the snapshot files of one program (CR-006). A name has
// the file, the top-level declaration that holds the declaration, and the path of the
// declaration in it: InvoiceStore and save for the method save of the class InvoiceStore.
// The call graph (pass 4) names the target of an edge with these names, and the surface
// inventory (pass 3) names a member with them, so that the comparison finds the member of
// each edge. Ticket I1 moved this rule out of the call graph, so that both passes use one
// rule and the interface pass imports no module of the call graph.
// docs/design/app-a/pass-records.md gives the rule (the field to of an edge).
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;

// The name of a declaration: its file, its top-level declaration, and the path of the
// declaration in the top-level declaration, or null for the top-level declaration itself.
export interface DeclarationName { path: string; symbol: string; member: string | null }

// The text of the name of a declaration: a name, a private name, a string or a number, also
// in brackets, such as ['save']. Undefined for another name, such as [KEY].
function nameText(ts: Ts, name: Node | undefined): string | undefined {
  const inBrackets = name !== undefined && ts.isComputedPropertyName(name);
  const text = inBrackets ? name.expression : name;
  if (text === undefined) return undefined;
  if (ts.isStringLiteralLike(text) || ts.isNumericLiteral(text)) return text.text;
  return !inBrackets && (ts.isIdentifier(text) || ts.isPrivateIdentifier(text)) ? text.text : undefined;
}

// Whether a declaration between a top-level declaration and a member adds its name to the
// path of the member: a class, an interface, an enum, a namespace, a type alias, a variable
// or a property. A function, a method, a class expression, and a type or an object without
// a name, add no name.
function inPath(ts: Ts, node: Node): node is TsMorph.ts.NamedDeclaration {
  return ts.isClassDeclaration(node) || ts.isInterfaceDeclaration(node) || ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isVariableDeclaration(node) ||
    ts.isPropertyAssignment(node) || ts.isPropertyDeclaration(node) || ts.isPropertySignature(node);
}

// The names of the declarations of the snapshot files of one program: each top-level
// declaration, and each member that a top-level declaration holds.
export class DeclarationNames {
  readonly #ts: Ts;
  readonly #names = new Map<SourceFile, Set<Node>>();

  constructor(ts: Ts) {
    this.#ts = ts;
  }

  // The name of a declaration of a snapshot file, or undefined for another declaration.
  // A member has the top-level declaration that holds it, and its path in that declaration:
  // its name after the names of the declarations between them that inPath accepts. A
  // member with a name in its path that is not a text has no name.
  of(declaration: Node): DeclarationName | undefined {
    const source = declaration.getSourceFile();
    if (!source.fileName.startsWith(virtualRoot + '/')) return undefined;
    const path = snapshotPath(source.fileName);
    const top = this.#topLevelName(declaration);
    if (top !== undefined) return { path, symbol: top, member: null };
    const ts = this.#ts;
    const names = [nameText(ts, ts.getNameOfDeclaration(declaration as TsMorph.ts.Declaration))];
    for (let holder = declaration.parent; holder !== undefined; holder = holder.parent) {
      const symbol = this.#topLevelName(holder);
      if (symbol !== undefined) return names.includes(undefined) ? undefined : { path, symbol, member: names.join('.') };
      if (inPath(ts, holder)) names.unshift(nameText(ts, holder.name));
    }
    return undefined;
  }

  // The name of a top-level declaration, or undefined for another node. An anonymous
  // default export is default, and export = of an expression is export=.
  #topLevelName(node: Node): string | undefined {
    const ts = this.#ts;
    const source = node.getSourceFile();
    if (node.parent === source && ts.isExportAssignment(node)) return node.isExportEquals ? 'export=' : 'default';
    if (node.parent === source && (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name === undefined)
      return 'default';
    const name = ts.getNameOfDeclaration(node as TsMorph.ts.Declaration);
    return name !== undefined && ts.isIdentifier(name) && this.#topLevel(source).has(name) ? name.text : undefined;
  }

  #topLevel(source: SourceFile): Set<Node> {
    const names = this.#names.get(source) ?? new Set(topLevelNames(this.#ts, source));
    this.#names.set(source, names);
    return names;
  }
}
