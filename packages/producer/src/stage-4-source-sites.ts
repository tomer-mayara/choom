import type { ts as TypeScript } from 'ts-morph';

// The loading sites of a parsed JavaScript or TypeScript file: the import and
// re-export syntax, the dynamic imports, the require calls and the candidate resource
// calls. The call graph reads the module names of the sites. In a run of the six
// stages, Stage 4 collect also saved the sites of each file of the graph profile scope
// in this module, with the parser diagnostics. The six stages are retired (CR-006,
// ticket R1), and that record went with them.
type Ts = typeof TypeScript;
// The kind of a site, its literal specifier or null, and its type-only and dynamic flags.
type Site = [kind: string, specifier: string | null, typeOnly: boolean | null, dynamic: boolean | null];
// A site of a parsed file: its node, and its kind, specifier and flags.
export interface FileSite { node: TypeScript.Node; site: Site }

const resourceCalls = new Set(['fetch', 'invoke', 'readFile', 'readFileSync', 'writeFile', 'writeFileSync',
  'appendFile', 'appendFileSync', 'open', 'openSync', 'mkdir', 'mkdirSync', 'rm', 'unlink',
  'readTextFile', 'writeTextFile', 'readDir', 'getItem', 'setItem', 'removeItem', 'query',
  'execute', 'connect', 'send', 'publish', 'subscribe']);

const literal = (ts: Ts, value: TypeScript.Node | undefined): string | null =>
  value && ts.isStringLiteral(value) ? value.text : null;

// The site of an import, re-export or import-equals declaration or an import type, or undefined.
function declarationSite(ts: Ts, node: TypeScript.Node): Site | undefined {
  if (ts.isImportDeclaration(node))
    return ['import', literal(ts, node.moduleSpecifier), Boolean(node.importClause?.isTypeOnly), false];
  if (ts.isExportDeclaration(node) && node.moduleSpecifier)
    return ['re-export', literal(ts, node.moduleSpecifier), node.isTypeOnly, false];
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
    return ['import-equals', literal(ts, node.moduleReference.expression), node.isTypeOnly, false];
  if (ts.isImportTypeNode(node))
    return ['import-type', literal(ts, ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined), true, false];
  return undefined;
}

// The site of a dynamic import, a require or require.resolve call or a candidate resource call, or undefined.
function callSite(ts: Ts, node: TypeScript.CallExpression, source: TypeScript.SourceFile): Site | undefined {
  const callee = node.expression;
  const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : null;
  const value = node.arguments[0];
  const specifier = value && (ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value)) ? value.text : null;
  if (callee.kind === ts.SyntaxKind.ImportKeyword) return ['dynamic-import', specifier, false, true];
  if (ts.isIdentifier(callee) && name === 'require') return ['require-candidate', specifier, false, false];
  if (ts.isPropertyAccessExpression(callee) && callee.expression.getText(source) === 'require' && name === 'resolve')
    return ['require-resolve-candidate', specifier, null, false];
  if (resourceCalls.has(name as string)) return ['resource-call-candidate', null, null, null];
  return undefined;
}

// The sites of a parsed file, in the order of its syntax tree. The call graph finds
// the site of a node with it.
export function fileSites(ts: Ts, source: TypeScript.SourceFile): FileSite[] {
  const found: FileSite[] = [];
  const visit = (node: TypeScript.Node): void => {
    const site = declarationSite(ts, node) ?? (ts.isCallExpression(node) ? callSite(ts, node, source) : undefined);
    if (site) found.push({ node, site });
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}
