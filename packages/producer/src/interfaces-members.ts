import type * as TsMorph from 'ts-morph';
import { innerValue, modifierKinds } from './components-outline.ts';
import type { SurfaceDeclaration } from './generated/contracts.ts';
import { Signatures } from './interfaces-signatures.ts';
import type { DeclarationName, DeclarationNames } from './snapshot-declarations.ts';
import { localDeclaration } from './snapshot-exports.ts';
import { lineLookup } from './snapshot-project.ts';

// The declarations of one file of a component that can be members of the surface inventory
// (CR-006, ticket I1), from the syntax tree of the program of a type checker: each top-level
// declaration, and each declaration that it holds, at each depth. The name of a declaration
// (snapshot-declarations.ts) is its identity, as the call graph names the target of an edge
// to the same declaration. The inventory keeps a top-level declaration only when it has an
// export route (interfaces-routes.ts). The module reads and writes no file.
// docs/design/app-a/pass-records.md gives the rules.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type Kind = SurfaceDeclaration['kind'];

// A declaration that can be a member: its name, its fields in the record, whether it or a
// declaration that holds it has the modifier protected, and whether it is a static member of a
// class. Check 10 of interfaces check reads the types of its node (ticket D2).
export interface FoundDeclaration { name: DeclarationName; declaration: SurfaceDeclaration; protected: boolean; static: boolean; node: Node }
// A declaration that the walk adds: the node, its kind, the node of its lines, and whether it is a static member of a class.
interface Walked { node: Node; kind: Kind; lines?: Node; static?: boolean }

// The kind of a member of a class, an interface, an object type, an object literal or an enum.
// An element without a name, such as an index signature, a call signature or a spread, has no
// kind. An auto accessor, such as accessor count = 0, is a property declaration: its kind is
// property, and it has no signature.
function memberKind(ts: Ts, node: Node): Kind | undefined {
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) return 'method';
  if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node)) return 'accessor';
  if (ts.isPropertyDeclaration(node) || ts.isPropertySignature(node) || ts.isPropertyAssignment(node) ||
    ts.isShorthandPropertyAssignment(node)) return 'property';
  return ts.isEnumMember(node) ? 'enum-member' : undefined;
}

export class FileMembers {
  readonly #ts: Ts;
  readonly #names: DeclarationNames;
  readonly #source: SourceFile;
  readonly #lineAt: (position: number) => number;
  readonly #signatures: Signatures;
  readonly #found: FoundDeclaration[] = [];

  // `names` names the declarations of the program that holds `source`.
  constructor(ts: Ts, names: DeclarationNames, source: SourceFile) {
    this.#ts = ts;
    this.#names = names;
    this.#source = source;
    this.#lineAt = lineLookup(source.text);
    this.#signatures = new Signatures(ts, source);
  }

  // The declarations in the order of the walk: each top-level declaration in source order, and
  // after it each declaration that it holds, in source order.
  declarations(): FoundDeclaration[] {
    for (const statement of this.#source.statements) for (const found of this.#statement(statement)) this.#add(found, false);
    return this.#found;
  }

  // The declarations of a statement of the file or of a namespace, each with the lines of the
  // statement: each name that it declares, an anonymous default export of a function or a
  // class, and a default export or an export = of an expression. A default export or an
  // export = of a name is an export route of that name, and it has no member of its own.
  #statement(statement: TsMorph.ts.Statement): Walked[] {
    const ts = this.#ts;
    if (ts.isExportAssignment(statement)) return [{ node: statement, kind: 'expression' }];
    const local = localDeclaration(ts, statement);
    if (local === undefined) return [];
    // After a syntax error, the parser can give a declaration a missing name with an empty text.
    const names = local.names.filter(name => name.text !== '');
    if (names.length > 0) return names.map(name => ({ node: name.parent, kind: local.kind, lines: statement }));
    return ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ? [{ node: statement, kind: local.kind }] : [];
  }

  // Adds a declaration, and then each declaration that it holds. A declaration without a name,
  // such as a member that has a computed name in its path, is not added, and the declarations
  // that it holds are not added either. `held` is true for a declaration that a protected
  // declaration holds.
  #add({ node, kind, lines = node, static: isStatic = false }: Walked, held: boolean): void {
    const name = this.#names.of(node);
    if (name === undefined) return;
    const isProtected = held || modifierKinds(this.#ts, node).has(this.#ts.SyntaxKind.ProtectedKeyword);
    const start = lines.getStart(this.#source);
    this.#found.push({ name, node, protected: isProtected, static: isStatic, declaration: { kind,
      lines: [this.#lineAt(start), this.#lineAt(Math.max(start, lines.end - 1))], signature: this.#signatures.of(node) } });
    for (const found of this.#held(node)) this.#add(found, isProtected);
  }

  // The declarations that a declaration holds, in source order: the members of a class, an
  // interface and an enum, the exported declarations of a namespace, the members of an object
  // type that is the type of a type alias or of a property, also in a union or an intersection
  // of object types, and the members of an object literal or a class expression that is the
  // value of a variable, a property or a default export. A function, a method, an accessor and
  // a parameter property hold no member.
  #held(node: Node): Walked[] {
    const ts = this.#ts;
    if (ts.isClassDeclaration(node)) return node.members.flatMap(element => this.#classMember(element));
    if (ts.isInterfaceDeclaration(node)) return this.#members(node.members);
    if (ts.isEnumDeclaration(node)) return this.#members(node.members);
    if (ts.isModuleDeclaration(node)) return this.#namespace(node);
    if (ts.isTypeAliasDeclaration(node) || ts.isPropertySignature(node)) return this.#objectType(node.type);
    if (ts.isPropertyDeclaration(node)) return [...this.#objectType(node.type), ...this.#value(node.initializer)];
    if (ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) return this.#value(node.initializer);
    return ts.isExportAssignment(node) ? this.#value(node.expression) : [];
  }

  // The members of an interface, an object type, an object literal or an enum that have a kind.
  #members(elements: readonly Node[]): Walked[] {
    return elements.flatMap(element => {
      const kind = memberKind(this.#ts, element);
      return kind === undefined ? [] : [{ node: element, kind }];
    });
  }

  // The member of a class element. A private member, with the modifier private or with a
  // #name, is not a member. A constructor is not a member, but its parameter properties are.
  #classMember(element: TsMorph.ts.ClassElement): Walked[] {
    const ts = this.#ts;
    const modifiers = modifierKinds(ts, element);
    if (modifiers.has(ts.SyntaxKind.PrivateKeyword) || (element.name !== undefined && ts.isPrivateIdentifier(element.name))) return [];
    if (ts.isConstructorDeclaration(element)) return element.parameters.flatMap(parameter =>
      ts.isParameterPropertyDeclaration(parameter, element) && !modifierKinds(ts, parameter).has(ts.SyntaxKind.PrivateKeyword)
        ? [{ node: parameter, kind: 'property' as const }] : []);
    const kind = memberKind(ts, element);
    return kind === undefined ? [] : [{ node: element, kind, static: modifiers.has(ts.SyntaxKind.StaticKeyword) }];
  }

  // The exported declarations of a namespace: the statements with the modifier export, or each
  // statement of an ambient namespace that TypeScript exports without the modifier. The inner
  // namespace of a name such as Outer.Middle is a declaration of the outer namespace.
  #namespace(declaration: TsMorph.ts.ModuleDeclaration): Walked[] {
    const ts = this.#ts;
    const { body } = declaration;
    if (body !== undefined && ts.isModuleDeclaration(body)) return [{ node: body, kind: 'namespace' }];
    if (body === undefined || !ts.isModuleBlock(body)) return [];
    const implicit = (declaration.flags & ts.NodeFlags.ExportContext) !== 0;
    return body.statements.filter(statement => implicit || modifierKinds(ts, statement).has(ts.SyntaxKind.ExportKeyword))
      .flatMap(statement => ts.isExportAssignment(statement) ? [] : this.#statement(statement));
  }

  // The members of an object type, through parentheses, and of each object type of a union or of an
  // intersection. Another type, such as an array or a type with type arguments, holds no member.
  #objectType(type: TsMorph.ts.TypeNode | undefined): Walked[] {
    const ts = this.#ts;
    let inner = type;
    while (inner !== undefined && ts.isParenthesizedTypeNode(inner)) inner = inner.type;
    if (inner === undefined) return [];
    if (ts.isUnionTypeNode(inner) || ts.isIntersectionTypeNode(inner)) return inner.types.flatMap(part => this.#objectType(part));
    return ts.isTypeLiteralNode(inner) ? this.#members(inner.members) : [];
  }

  // The members of an object literal or of a class expression that is a value, through parentheses and type assertions.
  #value(expression: TsMorph.ts.Expression | undefined): Walked[] {
    const ts = this.#ts;
    const value = expression === undefined ? undefined : innerValue(ts, expression);
    if (value !== undefined && ts.isObjectLiteralExpression(value)) return this.#members(value.properties);
    return value !== undefined && ts.isClassExpression(value) ? value.members.flatMap(element => this.#classMember(element)) : [];
  }
}
