import type { Comparison, ComparisonGroup, ComparisonReviewGroup, ComparisonReviewList, ComparisonRole, SurfaceDeclaration }
  from './generated/contracts.ts';
import type { PacketIds } from './pass-packet-form.ts';
import { counted } from './pass-packet-problems.ts';
import { assert, exact, object, text } from './record-checks.ts';

// The review list of the leak review (CR-006, pass 5, ticket L6), which comparison collect
// saves as leak-groups.json. It has each leak group of the comparison record, in its order,
// with what the worker must read: the file and each declaration of the member from the
// surface inventory of the frozen model, the reason of the entry of the interface model that
// gives the member the class internal, and the path, the line, the declaration and the kind of
// each use site. The named member of a leak group has its own entry in the classification, so
// a surface inventory that does not have the member is not the surface inventory of the
// interface model. comparison check reads the saved list again (savedReviewList), so the worker
// and the check use the same lines. The module reads and writes no file: the same inputs give
// the same bytes. docs/design/app-a/pass-records.md gives the fields and the rules.

// A member of the surface inventory with the file and the declarations that the review list copies. The form of the surface
// inventory gives each declaration its lines and its signature, and the review list checks its kind.
export interface ListMember {
  path: string;
  declarations: readonly (Pick<SurfaceDeclaration, 'lines' | 'signature'> & { kind?: unknown })[];
}
// What the review list reads besides the comparison record: each member of the surface inventory of the frozen model by its
// ID, the entries of the classification of the interface model in their order, and the artifact IDs of the surface
// inventory, of the interface model and of the component model, which a refusal names.
export interface ReviewListSources {
  members: ReadonlyMap<string, ListMember>;
  classification: readonly unknown[];
  refs: { surface: string; interfaceModel: string; componentModel: string };
}

// What the review list shows and does not show.
const limits = [
  'The list has each leak group of comparison.json of this attempt, in its order.',
  'The declarations of a member come from the surface inventory of the frozen model. The reason comes from the entry of the ' +
    'interface model that gives the member the class internal.',
  'A site has the line where the use starts. comparison.json has the columns and the edge of each site.',
  'The list has no use that the leak list does not have. comparison.json has the unowned uses, the unclassified uses and the ' +
    'number of the call sites that the call graph did not bind.',
];
const listKeys = ['formatVersion', 'attemptId', 'snapshotRef', 'groups', 'limits'];
const groupKeys = ['id', 'component', 'member', 'path', 'declarations', 'entry', 'reason', 'callerComponent', 'callerRole', 'sites'];
const roles: readonly unknown[] = ['production', 'test', 'other'];
const kinds: readonly unknown[] = ['call', 'new', 'jsx', 'type', 'value'];

// True when `value` is a whole number from 1, such as a line or the number of an entry.
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
// True when `value` is the first and the last line of a declaration, from 1, and the first line is not after the last line.
const lineRange = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every(positive) &&
  (value[0] as number) <= (value[1] as number);
const declaration = (value: unknown): boolean => exact(value, ['kind', 'lines', 'signature']) && typeof value.kind === 'string' &&
  lineRange(value.lines) && (value.signature === null || typeof value.signature === 'string');
const site = (value: unknown): boolean => exact(value, ['path', 'line', 'declaration', 'kind']) && text(value.path) &&
  positive(value.line) && (value.declaration === null || typeof value.declaration === 'string') && kinds.includes(value.kind);
const nonEmpty = (value: unknown, item: (entry: unknown) => boolean): boolean =>
  Array.isArray(value) && value.length > 0 && value.every(item);
const group = (value: unknown): value is ComparisonReviewGroup => exact(value, groupKeys) && text(value.id) &&
  text(value.component) && text(value.member) && text(value.path) && nonEmpty(value.declarations, declaration) &&
  positive(value.entry) && typeof value.reason === 'string' && text(value.callerComponent) && roles.includes(value.callerRole) &&
  nonEmpty(value.sites, site);

// The review list that comparison check reads, or undefined when `value` is not the review list of the attempt `attemptId` and
// of the snapshot `snapshotRef`: the fields of the contract, and leak groups with an ID each.
export function savedReviewList(value: unknown, { attemptId, snapshotRef }: PacketIds): ComparisonReviewList | undefined {
  if (!exact(value, listKeys) || value.formatVersion !== 1 || value.attemptId !== attemptId || value.snapshotRef !== snapshotRef ||
    !Array.isArray(value.limits) || !value.limits.every(item => typeof item === 'string') || !Array.isArray(value.groups) ||
    !value.groups.every(group)) return undefined;
  const ids = new Set(value.groups.map(({ id }) => id));
  return ids.size === value.groups.length ? value as unknown as ComparisonReviewList : undefined;
}

// The number of leak groups of the list for each caller role.
export function groupCounts({ groups }: Pick<ComparisonReviewList, 'groups'>): Record<ComparisonRole, number> {
  const counts: Record<ComparisonRole, number> = { production: 0, test: 0, other: 0 };
  for (const { callerRole } of groups) counts[callerRole] += 1;
  return counts;
}

// The line of comparison collect for the review list that it saved at `path`: the number of leak groups, and the number for
// each caller role.
export function savedListMessage(path: string, list: ComparisonReviewList): string {
  const { production, test, other } = groupCounts(list);
  return `Saved ${path} with ${counted(list.groups.length, 'leak group')}: ${production} from production code, ${test} from test ` +
    `code and ${other} from other code.`;
}

export class ReviewListBuilder {
  readonly #sources: ReviewListSources;

  constructor(sources: ReviewListSources) {
    this.#sources = sources;
  }

  // The review list of the comparison record.
  list({ attemptId, snapshotRef, leakGroups }: Pick<Comparison, 'attemptId' | 'snapshotRef' | 'leakGroups'>): ComparisonReviewList {
    return { formatVersion: 1, attemptId, snapshotRef, groups: leakGroups.map(item => this.#group(item)), limits: [...limits] };
  }

  // A group of the review list, with the fields in the order of the contract. Refuses a surface inventory without the member,
  // or without a declaration of the member, or with a declaration that has no kind, and an interface model whose entry of the
  // member has no reason.
  #group({ id, component, member, entry, callerComponent, callerRole, sites }: ComparisonGroup): ComparisonReviewGroup {
    const { members, classification, refs } = this.#sources;
    const found = members.get(member);
    assert(found !== undefined && found.declarations.length > 0 && found.declarations.every(item => typeof item.kind === 'string'),
      `The record ${refs.surface} is not the surface inventory of the interface model ${refs.interfaceModel}.`);
    const item = classification[entry - 1];
    const reason = object(item) ? item.reason : undefined;
    assert(typeof reason === 'string',
      `The record ${refs.interfaceModel} is not an interface model of the component model ${refs.componentModel}.`);
    return { id, component, member, path: found.path,
      declarations: found.declarations.map(({ kind, lines, signature }) =>
        ({ kind: kind as string, lines: [lines[0] as number, lines[1] as number], signature })),
      entry, reason, callerComponent, callerRole,
      sites: sites.map(({ kind, from }) => ({ path: from.path, line: from.start.line, declaration: from.declaration, kind })) };
  }
}
