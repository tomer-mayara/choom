import type { DiscoveryQuestion } from '@choom/baseline-model/contracts';
import type { ComparisonGroup, ComparisonReviewedGroup, ComparisonReviewSelection, ComponentPacketSplitCandidate }
  from './generated/contracts.ts';
import { counted, joined } from './pass-packet-problems.ts';
import { assert } from './record-checks.ts';
import { findingsRef } from './save-records.ts';
import { known, memberName, notComparison, notReview, type SaveSources, splitEvidence } from './save-sources.ts';

// The recorded questions of the findings in the fixed discovery result of a pass run (CR-006,
// pass 6, ticket S2). No reader of the viewer opens the findings record, so the save pass makes
// a question for each leak group, in the order of the findings record, and then one for each
// split candidate, in their order, with the IDs <save attempt>-question-<number> from 1. The
// viewer shows a question on the component of each subject. The question of a leak group has
// two subjects: the component that owns the member, and then the caller component (ticket S5).
// The question of a split candidate has one subject: its component. The evidence is the entry
// of the fixed findings record and the entry of the comparison record or of the component
// model. The text has the facts, the result of the leak review and one question for the owner
// of the code. The explanation and the reason of a worker are in the text without a change. A
// question is a record, not a defect. The builder reads and writes no file.
// docs/design/app-a/pass-records.md gives the texts.

// A question before its ID.
type MadeQuestion = Omit<DiscoveryQuestion, 'id'>;
// The names in the text of the question of a leak group: the caller component, the component of the member, the member with
// its member path after a dot, and the file of the member.
interface GroupNames { caller: string; owner: string; member: string; path: string }

// The words of each selection of the leak review in the text.
const selectionWords: Readonly<Record<ComparisonReviewSelection, string>> = { leak: 'leak',
  'interface-too-narrow': 'interface too narrow', 'wrong-owner': 'wrong owner', unclear: 'unclear' };
// The most users of one part that the text of a split candidate names.
const namedUsers = 20;

export class FindingsQuestions {
  readonly #sources: SaveSources;
  readonly #missing: string;
  // The name of each component of the component model, by its ID.
  readonly #names: ReadonlyMap<string, string>;

  constructor(sources: SaveSources) {
    this.#sources = sources;
    this.#missing = notComparison(sources);
    this.#names = new Map(sources.components.components.map(({ id, name }) => [id, name]));
  }

  // The questions in their order, with their IDs.
  build(): DiscoveryQuestion[] {
    const { run, comparison, review, components: { splitCandidates } } = this.#sources;
    const reviewed = new Map(review.groups.map(group => [group.group, group]));
    const made = [...comparison.leakGroups.map((group, index) =>
      this.#leakGroup(group, known(reviewed, group.id, notReview(this.#sources)), index)),
    ...splitCandidates.map((candidate, index) => this.#splitCandidate(candidate, index))];
    return made.map((question, index) => ({ id: `${run.attemptId}-question-${index + 1}`, ...question }));
  }

  // The question of the leak group at the place `index` of the findings record, which has the leak groups of the comparison
  // record in their order. The text has four parts: the use, the model, the review and the question.
  #leakGroup(group: ComparisonGroup, reviewed: ComparisonReviewedGroup, index: number): MadeQuestion {
    const { run, refs, surface } = this.#sources;
    const { path } = known(surface, group.member, this.#missing);
    const names: GroupNames = { caller: this.#name(group.callerComponent), owner: this.#name(group.component),
      member: memberName(group.member, { path }), path };
    const model = `The proposed interface of ${names.owner} does not list ${names.member}.`;
    return { subjectRefs: [group.component, group.callerComponent], text: [this.#use(group, names), model,
      this.#review(reviewed), this.#question(reviewed, names)].join(' '),
    evidenceRefs: [`${findingsRef(run)}#/leakGroups/${index}`, `${refs.comparison}#/leakGroups/${index}`] };
  }

  // The use: the caller, the member, the role of the caller code, and the first site of the group with the number of its sites.
  #use({ callerRole, sites: [first, ...others] }: ComparisonGroup, { caller, owner, member }: GroupNames): string {
    assert(first !== undefined, this.#missing);
    const used = `${caller} uses ${member} of ${owner} from ${callerRole} code`;
    const place = `${first.from.path} at line ${first.from.start.line}`;
    return others.length === 0 ? `${used}, in ${place}.` : `${used} at ${others.length + 1} sites. The first is in ${place}.`;
  }

  // The result of the leak review: the selection and the explanation of the worker, and the public member that the review names
  // for the caller, or the reason of the worker for a group without an explanation.
  #review({ selection, explanation, publicMember }: ComparisonReviewedGroup): string {
    if (selection === 'not-explained') return `The leak review has no explanation for this group: ${explanation}`;
    const named = publicMember === null ? '' : ` The review names the public member ${publicMember} for the caller.`;
    return `The leak review selected "${selectionWords[selection]}": ${explanation}${named}`;
  }

  // The question for the owner of the code, which depends on the selection.
  #question({ selection, owner: side }: ComparisonReviewedGroup, { caller, owner, member, path }: GroupNames): string {
    switch (selection) {
      case 'leak':
        return `Must ${caller} stop this use?`;
      case 'interface-too-narrow':
        return `Is ${member} a part of the interface of ${owner}?`;
      case 'wrong-owner':
        return side === 'member' ? `Does ${path} belong to ${caller}?` : `Do the caller files belong to ${owner}?`;
      case 'unclear':
        return `Is this use a leak, or is the interface of ${owner} too narrow?`;
      case 'not-explained':
        return `Is ${member} a part of the interface of ${owner}, or does ${caller} use an internal detail?`;
    }
  }

  // The question of the split candidate at the place `index` of the component model, with five sentences: the parts, the reason
  // of the worker, the edges between the parts, the other components that use each part from production code, and the question.
  // The split evidence of the comparison has each candidate at its place, with its parts in their order. Sentence 4 names at most
  // 20 users of a part, and then the number of the other users.
  #splitCandidate(candidate: ComponentPacketSplitCandidate, index: number): MadeQuestion {
    const { run, refs } = this.#sources;
    const evidence = splitEvidence(this.#sources, candidate, index);
    const name = this.#name(candidate.component);
    const parts = candidate.parts.map(part => part.name);
    const edges = evidence.parts.reduce((sum, { toParts }) => sum + toParts.reduce((total, other) => total + other.edges, 0), 0);
    const users = candidate.parts.map(({ name: part }, place) => {
      const names = (evidence.parts[place]?.users ?? []).map(({ component }) => this.#name(component));
      const others = names.length - namedUsers;
      const listed = others > 0 ? [...names.slice(0, namedUsers), `${others} more`] : names;
      return `${part}: ${listed.length === 0 ? 'none' : joined(listed)}`;
    });
    return { subjectRefs: [candidate.component], text: [`${name} is a split candidate with ${counted(parts.length, 'part')}: ` +
      `${joined(parts)}.`, candidate.reason, `The call graph has ${edges === 0 ? 'no edge' : counted(edges, 'edge')} between the ` +
      'parts.', `Other components that use a part from production code: ${users.join('; ')}.`,
    `Must ${name} be more than one component?`].join(' '),
    evidenceRefs: [`${findingsRef(run)}#/splitCandidates/${index}`, `${refs.componentModel}#/splitCandidates/${index}`] };
  }

  // The name of a component in the component model.
  #name(id: string): string {
    return this.#names.get(id) ?? id;
  }
}
