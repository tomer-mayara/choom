import { posix } from 'node:path';
import { namedParsingProfile, type ParsingProfile } from './parsing-profile.ts';
import { assert, type Fields, text } from './record-checks.ts';

// The compiler contexts of saved source files, which compiler-settings.ts applies to
// one file for the interface pass and the call graph, and the type of picomatch. A
// snapshot without project settings uses the Choom parsing profile that the settings
// record names. Saved JSON stays an unchecked value until the checks below read it. In
// a run of the six stages, Stage 4 start also saved the graph profile in this module:
// the compiler contexts of the Stage 3 source scope with their passes by the module
// kinds of their files, the traversal roots, and the notes with their limits. The six
// stages are retired (CR-006, ticket R1), and that profile went with them.
export interface SourceFile { path: string; sha256: string }
interface Alias { name: string; alias: string }
interface ConfigurationLimit { configRef: string; reason: string }
// A compiler context: its name, the files that it selects, the reference of its
// settings (null for the fallback), the options that the parser gets, the path
// aliases, and for a configuration its entry in the settings record.
export interface CompilerContext {
  name: string; files: SourceFile[]; ref: string | null; options: Fields; aliases: Alias[]; config: Fields | null;
}
export interface CompilerContexts {
  groups: CompilerContext[]; configurationLimits: ConfigurationLimit[]; parsingProfile: ParsingProfile | null;
}
type Matcher = (path: string) => boolean;
export type Picomatch = (pattern: string, options: { dot: boolean }) => Matcher;

const compilerKeys = ['target', 'module', 'moduleResolution', 'jsx', 'verbatimModuleSyntax'];

// The options of a compiler context that the parser gets: the parsed values of
// the compiler keys. Each is an enum value of the pinned TypeScript, or a boolean.
function parserOptions(compilerOptions: unknown, path: unknown): Fields {
  const parsed = (compilerOptions ?? {}) as Fields;
  const options = Object.fromEntries(compilerKeys.filter(key => Object.hasOwn(parsed, key)).map(key => [key, parsed[key]]));
  assert(Object.entries(options).every(([key, value]) => key === 'verbatimModuleSyntax'
    ? typeof value === 'boolean' : Number.isSafeInteger(value) && (value as number) >= 0), 'Unsupported compiler option values: ' + path);
  return options;
}

// The recorded single-target path aliases of a context. Other forms are omitted with a limit.
function pathAliases(compilerOptions: Fields | undefined, ref: string, configurationLimits: ConfigurationLimit[]): Alias[] {
  const aliases: Alias[] = [];
  const paths = (compilerOptions?.paths ?? {}) as Fields;
  const base = compilerOptions?.baseUrl ?? compilerOptions?.pathsBasePath;
  for (const [name, targets] of Object.entries(paths)) {
    const target = Array.isArray(targets) && targets.length === 1 && text(targets[0]) && text(base)
      ? posix.resolve(base, targets[0]) : null;
    if (!/^[A-Za-z0-9@._/-]+\*?$/.test(name) || !target?.startsWith('/repo/') ||
      !/^[A-Za-z0-9._/-]+\*?$/.test(target) || name.endsWith('*') !== target.endsWith('*')) {
      configurationLimits.push({ configRef: ref, reason: 'Alias is outside the supported single-target form and was omitted: ' + name });
      continue;
    }
    aliases.push({ name, alias: target });
  }
  if (compilerOptions?.baseUrl)
    configurationLimits.push({ configRef: ref, reason: 'baseUrl-only bare imports are not resolved; only the recorded explicit path aliases are approximated.' });
  return aliases;
}

// One group for each fully parsed compiler file selection that selects saved source.
function compilerGroups(settings: Fields, sourceFiles: SourceFile[], settingsRef: string):
  { groups: CompilerContext[]; configurationLimits: ConfigurationLimit[] } {
  const configurationLimits: ConfigurationLimit[] = [];
  const groups: CompilerContext[] = [];
  for (const [index, config] of ((settings.configs ?? []) as Fields[]).entries()) {
    const ref = settingsRef + '#/configs/' + index;
    if (config.status !== 'parsed' || !Array.isArray(config.fileNames)) {
      configurationLimits.push({ configRef: ref, reason: 'No fully parsed saved file selection; affected files use another supported context or the fallback.' });
      continue;
    }
    const configured = new Set((config.fileNames as string[]).map(path => path.startsWith('/repo/') ? path.slice(6) : path));
    const files = sourceFiles.filter(file => configured.has(file.path));
    if (!files.length) {
      configurationLimits.push({ configRef: ref, reason: 'This compiler context selects no indexed JS/TS scan files.' });
      continue;
    }
    const options = parserOptions(config.compilerOptions, config.path);
    const aliases = pathAliases(config.compilerOptions as Fields | undefined, ref, configurationLimits);
    groups.push({ name: 'compiler-' + (index + 1), files, ref, options, aliases, config });
  }
  return { groups, configurationLimits };
}

// The group of the source that no parsed compiler selection covers. With a named
// parsing profile, it uses the profile's options; otherwise it is a
// configuration-free fallback.
function remainingGroup(files: SourceFile[], profile: ParsingProfile | null, settingsRef: string): CompilerContext {
  if (profile === null) return { name: 'fallback', files, ref: null, options: {}, aliases: [], config: null };
  return { name: profile.id, files, ref: settingsRef + '#/parsingProfile',
    options: parserOptions(profile.compilerOptions, profile.id), aliases: [], config: null };
}

// The compiler contexts of saved source files: one group for each fully parsed
// compiler selection that selects some of them, in record order, then one group
// for the files that no parsed selection covers. That group uses the named Choom
// parsing profile when the settings record names it; otherwise it is the
// configuration-free fallback. A file can be in several groups. compiler-settings.ts
// applies the same rule to one file for the interface pass and the call graph.
export function compilerContexts(settings: Fields, sourceFiles: SourceFile[], settingsRef: string): CompilerContexts {
  const parsingProfile = namedParsingProfile(settings);
  const { groups, configurationLimits } = compilerGroups(settings, sourceFiles, settingsRef);
  const covered = new Set(groups.flatMap(group => group.files.map(file => file.path)));
  const remaining = sourceFiles.filter(file => !covered.has(file.path));
  if (remaining.length) groups.push(remainingGroup(remaining, parsingProfile, settingsRef));
  return { groups, configurationLimits, parsingProfile };
}
