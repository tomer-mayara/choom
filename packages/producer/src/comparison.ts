import { addCallSites, ComparisonFiles, type ModelFile, type ScopeFile } from './comparison-files.ts';
import { callerRoles, countGroup, countGroups, GroupList, roleCounts } from './comparison-groups.ts';
import { comparisonLimits } from './comparison-limits.ts';
import { type SplitCandidate, SplitEvidence } from './comparison-splits.ts';
import { UnownedUses, type UnownedEnds } from './comparison-unowned.ts';
import type { CallGraph, CallGraphEdge, CallGraphPosition, CallGraphTarget, Comparison, ComparisonCallSites, ComparisonComponent,
  ComparisonEdgeCounts, ComparisonGroup, ComparisonSite, ComparisonUnclassifiedGroup, InterfaceModelMember }
  from './generated/contracts.ts';
import { counted } from './pass-packet-problems.ts';

// The comparison of the call graph with the frozen model (CR-006, pass 5, tickets L1 to L5),
// which comparison collect saves as comparison.json. No LLM takes part. The builder reads each
// edge of the call graph record one time and puts it in the first class whose rule applies:
// an unowned use, a use in one component, a use of a public member, a leak or an unclassified
// use. The component model gives the owner of each file, the scope list gives its role
// (comparison-files.ts), and the interface model gives the class of each member. A use
// between two components goes to the named member: the target of the edge, or the nearest
// member that holds the target, whose class an entry of the classification gives. The builder
// groups the leaks, the uses of public members and the unclassified uses by the target, the
// caller component and the caller role (comparison-groups.ts), and it lists each unowned use
// with the files without an owner (comparison-unowned.ts). Only a leak group from production
// code makes its component leaky. Each edge also counts in the split evidence of the split
// candidates of the component model (comparison-splits.ts). The builder reads and writes no
// file, and it reads no clock: the same inputs give the same bytes. It uses maps, so the time
// grows with the number of edges and members. docs/design/app-a/pass-records.md gives the rules.

// What the builder reads: the fields that name the attempt, the snapshot and the five records that the comparison read, the
// components, the files and the split candidates of the component model, the files of the scope list, the members of the
// interface model, and the edges of the call graph record with the number of edges that it omits and the call sites of each file.
export interface ComparisonSources {
  header: Pick<Comparison, 'attemptId' | 'snapshotRef' | 'inputs'>;
  // The IDs of the components, in the order of the component model.
  components: readonly string[];
  files: readonly ModelFile[];
  scope: readonly ScopeFile[];
  // The members, in the order of the interface model.
  members: readonly InterfaceModelMember[];
  graph: Pick<CallGraph, 'edges' | 'omittedEdges' | 'coverage'>;
  // The split candidates, in the order of the component model.
  splitCandidates: readonly SplitCandidate[];
}

// The class of an edge.
type EdgeClass = Exclude<keyof ComparisonEdgeCounts, 'total' | 'omitted'>;
// A member of the interface model and its place in the model.
interface Placed { index: number; member: InterfaceModelMember }
// The ends of an edge, the ID of its target and of each member that holds the target, nearest first, and its named member.
type EdgeFacts = Omit<UnownedEnds, 'class'> & { targets: readonly string[]; named: Placed | undefined };
// The lists of the groups while the builder fills them.
interface Lists {
  leak: GroupList<Omit<ComparisonGroup, 'id'>>;
  use: GroupList<Omit<ComparisonGroup, 'id'>>;
  unclassified: GroupList<Omit<ComparisonUnclassifiedGroup, 'id'>>;
  unowned: UnownedUses;
}

// The ID of the target of an edge, and the ID of each member that holds it, nearest first: A.b.c gives A.b.c, A.b and A. The
// last ID is the top-level declaration of the target. The save pass finds the named member of an unowned site with it.
export function targetIds({ path, symbol, member }: CallGraphTarget): string[] {
  const top = `${path}#${symbol}`;
  const steps = member === null ? [] : member.split('.');
  return steps.map((_step, index) => `${top}.${steps.slice(0, steps.length - index).join('.')}`).concat(top);
}

const position = ({ line, column }: CallGraphPosition): CallGraphPosition => ({ line, column });
// The site of an edge, with the fields in the order of the contract.
const siteOf = ({ id, kind, from, writtenPath }: CallGraphEdge, target: string): ComparisonSite => ({ edgeRef: id, kind,
  from: { path: from.path, symbol: from.symbol, declaration: from.declaration, start: position(from.start), end: position(from.end) },
  target, writtenPath });
const callSites = (): ComparisonCallSites => ({ total: 0, unbound: 0 });

export class ComparisonBuilder {
  readonly #sources: ComparisonSources;
  readonly #files: ComparisonFiles;
  // The place of each component in the component model, and each member of the interface model by ID.
  readonly #places: ReadonlyMap<string, number>;
  readonly #members = new Map<string, Placed>();

  constructor(sources: ComparisonSources) {
    this.#sources = sources;
    this.#files = new ComparisonFiles(sources.files, sources.scope);
    this.#places = new Map(sources.components.map((id, index) => [id, index]));
    sources.members.forEach((member, index) => this.#members.set(member.id, { index, member }));
  }

  record(): Comparison {
    const { header: { attemptId, snapshotRef, inputs }, components, files, graph, splitCandidates } = this.#sources;
    const edges: ComparisonEdgeCounts = { total: graph.edges.length, sameOwner: 0, publicUses: 0, leaks: 0, unclassified: 0,
      unowned: 0, omitted: graph.omittedEdges };
    const lists: Lists = { leak: new GroupList(), use: new GroupList(), unclassified: new GroupList(),
      unowned: new UnownedUses(this.#files, components) };
    const splits = new SplitEvidence(splitCandidates, files, components);
    // The ID of each member that a site of a use group from production code goes to, and of each member that holds it.
    const used = new Set<string>();
    for (const edge of graph.edges) {
      const facts = this.#facts(edge);
      const found = this.#add(edge, facts, lists);
      edges[found] += 1;
      if (found === 'publicUses' && facts.callerRole === 'production') for (const id of facts.targets) used.add(id);
      splits.add(edge.from.path, edge.to.path, facts);
    }
    const leakGroups = lists.leak.groups(`${attemptId}-leak-`);
    const useGroups = lists.use.groups(`${attemptId}-use-`);
    const leaky = new Set(leakGroups.filter(({ callerRole }) => callerRole === 'production').map(({ component }) => component));
    const total = callSites();
    for (const file of graph.coverage) addCallSites(total, file);
    return { formatVersion: 1, attemptId, snapshotRef, inputs: inputs.map(({ kind, ref, sha256 }) => ({ kind, ref, sha256 })), edges,
      callSites: total, leaks: countGroups(leakGroups), uses: countGroups(useGroups), leakGroups, useGroups,
      unclassifiedGroups: lists.unclassified.groups(`${attemptId}-unclassified-`), unownedSites: lists.unowned.sites(),
      unownedFiles: lists.unowned.files(), leakyComponents: components.filter(id => leaky.has(id)),
      components: this.#summaries(leakGroups, useGroups, used), splitEvidence: splits.entries(), limits: [...comparisonLimits] };
  }

  // The owner and the role of each end of an edge, the IDs of its target, and its named member.
  #facts(edge: CallGraphEdge): EdgeFacts {
    const targets = targetIds(edge.to);
    return { callerComponent: this.#files.owner(edge.from.path), callerRole: this.#files.role(edge.from.path),
      component: this.#files.owner(edge.to.path), targetRole: this.#files.role(edge.to.path), targets, named: this.#named(targets) };
  }

  // Puts the edge in its list and returns its class, in the order of the rules: an end without an owner comes first. A use
  // between two components with a named member of the class public or internal is in a use group or a leak group. Each other
  // use between two components is in an unclassified group.
  #add(edge: CallGraphEdge, facts: EdgeFacts, lists: Lists): EdgeClass {
    const { callerComponent, callerRole, component, targetRole, targets, named } = facts;
    const site = siteOf(edge, targets[0] as string);
    if (callerComponent === null || component === null) {
      lists.unowned.add(edge, site, { callerComponent, callerRole, component, targetRole,
        class: component === null ? null : named?.member.class ?? null });
      return 'unowned';
    }
    if (callerComponent === component) return 'sameOwner';
    const caller = [this.#place(callerComponent), callerRoles.indexOf(callerRole)];
    if (named !== undefined && named.member.class !== 'unknown') {
      const { id: member, component: owner, entry, class: value } = named.member;
      lists[value === 'public' ? 'use' : 'leak'].add([this.#place(owner), named.index, ...caller],
        () => ({ component: owner, member, entry, callerComponent, callerRole, sites: [] }), site);
      return value === 'public' ? 'publicUses' : 'leaks';
    }
    // The member of an unclassified group: the named member with the class unknown, else the top-level declaration of the target.
    const member = named?.member.id ?? targets.at(-1) as string;
    const reason = named !== undefined ? 'unknown-class' : targetRole === 'test' ? 'test-file' : 'no-member';
    lists.unclassified.add([this.#place(component), member, ...caller], () => ({ component, reason, member,
      entry: named?.member.entry ?? null, callerComponent, callerRole, sites: [] }), site);
    return 'unclassified';
  }

  // The named member of a target: the first member of the interface model with one of the IDs, nearest first, when an entry of
  // the classification names it. When the member takes its class from a member that holds it (inherited), the nearest member
  // that holds it and that an entry names. Undefined when no such member exists.
  #named(targets: readonly string[]): Placed | undefined {
    for (const id of targets) {
      const placed = this.#members.get(id);
      if (placed !== undefined && !placed.member.inherited) return placed;
    }
    return undefined;
  }

  // The place of a component in the component model.
  #place(component: string): number {
    return this.#places.get(component) ?? this.#places.size;
  }

  // The summary of each component of the component model, in its order.
  #summaries(leakGroups: readonly ComparisonGroup[], useGroups: readonly ComparisonGroup[], used: ReadonlySet<string>):
    ComparisonComponent[] {
    const summaries = new Map(this.#sources.components.map((id): [string, ComparisonComponent] => [id, { id, leaksIn: roleCounts(),
      leaksOut: roleCounts(), usesIn: roleCounts(), publicMembers: 0, unusedPublicMembers: [], callSites: callSites() }]));
    for (const group of leakGroups) {
      countGroup(summaries.get(group.component)?.leaksIn, group);
      countGroup(summaries.get(group.callerComponent)?.leaksOut, group);
    }
    for (const group of useGroups) countGroup(summaries.get(group.component)?.usesIn, group);
    // A public member is a member that an entry of the classification names with the class public.
    for (const { id, component, class: value, inherited } of this.#sources.members) {
      const summary = summaries.get(component);
      if (summary === undefined || value !== 'public' || inherited) continue;
      summary.publicMembers += 1;
      if (!used.has(id)) summary.unusedPublicMembers.push(id);
    }
    for (const file of this.#sources.graph.coverage) {
      const owner = this.#files.owner(file.path);
      if (owner !== null) addCallSites(summaries.get(owner)?.callSites, file);
    }
    return [...summaries.values()];
  }
}

// The four lines of comparison collect for the record that it saved at `path`: the edges in each class, the leaks by caller
// role with the leaky components, what the comparison did not compare, and the split candidates with the number of them whose
// parts have no edge to another part.
export function savedMessage(path: string, record: Comparison): string {
  const { edges, callSites: sites, leaks, leakGroups, useGroups, leakyComponents, components, splitEvidence } = record;
  const typeSites = callerRoles.reduce((sum, role) => sum + leaks[role].typeSites, 0);
  const apart = splitEvidence.filter(({ parts }) => parts.every(({ toParts }) => toParts.every(({ edges: count }) => count === 0)));
  return [`Saved ${path} with ${counted(edges.total, 'edge')}: ${counted(edges.leaks, 'leak')} in ` +
    `${counted(leakGroups.length, 'leak group')}, ${counted(edges.publicUses, 'use')} of public members in ` +
    `${counted(useGroups.length, 'use group')}, ${counted(edges.sameOwner, 'use')} in one component, ` +
    `${counted(edges.unclassified, 'unclassified use')} and ${counted(edges.unowned, 'unowned use')}.`,
  `Leaks by caller role: ${callerRoles.map(role => `${role} ${leaks[role].sites}`).join(', ')}. Leaks of the kind type: ` +
    `${typeSites}. Leaky components: ${leakyComponents.length} of ${components.length}.`,
  `Not compared: ${sites.unbound} of ${counted(sites.total, 'call site')} that the call graph did not bind, and ` +
    `${counted(edges.omitted, 'edge')} that the call graph record omits.`,
  `Split candidates: ${splitEvidence.length}. Candidates without an edge between their parts: ${apart.length}.`].join('\n');
}
