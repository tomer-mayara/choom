import type * as TsMorph from 'ts-morph';
import type { Outline, OutlineDeclaration, OutlineFile, OutlineMember, OutlineSkippedFile } from './generated/contracts.ts';
import { PassSources } from './pass-sources.ts';
import { localDeclaration, topLevelNames } from './snapshot-exports.ts';
import { lineLookup, parseDiagnostics, type SyntaxReader } from './snapshot-project.ts';
import type { InventoryFile } from './stage-1-settings.ts';

// The outline of the source files of a snapshot (CR-006, pass 2), which components
// collect saves as outline.json. For each JavaScript and TypeScript file of the
// inventory, it lists the top-level declarations with their export names and their
// members, from the syntax of that file alone. It lists no import, no module name,
// no caller and no reference: the component pass gets no usage data from a tool. In an
// attempt that hides files (tickets C6 and C8), the outline does not list a hidden file,
// in files or in skipped, and its limits say that the attempt hides files.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type Statement = TsMorph.ts.Statement;
type Kind = OutlineDeclaration['kind'];

// What the outline reads: the TypeScript of ts-morph, the syntax reader of the
// snapshot project, and the checked bytes of an indexed file of at most 2 MiB.
export interface OutlineSources {
  ts: Ts;
  parse: SyntaxReader;
  bytes(file: InventoryFile): Buffer;
}
// The fields of the outline that name the attempt, the snapshot and the parser.
export type OutlineHeader = Pick<Outline, 'attemptId' | 'snapshotRef' | 'tool'>;

// After a syntax error, the parser can give a declaration a missing name with an empty text.
const declaredName = (name: TsMorph.ts.Identifier): boolean => name.text !== '';

// The kinds of the modifiers of a node, such as export, static or private. The surface inventory (ticket I1) uses it too.
export const modifierKinds = (ts: Ts, node: Node): Set<TsMorph.ts.SyntaxKind> =>
  new Set((ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : []).map(modifier => modifier.kind));

// A value without the parentheses, type assertions and non-null assertions around it. The surface inventory (ticket I1)
// uses it too.
export function innerValue(ts: Ts, node: Node): Node {
  let value = node;
  while (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value) ||
    ts.isTypeAssertionExpression(value) || ts.isNonNullExpression(value)) value = value.expression;
  return value;
}

// The elements of a class, an interface, an enum or an object literal, or none for another node.
function memberElements(ts: Ts, node: Node): readonly Node[] {
  const value = innerValue(ts, node);
  if (ts.isClassLike(value) || ts.isInterfaceDeclaration(value) || ts.isEnumDeclaration(value)) return value.members;
  return ts.isObjectLiteralExpression(value) ? value.properties : [];
}

// The kind of an element that is a member. An element without a name, such as a
// static block, an index signature, a call signature or a spread, is no member.
function memberKind(ts: Ts, element: Node): OutlineMember['kind'] | undefined {
  if (ts.isConstructorDeclaration(element)) return 'constructor';
  if (ts.isMethodDeclaration(element) || ts.isMethodSignature(element)) return 'method';
  if (ts.isGetAccessorDeclaration(element) || ts.isSetAccessorDeclaration(element) || ts.isAutoAccessorPropertyDeclaration(element))
    return 'accessor';
  if (ts.isPropertyDeclaration(element) || ts.isPropertySignature(element) || ts.isPropertyAssignment(element) ||
    ts.isShorthandPropertyAssignment(element) || ts.isEnumMember(element)) return 'property';
  return undefined;
}

// The local names and the export names of an export list without a module: export { a as b } gives [a, b].
function listedExports(ts: Ts, statement: TsMorph.ts.ExportDeclaration): [string, string][] {
  const clause = statement.exportClause;
  if (statement.moduleSpecifier !== undefined || clause === undefined || !ts.isNamedExports(clause)) return [];
  return clause.elements.map(element => [(element.propertyName ?? element.name).text, element.name.text]);
}

// The outline entry of one parsed file.
class FileOutline {
  readonly #ts: Ts;
  readonly #source: SourceFile;
  readonly #lineAt: (position: number) => number;
  // The entries of each local name, which export lists and export assignments give export names.
  readonly #entries = new Map<string, OutlineDeclaration[]>();

  constructor(ts: Ts, source: SourceFile) {
    this.#ts = ts;
    this.#source = source;
    this.#lineAt = lineLookup(source.text);
  }

  entry(file: InventoryFile): OutlineFile {
    const { text, statements } = this.#source;
    const ts = this.#ts;
    return { path: file.path, sha256: file.sha256,
      // A line break at the end of the text starts no line, as in the excerpts.
      lineCount: text.length === 0 ? 0 : this.#lineAt(text.length - 1),
      declarations: this.#declarations(),
      reExports: statements.filter(statement => ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined).length,
      syntaxErrors: parseDiagnostics(this.#source).length };
  }

  // The first and the last line of a node, without the comments above it.
  #lines(node: Node): number[] {
    const start = node.getStart(this.#source);
    return [this.#lineAt(start), this.#lineAt(Math.max(start, node.end - 1))];
  }

  // One entry for each name that a top-level statement declares, and one for a default
  // export or an export = of a value that is not a local name, in source order.
  #declarations(): OutlineDeclaration[] {
    const ts = this.#ts;
    const locals = new Set(topLevelNames(ts, this.#source).filter(declaredName).map(name => name.text));
    const declarations: OutlineDeclaration[] = [];
    const exported: [local: string, name: string][] = [];
    for (const statement of this.#source.statements) {
      if (ts.isExportDeclaration(statement)) exported.push(...listedExports(ts, statement));
      else if (!ts.isExportAssignment(statement)) declarations.push(...this.#localEntries(statement));
      else {
        const name = statement.isExportEquals ? 'export=' : 'default';
        const value = statement.expression;
        if (ts.isIdentifier(value) && locals.has(value.text)) exported.push([value.text, name]);
        else declarations.push(this.#entry({ name: null, kind: 'expression', exportNames: [name] }, statement, value));
      }
    }
    for (const [local, name] of exported)
      for (const entry of this.#entries.get(local) ?? []) if (!entry.exportNames.includes(name)) entry.exportNames.push(name);
    return declarations;
  }

  // The entries of a top-level declaration: one for each name, or one without a name
  // for an anonymous default export.
  #localEntries(statement: Statement): OutlineDeclaration[] {
    const ts = this.#ts;
    const declaration = localDeclaration(ts, statement);
    if (declaration === undefined) return [];
    const modifiers = modifierKinds(ts, statement);
    const exported = modifiers.has(ts.SyntaxKind.ExportKeyword);
    const exportedDefault = exported && modifiers.has(ts.SyntaxKind.DefaultKeyword);
    const { kind } = declaration;
    const names = declaration.names.filter(declaredName);
    if (names.length === 0 && exportedDefault) return [this.#entry({ name: null, kind, exportNames: ['default'] }, statement)];
    return names.map(name => {
      const exportNames = exportedDefault ? ['default'] : exported ? [name.text] : [];
      // The value of a variable holds its members, as a class holds its own.
      const holder = ts.isVariableDeclaration(name.parent) && name.parent.name === name ? name.parent.initializer : statement;
      const entry = this.#entry({ name: name.text, kind, exportNames }, statement, holder);
      this.#entries.set(name.text, [...this.#entries.get(name.text) ?? [], entry]);
      return entry;
    });
  }

  // An entry with the lines of its statement and the members of the node that holds them.
  #entry(fields: { name: string | null; kind: Kind; exportNames: string[] }, statement: Statement,
    holder: Node | undefined = statement): OutlineDeclaration {
    const members = holder === undefined ? [] : memberElements(this.#ts, holder).flatMap(element => this.#members(element));
    return { ...fields, lines: this.#lines(statement), members };
  }

  // The member of an element, and for a constructor also its parameter properties.
  #members(element: Node): OutlineMember[] {
    const ts = this.#ts;
    const kind = memberKind(ts, element);
    if (kind === undefined) return [];
    const { name } = element as { name?: Node };
    const found = [this.#member(name === undefined ? 'constructor' : name.getText(this.#source), kind, element, name)];
    if (ts.isConstructorDeclaration(element))
      for (const parameter of element.parameters)
        if (ts.isParameterPropertyDeclaration(parameter, element))
          found.push(this.#member(parameter.name.getText(this.#source), 'property', parameter, parameter.name));
    return found;
  }

  // A member with its visibility: private for the TypeScript modifier and for a #name.
  #member(name: string, kind: OutlineMember['kind'], node: Node, nameNode: Node | undefined): OutlineMember {
    const ts = this.#ts;
    const modifiers = modifierKinds(ts, node);
    const visibility = modifiers.has(ts.SyntaxKind.PrivateKeyword) || (nameNode !== undefined && ts.isPrivateIdentifier(nameNode))
      ? 'private' : modifiers.has(ts.SyntaxKind.ProtectedKeyword) ? 'protected' : 'public';
    return { name, kind, visibility, static: modifiers.has(ts.SyntaxKind.StaticKeyword), lines: this.#lines(node) };
  }
}

// Makes the outline of the JavaScript and TypeScript files of an inventory. When the
// outline has `declarationLimit` declarations, it skips the later files in path order.
export class OutlineBuilder {
  readonly #sources: OutlineSources;
  readonly #declarationLimit: number;

  constructor(sources: OutlineSources, declarationLimit = 50_000) {
    this.#sources = sources;
    this.#declarationLimit = declarationLimit;
  }

  // The outline of the inventory in an attempt that hides the paths of `hidden`. A hidden
  // file is not in files and not in skipped, so that the outline does not name it (ticket
  // C8). The outline does not read a hidden file, and counts no declaration of it.
  outline(header: OutlineHeader, inventory: readonly InventoryFile[], hidden: ReadonlySet<string> = new Set()): Outline {
    const files: OutlineFile[] = [];
    const skipped: OutlineSkippedFile[] = [];
    let declarations = 0;
    const limit = this.#declarationLimit.toLocaleString('en-US');
    const sources = new PassSources(file => this.#sources.bytes(file));
    for (const file of sources.files(inventory).filter(source => !hidden.has(source.path))) {
      const reason = declarations >= this.#declarationLimit ? `The outline already has ${limit} declarations.` : sources.unread(file);
      if (reason !== undefined) {
        skipped.push({ path: file.path, reason });
        continue;
      }
      const entry = this.#sources.parse(file.path, source => new FileOutline(this.#sources.ts, source).entry(file));
      declarations += entry.declarations.length;
      files.push(entry);
    }
    return { formatVersion: 1, ...header, files, skipped, limits: limits(limit, hidden.size > 0) };
  }
}

// The limit of an outline in an attempt that hides files.
const hiddenLimit = 'The attempt hides files. The outline does not list a hidden file.';

// What the outline shows and does not show. `hides` is true in an attempt that hides files.
function limits(declarationLimit: string, hides: boolean): string[] {
  const shown = [
    'The parser reads the syntax of each JavaScript and TypeScript file alone, without compiler settings. It does not run ' +
      'code, and it does not find the declaration that a name refers to.',
    'The outline lists the top-level declarations of each file with their export names and their members. It lists no ' +
      'import, no module name, no caller and no reference.',
    'reExports counts the export ... from statements of a file. The outline does not name their modules or the names that ' +
      'they export.',
    'Only a declaration of the file gets an export name. An export list entry for an imported name is not listed. A ' +
      'default export or an export = of an imported name or another value is an entry of kind expression without a name.',
    'Members are the constructor, the parameter properties, the methods, the properties and the accessors of a class, the ' +
      'members of an interface and an enum, and the properties and methods of an object literal. A member without a name, ' +
      'such as an index signature, is not listed.',
    'lines are the first and the last line of a statement or a member, without the comments above it. Each name of a ' +
      'variable statement has the lines of the full statement.',
    'Lines start at 1. CRLF, CR and LF end a line, as in the excerpts. U+2028 and U+2029 do not end a line, and a byte ' +
      'order mark is not counted.',
    'A file is skipped when it is not UTF-8 text, when it is larger than 2 MiB, or when it comes after ' + declarationLimit +
      ' declarations in path order.',
    'The parser continues after a syntax error. In a file with syntax errors, the declarations can differ from the ' +
      'declarations that the author intended.',
  ];
  return hides ? [...shown, hiddenLimit] : shown;
}
