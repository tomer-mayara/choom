import type * as TsMorph from 'ts-morph';
import { type SnapshotProject, virtualRoot } from './snapshot-project.ts';

// The names and the sites of the snapshot project, from the TypeScript type checker:
// the declared symbol that a name names after its aliases, the site of a name with its
// kind and its local name, and the compiler program of the files that the project
// holds. The call graph and the surface inventory of the interface pass use them. The
// site of a name is one of these:
// - import: an import, import = or JavaScript require that binds a local name to it;
// - re-export: an export list entry, export default or export = that exports it;
// - type: a use in a type; call: a call, tagged template or decorator that it starts;
//   new: a new expression; jsx: a JSX element; value: any other use.
// localName is the name that the site uses: the local name of an import, the export
// name of a re-export, or the name expression of another use, such as
// billing.createInvoice. In a run of the six stages, the Stage 4 references action
// also listed the references to one symbol of a source file in this module. The six
// stages are retired (CR-006, ticket R1), and that list went with them.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type TsSymbol = TsMorph.ts.Symbol;
// The kind of a site.
type UseKind = 'call' | 'type' | 'import' | 're-export' | 'value' | 'new' | 'jsx';
// The checker that compares the names of a file with a declared symbol.
export interface Checking { ts: Ts; checker: TsMorph.ts.TypeChecker }
// A site: the node whose range a record saves, its kind and the local name.
interface Site { node: Node; kind: UseKind; localName: string }
// What a binding element of a destructuring takes: the declared symbol of the property
// and the declared symbol of the local name that the element binds.
interface Destructuring { taken: TsSymbol; bound: TsSymbol }

// The declared symbol that a symbol names after its aliases, or undefined when an alias names nothing.
export function declared({ ts, checker }: Checking, symbol: TsSymbol | undefined): TsSymbol | undefined {
  if (symbol === undefined) return undefined;
  const resolved = checker.getExportSymbolOfSymbol(symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol);
  return resolved.declarations?.length ? resolved : undefined;
}

// What an element of an object binding pattern takes from an object, such as
// createInvoice from the module object in const { createInvoice } = await import('./invoice'),
// or undefined for another node. A JavaScript require that binds an alias is an import.
export function destructuring(checking: Checking, node: Node): Destructuring | undefined {
  const { ts, checker } = checking;
  if (!ts.isBindingElement(node) || !ts.isObjectBindingPattern(node.parent) || !ts.isIdentifier(node.name)) return undefined;
  const local = checker.getSymbolAtLocation(node.name);
  const property = node.propertyName ?? node.name;
  const name = ts.isIdentifier(property) || ts.isStringLiteral(property) ? property.text : undefined;
  const taken = declared(checking,
    name === undefined ? undefined : checker.getPropertyOfType(checker.getTypeAtLocation(node.parent), name));
  const bound = declared(checking, local);
  return taken === undefined || bound === undefined || (local?.flags ?? 0) & ts.SymbolFlags.Alias ? undefined : { taken, bound };
}

// The symbol that a name refers to. A shorthand property and an export list entry
// without a module refer to their local value. For a name that an import binds,
// it is the local symbol of the import, not the declaration that the import names.
export function symbolAt({ ts, checker }: Checking, name: Node): TsSymbol | undefined {
  const parent = name.parent;
  if (ts.isShorthandPropertyAssignment(parent) && parent.name === name) return checker.getShorthandAssignmentValueSymbol(parent);
  if (ts.isExportSpecifier(parent) && parent.parent.parent.moduleSpecifier === undefined)
    return checker.getExportSpecifierLocalTargetSymbol(parent);
  return checker.getSymbolAtLocation(name);
}

// The whole name expression that ends with a name: billing.createInvoice for createInvoice.
function nameExpression(ts: Ts, name: Node): Node {
  let current = name;
  for (let parent = current.parent; ; parent = current.parent) {
    if ((ts.isPropertyAccessExpression(parent) && parent.name === current) ||
      (ts.isElementAccessExpression(parent) && parent.argumentExpression === current) ||
      (ts.isQualifiedName(parent) && parent.right === current)) current = parent;
    else return current;
  }
}

// A name, a member of a name or a qualified name, with no call or other expression in it.
function namePath(ts: Ts, node: Node): boolean {
  if (ts.isIdentifier(node)) return true;
  if (ts.isPropertyAccessExpression(node)) return namePath(ts, node.expression);
  if (ts.isElementAccessExpression(node)) return ts.isStringLiteral(node.argumentExpression) && namePath(ts, node.expression);
  return ts.isQualifiedName(node) && namePath(ts, node.left);
}

// The expression that a call would start, through parentheses and type assertions.
function outerExpression(ts: Ts, expression: Node): Node {
  let current = expression;
  for (let parent = current.parent; (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) ||
    ts.isSatisfiesExpression(parent) || ts.isNonNullExpression(parent) || ts.isTypeAssertionExpression(parent)) &&
    parent.expression === current; parent = current.parent) current = parent;
  return current;
}

// What an expression starts: new for a new expression, call for a call, a tagged
// template or a decorator, jsx for an opening or self-closing JSX element, or undefined.
function startKind(ts: Ts, expression: Node): 'call' | 'new' | 'jsx' | undefined {
  const callee = outerExpression(ts, expression);
  const parent = callee.parent;
  if (ts.isNewExpression(parent) && parent.expression === callee) return 'new';
  if (((ts.isCallExpression(parent) || ts.isDecorator(parent)) && parent.expression === callee) ||
    (ts.isTaggedTemplateExpression(parent) && parent.tag === callee)) return 'call';
  return (ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) && parent.tagName === expression ? 'jsx' : undefined;
}

// Whether a name expression is in a type. A class extends clause names a value.
function inType(ts: Ts, holder: Node): boolean {
  if (!ts.isTypeNode(holder)) return false;
  if (!ts.isExpressionWithTypeArguments(holder)) return true;
  const clause = holder.parent;
  return ts.isHeritageClause(clause) && !(clause.token === ts.SyntaxKind.ExtendsKeyword && ts.isClassLike(clause.parent));
}

// The import or export site of a name, or undefined for any other use.
function bindingSite({ ts, checker }: Checking, expression: Node, holder: Node): Site | undefined {
  const text = (node: { text: string }): string => node.text;
  if (ts.isImportSpecifier(holder)) return { node: holder, kind: 'import', localName: text(holder.name) };
  if (ts.isExportSpecifier(holder)) return { node: holder, kind: 're-export', localName: text(holder.name) };
  if (ts.isImportClause(holder) && ts.isIdentifier(expression)) return { node: expression, kind: 'import', localName: expression.text };
  if (ts.isImportEqualsDeclaration(holder)) return { node: holder.name, kind: 'import', localName: holder.name.text };
  if (ts.isExportAssignment(holder)) return { node: expression, kind: 're-export', localName: holder.isExportEquals ? 'export=' : 'default' };
  // A JavaScript require that the compiler reads as an import binds an alias.
  const bound = ts.isBindingElement(holder) || ts.isVariableDeclaration(holder) ? holder.name : undefined;
  if (bound !== undefined && ts.isIdentifier(bound) && ((checker.getSymbolAtLocation(bound)?.flags ?? 0) & ts.SymbolFlags.Alias))
    return { node: ts.isBindingElement(holder) ? holder : bound, kind: 'import', localName: bound.text };
  return undefined;
}

// A node that can name a symbol at a site: a name, or the string of a member access such as billing['createInvoice'].
export function siteName(ts: Ts, node: Node): TsMorph.ts.Identifier | TsMorph.ts.StringLiteral | undefined {
  return ts.isIdentifier(node) || (ts.isStringLiteral(node) && ts.isElementAccessExpression(node.parent)) ? node : undefined;
}

// The site of a name that refers to a symbol, or undefined for a name that a site does
// not use: the closing tag of a JSX element repeats the name of its opening tag.
export function siteOf(checking: Checking, source: SourceFile, name: Node & { text: string }): Site | undefined {
  const { ts } = checking;
  const expression = nameExpression(ts, name);
  const holder = expression.parent;
  if (ts.isJsxClosingElement(holder)) return undefined;
  const binding = bindingSite(checking, expression, holder);
  if (binding !== undefined) return binding;
  const localName = namePath(ts, expression) ? expression.getText(source) : name.text;
  if (inType(ts, holder)) return { node: expression, kind: 'type', localName };
  return { node: expression, kind: startKind(ts, expression) ?? 'value', localName };
}

// The compiler program of the files that the project holds. The compiler gives each
// file the module format of its extension, and under Node16 and NodeNext of the type
// of its nearest package.json, and resolves its imports in that format. ts-morph leaves
// the format unset, which the compiler reads as CommonJS, so the query sets it before
// the program exists. A file that the compiler reads only to resolve an import has no format.
export function referenceProgram({ ts, project }: SnapshotProject): TsMorph.ts.Program {
  const options = project.compilerOptions.get();
  const packageFiles = ts.createModuleResolutionCache(virtualRoot, name => name, options).getPackageJsonInfoCache();
  for (const file of project.getSourceFiles()) {
    const source = file.compilerNode;
    source.impliedNodeFormat ??= ts.getImpliedNodeFormatForFile(source.fileName, packageFiles, project.getModuleResolutionHost(),
      options);
  }
  return project.getProgram().compilerObject;
}

// Whether the compiler settings resolve a module name of a file of the program to a
// file, in the resolution mode of its use, as the program does. The resolver keeps the
// program and a cache of the resolutions, so a caller makes one for many names.
export function moduleResolver(snapshot: SnapshotProject): (name: TsMorph.ts.StringLiteralLike) => boolean {
  const program = referenceProgram(snapshot);
  const options = program.getCompilerOptions();
  const host = snapshot.project.getModuleResolutionHost();
  const cache = snapshot.ts.createModuleResolutionCache(virtualRoot, path => path, options);
  return name => {
    const source = name.getSourceFile();
    return snapshot.ts.resolveModuleName(name.text, source.fileName, options, host, cache, undefined,
      program.getModeForUsageLocation(source, name)).resolvedModule !== undefined;
  };
}
