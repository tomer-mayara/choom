import { assert, type Fields, object } from './record-checks.ts';
import type { ProjectSettings } from './snapshot-project.ts';
import { type CompilerContext, compilerContexts, type SourceFile } from './stage-4-graph-profile.ts';

// The compiler settings of one source file of the snapshot, chosen by the rule of the
// compiler contexts (stage-4-graph-profile.ts): the first fully parsed configuration of
// the settings record that selects the file, else the named Choom parsing profile, else
// no settings. The interface pass and the call graph open the snapshot project with
// these settings. In a run of the six stages, the Stage 3 exports action and the Stage 4
// references action did so too, and saved a description of the settings in their
// records. The six stages are retired (CR-006, ticket R1), and that description went
// with them.
export interface FileSettings {
  // The name of the compiler context of the file, as compilerContexts names its group.
  group: string;
  // The reference of the settings in the settings record, or null for no settings.
  ref: string | null;
  project: ProjectSettings;
}

// The files of one group of compiler settings, in the order of the files, and their settings.
export interface SettingsGroup<File extends SourceFile> { settings: FileSettings; files: File[] }

// Stage 1 finish registers the selected settings record with this ID.
export const settingsRef = 'settings-001';

// The registered settings record of the snapshot, from its saved bytes.
export function savedSettings(bytes: Buffer | undefined, snapshotRef: unknown): Fields {
  assert(bytes, 'The run has no registered settings record ' + settingsRef + '.');
  const settings = JSON.parse(bytes.toString()) as unknown;
  assert(object(settings) && settings.snapshotId === snapshotRef,
    'The settings record ' + settingsRef + ' does not describe this snapshot.');
  return settings;
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];

// The compiler settings of the first compiler context of the file.
function fileSettings(settings: Fields, file: SourceFile): FileSettings {
  const { groups, parsingProfile } = compilerContexts(settings, [{ path: file.path, sha256: file.sha256 }], settingsRef);
  const { name: group, config, ref } = groups[0] as CompilerContext;
  if (config !== null) {
    const compilerOptions = object(config.compilerOptions) ? config.compilerOptions : {};
    return { group, ref, project: { ref, configPath: String(config.path),
      files: strings((config.declared as Fields | undefined)?.files), compilerOptions } };
  }
  if (parsingProfile !== null)
    return { group, ref, project: { ref, configPath: null, files: [], compilerOptions: { ...parsingProfile.compilerOptions } } };
  return { group, ref: null, project: { ref: null, configPath: null, files: [], compilerOptions: {} } };
}

// The groups of the files with the same compiler settings, in the order of their first file
// (CR-006). A file is in the group of its compiler settings, which fileSettings chooses. The
// call graph (pass 4) and the surface inventory (pass 3) make one type checker for each
// group. Ticket I1 moved this rule out of the call graph, so that both passes use it.
export function settingsGroups<File extends SourceFile>(settings: Fields, files: readonly File[]): Map<string, SettingsGroup<File>> {
  const groups = new Map<string, SettingsGroup<File>>();
  for (const file of files) {
    const chosen = fileSettings(settings, file);
    const group = groups.get(chosen.group) ?? { settings: chosen, files: [] };
    groups.set(chosen.group, group);
    group.files.push(file);
  }
  return groups;
}
