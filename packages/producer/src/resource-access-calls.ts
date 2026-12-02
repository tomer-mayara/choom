import type * as TsMorph from 'ts-morph';

// The name of the function or the method that holds a node in the source. The call
// graph names the caller of a site with it. In a run of the six stages, Stage 4 also
// found the calls of the resource access rules in this module. The six stages are
// retired (CR-006, ticket R1), and those rules went with them.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;

// The text of the name of a declaration: a name, a string, a number or a private name.
function nameText(ts: Ts, name: Node | undefined): string | null {
  return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ||
    ts.isPrivateIdentifier(name)) ? name.text : null;
}

// The name of a function or a method as the source declares it. A function without
// a name takes the name of the variable or the property whose value it is. A member
// of a class with a name has the class name first.
function holderName(ts: Ts, holder: TsMorph.ts.FunctionLikeDeclaration): string | null {
  const parent = holder.parent;
  const valueOf = holder.name === undefined && (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent)) && parent.initializer === holder;
  const declaration: TsMorph.ts.NamedDeclaration = valueOf ? parent as TsMorph.ts.NamedDeclaration : holder;
  const name = ts.isConstructorDeclaration(declaration) ? 'constructor' : nameText(ts, declaration.name);
  const owner = declaration.parent;
  const className = (ts.isClassDeclaration(owner) || ts.isClassExpression(owner)) ? owner.name?.text : undefined;
  return name !== null && className !== undefined ? className + '.' + name : name;
}

// The kind of a node that can hold a site: a method, a function, or undefined for another node.
function holderKind(ts: Ts, node: Node): 'function' | 'method' | undefined {
  if (ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)) return 'method';
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) ? 'function' : undefined;
}

// The name of the nearest function or method with a name that holds a node, or null
// when none holds it. A function without a name, such as a callback, is skipped.
export function namedSourceContext(ts: Ts, node: Node): string | null {
  for (let holder = node.parent; holder !== undefined; holder = holder.parent) {
    const name = holderKind(ts, holder) === undefined ? null : holderName(ts, holder as TsMorph.ts.FunctionLikeDeclaration);
    if (name !== null) return name;
  }
  return null;
}
