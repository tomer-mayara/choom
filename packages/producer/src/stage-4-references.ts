import { posix } from 'node:path';
import type * as TsMorph from 'ts-morph';
import type { FileSettings } from './compiler-settings.ts';
import { type Fields, sourceExtension } from './record-checks.ts';
import { openSnapshotProject, type PassView, type ProjectTools, type SnapshotProject, snapshotPath, virtualRoot }
  from './snapshot-project.ts';
import type { SnapshotFiles } from './stage-1-settings.ts';

// The query project of the type checker, the module names of the loading sites and
// the name of the checker tool, which the interface pass and the call graph use. In a
// run of the six stages, the Stage 4 references action also saved the references to a
// symbol of one source file of the graph scope in this module, with the loading sites
// that the query did not follow. The six stages are retired (CR-006, ticket R1), and
// that action went with them.

// The loading sites whose module name the compiler resolves, with the require calls of JavaScript files.
const importKinds = new Set(['import', 're-export', 'import-equals', 'import-type', 'dynamic-import']);
// The type checker does not read a require call in a TypeScript file as an import.
const typeScriptFile = /\.(?:[cm]?ts|tsx)$/;
// ./, ../ or /, and . or .. alone.
const relativeName = /^(?:\.\.?(?:\/|$)|\/)/;
// The JavaScript files of the scope are part of the compiler program only with allowJs.
const queryOptions = { allowJs: true };

// The snapshot project of a query of the type checker: the compiler settings of a file
// with queryOptions, and the files that the query reads. With the view of a pass, the
// project does not see a file that the pass does not read, and it has the links of the
// workspace members of the pass.
export function queryProject(snapshot: SnapshotFiles, settings: FileSettings, tools: ProjectTools,
  paths: readonly string[], view?: PassView): SnapshotProject {
  const project = openSnapshotProject(snapshot, { ...settings.project,
    compilerOptions: { ...settings.project.compilerOptions, ...queryOptions } }, tools, view);
  for (const path of paths) project.sourceFile(path);
  return project;
}

// The name of the tool in the records of the queries that use the type checker.
export const checkerTool = 'ts-morph snapshot project (TypeScript type checker)';

// The key of the paths option that a non-relative module name matches, as TypeScript matches it: a key without *
// that equals the name, else the key with one * whose prefix and suffix the name has, with the longest prefix. A key
// * alone matches every package name, so it does not make a name an alias.
export function pathsAliasKey(paths: Readonly<Fields>, name: string): string | undefined {
  if (!name.includes('*') && Object.hasOwn(paths, name)) return name;
  let best: string | undefined;
  for (const key of Object.keys(paths)) {
    const [prefix = '', suffix, extra] = key.split('*');
    if (suffix === undefined || extra !== undefined || key === '*' || name.length < prefix.length + suffix.length ||
      !name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    if (best === undefined || prefix.length > best.indexOf('*')) best = key;
  }
  return best;
}

// The snapshot paths that a paths alias names: each target of its key, with the part of the name that the * matched,
// from the base folder of the paths option.
function aliasTargets(options: Readonly<Fields>, key: string, name: string): string[] {
  const star = key.indexOf('*');
  const part = star < 0 ? '' : name.slice(star, name.length - (key.length - star - 1));
  const base = String(options.baseUrl ?? options.pathsBasePath ?? virtualRoot);
  const targets = (options.paths as Fields)[key];
  return (Array.isArray(targets) ? targets : []).filter(target => typeof target === 'string')
    .map(target => snapshotPath(posix.resolve(base, star < 0 ? target : target.replace('*', part))));
}

// The module name of a loading site: the module specifier of a declaration, or the literal of an import type or a call.
export function moduleNameOf(ts: typeof TsMorph.ts, node: TsMorph.ts.Node): TsMorph.ts.StringLiteralLike | undefined {
  const name = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
    : ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference) ? node.moduleReference.expression
      : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) ? node.argument.literal
        : ts.isCallExpression(node) ? node.arguments[0] : undefined;
  return name !== undefined && ts.isStringLiteralLike(name) ? name : undefined;
}

// Whether a loading site of a file, by its kind, loads a module whose name the compiler resolves: an import, an export
// from, an import =, an import type, a dynamic import, or a require call of a JavaScript file.
export function compilerLoad(path: string, kind: string): boolean {
  return importKinds.has(kind) || (kind === 'require-candidate' && !typeScriptFile.test(path));
}

// What a module name of a file can name in the snapshot: `relative` for a relative module name, `alias` for a paths
// alias, else undefined. `dataFile` is true when the name names a snapshot file that is not source code, such as
// ./theme.css, which holds no declaration.
export function localModuleName(path: string, specifier: string, inventory: ReadonlySet<string>, options: Readonly<Fields>):
  { kind: 'relative' | 'alias'; dataFile: boolean } | undefined {
  const dataFile = (named: string): boolean => inventory.has(named) && !sourceExtension.test(named);
  if (relativeName.test(specifier))
    return { kind: 'relative', dataFile: dataFile(snapshotPath(posix.resolve(posix.dirname(virtualRoot + '/' + path), specifier))) };
  const key = pathsAliasKey((options.paths ?? {}) as Fields, specifier);
  return key === undefined ? undefined : { kind: 'alias', dataFile: aliasTargets(options, key, specifier).some(dataFile) };
}
