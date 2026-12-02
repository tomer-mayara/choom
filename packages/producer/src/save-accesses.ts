import type { BoundaryAccessKind } from '@choom/baseline-model/contracts';
import { targetIds } from './comparison.ts';
import { callerRoles } from './comparison-groups.ts';
import type { ComparisonSite, InterfaceModelMember } from './generated/contracts.ts';
import { assert } from './record-checks.ts';
import { known, notComparison, type SaveSources, targetName } from './save-sources.ts';

// The selection of the accesses of the fixed baseline (CR-006, pass 6, ticket S1). The
// comparison record has each use site between two components, and the baseline keeps a part
// of them, in this order: each site of each leak group, the first site of each use group of a
// public member, and the first site of each pair of a caller file without an owner and an
// internal member that it uses. The groups are in the order of the caller roles production,
// test and other, and then in the order of the comparison record. A site whose caller file,
// line, kind in the baseline, member and written path an earlier access has gives no access:
// it is a merged site, because the shared model permits one access for such a site. The limits
// of the shared model stop the list: 2,000 accesses and 4,000 source notes (list). The builder
// of the boundary review applies the limit of its size. The module reads and writes no file.
// docs/design/app-a/pass-records.md gives the rules.

type AccessCategory = 'leak' | 'use' | 'unowned';
// A site that gives an access of the baseline.
export interface SelectedAccess {
  id: string;
  category: AccessCategory;
  // The ID of the named member of the site, and the path of the file of that member.
  member: string;
  path: string;
  site: ComparisonSite;
  kind: BoundaryAccessKind;
  // The written path of the edge, or the path of the file of the member for an edge without one.
  writtenPath: string;
  // The compiler group of the edge in the call graph, and the symbol of its target with the member path.
  context: string;
  target: string;
}
// The limits of the shared model: the accesses and the source notes of the boundary review, and its size as compact JSON.
export interface SaveLimits { accesses: number; notes: number; reviewBytes: number }
// The use sites of the comparison record of each kind that can give an access: the sites of the leak groups, the use groups, and
// the uses of an internal member from a file without an owner.
export interface AccessTotals { leakSites: number; useGroups: number; unownedUses: number }
// The accesses in their order, the number of merged sites before each access, and the number of merged sites before the end.
export interface AccessList { accesses: readonly SelectedAccess[]; mergedBefore: readonly number[]; merged: number }
// A site of the comparison record that can give an access, before the merge.
type Candidate = Pick<SelectedAccess, 'id' | 'category' | 'member' | 'site'>;

export const sharedLimits: SaveLimits = { accesses: 2000, notes: 4000, reviewBytes: 2 * 1024 * 1024 };

// The kind of the baseline for the kind of an edge: call, new and jsx are call, type is type, and value is import.
export const accessKind = (kind: ComparisonSite['kind']): BoundaryAccessKind => {
  if (kind === 'type') return 'type';
  return kind === 'value' ? 'import' : 'call';
};

// The merged sites of the first `count` accesses of a list: the merged sites before the next access, or before the end.
export const mergedSites = ({ mergedBefore, merged }: AccessList, count: number): number => mergedBefore[count] ?? merged;

export class AccessSelection {
  readonly #sources: Pick<SaveSources, 'comparison' | 'edges' | 'surface'>;
  // Each member of the interface model, by its ID, and the sentence of a comparison record that names an unknown edge or member.
  readonly #members: ReadonlyMap<string, InterfaceModelMember>;
  readonly #missing: string;

  constructor(sources: Pick<SaveSources, 'comparison' | 'edges' | 'surface' | 'interfaces' | 'refs' | 'run'>) {
    this.#sources = sources;
    this.#members = new Map(sources.interfaces.members.map(member => [member.id, member]));
    this.#missing = notComparison(sources);
  }

  // The accesses in their order, until a limit stops the list. `fixedNotes` is the number of source notes of the review that no
  // access and no private operation gives. An access gives one source note, and a first access of an internal member gives the
  // private operation of that member with its declaration note.
  list(fixedNotes: number, limits: SaveLimits): AccessList {
    const accesses: SelectedAccess[] = [];
    const mergedBefore: number[] = [];
    const sites = new Set<string>();
    const privates = new Set<string>();
    let merged = 0;
    for (const candidate of this.#candidates()) {
      const access = this.#access(candidate);
      const { site: { from }, kind, member, writtenPath } = access;
      const key = JSON.stringify([from.path, from.start.line, kind, member, writtenPath]);
      if (sites.has(key)) {
        merged += 1;
        continue;
      }
      const operations = privates.size + Number(access.category !== 'use' && !privates.has(member));
      if (accesses.length >= limits.accesses || fixedNotes + operations + accesses.length + 1 > limits.notes) break;
      sites.add(key);
      if (access.category !== 'use') privates.add(member);
      mergedBefore.push(merged);
      accesses.push(access);
    }
    return { accesses, mergedBefore, merged };
  }

  // The number of use sites of each kind that can give an access, in the comparison record.
  totals(): AccessTotals {
    const { leakGroups, useGroups, unownedSites } = this.#sources.comparison;
    return { leakSites: leakGroups.reduce((sum, { sites }) => sum + sites.length, 0), useGroups: useGroups.length,
      unownedUses: unownedSites.filter(site => site.callerComponent === null && site.class === 'internal').length };
  }

  // The sites that can give an access, in the order of the selection. A use from a file without an owner gives a candidate for
  // each pair of a caller file and an internal member, numbered from 1 in the order of the unowned sites.
  *#candidates(): Generator<Candidate> {
    const { attemptId, leakGroups, useGroups, unownedSites } = this.#sources.comparison;
    for (const role of callerRoles) for (const { id, member, callerRole, sites } of leakGroups) {
      if (callerRole === role) yield* sites.map((site, index): Candidate => ({ id: `${id}-site-${index + 1}`, category: 'leak', member,
        site }));
    }
    for (const role of callerRoles) for (const { id, member, callerRole, sites: [site] } of useGroups) {
      if (callerRole === role && site !== undefined) yield { id: `${id}-site-1`, category: 'use', member, site };
    }
    const pairs = new Set<string>();
    for (const site of unownedSites) {
      if (site.callerComponent !== null || site.class !== 'internal') continue;
      const member = this.#named(site);
      const pair = JSON.stringify([site.from.path, member]);
      if (pairs.has(pair)) continue;
      pairs.add(pair);
      yield { id: `${attemptId}-unowned-${pairs.size}`, category: 'unowned', member, site };
    }
  }

  // The access of a candidate: the file of its member, the kind of the baseline, the written path, and the compiler group and
  // the target of its edge.
  #access(candidate: Candidate): SelectedAccess {
    const { path } = known(this.#sources.surface, candidate.member, this.#missing);
    const { group, to } = known(this.#sources.edges, candidate.site.edgeRef, this.#missing);
    return { ...candidate, path, kind: accessKind(candidate.site.kind), writtenPath: candidate.site.writtenPath ?? path, context: group,
      target: targetName(to) };
  }

  // The named member of an unowned site, as the comparison finds it: the member of the interface model with the ID of the target
  // of the edge, or the nearest member that holds the target, whose class an entry of the classification gives.
  #named({ edgeRef }: ComparisonSite): string {
    const { to } = known(this.#sources.edges, edgeRef, this.#missing);
    const named = targetIds(to).find(id => this.#members.get(id)?.inherited === false);
    assert(named !== undefined, this.#missing);
    return named;
  }
}
