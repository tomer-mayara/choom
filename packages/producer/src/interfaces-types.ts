import type * as TsMorph from 'ts-morph';
import { innerValue, modifierKinds } from './components-outline.ts';
import type { SurfaceInventory } from './generated/contracts.ts';
import { FileMembers } from './interfaces-members.ts';
import { type SurfaceProgram, surfacePrograms, type SurfaceSources } from './interfaces-surface.ts';
import type { DeclarationName } from './snapshot-declarations.ts';
import { declared } from './snapshot-references.ts';

// The types that the declarations of the surface inventory name (CR-006, ticket D2), which check
// 10 of interfaces check reads (interfaces-type-rule.ts). The facts come from the programs of the
// surface inventory (surfacePrograms): the type checker follows each name of a type through the
// imports and the exports to its declaration. A type is an interface, a type alias, an enum or a
// class of a file of the snapshot, by its ID: the ID that a member with its name has, such as
// src/billing/invoice.ts#Invoice, also when it is not a member. The type of an enum member names
// its enum. A type of a package or of the standard library is not a type of the snapshot.
//
// A member names the types of its own declaration: the constraints and the defaults of its type
// parameters, the types of its parameters and its return type, or its declared type, at each
// depth, also in a function type. A value without a declared type has the signature of the
// function that is its value, or the type of an assertion at the top of its value, such as
// `{} as Totals`, but not `as const`. A class names the constraints and the defaults of its type
// parameters: its members are members of their own. The fields of a type are its properties,
// index signatures and accessors that are not private, protected or static, and the definition of
// a type alias, at each depth. In a field, a function type and a method of an object type name no
// type. The facts do not read a constructor parameter that is not a property, an extends or
// implements clause, a type that the source does not write, or a JSDoc type.
// docs/design/app-a/pass-records.md gives the rule.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type TypeNode = TsMorph.ts.TypeNode;

// A type of a file that the inventory read: its file, and the IDs of the types that its fields name, in source order.
export interface DeclaredType { path: string; fields: readonly string[] }
// The types that the members and the types name.
export interface TypeFacts {
  // The IDs of the types that the declarations of each member name, by the ID of the member, in source order, each ID one
  // time. A member whose declarations name no type of the snapshot has no entry.
  named: ReadonlyMap<string, readonly string[]>;
  // Each type of the files that the inventory read, by its ID.
  types: ReadonlyMap<string, DeclaredType>;
}

const identity = ({ path, symbol, member }: DeclarationName): string => `${path}#${symbol}` + (member === null ? '' : `.${member}`);
const defined = <Value>(value: Value | undefined): value is Value => value !== undefined;
// A declaration of a type with a name: an interface, a type alias, a class or an enum.
const typeDeclaration = (ts: Ts, node: Node): boolean => ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ||
  ts.isClassDeclaration(node) || ts.isEnumDeclaration(node);
// The constraints and the defaults of type parameters.
const parameterTypes = (list: readonly TsMorph.ts.TypeParameterDeclaration[] | undefined): TypeNode[] =>
  (list ?? []).flatMap(parameter => [parameter.constraint, parameter.default].filter(defined));
// The types of a signature: its type parameters, its parameters and its return type.
const signatureTypes = (signature: TsMorph.ts.SignatureDeclarationBase): TypeNode[] => [...parameterTypes(signature.typeParameters),
  ...signature.parameters.map(parameter => parameter.type).filter(defined), ...[signature.type].filter(defined)];
// True for a member of a class that is private, protected or static, or that has a #name.
const hidden = (ts: Ts, node: Node): boolean => {
  const kinds = modifierKinds(ts, node);
  const name = (node as { name?: Node }).name;
  return kinds.has(ts.SyntaxKind.PrivateKeyword) || kinds.has(ts.SyntaxKind.ProtectedKeyword) ||
    kinds.has(ts.SyntaxKind.StaticKeyword) || (name !== undefined && ts.isPrivateIdentifier(name));
};

// The type of an assertion at the top of a value, through parentheses, non-null assertions and satisfies: T of `value as T`
// or of `<T>value`, and not the const of `as const`.
function assertedType(ts: Ts, expression: TsMorph.ts.Expression): TypeNode | undefined {
  let value = expression;
  while (ts.isParenthesizedExpression(value) || ts.isNonNullExpression(value) || ts.isSatisfiesExpression(value)) value = value.expression;
  return (ts.isAsExpression(value) || ts.isTypeAssertionExpression(value)) && !ts.isConstTypeReference(value.type) ? value.type : undefined;
}

// The types of a value: its declared type, else the signature of a function that is its value, the type parameters of a class
// that is its value, or the type of an assertion at the top of its value.
function valueTypes(ts: Ts, type: TypeNode | undefined, initializer: TsMorph.ts.Expression | undefined): TypeNode[] {
  if (type !== undefined) return [type];
  if (initializer === undefined) return [];
  const value = innerValue(ts, initializer);
  if (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) return signatureTypes(value);
  if (ts.isClassExpression(value)) return parameterTypes(value.typeParameters);
  return [assertedType(ts, initializer)].filter(defined);
}

// The type nodes of the declaration of a member that the member names itself.
function ownTypes(ts: Ts, node: Node): TypeNode[] {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isMethodSignature(node) || ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)) return signatureTypes(node);
  if (ts.isClassDeclaration(node)) return parameterTypes(node.typeParameters);
  if (ts.isPropertySignature(node)) return [node.type].filter(defined);
  if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isParameter(node)) return valueTypes(ts, node.type, node.initializer);
  if (ts.isBindingElement(node) || ts.isPropertyAssignment(node)) return valueTypes(ts, undefined, node.initializer);
  return ts.isExportAssignment(node) ? valueTypes(ts, undefined, node.expression) : [];
}

// The type nodes of an element of an interface, an object type or a class that is a field: a property, an index signature or
// an accessor. A method is not a field.
function elementTypes(ts: Ts, element: Node): TypeNode[] {
  if (ts.isPropertySignature(element) || ts.isPropertyDeclaration(element) || ts.isGetAccessorDeclaration(element))
    return [element.type].filter(defined);
  if (ts.isIndexSignatureDeclaration(element) || ts.isSetAccessorDeclaration(element)) return signatureTypes(element);
  return [];
}

// The type nodes of the fields of a type. A class has the fields and the parameter properties that are not private,
// protected or static.
function fieldTypes(ts: Ts, node: Node): TypeNode[] {
  if (ts.isInterfaceDeclaration(node)) return [...parameterTypes(node.typeParameters), ...node.members.flatMap(item => elementTypes(ts, item))];
  if (ts.isTypeAliasDeclaration(node)) return [...parameterTypes(node.typeParameters), node.type];
  if (!ts.isClassDeclaration(node)) return [];
  return [...parameterTypes(node.typeParameters), ...node.members.flatMap(item => ts.isConstructorDeclaration(item)
    ? item.parameters.filter(parameter => ts.isParameterPropertyDeclaration(parameter, item) && !hidden(ts, parameter))
      .map(parameter => parameter.type).filter(defined)
    : hidden(ts, item) ? [] : elementTypes(ts, item))];
}

// The types that the type nodes of one program name.
class NamedTypes {
  readonly #program: Pick<SurfaceProgram, 'checking' | 'names'>;

  constructor(program: Pick<SurfaceProgram, 'checking' | 'names'>) {
    this.#program = program;
  }

  // The IDs of the types of the snapshot that the type nodes name, in source order, each ID one time. With `data`, for the
  // fields of a type, a function type, a constructor type, and a method, a call signature or a construct signature of an
  // object type name no type.
  in(types: readonly TypeNode[], data: boolean): string[] {
    const { ts } = this.#program.checking;
    const found: string[] = [];
    const visit = (node: Node): void => {
      const name = ts.isTypeReferenceNode(node) ? node.typeName : ts.isTypeQueryNode(node) ? node.exprName
        : ts.isImportTypeNode(node) ? node.qualifier : ts.isExpressionWithTypeArguments(node) ? node.expression : undefined;
      if (name !== undefined) found.push(...this.#typesOf(name));
      if (name !== undefined || ts.isImportTypeNode(node)) (node as { typeArguments?: readonly Node[] }).typeArguments?.forEach(visit);
      else if (!data || !(ts.isFunctionTypeNode(node) || ts.isConstructorTypeNode(node) || ts.isMethodSignature(node) ||
        ts.isCallSignatureDeclaration(node) || ts.isConstructSignatureDeclaration(node))) ts.forEachChild(node, visit);
    };
    types.forEach(visit);
    return [...new Set(found)];
  }

  // The IDs of the types that a name in a type names: the declarations of its symbol after the aliases. The last name of a
  // qualified name, such as Color.Red, gives the symbol.
  #typesOf(name: Node): string[] {
    const { checking, names } = this.#program;
    const { ts, checker } = checking;
    const last = ts.isQualifiedName(name) ? name.right : ts.isPropertyAccessExpression(name) ? name.name : name;
    return (declared(checking, checker.getSymbolAtLocation(last))?.declarations ?? []).flatMap(declaration => {
      const type = ts.isEnumMember(declaration) ? declaration.parent : declaration;
      const found = typeDeclaration(ts, type) ? names.of(type) : undefined;
      return found === undefined ? [] : [identity(found)];
    });
  }
}

class TypeFactsReader {
  readonly #members: ReadonlySet<string>;
  readonly #named = new Map<string, string[]>();
  readonly #types = new Map<string, { path: string; fields: string[] }>();

  // `members` has the IDs of the members of the surface inventory.
  constructor(members: Iterable<string>) {
    this.#members = new Set(members);
  }

  // Reads one file that the inventory read, with the program of its group: the types that each member of the file names, and
  // the fields of each type of the file. The file has the declarations of the surface inventory (interfaces-members.ts).
  read(program: Pick<SurfaceProgram, 'checking' | 'names'>, source: TsMorph.ts.SourceFile): void {
    const { ts } = program.checking;
    const named = new NamedTypes(program);
    for (const { name, node } of new FileMembers(ts, program.names, source).declarations()) {
      const id = identity(name);
      const own = this.#members.has(id) ? named.in(ownTypes(ts, node), false) : [];
      if (own.length > 0) this.#named.set(id, [...new Set([...this.#named.get(id) ?? [], ...own])]);
      if (!typeDeclaration(ts, node)) continue;
      const type = this.#types.get(id) ?? { path: name.path, fields: [] };
      type.fields = [...new Set([...type.fields, ...named.in(fieldTypes(ts, node), true)])];
      this.#types.set(id, type);
    }
  }

  facts(): TypeFacts {
    return { named: this.#named, types: this.#types };
  }
}

// The types that the members of the surface inventory and the types of the files that it read name, with the programs of the
// inventory.
export function typeFacts(sources: SurfaceSources, surface: Pick<SurfaceInventory, 'components'>): TypeFacts {
  const indexed = new Map(sources.snapshot.files.map(file => [file.path, file]));
  const files = surface.components.flatMap(({ files: paths }) => paths.flatMap(path => indexed.get(path) ?? []));
  const reader = new TypeFactsReader(surface.components.flatMap(({ members }) => members.map(({ id }) => id)));
  for (const program of surfacePrograms(sources, files)) for (const { source } of program.files) reader.read(program, source);
  return reader.facts();
}
