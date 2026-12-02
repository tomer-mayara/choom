import type * as TsMorph from 'ts-morph';

// The top-level declarations of one source file, from the syntax of that file only,
// and the positions and ranges of its nodes. The outline of the component pass, the
// surface inventory of the interface pass and the call graph read them. In a run of
// the six stages, the Stage 3 exports action also listed the exports of a file in this
// module. The six stages are retired (CR-006, ticket R1), and that list went with them.
type Ts = typeof TsMorph.ts;
type SourceFile = TsMorph.ts.SourceFile;
type Statement = TsMorph.ts.Statement;
// The kinds of a top-level declaration of a name of the file.
type DeclarationKind = 'function' | 'class' | 'interface' | 'type' | 'enum' | 'variable' | 'namespace';
// A top-level declaration of names of the file: its kind and the nodes of its names.
export interface LocalDeclaration { kind: DeclarationKind; names: TsMorph.ts.Identifier[] }
// A position in the file: 1-based line and column, in UTF-16 code units, as in the other source records.
export interface SourcePosition { line: number; column: number }

// The kind of a top-level declaration of names of this file, or undefined for another statement.
function localKind(ts: Ts, statement: Statement): DeclarationKind | undefined {
  if (ts.isFunctionDeclaration(statement)) return 'function';
  if (ts.isClassDeclaration(statement)) return 'class';
  if (ts.isInterfaceDeclaration(statement)) return 'interface';
  if (ts.isTypeAliasDeclaration(statement)) return 'type';
  if (ts.isEnumDeclaration(statement)) return 'enum';
  if (ts.isVariableStatement(statement)) return 'variable';
  // A module with a string name and declare global declare names outside this file.
  if (ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name) && !(statement.flags & ts.NodeFlags.GlobalAugmentation))
    return 'namespace';
  return undefined;
}

function bindingNames(ts: Ts, name: TsMorph.ts.BindingName): TsMorph.ts.Identifier[] {
  if (ts.isIdentifier(name)) return [name];
  return name.elements.flatMap(element => ts.isOmittedExpression(element) ? [] : bindingNames(ts, element.name));
}

// The name nodes of a top-level declaration.
function declaredNameNodes(ts: Ts, statement: Statement): TsMorph.ts.Identifier[] {
  if (ts.isVariableStatement(statement))
    return statement.declarationList.declarations.flatMap(declaration => bindingNames(ts, declaration.name));
  const name = (statement as { name?: TsMorph.ts.Node }).name;
  return name !== undefined && ts.isIdentifier(name) ? [name] : [];
}

// The kind and the name nodes of a top-level declaration of this file, or undefined
// for a statement that declares no name here. An import or an import = declaration
// names a declaration of another file. An anonymous default export has no name node.
export function localDeclaration(ts: Ts, statement: Statement): LocalDeclaration | undefined {
  const kind = localKind(ts, statement);
  return kind === undefined ? undefined : { kind, names: declaredNameNodes(ts, statement) };
}

// The name nodes of the top-level declarations of a file, in source order.
export function topLevelNames(ts: Ts, source: SourceFile): TsMorph.ts.Identifier[] {
  return source.statements.flatMap(statement => localDeclaration(ts, statement)?.names ?? []);
}

// The 1-based line and column of an offset in the text of a file.
export function sourcePosition(source: SourceFile, offset: number): SourcePosition {
  const { line, character } = source.getLineAndCharacterOfPosition(offset);
  return { line: line + 1, column: character + 1 };
}
