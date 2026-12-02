import type * as TsMorph from 'ts-morph';
import { innerValue } from './components-outline.ts';

// The signature of a declaration of the surface inventory (CR-006, ticket I1). A function, a
// method or an accessor has a signature: the text of the source, with each run of white
// space as one space. Each other declaration has null. The tool computes no type.
// docs/design/app-a/pass-records.md gives the rule of each kind of declaration in a table.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type SourceFile = TsMorph.ts.SourceFile;
type FunctionLike = TsMorph.ts.SignatureDeclarationBase;

export class Signatures {
  readonly #ts: Ts;
  readonly #source: SourceFile;

  constructor(ts: Ts, source: SourceFile) {
    this.#ts = ts;
    this.#source = source;
  }

  // The signature of a declaration of the file:
  // - a function or a method with a name: the text from its name to the end of its return
  //   type, or of its parameters;
  // - a function declaration without a name, the default export: default, then the text of
  //   the function from its type parameters, or from its parameters;
  // - a get or a set accessor: get or set, then the text from its name;
  // - a variable, a property or a default export or export = whose value is an arrow
  //   function or a function expression: the name of the variable or the property, or default
  //   or export=, then the text of the function.
  // Null for each other declaration.
  of(node: Node): string | null {
    const ts = this.#ts;
    if (ts.isGetAccessorDeclaration(node) || ts.isSetAccessorDeclaration(node))
      return (ts.isGetAccessorDeclaration(node) ? 'get ' : 'set ') + this.#fromName(node.name, node);
    if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isMethodSignature(node))
      return node.name === undefined ? 'default' + this.#function(node) : this.#fromName(node.name, node);
    const value = this.#functionValue(node);
    if (value === undefined) return null;
    if (ts.isExportAssignment(node)) return (node.isExportEquals ? 'export=' : 'default') + this.#function(value);
    const { name } = node as TsMorph.ts.NamedDeclaration;
    return name === undefined ? null : this.#text(name.getStart(this.#source), name.end) + this.#function(value);
  }

  // The arrow function or the function expression that is the value of a variable, a
  // property, a default export or an export =, through parentheses and type assertions.
  #functionValue(node: Node): TsMorph.ts.ArrowFunction | TsMorph.ts.FunctionExpression | undefined {
    const ts = this.#ts;
    const expression = ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node)
      ? node.initializer : ts.isExportAssignment(node) ? node.expression : undefined;
    const value = expression === undefined ? undefined : innerValue(ts, expression);
    return value !== undefined && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)) ? value : undefined;
  }

  // The text from the name of a function, a method or an accessor to the end of its return type, or of its parameters.
  #fromName(name: Node, declaration: FunctionLike): string {
    return this.#text(name.getStart(this.#source), this.#end(declaration));
  }

  // The text of a function from its type parameters, or from its parameters, to the end of its
  // return type, or of its parameters. One parameter without parentheses gets parentheses.
  #function(declaration: FunctionLike): string {
    const ts = this.#ts;
    const children = declaration.getChildren(this.#source);
    const first = children.find(child => child.kind === (declaration.typeParameters === undefined
      ? ts.SyntaxKind.OpenParenToken : ts.SyntaxKind.LessThanToken));
    if (first !== undefined) return this.#text(first.getStart(this.#source), this.#end(declaration));
    const { parameters } = declaration;
    return '(' + this.#text(parameters.length === 0 ? parameters.pos : (parameters[0] as Node).getStart(this.#source), parameters.end) + ')';
  }

  // The end of the return type of a function, or of its parameters: the closing parenthesis, or
  // the one parameter without parentheses of an arrow function.
  #end(declaration: FunctionLike): number {
    if (declaration.type !== undefined) return declaration.type.end;
    const close = declaration.getChildren(this.#source).find(child => child.kind === this.#ts.SyntaxKind.CloseParenToken);
    return close?.end ?? declaration.parameters.end;
  }

  // The text of the source between two positions, with each run of white space as one space.
  #text(start: number, end: number): string {
    return this.#source.text.slice(start, end).replace(/\s+/g, ' ');
  }
}
