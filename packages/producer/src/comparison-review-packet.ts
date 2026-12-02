import { type CheckedExplanation, type CheckedReviewPacket, countKeys, LeakReviewPacketForm, noCounts, type ReviewSection,
  reviewSections } from './comparison-review-form.ts';
import type { ComparisonReviewCounts, ComparisonReviewGroup, ComparisonReviewSelection, InterfaceModelMember }
  from './generated/contracts.ts';
import type { PacketIds } from './pass-packet-form.ts';
import { capital, counted, joined, packetMapping, problemLines, Problems, several, shown } from './pass-packet-problems.ts';
import { held, type LineRange, type ReadRange } from './pass-reads.ts';

// The check of the leak review packet (CR-006, pass 5, tickets L6 and L7), which comparison
// check makes. The worker of the leak review writes the packet as one YAML file: an explanation
// of each leak group that it explains, with a selection and read references, and the leak groups
// that it does not explain, with the reason. docs/design/app-a/pass-records.md gives the fields,
// the limits and the ten checks: check 1, the form, is in comparison-review-form.ts, and this
// module makes checks 2 to 10 on the values that have their form. The read records of an
// explanation hold each line of each declaration of the member of its group, and the line of
// one or more sites of the group. A read reference that is not a read record holds no line. The
// groups of one member do not have both the selection leak and interface-too-narrow. Ticket L7:
// only an explanation with the selection leak names a public member, which is a member of the
// frozen interface model with the class public, and each search reference names a search record
// of the attempt. The problems are in the order of the checks, and in the order of the packet in
// a check: each entry of explanations comes before each entry of notExplained. The problems of
// check 3 are in the order of the review list. The rules that each group from production code
// gets an explanation, and that a group from test code goes in notExplained, are rules of the
// prompt, and the check does not make them. The check reads and writes no file: the action gives
// it the review list, the read records, the search records and the classes of the frozen model,
// and the text of the packet.

// The facts of the attempt that the checks compare with the packet: the groups of the review list, in its order, the file and
// the lines of each read record of the attempt by its ID, the IDs of the search records of the attempt (ticket L7), and the
// class of each member of the interface model of the frozen model by its ID (ticket L7).
export interface LeakReviewFacts extends PacketIds {
  groups: readonly ComparisonReviewGroup[];
  reads: ReadonlyMap<string, ReadRange>;
  searches: ReadonlySet<string>;
  classes: ReadonlyMap<string, InterfaceModelMember['class']>;
}
// The problems of a packet, in the order of the output, the number of leak groups of the review list, and the number of
// them with each selection.
export interface LeakReviewReport { problems: string[]; groups: number; counts: ComparisonReviewCounts }

// An entry of the packet in the order of the packet: its place in that order, its label in a sentence, and the groups that it
// names, each as often as the entry names it.
interface PacketEntry { item: number; label: string; groups: readonly string[] }
// The first entry of explanations with the selection leak and the first with interface-too-narrow of a member, by place from 0.
type FirstEntries = Partial<Record<Extract<ComparisonReviewSelection, 'leak' | 'interface-too-narrow'>, number>>;

export class LeakReviewPacketCheck {
  readonly #facts: LeakReviewFacts;
  readonly #parse: (text: string) => unknown;

  // `parse` is the YAML parser of the action. It throws an error for a text that is not YAML.
  constructor(facts: LeakReviewFacts, parse: (text: string) => unknown) {
    this.#facts = facts;
    this.#parse = parse;
  }

  // The output of the action for a report: one line for a packet without a problem, else the
  // first 20 problems and the number of the others, or each problem with `all`, the option --all.
  static output({ problems, groups, counts }: LeakReviewReport, all = false): string {
    return problems.length > 0 ? problemLines(problems, all) : `The packet has no problem: ${LeakReviewPacketCheck.summary(groups, counts)}.`;
  }

  // The numbers of a packet in a line: the leak groups, and the number of them with each selection. comparison finish prints
  // them too.
  static summary(groups: number, counts: ComparisonReviewCounts): string {
    return `${counted(groups, 'leak group')} with ${counts.leak} leak, ${counts.interfaceTooNarrow} interface too narrow, ` +
      `${counts.wrongOwner} wrong owner, ${counts.unclear} unclear and ${counts.notExplained} not explained`;
  }

  // The problems of the packet text and its numbers.
  check(text: string): LeakReviewReport {
    const groups = this.#facts.groups.length;
    const mapping = packetMapping(text, this.#parse);
    if (typeof mapping === 'string') return { problems: [mapping], groups, counts: noCounts() };
    const problems = new Problems(reviewSections);
    const contents = new LeakReviewContents(this.#facts, new LeakReviewPacketForm(this.#facts, problems).check(mapping), problems);
    contents.check();
    return { problems: problems.list(), groups, counts: contents.counts() };
  }
}

// Checks 2 to 10 on the values of a packet that have their form, and the selection of each leak group.
class LeakReviewContents {
  readonly #facts: LeakReviewFacts;
  readonly #packet: CheckedReviewPacket;
  readonly #problems: Problems<ReviewSection>;
  // Each group of the review list by its ID.
  readonly #groups: ReadonlyMap<string, ComparisonReviewGroup>;
  // Each entry of the packet in the order of the packet.
  readonly #entries: readonly PacketEntry[];
  // The entries that name each leak group of the review list, in the order of the packet, each entry one time.
  readonly #named = new Map<string, PacketEntry[]>();

  constructor(facts: LeakReviewFacts, packet: CheckedReviewPacket, problems: Problems<ReviewSection>) {
    this.#facts = facts;
    this.#packet = packet;
    this.#problems = problems;
    this.#groups = new Map(facts.groups.map(group => [group.id, group]));
    this.#entries = [
      ...packet.explanations.map(({ index, group }) => ({ item: index, label: `the entry ${index + 1} of explanations`,
        groups: group === undefined ? [] : [group] })),
      ...packet.notExplained.map(({ index, groups = [] }) => ({ item: packet.listed + index,
        label: `the entry ${index + 1} of notExplained`, groups })),
    ];
    for (const entry of this.#entries) for (const id of new Set(entry.groups))
      if (this.#groups.has(id)) this.#named.set(id, [...this.#named.get(id) ?? [], entry]);
  }

  check(): void {
    this.#namedGroups();
    this.#unnamed();
    this.#owners();
    this.#cited('readRecords', 'read', this.#facts.reads, ({ readRefs }) => readRefs);
    this.#readLines();
    this.#agreement();
    this.#publicMembers();
    this.#cited('searchRecords', 'search', this.#facts.searches, ({ searchRefs }) => searchRefs);
  }

  // The number of leak groups of the review list with each selection: the selection of the first explanation of the group,
  // or not-explained for a group that only entries of notExplained name.
  counts(): ComparisonReviewCounts {
    const counts = noCounts();
    const explained = new Map<string, ComparisonReviewSelection>();
    for (const { group, selection } of this.#packet.explanations)
      if (group !== undefined && selection !== undefined && !explained.has(group)) explained.set(group, selection);
    for (const { id } of this.#facts.groups) {
      const selection = explained.get(id) ?? (this.#named.has(id) ? 'not-explained' : undefined);
      if (selection !== undefined) counts[countKeys[selection]] += 1;
    }
    return counts;
  }

  // Check 2: each group that the packet names is a leak group of the review list, and a leak
  // group is in one entry of the packet at most, one time. The problem of a group in two or
  // more entries belongs to the second of these entries and names each of them.
  #namedGroups(): void {
    for (const entry of this.#entries) {
      const add = (text: string): void => this.#problems.add('groups', entry.item, text);
      const times = new Map<string, number>();
      for (const id of entry.groups) times.set(id, (times.get(id) ?? 0) + 1);
      for (const [id, count] of times) {
        const named = this.#named.get(id);
        if (named === undefined) {
          add(`${capital(entry.label)} names ${shown(id)}, which is not a leak group of this attempt.`);
          continue;
        }
        if (named[1] === entry) add(`The leak group ${id} is in ${several(named.length, 'entry', 'entries')} of the packet: ` +
          `${joined(named.map(({ label }) => label))}.`);
        if (count > 1) add(`${capital(entry.label)} names ${id} ${several(count, 'time')}.`);
      }
    }
  }

  // Check 3: each leak group of the review list is in an entry of explanations or of notExplained. A group in two entries is
  // in an entry. The problems are in the order of the review list.
  #unnamed(): void {
    this.#facts.groups.forEach(({ id }, index) => {
      if (!this.#named.has(id))
        this.#problems.add('unnamed', index, `The leak group ${id} has no explanation, and no entry of notExplained names it.`);
    });
  }

  // Check 4: an entry with the selection wrong-owner has an owner, and each other entry of explanations has no owner. An entry
  // has an owner when it has the field owner, also with a value that breaks the form. An entry whose selection breaks the form
  // takes no part in the check.
  #owners(): void {
    for (const { index, selection, owned } of this.#packet.explanations) {
      if (selection === undefined || (selection === 'wrong-owner') === owned) continue;
      this.#problems.add('owners', index, selection === 'wrong-owner'
        ? `The entry ${index + 1} of explanations has the selection wrong-owner and no owner.`
        : `The entry ${index + 1} of explanations has the selection ${selection}, and it has an owner.`);
    }
  }

  // Checks 5 and 10 (ticket L7): each read reference names a read record of the attempt, and each search reference names a
  // search record of the attempt. An entry gets one problem for each reference of the kind that is not a record of the kind, in
  // the order of its list, also when the entry cites it two times. An entry whose references break the form gets no problem.
  #cited(section: ReviewSection, kind: 'read' | 'search', records: { has(id: string): boolean },
    refs: (entry: CheckedExplanation) => readonly string[] | undefined): void {
    for (const entry of this.#packet.explanations) for (const ref of new Set(refs(entry))) if (!records.has(ref))
      this.#problems.add(section, entry.index, `The entry ${entry.index + 1} of explanations cites ${shown(ref)}, which is not a ` +
        `${kind} record of this attempt.`);
  }

  // Checks 6 and 7: the read records that an entry of explanations cites hold each line of each declaration of the member of
  // its group, and the line of one or more sites of its group. Two or more read records of the file of the member can hold the
  // lines of one declaration together. An entry gets one problem of check 6 for each declaration that its read records do not
  // hold, and one problem of check 7 when they hold no site. The checks do not read an entry whose group is not a leak group of
  // the review list, or whose read references break the form.
  #readLines(): void {
    for (const { index, group: id, readRefs } of this.#packet.explanations) {
      const group = id === undefined ? undefined : this.#groups.get(id);
      if (group === undefined || readRefs === undefined) continue;
      const reads = readRefs.flatMap(ref => this.#facts.reads.get(ref) ?? []);
      const ranges = reads.filter(({ path }) => path === group.path).map(({ lines }) => lines);
      const named = `The entry ${index + 1} of explanations explains ${group.id}, and its read records`;
      for (const { lines } of group.declarations) if (!held(ranges, lines as LineRange))
        this.#problems.add('declarations', index, `${named} do not hold the lines ${lines.join(' to ')} of ${group.path}.`);
      const site = group.sites.some(({ path, line }) => reads.some(read => read.path === path && held([read.lines], [line, line])));
      if (!site) this.#problems.add('sites', index, `${named} hold no site of the group.`);
    }
  }

  // Check 8: the entries of the groups of one member do not have both the selection leak and the selection
  // interface-too-narrow. One sentence for each member names the first entry with each of the two selections, and the
  // problem belongs to the later of the two entries. The check does not read an entry whose group is not a leak group of the
  // review list.
  #agreement(): void {
    const first = new Map<string, FirstEntries>();
    for (const { index, group: id, selection } of this.#packet.explanations) {
      const member = id === undefined ? undefined : this.#groups.get(id)?.member;
      if (member === undefined || (selection !== 'leak' && selection !== 'interface-too-narrow')) continue;
      const entries = first.get(member) ?? {};
      entries[selection] ??= index;
      first.set(member, entries);
    }
    for (const [member, { leak, 'interface-too-narrow': narrow }] of first) if (leak !== undefined && narrow !== undefined)
      this.#problems.add('agreement', Math.max(leak, narrow), `The member ${member} has the selection leak in the entry ` +
        `${leak + 1} of explanations and the selection interface-too-narrow in the entry ${narrow + 1} of explanations.`);
  }

  // Check 9 (ticket L7): only an entry with the selection leak has a publicMember, and it names a member of the interface model
  // that has the class public. An entry has a publicMember when it has the field, also with a value that breaks the form. An
  // entry whose selection breaks the form takes no part in the first rule. The check reads the class only for an entry with the
  // selection leak whose value has its form, and a member with the class unknown gets the sentence with that class. The check
  // also reads an entry whose group is not a leak group of the review list.
  #publicMembers(): void {
    for (const { index, selection, publicNamed, publicMember } of this.#packet.explanations) {
      const add = (text: string): void => this.#problems.add('publicMembers', index, `The entry ${index + 1} of explanations ${text}`);
      if (selection !== undefined && selection !== 'leak' && publicNamed) add(`has the selection ${selection}, and it has a publicMember.`);
      if (selection !== 'leak' || publicMember === undefined) continue;
      const found = this.#facts.classes.get(publicMember);
      if (found === undefined) add(`names the public member ${shown(publicMember)}, which is not a member of the interface model.`);
      else if (found !== 'public') add(`names the public member ${shown(publicMember)}, which has the class ${found}.`);
    }
  }
}
