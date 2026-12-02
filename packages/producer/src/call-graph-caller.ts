import type * as TsMorph from 'ts-morph';
import type { CallGraphSite } from './generated/contracts.ts';
import { namedSourceContext } from './resource-access-calls.ts';
import { localDeclaration, sourcePosition } from './snapshot-exports.ts';
import { snapshotPath } from './snapshot-project.ts';
import { type Checking, symbolAt } from './snapshot-references.ts';

// The caller side of the call graph (CR-006, pass 4) in one file of a group: the site of
// a node, with the top-level declaration and the function or the method that hold it, and
// the module name of the import that gives a name. The edges and the unbound call sites
// use it.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;

type StringLiteralLike = TsMorph.ts.StringLiteralLike;

const literalNode = (ts: Ts, node: Node | undefined): StringLiteralLike | undefined =>
  node !== undefined && ts.isStringLiteralLike(node) ? node : undefined;
export const literal = (ts: Ts, node: Node | undefined): string | null => literalNode(ts, node)?.text ?? null;

// The first name of a name expression: billing for billing.createInvoice.
export function leftmost(ts: Ts, expression: Node): Node {
  let current = expression;
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current) || ts.isQualifiedName(current))
    current = ts.isQualifiedName(current) ? current.left : current.expression;
  return current;
}

// The import, the export ... from, the import = or the variable declaration that declares
// a name, through the parts of an import clause or an export list and the patterns of a
// destructuring.
function declaringNode(ts: Ts, declaration: Node): Node {
  let current = declaration;
  while (ts.isImportSpecifier(current) || ts.isNamedImports(current) || ts.isNamespaceImport(current) || ts.isImportClause(current) ||
    ts.isExportSpecifier(current) || ts.isNamedExports(current) || ts.isNamespaceExport(current) ||
    ts.isBindingElement(current) || ts.isObjectBindingPattern(current) || ts.isArrayBindingPattern(current)) current = current.parent;
  return current;
}

// The module name of a require call or a dynamic import that gives a value, through await,
// parentheses and a member access, or undefined for another value.
function loadedModule(ts: Ts, value: Node): StringLiteralLike | undefined {
  let current = value;
  while (ts.isAwaitExpression(current) || ts.isParenthesizedExpression(current) || ts.isPropertyAccessExpression(current))
    current = current.expression;
  if (!ts.isCallExpression(current)) return undefined;
  const callee = current.expression;
  return callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')
    ? literalNode(ts, current.arguments[0]) : undefined;
}

// The module name, as its file writes it, of the import, the export ... from, the import =
// or the JavaScript require that declares a name, or of the require call or the dynamic
// import that gives a variable its value. Undefined for another declaration, such as an
// export list entry without a module name.
export function declaredModule(ts: Ts, declaration: Node): StringLiteralLike | undefined {
  const holder = declaringNode(ts, declaration);
  if (ts.isImportDeclaration(holder) || ts.isExportDeclaration(holder)) return literalNode(ts, holder.moduleSpecifier);
  if (ts.isImportEqualsDeclaration(holder))
    return ts.isExternalModuleReference(holder.moduleReference) ? literalNode(ts, holder.moduleReference.expression) : undefined;
  return ts.isVariableDeclaration(holder) && holder.initializer !== undefined ? loadedModule(ts, holder.initializer) : undefined;
}

export class CallerFile {
  readonly #checking: Checking;
  readonly #source: TsMorph.ts.SourceFile;

  constructor(checking: Checking, source: TsMorph.ts.SourceFile) {
    this.#checking = checking;
    this.#source = source;
  }

  // The site of a node: the path of the file, the top-level declaration and the nearest
  // function or method with a name that hold the node, and the range of the node.
  site(node: Node): CallGraphSite {
    const source = this.#source;
    return { path: snapshotPath(source.fileName), symbol: this.#holder(node),
      declaration: namedSourceContext(this.#checking.ts, node),
      start: sourcePosition(source, node.getStart(source)), end: sourcePosition(source, node.end) };
  }

  // The module name of the import of this file that declares a name, or null.
  nameModule(name: Node, follow: boolean): string | null {
    const declaration = this.#checking.ts.isIdentifier(name) ? symbolAt(this.#checking, name)?.declarations?.[0] : undefined;
    return declaration !== undefined && declaration.getSourceFile() === this.#source ? this.writtenModule(declaration, follow) : null;
  }

  // The module name of the import, the import = or the JavaScript require that declares a
  // name of this file, or of the require call or the dynamic import that gives a variable
  // its value. With `follow`, a variable whose value is a name takes one step to the import
  // of that name, such as billing in const { createInvoice } = billing. Null otherwise.
  writtenModule(declaration: Node, follow: boolean): string | null {
    const { ts } = this.#checking;
    const module = declaredModule(ts, declaration);
    if (module !== undefined) return module.text;
    const holder = declaringNode(ts, declaration);
    return follow && ts.isVariableDeclaration(holder) && holder.initializer !== undefined
      ? this.nameModule(leftmost(ts, holder.initializer), false) : null;
  }

  // The name of the top-level declaration that holds a node, or null at the top level of
  // the module: the variable or the destructured name that holds the node, else the first
  // name of its variable declaration. An anonymous default export is default, and export =
  // is export=.
  #holder(node: Node): string | null {
    const { ts } = this.#checking;
    let statement = node;
    while (!ts.isSourceFile(statement.parent)) statement = statement.parent;
    if (ts.isExportAssignment(statement)) return statement.isExportEquals ? 'export=' : 'default';
    const names = localDeclaration(ts, statement as TsMorph.ts.Statement)?.names;
    if (names === undefined) return null;
    if (!ts.isVariableStatement(statement)) return names[0]?.text ?? 'default';
    for (let current = node; current !== statement; current = current.parent)
      if ((ts.isVariableDeclaration(current) || ts.isBindingElement(current)) && ts.isIdentifier(current.name) &&
        names.includes(current.name)) return current.name.text;
    // A site in the value of a destructuring, such as makeBoth(createInvoice) in const { a, b } = makeBoth(createInvoice).
    const holder = statement.declarationList.declarations.find(item => item.pos <= node.pos && node.end <= item.end);
    return names.find(name => holder !== undefined && holder.pos <= name.pos && name.end <= holder.end)?.text ?? null;
  }
}
