import { countKeys, noCounts } from './comparison-review-form.ts';
import type { ComparisonPacketExplanation, ComparisonProposal, ComparisonReview, ComparisonReviewedGroup, ComparisonReviewGroup,
  ComparisonReviewPacket, ComparisonReviewRoleCounts } from './generated/contracts.ts';
import { assert } from './record-checks.ts';

// The leak review (CR-006, pass 5, tickets L6 and L7), which comparison finish saves as
// leak-review.json. It copies the selection of the worker for each leak group of the
// comparison record, in its order: the selection and the explanation of the packet with its
// public member and its search references (ticket L7), or the selection not-explained with the
// reason of the entry of notExplained. The tool makes the proposals from the selections. Each
// member with one or more groups with the selection interface-too-narrow gives one make-public
// proposal. Each pair of components, with its direction, that one or more groups with the
// selection wrong-owner give, gives one change-owner proposal: with the owner caller, the caller
// files of the sites of the group go from the caller component to the component of the member,
// and with the owner member, the file of the member goes from its component to the caller
// component. These two kinds are proposals for the model. Ticket L7: each pair of an internal
// member and a public member that one or more groups with the selection leak and a public
// member give, gives one use-public proposal, a proposal for the code of the callers. The
// proposals are in the order of their first group. A proposal changes no record of the model.
// The counts give the number of leak groups of each selection for each caller role. The module
// reads and writes no file, and each item has the fields in the order of the contract, so the
// same inputs give the same bytes. docs/design/app-a/pass-records.md gives the fields and the
// rules.

// The inputs of the leak review.
export interface LeakReviewInputs {
  // A packet that comparison check accepted.
  packet: ComparisonReviewPacket;
  // The groups of the review list of the attempt, in the order of the leak groups of the comparison record.
  groups: readonly ComparisonReviewGroup[];
  // The artifact IDs in run.yaml of the saved packet, of the comparison record and of the review list of the attempt.
  refs: Pick<ComparisonReview, 'packetRef' | 'comparisonRef' | 'listRef'>;
}

// The proposal that one group gives, without its ID and its groups. Each group of one proposal gives the same key.
interface GivenProposal extends Pick<ComparisonProposal, 'kind' | 'member' | 'publicMember' | 'from' | 'to'> {
  key: string; paths: readonly string[];
}

// What the leak review shows and does not show. Ticket L7 adds the second and the fourth sentence.
const limits = [
  'A selection and an explanation are statements of the worker that reviewed the leak groups. No tool checked them.',
  'A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different results. ' +
    'Thus the number of groups of each selection is not a measurement.',
  'The check of the packet shows that the read records of an explanation hold each line of each declaration of the member and ' +
    'the line of one use site. It does not show that the worker read each use site.',
  'The check shows that a public member of an explanation is a member with the class public. It does not show that the public ' +
    'member gives the caller the same thing.',
  'A group with the selection not-explained has the reason of the worker and no explanation.',
  'A proposal changes no record. The frozen model of the run is the model before the review: a member with a proposal still ' +
    'has the class internal, and a file with a proposal still has its owner.',
  'A leak group is a use against the interface that one worker proposed. Another run of the interface pass can propose another ' +
    'interface, and then the leak groups are different.',
  'The review explains the leak groups of the comparison record. It does not look for a leak that the leak list does not have, ' +
    'such as a use through an unbound call site or a use from a file without an owner.',
];

// The proposal that a group of the review list gives with its selection, or undefined for a selection without a proposal. A
// group with the selection leak gives a proposal only with a public member (ticket L7).
function given(group: ComparisonReviewGroup, { selection, owner, publicMember }: ComparisonReviewedGroup): GivenProposal | undefined {
  const forMember = { member: group.member, paths: [], from: null, to: null };
  if (selection === 'interface-too-narrow')
    return { key: JSON.stringify(['make-public', group.member]), kind: 'make-public', publicMember: null, ...forMember };
  if (selection === 'leak' && publicMember !== null)
    return { key: JSON.stringify(['use-public', group.member, publicMember]), kind: 'use-public', publicMember, ...forMember };
  if (selection !== 'wrong-owner') return undefined;
  const [from, to, paths] = owner === 'member' ? [group.component, group.callerComponent, [group.path]]
    : [group.callerComponent, group.component, group.sites.map(({ path }) => path)];
  return { key: JSON.stringify(['change-owner', from, to]), kind: 'change-owner', member: null, publicMember: null, paths, from, to };
}

export class LeakReviewBuilder {
  readonly #inputs: LeakReviewInputs;
  // The explanation of each explained group, and the reason of each group of notExplained, by the ID of the group.
  readonly #explanations: ReadonlyMap<string, ComparisonPacketExplanation>;
  readonly #reasons = new Map<string, string>();

  constructor(inputs: LeakReviewInputs) {
    this.#inputs = inputs;
    this.#explanations = new Map(inputs.packet.explanations.map(entry => [entry.group, entry]));
    for (const { groups, reason } of inputs.packet.notExplained ?? []) for (const id of groups) this.#reasons.set(id, reason);
  }

  review(): ComparisonReview {
    const { packet: { attemptId, snapshotRef }, groups, refs } = this.#inputs;
    const reviewed = groups.map(group => this.#reviewed(group));
    return { formatVersion: 1, attemptId, snapshotRef, packetRef: refs.packetRef, comparisonRef: refs.comparisonRef,
      listRef: refs.listRef, groups: reviewed, proposals: this.#proposals(reviewed), counts: this.#counts(reviewed),
      limits: [...limits] };
  }

  // The bytes of leak-review.json: the leak review as JSON with two spaces of indent and a final line feed.
  text(): string {
    return JSON.stringify(this.review(), null, 2) + '\n';
  }

  // A group of the leak review: the fields of the leak group, and its explanation with its public member and its search
  // references (ticket L7), or its reason without an explanation.
  #reviewed({ id, component, member, callerComponent, callerRole, sites }: ComparisonReviewGroup): ComparisonReviewedGroup {
    const fields = { group: id, component, member, callerComponent, callerRole, sites: sites.length };
    const entry = this.#explanations.get(id);
    if (entry !== undefined)
      return { ...fields, selection: entry.selection, explanation: entry.explanation, owner: entry.owner ?? null,
        publicMember: entry.publicMember ?? null, readRefs: [...entry.readRefs], searchRefs: [...entry.searchRefs ?? []] };
    const reason = this.#reasons.get(id);
    assert(reason !== undefined, `The packet has no entry of the leak group ${id}.`);
    return { ...fields, selection: 'not-explained', explanation: reason, owner: null, publicMember: null, readRefs: [], searchRefs: [] };
  }

  // The proposals of the groups, in the order of their first group, each with its ID and with its groups in their order. The
  // files of a change-owner proposal are in the order of the paths, each one time.
  #proposals(reviewed: readonly ComparisonReviewedGroup[]): ComparisonProposal[] {
    const found = new Map<string, { proposal: GivenProposal; groupRefs: string[]; paths: Set<string> }>();
    this.#inputs.groups.forEach((group, index) => {
      const proposal = given(group, reviewed[index] as ComparisonReviewedGroup);
      if (proposal === undefined) return;
      const slot = found.get(proposal.key) ?? { proposal, groupRefs: [], paths: new Set<string>() };
      slot.groupRefs.push(group.id);
      for (const path of proposal.paths) slot.paths.add(path);
      found.set(proposal.key, slot);
    });
    return [...found.values()].map(({ proposal: { kind, member, publicMember, from, to }, groupRefs, paths }, index) =>
      ({ id: `${this.#inputs.packet.attemptId}-proposal-${index + 1}`, kind, groupRefs, member, publicMember, paths: [...paths].sort(),
        from, to }));
  }

  // The number of groups of each selection, for each caller role.
  #counts(reviewed: readonly ComparisonReviewedGroup[]): ComparisonReviewRoleCounts {
    const counts: ComparisonReviewRoleCounts = { production: noCounts(), test: noCounts(), other: noCounts() };
    for (const { callerRole, selection } of reviewed) counts[callerRole][countKeys[selection]] += 1;
    return counts;
  }
}
