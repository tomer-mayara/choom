import type { BaselineComponentV5, BaselineInterface, BaselineV6, DiscoveryResult, Findings, FindingsComponent, FindingsLeakGroup,
  FindingsProposal, FindingsRole, FindingsRoleCounts, FindingsSplitCandidate } from '@choom/baseline-model/contracts';
import { capital, counted, joined } from './pass-packet-problems.ts';
import { assert } from './record-checks.ts';
import { callSitesText, code, longList, memberName, memberParts, memberWithFile, percent, recordText, resultWords, table,
  unboundSitesText, yesNo } from './save-report-text.ts';

// The report of a pass run (CR-006, pass 6, ticket S3): a Markdown text for a person, which the
// save pass makes from the three fixed records: the baseline, the discovery result and the
// findings record. The report is a view of the three records, and it has no fact of its own. It
// has the head with the links to the fixed files, the summary, the coverage, a table of the
// components and then a section for each component, the proposals of the leak review and the
// limits. One empty line is between two blocks, and the text ends with one line feed. The
// builder reads no other record and no file, and it has no time and no random value, so the same
// three records give the same text. save-report-text.ts has the rules of the texts and the names.
// docs/design/app-a/pass-records.md gives the texts.

// The three fixed records that the report reads.
export interface ReportRecords { baseline: BaselineV6; discovery: DiscoveryResult; findings: Findings }

// The roles of the caller code, in the order of the report.
const roles: readonly FindingsRole[] = ['production', 'test', 'other'];

// The number of leak groups of each role, such as "production: 2, test: 1, other: 0".
const roleNumbers = (counts: FindingsRoleCounts): string => roles.map(role => `${role}: ${counts[role].groups}`).join(', ');

// The value of a field that the kind of a proposal needs. The sentence is that of the shared model for a field that is null.
function needed(value: string | null, kind: FindingsProposal['kind'], field: string): string {
  assert(value !== null, `The proposal has the kind ${kind}, so ${field} must not be null.`);
  return value;
}

// One item for each different reason for the class internal of the leak groups, in the order in which the reasons first occur,
// with the names of the members that have the reason, each member one time.
function reasons(groups: readonly FindingsLeakGroup[]): string {
  const members = new Map<string, Set<string>>();
  for (const { classReason, member } of groups) members.set(classReason, (members.get(classReason) ?? new Set<string>()).add(member));
  return [...members].map(([reason, ids]) => `- ${joined([...ids].map(memberName))}: ${recordText(reason)}`).join('\n');
}

export class FixedReportBuilder {
  readonly #records: ReportRecords;
  // The name of each component of the baseline, as a text of a record, by its ID.
  readonly #names: ReadonlyMap<string, string>;
  // The summary of each component in the findings record, by its ID.
  readonly #summaries: ReadonlyMap<string, FindingsComponent>;
  // The leak groups of the findings record, by their IDs.
  readonly #groups: ReadonlyMap<string, FindingsLeakGroup>;

  constructor(records: ReportRecords) {
    this.#records = records;
    this.#names = new Map(records.baseline.components.map(({ id, name }) => [id, recordText(name)]));
    this.#summaries = new Map(records.findings.components.map(summary => [summary.componentId, summary]));
    this.#groups = new Map(records.findings.leakGroups.map(group => [group.id, group]));
  }

  // The text of the report.
  build(): string {
    const { components } = this.#records.baseline;
    return [...this.#head(), ...this.#summary(), ...this.#coverage(), ...this.#table(),
      ...components.flatMap(component => this.#section(component)), ...this.#proposals(), ...this.#limits()].join('\n\n') + '\n';
  }

  // The heading with the run ID, and the links to the three fixed files from the folder of the run.
  #head(): string[] {
    const { baseline: { id, boundaryReview: { identity } }, findings: { runRef, baselineDigest } } = this.#records;
    return [`# Architecture report of the run ${recordText(runRef)}`,
      'A tool made this report from the three fixed records of the run, without an LLM call. The purposes, the reasons and the ' +
        'explanations are the texts of the workers of the passes, as the records have them. The report is a view of the records, ' +
        'and they have each fact with its evidence.',
      [`- Fixed baseline ${code(id)}: [baseline.yaml](../../baselines/${id}/baseline.yaml), with the SHA-256 ${code(baselineDigest)}`,
        '- Fixed discovery result: [discovery.yaml](discovery.yaml)', '- Fixed findings record: [findings.yaml](findings.yaml)',
        `- Snapshot ${code(identity.snapshotRef)}, with the inventory digest ${code(identity.inventoryDigest)}`].join('\n')];
  }

  // The numbers of the three records, and the results of the leak review for each role of the caller code. The public members
  // are the entries of publicAccess of the interfaces of the baseline.
  #summary(): string[] {
    const { baseline: { components, interfaces }, discovery: { questions, gaps }, findings } = this.#records;
    const publicMembers = interfaces.reduce((sum, { publicAccess }) => sum + (publicAccess.value ?? []).length, 0);
    const leaky = findings.components.filter(({ leaky: value }) => value).map(({ componentId }) => this.#name(componentId));
    const split = findings.splitCandidates.map(({ componentId }) => this.#name(componentId));
    const sites = findings.leakGroups.reduce((sum, { siteCount }) => sum + siteCount, 0);
    const typeSites = findings.leakGroups.reduce((sum, group) => sum + group.typeSites, 0);
    const named = (names: readonly string[]): string => (names.length === 0 ? '0' : `${names.length} (${longList(names)})`);
    return ['## Summary', [`- Components: ${components.length}`,
      `- Interfaces: ${interfaces.length}, with ${counted(publicMembers, 'public member')}`, `- Leaky components: ${named(leaky)}`,
      `- Split candidates: ${named(split)}`,
      `- Leak groups: ${findings.leakGroups.length}, with ${counted(sites, 'use site')}, ${typeSites} of them in a type`,
      `- Proposals of the leak review: ${findings.proposals.length}`,
      `- Recorded questions and gaps of the discovery result: ${questions.length} and ${gaps.length}`].join('\n'),
    'A member is internal when the proposed interface of its component does not list it. A leak group is one internal member ' +
      'and one other component that uses it, from code of one role. A component is leaky when production code of another ' +
      'component uses one of its internal members. Each of these is a statement about the proposed model. It is not a rule ' +
      'violation.',
    'The leak review gave each leak group one result. This table has the number of leak groups with each result, for each role ' +
      'of the caller code:',
    table(['Caller code', 'Leak groups', 'Leak', 'Interface too narrow', 'Wrong owner', 'Unclear', 'Not explained'],
      roles.map(role => {
        const { leak, interfaceTooNarrow, wrongOwner, unclear, notExplained } = findings.counts[role];
        const counts = [leak, interfaceTooNarrow, wrongOwner, unclear, notExplained];
        return [capital(role), ...[counts.reduce((sum, value) => sum + value, 0), ...counts].map(String)];
      }))];
  }

  // The numbers of the coverage of the findings record: the call sites with a known target, the unbound call sites of each
  // reason (ticket S4), the files, the members and the edges in each class.
  #coverage(): string[] {
    const { callSites, unboundReasons, files, members, edges } = this.#records.findings.coverage;
    return ['## Coverage', [`- ${callSitesText(callSites)}`, `- ${unboundSitesText(callSites.unbound, unboundReasons)}`,
      `- JavaScript and TypeScript files: ${files.total}. Without an owner: ${files.withoutOwner}.`,
      `- Members: ${members.public + members.internal + members.unknown}. Public: ${members.public}. Internal: ${members.internal}. ` +
        `Unknown: ${members.unknown}.`,
      `- Edges of the call graph: ${edges.total}. In one component: ${edges.sameOwner}. Uses of a public member: ${edges.publicUses}. ` +
        `Leaks: ${edges.leaks}. Unclassified uses: ${edges.unclassified}. From or to a file without an owner: ${edges.unowned}. ` +
        `Not in the call graph record: ${edges.omitted}.`].join('\n'),
    'A call site with a known target calls a declaration of the snapshot, or a target outside the snapshot, such as a package. ' +
      'The leak groups are a lower limit: a leak through an unbound call site is not in this report. A use from or to a file ' +
      'without an owner is not a leak. An unclassified use is not a leak either: its member has the class unknown, or the edge ' +
      'has no named member.'];
  }

  // One row for each component of the baseline, in its order, with the numbers of its summary in the findings record.
  #table(): string[] {
    const rows = this.#records.baseline.components.map(({ id }) => {
      const { leaksIn, leaksOut, publicMembers, callSites: { total, unbound } } = this.#summaryOf(id);
      return [this.#name(id), String(publicMembers), String(leaksIn.production.groups), String(leaksIn.test.groups + leaksIn.other.groups),
        String(roles.reduce((sum, role) => sum + leaksOut[role].groups, 0)), yesNo(this.#splitsOf(id).length > 0),
        total === 0 ? '0 of 0' : `${total - unbound} of ${total} (${percent(total - unbound, total)})`];
    });
    return ['## Components', table(['Component', 'Public members', 'Leak groups from production code',
      'Leak groups from test and other code', 'Leak groups as the caller', 'Split candidate', 'Call sites with a known target'],
    rows)];
  }

  // The section of a component: the heading and one list, and then the split marks, the public members, the leak groups for its
  // members and the leak groups where it is the caller. The files are the path selectors of the membership. A membership with
  // excludePaths has one more item for those path selectors.
  #section({ id, purpose, groupingReason, membership: { value: { paths, excludePaths = [] } } }: BaselineComponentV5): string[] {
    const summary = this.#summaryOf(id);
    const splits = this.#splitsOf(id);
    return [`### ${this.#name(id)}`, [`- ID: ${code(id)}`, `- Purpose: ${recordText(purpose.value)}`,
      `- Reason for the grouping: ${recordText(groupingReason.value)}`, `- Files: ${longList(paths.map(code))}`,
      ...excludePaths.length === 0 ? [] : [`- Excluded files: ${longList(excludePaths.map(code))}`],
      `- ${callSitesText(summary.callSites)}`, `- Leaky: ${yesNo(summary.leaky)}`, `- Split candidate: ${yesNo(splits.length > 0)}`]
      .join('\n'), ...splits.flatMap(candidate => this.#splitMark(candidate)), ...this.#publicMembers(id, summary),
    ...this.#memberLeaks(id, summary), ...this.#callerLeaks(id, summary)];
  }

  // The split mark of a split candidate: the reason of the worker, one row for each part, and the files in no part.
  #splitMark({ componentId, reason, parts, restFiles }: FindingsSplitCandidate): string[] {
    return [`Split mark: a worker of the component pass marked ${this.#name(componentId)} as a component that does more than one ` +
      `thing. Reason: ${recordText(reason)}`,
    table(['Part', 'Files', 'Edges to the other parts', 'Users from production code of other components'],
      parts.map(({ name, files, toParts, users }) => [recordText(name), String(files),
        String(toParts.reduce((sum, { edges }) => sum + edges, 0)),
        users.length === 0 ? 'none' : longList(users.map(({ componentId: user }) => this.#name(user)))])),
    `Files of the component in no part: ${restFiles}. The numbers are evidence. They do not decide that a split is useful.`];
  }

  // The public members of each interface of the component, in the order of the baseline, and then the members of the component
  // without a use from production code of another component.
  #publicMembers(id: string, { publicMembers, unusedPublicMembers }: FindingsComponent): string[] {
    const owned = this.#interfacesOf(id);
    if (owned.length === 0) return [`Public members: 0. The baseline has no interface for ${this.#name(id)}.`];
    const names = unusedPublicMembers.length === 0 ? '' : ` (${longList(unusedPublicMembers.map(memberName))})`;
    return [...owned.flatMap(item => this.#interface(item)),
      `Without a use from production code of another component: ${unusedPublicMembers.length} of ${publicMembers}${names}.`];
  }

  // The paragraph of an interface, with the number of entries of publicAccess and the summary of its documentation, and its list:
  // one item for each file, in the order in which the files first occur, with the names of its members in the order of
  // publicAccess. The members without a path have one item without a file.
  #interface({ id, name, publicAccess, documentation }: BaselineInterface): string[] {
    const members = publicAccess.value ?? [];
    const files = new Map<string | null, string[]>();
    for (const member of members) {
      const { path } = memberParts(member);
      const names = files.get(path);
      if (names === undefined) files.set(path, [memberName(member)]);
      else names.push(memberName(member));
    }
    const summary = documentation?.summary.value ?? null;
    const items = [...files].map(([path, names]) => `- ${path === null ? '' : `${code(path)}: `}${joined(names)}`);
    return [`Public members: ${members.length}, in the interface ${code(id)} (${recordText(name)}).` +
      (summary === null ? '' : ` ${recordText(summary)}`), ...items.length === 0 ? [] : [items.join('\n')]];
  }

  // The leak groups whose member the component owns: their number for each role, the interfaces that do not list the members,
  // the reasons for the class internal, and then the label and a numbered list of the groups of each role that has a group.
  #memberLeaks(id: string, { leaksIn }: FindingsComponent): string[] {
    const groups = this.#records.findings.leakGroups.filter(({ componentId }) => componentId === id);
    if (groups.length === 0) return [`Leak groups for members of ${this.#name(id)}: 0.`];
    return [`Leak groups for members of ${this.#name(id)}: ${groups.length} (${roleNumbers(leaksIn)}). ${this.#unlisted(id)}`,
      'Reasons for the class internal:', reasons(groups), ...roles.flatMap(role => {
        const listed = groups.filter(({ callerRole }) => callerRole === role);
        return listed.length === 0 ? [] : [`From ${role} code:`, listed.map((group, index) => this.#group(group, index + 1)).join('\n')];
      })];
  }

  // The interfaces of the component, which do not list the members of its leak groups.
  #unlisted(id: string): string {
    const ids = this.#interfacesOf(id).map(item => code(item.id));
    if (ids.length === 0) return `The baseline has no interface for ${this.#name(id)}.`;
    return ids.length === 1 ? `The interface ${joined(ids)} does not list these members.`
      : `The interfaces ${joined(ids)} do not list these members.`;
  }

  // The item of a leak group at the place `place` in the list of its role: the member, the caller, the sites, the result of the
  // review with its explanation, and the owner or the public member that the review gives. The items of a group start with as
  // many spaces as the number, the period and the space have, so that Markdown reads them as a part of the group: three spaces
  // for the numbers 1 to 9, and four for 10 to 99. The first site is the first entry of the sites, with its kind as the record
  // has it.
  #group({ id, componentId, member, callerComponentId, siteCount, typeSites, sites: [first], selection, explanation, owner,
    publicMember }: FindingsLeakGroup, place: number): string {
    const site = first === undefined ? '' : ` First site: ${code(first.path)}, line ${first.line}, kind: ${first.kind}.`;
    const items = [`Use sites: ${siteCount}, in a type: ${typeSites}.${site}`,
      `Result of the leak review: ${resultWords[selection]}. ${recordText(explanation)}`,
      ...owner === 'caller' ? [`Owner in the review: the caller files belong to ${this.#name(componentId)}.`] : [],
      ...owner === 'member' ? [`Owner in the review: the file of the member belongs to ${this.#name(callerComponentId)}.`] : [],
      ...publicMember === null ? [] : [`Public member for the caller: ${memberWithFile(publicMember)}`]];
    const indent = ' '.repeat(`${place}. `.length);
    return [`${place}. ${memberWithFile(member)}, used by ${this.#name(callerComponentId)} (${code(id)})`,
      ...items.map(item => `${indent}- ${item}`)].join('\n');
  }

  // The leak groups whose caller files the component owns, in the order of the findings record.
  #callerLeaks(id: string, { leaksOut }: FindingsComponent): string[] {
    const groups = this.#records.findings.leakGroups.filter(({ callerComponentId }) => callerComponentId === id);
    if (groups.length === 0) return [`Leak groups where ${this.#name(id)} is the caller: 0.`];
    return [`Leak groups where ${this.#name(id)} is the caller: ${groups.length} (${roleNumbers(leaksOut)}).`,
      groups.map(({ id: group, member, componentId, callerRole, siteCount, selection }) => `- ${memberName(member)} of ` +
        `${this.#name(componentId)}, from ${callerRole} code, use sites: ${siteCount}, result: ${resultWords[selection]} ` +
        `(${code(group)})`).join('\n')];
  }

  // The proposals of the leak review, in the order of the findings record. The leak groups of a proposal are a long list.
  #proposals(): string[] {
    const heading = '## Proposals of the leak review';
    const { proposals } = this.#records.findings;
    if (proposals.length === 0) return [heading, 'The leak review has no proposal.'];
    return [heading, 'No tool applies a proposal. The baseline has the model before the review.', proposals.map((proposal, index) =>
      `${index + 1}. ${this.#proposal(proposal)} Leak groups: ${longList(proposal.groupRefs.map(code))}.`).join('\n')];
  }

  // The text of a proposal before its leak groups. The callers of a use-public proposal are the caller components of its groups,
  // each one time, in the order of the groups. The component of a make-public proposal is the component of its first group. The
  // shared model checks that a proposal has the fields of its kind, and that it names leak groups of the record.
  #proposal({ kind, groupRefs, member, publicMember, paths, from, to }: FindingsProposal): string {
    switch (kind) {
      case 'use-public': {
        const callers = [...new Set(groupRefs.map(ref => this.#groupOf(ref).callerComponentId))].map(id => this.#name(id));
        return `Use the public member ${memberWithFile(needed(publicMember, kind, 'publicMember'))} in place of ` +
          `${memberWithFile(needed(member, kind, 'member'))}. Callers: ${longList(callers)}.`;
      }
      case 'make-public': {
        const [first = ''] = groupRefs;
        return `Make ${memberWithFile(needed(member, kind, 'member'))} a public member of ${this.#name(this.#groupOf(first).componentId)}.`;
      }
      case 'change-owner':
        return `Change the owner of ${counted(paths.length, 'file')} from ${this.#name(needed(from, kind, 'from'))} to ` +
          `${this.#name(needed(to, kind, 'to'))}: ${longList(paths.map(code))}.`;
    }
  }

  // Each text of the limits of the findings record as one item.
  #limits(): string[] {
    const { limits } = this.#records.findings;
    return ['## Limits', ...limits.length === 0 ? [] : [limits.map(limit => `- ${recordText(limit)}`).join('\n')]];
  }

  // The leak group of the findings record with the ID.
  #groupOf(id: string): FindingsLeakGroup {
    const group = this.#groups.get(id);
    assert(group !== undefined, `The record has no leak group with the ID ${id}.`);
    return group;
  }

  // The split candidates of the findings record for the component.
  #splitsOf(id: string): FindingsSplitCandidate[] {
    return this.#records.findings.splitCandidates.filter(({ componentId }) => componentId === id);
  }

  // The interfaces of the baseline whose owner is the component, in the order of the baseline.
  #interfacesOf(id: string): BaselineInterface[] {
    return this.#records.baseline.interfaces.filter(({ owner }) => owner.value === id);
  }

  // The summary of a component of the baseline in the findings record. The shared model checks that each component has one.
  #summaryOf(id: string): FindingsComponent {
    const summary = this.#summaries.get(id);
    assert(summary !== undefined, `The component ${id} of the baseline has no summary.`);
    return summary;
  }

  // The name of a component of the baseline. The shared model checks that each component ID of the findings record is a
  // component of the baseline.
  #name(id: string): string {
    return this.#names.get(id) ?? id;
  }
}
