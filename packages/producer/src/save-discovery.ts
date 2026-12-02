import type { DiscoveryGap, DiscoveryResult } from '@choom/baseline-model/contracts';
import type { SaveDiscoveryNumbers } from './generated/contracts.ts';
import { counted } from './pass-packet-problems.ts';
import { FindingsQuestions } from './save-questions.ts';
import { findingsRef, notAssessedReasons, notAssessedRef, unboundSites, unseenCalls } from './save-records.ts';
import type { SaveSources } from './save-sources.ts';

// The candidate of the fixed discovery result of a pass run (CR-006, pass 6, ticket S1): a
// discovery result of format version 2 that names the candidate of the baseline by its ID and
// the SHA-256 of its bytes. It names the not-assessed record of the attempt as its entry
// analysis and its resource access, the component model as its code mapping and the call graph
// as its dependencies. It keeps each question and each gap of the Stage 1 discovery result.
// Then it has the questions of the findings (ticket S2, save-questions.ts): one for each leak
// group and one for each split candidate. Then it has the gaps that the save pass makes, with
// the IDs <save attempt>-gap-<number>: two for the facts that the pass workflow does not assess,
// one for the limit of the call graph, one for each entry of unknownOwners of the component
// model, and one for each component with a member of the class unknown. The builder reads and
// writes no file. docs/design/app-a/pass-records.md gives the fields.

// The discovery result and its numbers in save.json.
export interface FixedDiscovery { discovery: DiscoveryResult; numbers: SaveDiscoveryNumbers }
// The candidate of the baseline: its ID and the SHA-256 of its bytes.
export interface BaselineFile { id: string; sha256: string }
// A gap that the save pass makes, before its ID.
type MadeGap = Omit<DiscoveryGap, 'id'>;

// The most subject references of a gap in the shared model, and the most IDs of members of the class unknown that a gap names.
const maxSubjects = 100;
const namedUnknown = 5;

export class FixedDiscoveryBuilder {
  readonly #sources: SaveSources;

  constructor(sources: SaveSources) {
    this.#sources = sources;
  }

  build({ id, sha256 }: BaselineFile): FixedDiscovery {
    const { run, refs, stageOne } = this.#sources;
    const asked = new FindingsQuestions(this.#sources).build();
    const made = this.#gaps().map((gap, index): DiscoveryGap => ({ id: `${run.attemptId}-gap-${index + 1}`, ...gap }));
    const questions = [...stageOne.questions, ...asked];
    const gaps = [...stageOne.gaps, ...made];
    const discovery: DiscoveryResult = { formatVersion: 2, kind: 'architecture-discovery', runRef: run.runRef,
      entryAnalysisRef: notAssessedRef(run, 'entryAnalysis'), codeMappingRef: refs.componentModel, dependenciesRef: refs.callGraph,
      resourceAccessRef: notAssessedRef(run, 'resourceAccess'),
      overview: { text: this.#overview(), evidenceRefs: [refs.componentModel, refs.interfaceModel, refs.callGraph, refs.leakReview] },
      inspectedPaths: [], questions, gaps, baselineRef: id, baselineDigest: sha256 };
    return { discovery, numbers: { questions: questions.length, gaps: gaps.length, madeQuestions: asked.length, madeGaps: made.length } };
  }

  // The numbers of the model and of the comparison, and the artifact ID of the fixed findings record.
  #overview(): string {
    const { run, components: { components, splitCandidates }, interfaces: { interfaces }, comparison } = this.#sources;
    const production = comparison.leakGroups.filter(({ callerRole }) => callerRole === 'production').length;
    const members = interfaces.reduce((sum, { entries }) => sum + entries.length, 0);
    return `The pass workflow found ${counted(components.length, 'component')} and ${counted(interfaces.length, 'interface')} with ` +
      `${counted(members, 'public member')}. The comparison of the call graph with this model has ` +
      `${counted(comparison.leakGroups.length, 'leak group')}, ${production} of them from production code, in ` +
      `${counted(comparison.leakyComponents.length, 'leaky component')}, and ${counted(splitCandidates.length, 'split candidate')}. ` +
      `${findingsRef(run)} has the findings.`;
  }

  // The gaps of the save pass, in their order.
  #gaps(): MadeGap[] {
    const { run, refs, components: { unknownOwners }, comparison: { callSites } } = this.#sources;
    const snapshot = [run.snapshotRef];
    return [
      { kind: 'not-assessed', subjectRefs: snapshot, reason: notAssessedReasons.entryAnalysis,
        evidenceRefs: [notAssessedRef(run, 'entryAnalysis')] },
      { kind: 'not-assessed', subjectRefs: snapshot, reason: notAssessedReasons.resourceAccess,
        evidenceRefs: [notAssessedRef(run, 'resourceAccess')] },
      { kind: 'call-graph-limit', subjectRefs: snapshot, reason: `The call graph did not bind ${unboundSites(callSites)}. It has no ` +
        `edge for a call through ${unseenCalls}. A leak through such a call is not in the findings.`, evidenceRefs: [refs.callGraph] },
      ...unknownOwners.map(({ paths, reason }, index): MadeGap => ({ kind: 'unknown-owner', subjectRefs: paths.slice(0, maxSubjects),
        reason, evidenceRefs: [`${refs.componentModel}#/unknownOwners/${index}`] })),
      ...this.#unknownClasses(),
    ];
  }

  // One gap for each component with a member of the class unknown, in the order of the component model. The members are in the
  // order of the interface model.
  #unknownClasses(): MadeGap[] {
    const { refs, components: { components }, interfaces: { members } } = this.#sources;
    return components.flatMap(({ id }) => {
      const unknown = members.filter(member => member.component === id && member.class === 'unknown').map(member => member.id);
      return unknown.length === 0 ? [] : [{ kind: 'unknown-class', subjectRefs: [id], reason: 'The interface pass gave ' +
        `${counted(unknown.length, 'member')} of this component the class unknown: ${unknown.slice(0, namedUnknown).join(', ')}. A use ` +
        'of such a member is not a leak.', evidenceRefs: [refs.interfaceModel] }];
    });
  }
}
