import type { DiscoveryGap, DiscoveryQuestion } from '@choom/baseline-model/contracts';
import { validateQuestionsAndGaps } from '@choom/baseline-model/discovery-result';
import type { Comparison, ComparisonReview, InterfaceModel, PassAttemptStart, PassRead } from './generated/contracts.ts';
import { exact, type Fields, object, text } from './record-checks.ts';

// The forms of the records that the save pass reads (CR-006, pass 6, ticket S1), besides the
// records of the model and of the call graph, which the save pass reads as the comparison reads
// them (comparison-inputs.ts): the Stage 1 inputs record and discovery result, the interfaces of
// the interface model, the comparison record, the leak review and the read records of the scope
// notes. A form has the fields of the contract that the builders of the candidates read, so that
// a record that another tool changed stops save collect with the sentence of its kind and not
// with an error of a builder. docs/design/app-a/pass-records.md gives the rules.

const roles: readonly unknown[] = ['production', 'test', 'other'];
const siteKinds: readonly unknown[] = ['call', 'new', 'jsx', 'type', 'value'];
const selections: readonly unknown[] = ['leak', 'interface-too-narrow', 'wrong-owner', 'unclear', 'not-explained'];
const comparisonKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'inputs', 'edges', 'callSites', 'leaks', 'uses', 'leakGroups',
  'useGroups', 'unclassifiedGroups', 'unownedSites', 'unownedFiles', 'leakyComponents', 'components', 'splitEvidence', 'limits'];
const reviewKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'packetRef', 'comparisonRef', 'listRef', 'groups', 'proposals', 'counts',
  'limits'];
const siteKeys = ['edgeRef', 'kind', 'from', 'target', 'writtenPath'];
const readKeys = ['formatVersion', 'id', 'attemptId', 'snapshotRef', 'path', 'sha256', 'lines', 'totalLines', 'text'];

const count = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;
const counts = (value: unknown, keys: readonly string[]): boolean => exact(value, keys) && keys.every(key => count(value[key]));
const roleCounts = (value: unknown, keys: readonly string[]): boolean => exact(value, roles as string[]) &&
  roles.every(role => counts((value as Fields)[role as string], keys));
const optional = (value: unknown): boolean => value === null || text(value);
const texts = (value: unknown): boolean => Array.isArray(value) && value.every(text);
const list = (value: unknown, item: (value: unknown) => boolean): boolean => Array.isArray(value) && value.every(item);
const position = (value: unknown): boolean => exact(value, ['line', 'column']) && [value.line, value.column]
  .every(item => Number.isSafeInteger(item) && (item as number) >= 1);
const from = (value: unknown): boolean => exact(value, ['path', 'symbol', 'declaration', 'start', 'end']) && text(value.path) &&
  [value.symbol, value.declaration].every(item => item === null || typeof item === 'string') && position(value.start) &&
  position(value.end);
// The fields of a site of a group or of an unowned site.
const siteFields = (value: Fields): boolean => text(value.edgeRef) && siteKinds.includes(value.kind) && from(value.from) &&
  text(value.target) && (value.writtenPath === null || typeof value.writtenPath === 'string');
const site = (value: unknown): boolean => exact(value, siteKeys) && siteFields(value);
const unownedSite = (value: unknown): boolean => exact(value, [...siteKeys, 'callerComponent', 'callerRole', 'component', 'targetRole',
  'class']) && siteFields(value) && optional(value.callerComponent) && roles.includes(value.callerRole) && optional(value.component) &&
  roles.includes(value.targetRole) && [null, 'public', 'internal', 'unknown'].includes(value.class as string | null);
const group = (value: unknown): boolean => exact(value, ['id', 'component', 'member', 'entry', 'callerComponent', 'callerRole', 'sites']) &&
  [value.id, value.component, value.member, value.callerComponent].every(text) && Number.isSafeInteger(value.entry) &&
  (value.entry as number) >= 1 && roles.includes(value.callerRole) && Array.isArray(value.sites) && value.sites.length > 0 &&
  value.sites.every(site);
const groupCounts = ['groups', 'sites', 'typeSites'];
const summary = (value: unknown): boolean => exact(value, ['id', 'leaksIn', 'leaksOut', 'usesIn', 'publicMembers', 'unusedPublicMembers',
  'callSites']) && text(value.id) && [value.leaksIn, value.leaksOut, value.usesIn].every(item => roleCounts(item, groupCounts)) &&
  count(value.publicMembers) && texts(value.unusedPublicMembers) && counts(value.callSites, ['total', 'unbound']);
const edgeCount = (value: unknown, key: string): boolean => exact(value, [key, 'edges']) && text(value[key]) && count(value.edges);
const splitPart = (value: unknown): boolean => exact(value, ['name', 'files', 'internalEdges', 'toParts', 'toRest', 'fromRest', 'users',
  'otherUses', 'unownedUses']) && text(value.name) && texts(value.files) &&
  [value.internalEdges, value.toRest, value.fromRest, value.otherUses, value.unownedUses].every(count) &&
  list(value.toParts, item => edgeCount(item, 'part')) && list(value.users, item => edgeCount(item, 'component'));
const split = (value: unknown): boolean => exact(value, ['component', 'parts', 'restFiles']) && text(value.component) &&
  list(value.parts, splitPart) && count(value.restFiles);

// True when `value` is a comparison record of the attempt `attemptId` and of the snapshot `snapshotRef`, with the fields that
// the save pass reads in the form of the contract.
export function comparisonRecord(value: unknown, attemptId: string, snapshotRef: string): value is Comparison {
  return exact(value, comparisonKeys) && value.formatVersion === 1 && value.attemptId === attemptId && value.snapshotRef === snapshotRef &&
    list(value.inputs, item => exact(item, ['kind', 'ref', 'sha256']) && text(item.ref) && text(item.sha256)) &&
    counts(value.edges, ['total', 'sameOwner', 'publicUses', 'leaks', 'unclassified', 'unowned', 'omitted']) &&
    counts(value.callSites, ['total', 'unbound']) && roleCounts(value.leaks, groupCounts) && roleCounts(value.uses, groupCounts) &&
    list(value.leakGroups, group) && list(value.useGroups, group) && Array.isArray(value.unclassifiedGroups) &&
    list(value.unownedSites, unownedSite) && Array.isArray(value.unownedFiles) && texts(value.leakyComponents) &&
    list(value.components, summary) && list(value.splitEvidence, split) && texts(value.limits);
}

const reviewedGroup = (value: unknown): boolean => exact(value, ['group', 'component', 'member', 'callerComponent', 'callerRole', 'sites',
  'selection', 'explanation', 'owner', 'publicMember', 'readRefs', 'searchRefs']) &&
  [value.group, value.component, value.member, value.callerComponent].every(text) && roles.includes(value.callerRole) &&
  Number.isSafeInteger(value.sites) && selections.includes(value.selection) && text(value.explanation) &&
  [null, 'caller', 'member'].includes(value.owner as string | null) && optional(value.publicMember) && texts(value.readRefs) &&
  texts(value.searchRefs);
const proposal = (value: unknown): boolean => exact(value, ['id', 'kind', 'groupRefs', 'member', 'publicMember', 'paths', 'from', 'to']) &&
  text(value.id) && ['make-public', 'change-owner', 'use-public'].includes(value.kind as string) && texts(value.groupRefs) &&
  [value.member, value.publicMember, value.from, value.to].every(optional) && texts(value.paths);

// True when `value` is a leak review of the attempt `attemptId` and of the snapshot `snapshotRef` in the form of the contract.
export function leakReviewRecord(value: unknown, attemptId: string, snapshotRef: string): value is ComparisonReview {
  return exact(value, reviewKeys) && value.formatVersion === 1 && value.attemptId === attemptId && value.snapshotRef === snapshotRef &&
    [value.packetRef, value.comparisonRef, value.listRef].every(text) && list(value.groups, reviewedGroup) &&
    list(value.proposals, proposal) &&
    roleCounts(value.counts, ['leak', 'interfaceTooNarrow', 'wrongOwner', 'unclear', 'notExplained']) && texts(value.limits);
}

const entry = (value: unknown): boolean => exact(value, ['id', 'name', 'member', 'kind', 'description', 'signature']) &&
  [value.id, value.name, value.member, value.description].every(text) && ['function', 'type', 'data'].includes(value.kind as string) &&
  optional(value.signature);
const modelInterface = (value: unknown): boolean => exact(value, ['id', 'name', 'component', 'summary', 'publicAccess', 'entries']) &&
  [value.id, value.name, value.component, value.summary].every(text) && texts(value.publicAccess) && list(value.entries, entry);

// The interfaces of an interface model, when each has the fields of the contract, and when each entry of the classification
// has a reason. Else undefined.
export function modelInterfaces(value: unknown): Pick<InterfaceModel, 'classification' | 'interfaces'> | undefined {
  return object(value) && list(value.interfaces, modelInterface) && list(value.classification, item => object(item) && text(item.reason))
    ? value as unknown as Pick<InterfaceModel, 'classification' | 'interfaces'> : undefined;
}

// True when `value` is the Stage 1 inputs record of the pass run of the start record: the run, the snapshot, a baseline ID, a
// project key and the pass workflow.
export const stageOneInputs = (value: unknown, { runRef, snapshotRef }: PassAttemptStart): value is Fields & { baselineId: string;
  projectKey: string } => object(value) && value.formatVersion === 1 && value.runRef === runRef && value.snapshotRef === snapshotRef &&
  typeof value.baselineId === 'string' && /^baseline-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value.baselineId) && text(value.projectKey) &&
  value.workflow === 'passes';

// True when `value` is the Stage 1 discovery result of the run: its fields, and questions and gaps with the rules of the shared
// model.
export const stageOneDiscovery = (value: unknown, { runRef }: PassAttemptStart): value is Fields &
  { questions: DiscoveryQuestion[]; gaps: DiscoveryGap[] } => exact(value, ['formatVersion', 'kind', 'runRef', 'questions', 'gaps']) &&
  value.formatVersion === 1 && value.kind === 'architecture-discovery' && value.runRef === runRef &&
  validateQuestionsAndGaps(value).status === 'valid';

// True when `value` is the read record `id` of the attempt `attemptId`, of a file of the inventory with its SHA-256 there.
export const readRecord = (value: unknown, id: string, attemptId: string, start: PassAttemptStart,
  inventory: ReadonlyMap<string, string>): value is PassRead => exact(value, readKeys) && value.formatVersion === 1 && value.id === id &&
  value.attemptId === attemptId && value.snapshotRef === start.snapshotRef && typeof value.path === 'string' &&
  inventory.get(value.path) === value.sha256 && Array.isArray(value.lines) && value.lines.length === 2 &&
  value.lines.every(line => Number.isSafeInteger(line) && line >= 1) && (value.lines[0] as number) <= (value.lines[1] as number);
