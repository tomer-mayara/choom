import type { ComparisonSources } from './comparison.ts';
import type { ReviewListSources } from './comparison-review-list.ts';
import type { LeakReviewPromptFacts } from './comparison-review-prompt.ts';
import type { SplitCandidate } from './comparison-splits.ts';
import { FrozenModel, type FrozenRecord } from './frozen-model.ts';
import type { CallGraphEdge, CallGraphFileCoverage, CallGraphUnboundCount, CallGraphUnboundReason, ComponentModel,
  InterfaceModelMember, ModelFreezeRecord } from './generated/contracts.ts';
import { PublishedComponents, surfaceOfBytes } from './interfaces-inputs.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { assert, exact, type Fields, hash, object, text } from './record-checks.ts';
import { readManifest } from './run-workflow.ts';

// The inputs of the comparison (CR-006, pass 5, tickets L1 to L5). comparison start and
// collect make two checks, in this order: the check of the frozen model (frozen-model.ts), and
// then run.yaml names a published call graph. collect then reads five records, each with the
// SHA-256 that run.yaml registers: the freeze record, the component model, the interface model,
// the call graph with the call sites of each file, and the scope list of the attempt of the
// component pass, which gives the roles of the files. The comparison record does not need the
// surface inventory, because the interface model gives each member of the inventory its class.
// A record that does not have the form that the comparison reads stops the action with one
// sentence. The comparison reads the component model and the scope list with the module of the
// interface pass (interfaces-inputs.ts), and then the form of each split candidate (ticket L5).
// Ticket L6: each action of the leak review makes the two checks too, and collect, finish and
// verify read the records again. The review list also reads the surface inventory and the
// interface model of the frozen model, with the SHA-256 of the freeze record, and the prompt
// names the paths of the records in the run. Ticket L7: check 9 of the leak review packet needs
// the class of each member of that interface model. finish and verify take it from the records
// that they read again, and check reads the component model and the interface model for it, but
// not the call graph. Ticket S4: the save pass reads the call graph with this module, and it also
// needs the unbound call sites of each reason, unboundCounts. The comparison does not read them,
// so a call graph whose unboundCounts does not have the form of the contract gives no value for
// them, and only the save pass refuses it. docs/design/app-a/pass-records.md gives the checks.

// The published call graph that run.yaml names: its attempt and its artifact ID.
interface PublishedGraph { attemptRef: string; recordRef: string }
// The result of the two checks: the frozen records, the attempt of the interface pass, and the published call graph.
export interface CheckedRun { frozen: FrozenRecord[]; interfacesRef: string; callGraph: PublishedGraph }
// The fields that an interface model of the run has: its attempt, the snapshot and the artifact ID of the component model.
interface ModelIds { attemptId: string; snapshotRef: string; componentModelRef: string }
// What the comparison reads from the records of the run (ticket L6): the sources of the comparison record, the sources of the
// review list, and the paths in the run of the component model, of the interface model and of the call graph for the prompt.
// For the save pass (ticket S4), also the unbound call sites of each reason in the call graph record, or undefined when the
// record does not have them in the form of the contract.
export interface ComparisonRun {
  sources: ComparisonSources;
  list: ReviewListSources;
  paths: Pick<LeakReviewPromptFacts, 'componentModelPath' | 'interfaceModelPath' | 'callGraphPath'>;
  unboundCounts: CallGraphUnboundCount[] | undefined;
}
// The class of each member of an interface model, by the ID of the member (ticket L7).
export type MemberClasses = ReadonlyMap<string, InterfaceModelMember['class']>;
// The interface model of the frozen model as the comparison reads it: its frozen record, its members and the entries of its
// classification.
interface FrozenInterfaceModel { record: FrozenRecord; members: InterfaceModelMember[]; classification: unknown[] }

const modelKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'packetRef', 'surfaceRef', 'componentModelRef', 'classification',
  'members', 'interfaces', 'limits'];
const memberKeys = ['id', 'component', 'class', 'entry', 'inherited'];
const classes: readonly unknown[] = ['public', 'internal', 'unknown'];
const edgeKeys = ['id', 'group', 'kind', 'from', 'to', 'writtenPath'];
const edgeKinds: readonly unknown[] = ['call', 'new', 'jsx', 'type', 'value'];
const coverageKeys = ['path', 'callSites', 'bound', 'outside', 'unbound'];
// The reasons of an unbound call site, in the order of the contract, and the fields of an entry of unboundCounts (ticket S4).
const unboundReasons: readonly CallGraphUnboundReason[] = ['computed-member', 'computed-callee', 'untyped-value', 'unresolved-type',
  'unknown-member', 'unresolved-import'];
const unboundKeys = ['reason', 'sites', 'saved'];

function parsedJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
}

// The form of an edge of the call graph, with the fields of the contract that a site of the comparison copies.
const optional = (value: unknown): boolean => value === null || typeof value === 'string';
const position = (value: unknown): boolean => exact(value, ['line', 'column']) &&
  [value.line, value.column].every(item => Number.isSafeInteger(item) && (item as number) >= 1);
const useSite = (value: unknown): boolean => exact(value, ['path', 'symbol', 'declaration', 'start', 'end']) && text(value.path) &&
  optional(value.symbol) && optional(value.declaration) && position(value.start) && position(value.end);
const target = (value: unknown): boolean => exact(value, ['path', 'symbol', 'member']) && text(value.path) && text(value.symbol) &&
  optional(value.member);
const edge = (value: unknown): value is CallGraphEdge => exact(value, edgeKeys) && text(value.id) && typeof value.group === 'string' &&
  edgeKinds.includes(value.kind) && useSite(value.from) && target(value.to) && optional(value.writtenPath);
// The call sites of a file of the coverage (ticket L4): its path and four counts, and callSites is the sum of the three classes.
const count = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;
const fileCoverage = (value: unknown): value is CallGraphFileCoverage => exact(value, coverageKeys) && text(value.path) &&
  [value.callSites, value.bound, value.outside, value.unbound].every(count) &&
  value.callSites === (value.bound as number) + (value.outside as number) + (value.unbound as number);

// The edges of a call graph record of the attempt `attemptId` and of the snapshot `snapshotRef`, the number of edges that it
// omits and the call sites of each file: the fields that the comparison reads. Undefined for another value.
function graphOf(value: unknown, attemptId: string, snapshotRef: string): ComparisonSources['graph'] | undefined {
  if (!object(value) || value.formatVersion !== 1 || value.attemptId !== attemptId || value.snapshotRef !== snapshotRef ||
    !Array.isArray(value.edges) || !value.edges.every(edge) || !count(value.omittedEdges) || !Array.isArray(value.coverage) ||
    !value.coverage.every(fileCoverage)) return undefined;
  return { edges: value.edges, omittedEdges: value.omittedEdges as number, coverage: value.coverage };
}

// The unbound call sites of each reason of a call graph record, its field unboundCounts (ticket S4): one entry for each reason,
// in the order of the contract, with the number of sites and the number of saved sites. Undefined for another value. The
// shared model checks that the sites together are the unbound call sites of the findings record.
function unboundCountsOf(value: unknown): CallGraphUnboundCount[] | undefined {
  const counts = object(value) ? value.unboundCounts : undefined;
  return Array.isArray(counts) && counts.length === unboundReasons.length && counts.every((entry, index) => exact(entry, unboundKeys) &&
    entry.reason === unboundReasons[index] && count(entry.sites) && count(entry.saved)) ? counts : undefined;
}

// The split candidates of a component model (ticket L5), or undefined when one of them does not have the form that the split
// evidence reads: a mapping with the ID of a component, and two or more parts, each a mapping with a name and a list of path
// selectors.
function splitCandidatesOf({ splitCandidates }: ComponentModel): SplitCandidate[] | undefined {
  const part = (value: unknown): boolean => object(value) && typeof value.name === 'string' && Array.isArray(value.paths) &&
    value.paths.every(path => typeof path === 'string');
  const candidate = (value: unknown): boolean => object(value) && typeof value.component === 'string' &&
    Array.isArray(value.parts) && value.parts.length >= 2 && value.parts.every(part);
  return (splitCandidates as unknown[]).every(candidate) ? splitCandidates : undefined;
}

// The owner of the file of a member in the component model: the file is the start of the member ID before a #. Undefined when
// the component model lists no such file.
function ownerOf(id: string, owners: ReadonlyMap<string, string | null>): string | null | undefined {
  for (let at = id.indexOf('#'); at >= 0; at = id.indexOf('#', at + 1)) {
    const path = id.slice(0, at);
    if (owners.has(path)) return owners.get(path);
  }
  return undefined;
}

// The members and the entries of the classification of an interface model of the run, or undefined when `value` does not have
// the form that the comparison reads: the fields of the contract, entries of the classification with a class and a list of
// members, and members with an ID each. The entry of a member gives its class. That entry names the member, or a member that
// holds it when its inherited is true. The component of a member owns its file in the component model, whose owners are
// `owners`. The review list reads the reason of an entry (ticket L6).
function interfaceModelOf(value: unknown, ids: ModelIds, owners: ReadonlyMap<string, string | null>):
  { members: InterfaceModelMember[]; classification: unknown[] } | undefined {
  if (!exact(value, modelKeys) || value.formatVersion !== 1 || value.attemptId !== ids.attemptId || value.snapshotRef !== ids.snapshotRef ||
    value.componentModelRef !== ids.componentModelRef || !Array.isArray(value.classification) || !Array.isArray(value.members))
    return undefined;
  const entries = value.classification as unknown[];
  if (!entries.every(entry => object(entry) && classes.includes(entry.class) && Array.isArray(entry.members))) return undefined;
  // The number from 1 of the first entry that names each member.
  const named = new Map<unknown, number>();
  entries.forEach((entry, index) => {
    for (const id of (entry as Fields).members as unknown[]) if (!named.has(id)) named.set(id, index + 1);
  });
  const seen = new Set<string>();
  const member = (item: unknown): boolean => {
    if (!exact(item, memberKeys) || !text(item.id) || seen.has(item.id) || typeof item.inherited !== 'boolean' ||
      !Number.isSafeInteger(item.entry)) return false;
    seen.add(item.id);
    const entry = entries[(item.entry as number) - 1] as Fields | undefined;
    const own = named.get(item.id);
    return entry !== undefined && entry.class === item.class && (item.inherited ? own === undefined : own === item.entry) &&
      text(item.component) && ownerOf(item.id, owners) === item.component;
  };
  return (value.members as unknown[]).every(member) ? { members: value.members as InterfaceModelMember[], classification: entries }
    : undefined;
}

// The frozen record of the kind. The check of the frozen model gives each kind one time.
const frozenRecord = (frozen: readonly FrozenRecord[], kind: ModelFreezeRecord['kind']): FrozenRecord =>
  frozen.find(record => record.kind === kind) as FrozenRecord;

// The class of each member of the members of an interface model, by its ID (ticket L7).
export const classesOf = (members: readonly InterfaceModelMember[]): MemberClasses =>
  new Map(members.map(({ id, class: memberClass }) => [id, memberClass]));

export class ComparisonInputs {
  readonly #attempt: PassAttempt;

  constructor(attempt: PassAttempt) {
    this.#attempt = attempt;
  }

  // The two checks of the action `action` of the comparison, in this order: the check of the frozen model, and then run.yaml
  // names a published call graph: progress has callGraph: complete, and passes has the entry callGraph with the attempt and
  // the record. Returns the frozen records, the attempt of the interface pass and the published call graph.
  checked(action: string): CheckedRun {
    const frozen = FrozenModel.of(this.#attempt.work).check();
    const { progress, passes } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    const entry = object(passes) ? passes.callGraph : undefined;
    assert(object(progress) && progress.callGraph === 'complete' && object(entry) && text(entry.attemptRef) &&
      text(entry.recordRef), `Run call-graph finish before comparison ${action}: run.yaml names no published call graph.`);
    // The check of the frozen model found the attempt of the interface pass in passes.
    const interfacesRef = ((passes as Fields).interfaces as Fields).attemptRef as string;
    return { frozen, interfacesRef, callGraph: { attemptRef: entry.attemptRef, recordRef: entry.recordRef } };
  }

  // The records of the run that collect reads after its checks, and that finish and verify read again (ticket L6): the five
  // records of the comparison, the scope list last (ticket L3), and then the surface inventory of the frozen model. Its members
  // are in files of the inventory that the attempt does not hide. `action` names the action in the refusal of a run without a
  // published component pass.
  sources(action: string, { start: { snapshotRef, hidden }, files }: StartedAttempt, checked: CheckedRun): ComparisonRun {
    const { frozen, interfacesRef, callGraph } = checked;
    const freezeRef = `${interfacesRef}-file@freeze.json`;
    const freeze = this.#attempt.registeredBytes(freezeRef);
    const components = PublishedComponents.read(this.#attempt, action, files);
    const splitCandidates = splitCandidatesOf(components.model);
    assert(splitCandidates !== undefined, `The record ${components.recordRef} is not a component model of the snapshot ${snapshotRef}.`);
    const { record: model, members, classification } = this.#interfaceModel(snapshotRef, checked, components);
    const bytes = this.#attempt.registeredBytes(callGraph.recordRef);
    const record = parsedJson(bytes);
    const graph = graphOf(record, callGraph.attemptRef, snapshotRef);
    assert(graph !== undefined, `The record ${callGraph.recordRef} is not a call graph of the snapshot ${snapshotRef}.`);
    const scope = components.scopeRecord(this.#attempt, files);
    const surface = frozenRecord(frozen, 'surface-inventory');
    const hiddenFiles = new HiddenFiles(hidden);
    const inventory = surfaceOfBytes(surface.bytes, { attemptId: interfacesRef, snapshotRef },
      new Set(files.map(({ path }) => path).filter(path => !hiddenFiles.has(path))));
    assert(inventory !== undefined, `The record ${surface.ref} is not the surface inventory of the interface model ${model.ref}.`);
    return {
      sources: { header: { attemptId: this.#attempt.id, snapshotRef, inputs: [{ kind: 'model-freeze', ref: freezeRef, sha256: hash(freeze) },
        { kind: 'component-model', ref: components.recordRef, sha256: components.sha256 },
        { kind: 'interface-model', ref: model.ref, sha256: hash(model.bytes) },
        { kind: 'call-graph', ref: callGraph.recordRef, sha256: hash(bytes) },
        { kind: 'scope-list', ref: scope.ref, sha256: scope.sha256 }] },
      components: components.model.components.map(({ id }) => id), files: components.model.files, scope: scope.scope.files,
      members, graph, splitCandidates },
      list: { members: new Map(inventory.components.flatMap(component => component.members).map(member => [member.id, member])),
        classification, refs: { surface: surface.ref, interfaceModel: model.ref, componentModel: components.recordRef } },
      paths: { componentModelPath: components.recordPath, interfaceModelPath: model.path,
        callGraphPath: this.#registeredPath(callGraph.recordRef) },
      unboundCounts: unboundCountsOf(record),
    };
  }

  // The class of each member of the interface model of the frozen model, by its ID, for check 9 of comparison check (ticket
  // L7). It reads the component model and the interface model as sources reads them, and not the call graph.
  classes(action: string, { start: { snapshotRef }, files }: StartedAttempt, checked: CheckedRun): MemberClasses {
    return classesOf(this.#interfaceModel(snapshotRef, checked, PublishedComponents.read(this.#attempt, action, files)).members);
  }

  // The interface model of the frozen model, with the SHA-256 of the freeze record, as the comparison reads it. Refuses a record
  // that is not an interface model of the component model `components` with the form that the comparison reads.
  #interfaceModel(snapshotRef: string, { frozen, interfacesRef }: CheckedRun, components: PublishedComponents): FrozenInterfaceModel {
    const record = frozenRecord(frozen, 'interface-model');
    const read = interfaceModelOf(parsedJson(record.bytes), { attemptId: interfacesRef, snapshotRef,
      componentModelRef: components.recordRef }, new Map(components.model.files.map(({ path, owner }) => [path, owner])));
    assert(read !== undefined, `The record ${record.ref} is not an interface model of the component model ${components.recordRef}.`);
    return { record, ...read };
  }

  // The path in the run of an artifact that run.yaml registers with its SHA-256, as registeredBytes found it.
  #registeredPath(ref: string): string {
    const { artifacts } = (readManifest(this.#attempt.work) ?? {}) as Fields;
    return ((artifacts as Fields)[ref] as Fields).path as string;
  }
}
