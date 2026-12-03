import { posix } from 'node:path';
import type * as TsMorph from 'ts-morph';
import { assert } from './record-checks.ts';
import { type InventoryFile, SnapshotFileSystem, type SnapshotFiles } from './stage-1-settings.ts';

// The ts-morph project of a saved snapshot. It runs on the in-memory file system
// of the Stage 1 settings collector, which holds only the indexed regular files of
// the snapshot below the virtual root /repo. A file read checks the saved bytes
// against the inventory size and digest. Any other path is not found: the project
// never reads the disk outside the indexed files, and it records each request for
// a path that the snapshot does not hold. The project uses the compiler settings
// that the caller gives. A compiler input that the settings or a loaded file name
// and the snapshot does not hold is a gap, and the project opens without it.
export type ProjectTools = Pick<typeof TsMorph, 'InMemoryFileSystemHost' | 'Project' | 'ts'>;
// The rule of a pass that does not read some indexed files (CR-006): why the pass does
// not read a file, or undefined when it reads the file. Without a rule, a file that is
// not UTF-8 text stops the read.
type UnreadRule = (file: InventoryFile) => string | undefined;
// The links of the workspace members of a pass (CR-006, ticket G5), as a package manager
// makes them in a node_modules folder: for the folder of each link, such as
// node_modules/@shop/model, the folder of the member that it names, such as packages/model.
// Both are snapshot paths, and . is the root folder of the snapshot.
export type PackageLinks = ReadonlyMap<string, string>;
// What a pass changes in the view of the project (CR-006): the rule of the files that the
// pass does not read, and the links of the workspace members.
export interface PassView { unread?: UnreadRule; links?: PackageLinks }
// The compiler settings of the project: their reference in the Stage 1 settings
// record (null for none), the configuration file that names the compiler inputs, the
// files entries of that configuration as it writes them, and the parsed compiler options.
export interface ProjectSettings {
  ref: string | null; configPath: string | null; files: readonly string[]; compilerOptions: Record<string, unknown>;
}
// A request of the project for a path that the snapshot does not hold. The answer was "not found".
export interface OutsideRead { operation: 'read-file' | 'read-directory' | 'file-exists' | 'directory-exists'; path: string }
// A compiler input that the snapshot does not hold: a files entry or a types entry
// of the settings, or a reference path or reference types directive of a loaded
// file. It has the fields of a discovery gap without its ID and evidence. Its subject
// is the snapshot file that names the input: the configuration file or the loaded
// file. `missing` and the reason name the missing file or type package.
interface ProjectGap {
  kind: 'missing-compiler-input'; input: 'files' | 'types' | 'reference-path' | 'reference-types'; missing: string;
  subjectRefs: string[]; reason: string;
}
export interface SnapshotProject {
  readonly project: TsMorph.Project;
  // The TypeScript of ts-morph, which the project uses.
  readonly ts: ProjectTools['ts'];
  // Adds an indexed regular file of the snapshot to the project and returns it.
  sourceFile(path: string): TsMorph.SourceFile;
  outsideReads(): OutsideRead[];
  gaps(): ProjectGap[];
}

export const virtualRoot = '/repo';
// The text of a source file is its saved bytes as UTF-8. A file that is not UTF-8 text stops the read.
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const readOnly = (): Error => new Error('The snapshot project is read-only.');
const standard = (path: string): string => posix.resolve(virtualRoot, path);
// The snapshot path of a project path, or the project path when it is outside the virtual root.
export const snapshotPath = (path: string): string =>
  path.startsWith(virtualRoot + '/') ? path.slice(virtualRoot.length + 1) : path;
// The file names that a reference path directive without an extension can name, as TypeScript tries them.
const referenceExtensions = ['.ts', '.tsx', '.d.ts'];
const missingFile = 'but the snapshot does not hold that file.';
const missingTypes = 'but the snapshot holds no declaration file for it.';
const openedWithout = 'The project opened without it.';

// Gives each indexed file in the folder of a workspace member a second path in the folder
// of each link that names the member, as a link of a package manager does. The file at
// that path is the indexed file, with its bytes and its digest. Returns the path of the
// indexed file of each such path. The caller gives no link in a folder that the snapshot holds.
function linkFiles(files: SnapshotFileSystem, links: PackageLinks): Map<string, string> {
  const linked = new Map<string, string>();
  if (links.size === 0) return linked;
  const linksOf = new Map<string, string[]>();
  for (const [link, member] of links) {
    const folder = posix.join(virtualRoot, member);
    linksOf.set(folder, [...linksOf.get(folder) ?? [], posix.join(virtualRoot, link)]);
  }
  for (const [path, file] of [...files.indexed]) {
    for (let folder = posix.dirname(path); folder !== '/'; folder = posix.dirname(folder)) {
      for (const link of linksOf.get(folder) ?? []) {
        const linkPath = link + path.slice(folder.length);
        files.indexed.set(linkPath, file);
        files.memory.writeFileSync(linkPath, '');
        linked.set(linkPath, path);
      }
    }
  }
  return linked;
}

// The file system host of the project: the indexed files of the snapshot, read only.
// The in-memory file system holds only the indexed files, so it answers "not found"
// for any other path, with the errors that ts-morph expects.
class SnapshotHost implements TsMorph.FileSystemHost {
  readonly outside = new Map<string, OutsideRead>();
  private readonly files: SnapshotFileSystem;
  private readonly unread: UnreadRule | undefined;
  // The path of the indexed file of each path that a link gives.
  private readonly linked: ReadonlyMap<string, string>;
  // TypeScript can catch an error of a host read, so the project checks this failure after each operation.
  private failure: unknown;

  constructor(files: SnapshotFileSystem, view: PassView) {
    this.files = files;
    this.unread = view.unread;
    this.linked = linkFiles(files, view.links ?? new Map());
  }

  private outsideRead(operation: OutsideRead['operation'], path: string): void {
    const key = operation + ' ' + path;
    if (!this.outside.has(key)) this.outside.set(key, { operation, path });
  }

  // The indexed file at a path, or undefined for a path that the snapshot does not hold.
  // At the first request for a file that the rule of the pass does not read, the
  // project removes the file, so that it answers "not found" for it after that.
  private indexed(path: string): InventoryFile | undefined {
    const file = this.files.indexed.get(path);
    if (file === undefined || this.unread === undefined) return file;
    let reason: string | undefined;
    try {
      reason = this.unread(file);
    } catch (error) {
      this.failure ??= error;
      throw error;
    }
    if (reason === undefined) return file;
    this.files.indexed.delete(path);
    this.files.memory.deleteSync(path);
    return undefined;
  }

  // Throws the first failed read of an indexed file, if there was one.
  check(): void {
    this.files.checkSnapshot();
    if (this.failure !== undefined) throw this.failure;
  }

  isCaseSensitive(): boolean { return true; }
  getCurrentDirectory(): string { return virtualRoot; }
  // The real path of a path that a link gives is the path of the file in the folder of the member.
  realpathSync(path: string): string { return this.linked.get(path) ?? path; }

  fileExistsSync(path: string): boolean {
    const found = this.indexed(standard(path)) !== undefined;
    if (!found) this.outsideRead('file-exists', standard(path));
    return found;
  }

  fileExists(path: string): Promise<boolean> { return Promise.resolve(this.fileExistsSync(path)); }

  directoryExistsSync(path: string): boolean {
    const found = this.files.memory.directoryExistsSync(standard(path));
    if (!found) this.outsideRead('directory-exists', standard(path));
    return found;
  }

  directoryExists(path: string): Promise<boolean> { return Promise.resolve(this.directoryExistsSync(path)); }

  readFileSync(path: string): string {
    const file = this.indexed(standard(path));
    if (file === undefined) {
      this.outsideRead('read-file', standard(path));
      return this.files.memory.readFileSync(standard(path));
    }
    try {
      return utf8.decode(this.files.readSnapshotBytes(file));
    } catch (error) {
      this.failure ??= error;
      throw error;
    }
  }

  readFile(path: string): Promise<string> {
    try {
      return Promise.resolve(this.readFileSync(path));
    } catch (error) {
      return Promise.reject(error as Error);
    }
  }

  readDirSync(path: string): TsMorph.RuntimeDirEntry[] {
    if (!this.files.memory.directoryExistsSync(standard(path))) this.outsideRead('read-directory', standard(path));
    return this.files.memory.readDirSync(standard(path));
  }

  globSync(patterns: readonly string[]): string[] { return this.files.memory.globSync(patterns); }
  glob(patterns: readonly string[]): Promise<string[]> { return Promise.resolve(this.globSync(patterns)); }
  writeFileSync(): void { throw readOnly(); }
  writeFile(): Promise<void> { return Promise.reject(readOnly()); }
  mkdirSync(): void { throw readOnly(); }
  mkdir(): Promise<void> { return Promise.reject(readOnly()); }
  deleteSync(): void { throw readOnly(); }
  delete(): Promise<void> { return Promise.reject(readOnly()); }
  moveSync(): void { throw readOnly(); }
  move(): Promise<void> { return Promise.reject(readOnly()); }
  copySync(): void { throw readOnly(); }
  copy(): Promise<void> { return Promise.reject(readOnly()); }
}

// Whether a type package resolves in the snapshot, as TypeScript resolves a types
// entry or a reference types directive of the containing file.
function typesResolve(project: TsMorph.Project, ts: ProjectTools['ts'], name: string, containingFile: string): boolean {
  const resolution = ts.resolveTypeReferenceDirective(name, containingFile, project.compilerOptions.get(),
    project.getModuleResolutionHost());
  return resolution.resolvedTypeReferenceDirective?.resolvedFileName !== undefined;
}

// The files entries and the types entries of the settings that the snapshot does not hold.
function settingsGaps(settings: ProjectSettings, files: SnapshotFileSystem, project: TsMorph.Project,
  ts: ProjectTools['ts']): ProjectGap[] {
  if (settings.configPath === null) return [];
  const folder = posix.dirname(settings.configPath);
  const config = snapshotPath(settings.configPath);
  const named = settings.ref === null ? config : `${config} (${settings.ref})`;
  const gaps: ProjectGap[] = [];
  for (const entry of settings.files) {
    const target = posix.resolve(folder, entry);
    if (files.indexed.has(target)) continue;
    const missing = snapshotPath(target);
    gaps.push({ kind: 'missing-compiler-input', input: 'files', missing, subjectRefs: [config],
      reason: `${named} names ${missing} in its files list, ${missingFile} ${openedWithout}` });
  }
  const types = settings.compilerOptions.types;
  // TypeScript resolves the types entries from this file name in the configuration folder.
  const containingFile = posix.join(folder, '__inferred type names__.ts');
  for (const name of Array.isArray(types) ? types.filter(type => typeof type === 'string') : []) {
    if (typesResolve(project, ts, name, containingFile)) continue;
    gaps.push({ kind: 'missing-compiler-input', input: 'types', missing: name, subjectRefs: [config],
      reason: `${named} names the type package ${name} in its types list, ${missingTypes} ${openedWithout}` });
  }
  return gaps;
}

// The reference path and reference types directives of a loaded file that the snapshot does not hold, in source order.
function referenceGaps(file: TsMorph.SourceFile, files: SnapshotFileSystem, project: TsMorph.Project,
  ts: ProjectTools['ts']): ProjectGap[] {
  const virtual: string = file.getFilePath();
  const path = snapshotPath(virtual);
  const { referencedFiles, typeReferenceDirectives } = file.compilerNode;
  const directives = [...referencedFiles.map(reference => ({ reference, types: false })),
    ...typeReferenceDirectives.map(reference => ({ reference, types: true }))].sort((a, b) => a.reference.pos - b.reference.pos);
  return directives.flatMap(({ reference: { fileName }, types }): ProjectGap[] => {
    if (types) return typesResolve(project, ts, fileName, virtual) ? [] : [{ kind: 'missing-compiler-input',
      input: 'reference-types', missing: fileName, subjectRefs: [path],
      reason: `${path} names the type package ${fileName} in a reference types directive, ${missingTypes}` }];
    const target = posix.resolve(posix.dirname(virtual), fileName);
    const names = posix.extname(target) ? [target] : referenceExtensions.map(extension => target + extension);
    if (names.some(name => files.indexed.has(name))) return [];
    const missing = snapshotPath(target);
    return [{ kind: 'missing-compiler-input', input: 'reference-path', missing, subjectRefs: [path],
      reason: `${path} names ${missing} in a reference path directive, ${missingFile}` }];
  });
}

// Opens the project of the saved snapshot with the compiler settings. The project
// adds no file until the caller asks for one. With the rule of a pass, the project does
// not see a file that the pass does not read. With the links of a pass, the type checker
// finds a workspace member by its name, and it reads each file of the member at its own
// path, also when the settings set preserveSymlinks: so it holds one file for one snapshot file.
export function openSnapshotProject(snapshot: SnapshotFiles, settings: ProjectSettings, tools: ProjectTools,
  view: PassView = {}): SnapshotProject {
  const files = new SnapshotFileSystem(snapshot, tools);
  const host = new SnapshotHost(files, view);
  const compilerOptions = view.links === undefined ? settings.compilerOptions
    : { ...settings.compilerOptions, preserveSymlinks: false };
  const project = new tools.Project({ fileSystem: host, compilerOptions: compilerOptions as TsMorph.CompilerOptions });
  const gaps = settingsGaps(settings, files, project, tools.ts);
  host.check();
  const loaded = new Set<string>();
  function sourceFile(path: string): TsMorph.SourceFile {
    const virtual = posix.join(virtualRoot, path);
    assert(virtual === virtualRoot + '/' + path && files.indexed.has(virtual), 'Path is outside the indexed regular files: ' + path);
    const file = project.addSourceFileAtPath(virtual);
    host.check();
    if (!loaded.has(virtual)) gaps.push(...referenceGaps(file, files, project, tools.ts));
    loaded.add(virtual);
    return file;
  }
  return { project, ts: tools.ts, sourceFile, outsideReads: () => [...host.outside.values()], gaps: () => [...gaps] };
}

// A project that reads syntax only: without compiler settings, TypeScript parses
// each file at the latest language level.
const syntaxOnly: ProjectSettings = { ref: null, configPath: null, files: [], compilerOptions: {} };

// The parser of the syntax reader, as the records of the source queries name it.
export const syntaxParser = 'ts-morph snapshot project (TypeScript parser, Latest)';

// Parses one indexed regular file of the snapshot and gives its syntax tree to read.
export type SyntaxReader =<Result>(path: string, read: (source: TsMorph.ts.SourceFile) => Result) => Result;

// Opens a project without compiler settings on the saved snapshot. Each file is
// parsed when it is read and forgotten after, so the project holds at most one
// file. The component pass reads its files with it, as the source queries of
// Stages 3, 4 and 5 did in a run of the six stages.
export function openSyntaxReader(snapshot: SnapshotFiles, tools: ProjectTools): SyntaxReader {
  const { sourceFile } = openSnapshotProject(snapshot, syntaxOnly, tools);
  return (path, read) => {
    const file = sourceFile(path);
    try {
      return read(file.compilerNode);
    } finally {
      file.forget();
    }
  };
}

// The line of a position in the text that the parser read, as the excerpts number
// lines: CRLF, CR and LF end a line, and U+2028 and U+2029 do not. The text leaves
// out a byte order mark at the start of a file.
export function lineLookup(text: string): (position: number) => number {
  const lineStarts = [0];
  for (const match of text.matchAll(/\r\n|\r|\n/g)) lineStarts.push(match.index + match[0].length);
  return position => {
    let low = 0; let high = lineStarts.length;
    while (low + 1 < high) {
      const middle = (low + high) >>> 1;
      if ((lineStarts[middle] as number) <= position) low = middle;
      else high = middle;
    }
    return low + 1;
  };
}

// The parser diagnostics of a parsed file. TypeScript keeps them in an internal field.
export function parseDiagnostics(source: TsMorph.ts.SourceFile): TsMorph.ts.Diagnostic[] {
  return (source as TsMorph.ts.SourceFile & { parseDiagnostics?: TsMorph.ts.Diagnostic[] }).parseDiagnostics ?? [];
}
