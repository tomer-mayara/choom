import type { BoundaryRole, DiscoveryGap, DiscoveryQuestion } from '@choom/baseline-model/contracts';
import { ComparisonFiles, type ScopeFile } from './comparison-files.ts';
import type { CallGraphEdge, CallGraphTarget, CallGraphUnboundCount, Comparison, ComparisonReview, ComparisonRole,
  ComparisonSplitEvidence, ComponentModel, ComponentPacketSplitCandidate, InterfaceModel, SurfaceDeclaration, SurfaceMember }
  from './generated/contracts.ts';
import { assert } from './record-checks.ts';

// The records of a pass run that the save pass reads (CR-006, pass 6, ticket S1), as save
// collect gives them to the builders of the three candidates: the fixed baseline
// (save-baseline.ts), the fixed discovery result (save-discovery.ts) and the fixed findings
// record (save-findings.ts). The builders read and write no file and read no clock, so the
// same sources give the same candidates. save-inputs.ts reads the records with the SHA-256
// that run.yaml registers. docs/design/app-a/pass-records.md gives the rules.

// The run, the snapshot, the attempt of the save pass, and the baseline ID and the project key of the Stage 1 inputs record.
export interface SaveRun { runRef: string; snapshotRef: string; attemptId: string; baselineId: string; projectKey: string }
// The artifact IDs in run.yaml of the records that the fixed files name.
interface SaveRefs { componentModel: string; interfaceModel: string; callGraph: string; comparison: string; leakReview: string }
// A read record of the component pass: the file and the first and the last line that it holds.
export interface SourceRead { path: string; lines: readonly [number, number] }
// An edge of the call graph, with the fields that the save pass reads: its compiler group and its target.
type SavedEdge = Pick<CallGraphEdge, 'group' | 'to'>;
// A member of the surface inventory, with the fields that the save pass reads: its file and the lines of each declaration.
export type SavedMember = Pick<SurfaceMember, 'path'> & { declarations: readonly Pick<SurfaceDeclaration, 'lines'>[] };
// The unbound call sites of one reason in the call graph record, with the fields that the save pass reads (ticket S4).
type SavedUnboundCount = Pick<CallGraphUnboundCount, 'reason' | 'sites'>;

export interface SaveSources {
  run: SaveRun;
  refs: SaveRefs;
  // The SHA-256 of the inventory file, and the SHA-256 of each file of the inventory by its path.
  inventory: { sha256: string; files: ReadonlyMap<string, string> };
  // The questions and the gaps of the Stage 1 discovery result, in their order.
  stageOne: { questions: readonly DiscoveryQuestion[]; gaps: readonly DiscoveryGap[] };
  components: ComponentModel;
  // The files of the scope list of the component pass, with their Stage 1 roles.
  scope: readonly ScopeFile[];
  // The members of the surface inventory, by their IDs.
  surface: ReadonlyMap<string, SavedMember>;
  interfaces: Pick<InterfaceModel, 'classification' | 'members' | 'interfaces'>;
  // The edges of the call graph, by their IDs.
  edges: ReadonlyMap<string, SavedEdge>;
  // The unbound call sites of each reason in the call graph record, in the order of the contract (ticket S4).
  unboundCounts: readonly SavedUnboundCount[];
  comparison: Comparison;
  review: ComparisonReview;
  // The first read record of each component of the component model, by its artifact ID.
  reads: ReadonlyMap<string, SourceRead>;
}

// The reason of a unit and of an operation whose file has the role unknown, and of a component scope with that role.
export const unknownFileRole = 'The role review of Stage 1 gives this file no production role and no test role.';
export const unknownScopeRole = 'The component owns a file that is not production code and not test code in the role review of ' +
  'Stage 1.';
// The reason of the scope of a component whose files are all test code. Its roles are test and unknown, and its basis is unknown.
export const testScopeRole = 'Each file of this component is test code. The component pass makes no complete review of test code.';

// The artifact ID in run.yaml of the read record with the ID `readRef`, the file read-<number>.json of its attempt:
// components-001-read-003 gives components-001-file@read-003.json.
export const readRecordRef = (readRef: string): string => readRef.replace(/-read-([0-9]+)$/, '-file@read-$1.json');

// The symbol of a member of the surface inventory with its member path after a dot, such as InvoiceStore.save: the part of
// its ID after its path and #.
export const memberName = (id: string, { path }: Pick<SurfaceMember, 'path'>): string => id.slice(path.length + 1);

// The symbol of the target of an edge with its member path after a dot, such as Row.key.
export const targetName = ({ symbol, member }: Pick<CallGraphTarget, 'symbol' | 'member'>): string =>
  member === null ? symbol : `${symbol}.${member}`;

// The role of the baseline for the role of a file in the comparison: production and test keep their names, and other is unknown.
const baselineRole = (role: ComparisonRole): BoundaryRole => (role === 'other' ? 'unknown' : role);

// The sentence of a comparison record that does not fit the records of the model and of the call graph that it names.
export const notComparison = ({ refs, run }: Pick<SaveSources, 'refs' | 'run'>): string =>
  `The record ${refs.comparison} is not a comparison record of the snapshot ${run.snapshotRef}.`;

// The sentence of a leak review that does not review the leak groups of the comparison record.
export const notReview = ({ refs }: Pick<SaveSources, 'refs'>): string =>
  `The leak review ${refs.leakReview} does not review the leak groups of the comparison record ${refs.comparison}.`;

// The split evidence of the comparison for the split candidate at the place `index` of the component model. Evidence of another
// component or with another number of parts stops the action with the sentence of a record that is not a comparison record.
export function splitEvidence(sources: Pick<SaveSources, 'comparison' | 'refs' | 'run'>,
  { component, parts }: Pick<ComponentPacketSplitCandidate, 'component' | 'parts'>, index: number): ComparisonSplitEvidence {
  const evidence = sources.comparison.splitEvidence[index];
  assert(evidence?.component === component && evidence.parts.length === parts.length, notComparison(sources));
  return evidence;
}

// The value of a map for a key that the records must have. A missing key stops the action with the sentence.
export function known<Value>(values: ReadonlyMap<string, Value>, key: string, sentence: string): Value {
  const value = values.get(key);
  assert(value !== undefined, sentence);
  return value;
}

// The files of the run as the fixed baseline names them: the owner of each file in the component model, the role of the
// baseline for its role in the comparison, and its SHA-256 in the inventory.
export class SaveFiles {
  readonly #files: ComparisonFiles;
  readonly #inventory: ReadonlyMap<string, string>;
  readonly #missing: string;

  constructor({ components, scope, inventory, refs, run }: Pick<SaveSources, 'components' | 'scope' | 'inventory' | 'refs' | 'run'>) {
    this.#files = new ComparisonFiles(components.files, scope);
    this.#inventory = inventory.files;
    this.#missing = notComparison({ refs, run });
  }

  owner(path: string): string | null {
    return this.#files.owner(path);
  }

  // The reason of a file without an owner: the reason of the component model, or a sentence for a file that it does not list.
  ownerReason(path: string): string {
    return this.#files.reason(path) ?? 'The component model does not list this file.';
  }

  role(path: string): BoundaryRole {
    return baselineRole(this.#files.role(path));
  }

  // The SHA-256 of a file of the inventory. Each file that a record names is a file of the inventory.
  sha256(path: string): string {
    return known(this.#inventory, path, this.#missing);
  }
}
