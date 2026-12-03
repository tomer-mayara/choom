import type { Findings, FindingsComponent, FindingsLeakGroup, FindingsSplitCandidate } from '@choom/baseline-model/contracts';
import type { ComparisonGroup, ComparisonReviewedGroup, ComparisonSplitPart, ComponentPacketSplitCandidate, SaveFindingsNumbers }
  from './generated/contracts.ts';
import { assert } from './record-checks.ts';
import type { BaselineFile } from './save-discovery.ts';
import { unboundSites, unseenCalls } from './save-records.ts';
import { known, notComparison, notReview, type SaveSources, splitEvidence } from './save-sources.ts';

// The candidate of the fixed findings record of a pass run (CR-006, pass 6, ticket S1), format
// version 1 of the shared contract (findings.tsp). It names the candidate of the baseline by
// its ID and the SHA-256 of its bytes, and the records of the run that it comes from. It has the
// coverage of the comparison with the unbound call sites of each reason in the call graph record
// (ticket S4), the summary of each component, each split candidate of the component model with
// the split evidence of the comparison, each leak group with the reason of the class of its
// member and the result of its review, the proposals and the counts of the leak review, and the
// limits that a reader of the findings needs. A leak group has its first 100 sites: the
// comparison record has each site. The builder reads and writes no file.
// docs/design/app-a/pass-records.md gives the fields.

// The findings record and its numbers in save.json.
export interface FixedFindings { findings: Findings; numbers: SaveFindingsNumbers }

// The most sites of a leak group in the findings record.
const maxSites = 100;

export class FixedFindingsBuilder {
  readonly #sources: SaveSources;
  readonly #missing: string;

  constructor(sources: SaveSources) {
    this.#sources = sources;
    this.#missing = notComparison(sources);
  }

  build({ id, sha256 }: BaselineFile): FixedFindings {
    const { run, refs, comparison, review, components: model } = this.#sources;
    const reviewed = new Map(review.groups.map(group => [group.group, group]));
    const findings: Findings = { formatVersion: 1, kind: 'architecture-findings', runRef: run.runRef, baselineRef: id, baselineDigest: sha256,
      records: { componentModel: refs.componentModel, interfaceModel: refs.interfaceModel, callGraph: refs.callGraph,
        comparison: refs.comparison, leakReview: refs.leakReview },
      coverage: this.#coverage(), components: comparison.components.map(component => this.#component(component)),
      splitCandidates: model.splitCandidates.map((candidate, index) => this.#splitCandidate(candidate, index)),
      leakGroups: comparison.leakGroups.map(group => this.#leakGroup(group, known(reviewed, group.id, notReview(this.#sources)))),
      proposals: review.proposals.map(({ id: proposal, kind, groupRefs, member, publicMember, paths, from, to }) => ({ id: proposal,
        kind, groupRefs: [...groupRefs], member, publicMember, paths: [...paths], from, to })),
      counts: review.counts, limits: this.#limits() };
    return { findings, numbers: { leakGroups: findings.leakGroups.length, splitCandidates: findings.splitCandidates.length,
      proposals: findings.proposals.length } };
  }

  // The call sites and the edges of the comparison, the unbound call sites of each reason in the call graph record (ticket S4),
  // the files of the component model and those without an owner, and the members of the interface model with each class.
  #coverage(): Findings['coverage'] {
    const { comparison: { callSites, edges }, unboundCounts, components: { files }, interfaces: { members } } = this.#sources;
    const classed = (value: string): number => members.filter(member => member.class === value).length;
    return { callSites: { total: callSites.total, unbound: callSites.unbound },
      unboundReasons: unboundCounts.map(({ reason, sites }) => ({ reason, sites })),
      edges: { total: edges.total, sameOwner: edges.sameOwner,
        publicUses: edges.publicUses, leaks: edges.leaks, unclassified: edges.unclassified, unowned: edges.unowned, omitted: edges.omitted },
    files: { total: files.length, withoutOwner: files.filter(({ owner }) => owner === null).length },
    members: { public: classed('public'), internal: classed('internal'), unknown: classed('unknown') } };
  }

  #component({ id, leaksIn, leaksOut, usesIn, publicMembers, unusedPublicMembers, callSites }:
    SaveSources['comparison']['components'][number]): FindingsComponent {
    return { componentId: id, leaky: this.#sources.comparison.leakyComponents.includes(id), leaksIn, leaksOut, usesIn, publicMembers,
      unusedPublicMembers: [...unusedPublicMembers], callSites: { total: callSites.total, unbound: callSites.unbound } };
  }

  // A split candidate of the component model, with the split evidence of the comparison at its place. A part has its path
  // selectors and the number of its files.
  #splitCandidate(candidate: ComponentPacketSplitCandidate, index: number): FindingsSplitCandidate {
    const { component, reason, parts } = candidate;
    const evidence = splitEvidence(this.#sources, candidate, index);
    return { componentId: component, reason, parts: parts.map(({ name, paths }, part) => {
      const { files, internalEdges, toParts, toRest, fromRest, users, otherUses, unownedUses } = evidence.parts[part] as ComparisonSplitPart;
      return { name, paths: [...paths], files: files.length, internalEdges, toParts: toParts.map(({ part: other, edges }) =>
        ({ part: other, edges })), toRest, fromRest, users: users.map(user => ({ componentId: user.component, edges: user.edges })),
      otherUses, unownedUses };
    }), restFiles: evidence.restFiles };
  }

  // A leak group with the reason of the entry of the classification that gives its member the class internal, the number of its
  // sites and of its sites of the kind type, its first 100 sites and the result of its review.
  #leakGroup({ id, component, member, entry, callerComponent, callerRole, sites }: ComparisonGroup,
    { selection, explanation, owner, publicMember }: ComparisonReviewedGroup): FindingsLeakGroup {
    const reason = this.#sources.interfaces.classification[entry - 1]?.reason;
    assert(reason !== undefined, this.#missing);
    return { id, componentId: component, member, classReason: reason, callerComponentId: callerComponent, callerRole,
      siteCount: sites.length, typeSites: sites.filter(({ kind }) => kind === 'type').length,
      sites: sites.slice(0, maxSites).map(({ from, kind }) => ({ path: from.path, line: from.start.line, kind })), selection, explanation,
      owner, publicMember };
  }

  #limits(): string[] {
    const { refs, comparison: { callSites } } = this.#sources;
    return [
      'A leak is a use of a member with the class internal from a file of another component. It is a leak against the interface ' +
        'that one worker proposed, and not a rule violation.',
      'A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different ' +
        'results. Thus the number of groups of each selection is not a measurement.',
      'A proposal changes no record. The baseline has the model before the review: a member with a proposal is still not in the ' +
        'public list, and a file with a proposal still has its owner.',
      `The call graph is static. It did not bind ${unboundSites(callSites)}, and it has no edge for a call through ${unseenCalls}. ` +
        'Thus the leak groups are a lower limit.',
      'A use from or to a file without an owner is not a leak, and a use of a member with the class unknown is not a leak. The ' +
        'coverage counts them.',
      `A leak group has its first 100 use sites. The comparison record ${refs.comparison} has each site.`,
      'The numbers of a split candidate are evidence. They do not decide that a split is useful. A part whose files other code ' +
        'starts only as commands can have no edge.',
    ];
  }
}
