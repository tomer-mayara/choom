import type { ComparisonReviewCounts, ComparisonReviewedGroup, ComparisonReviewSelection } from './generated/contracts.ts';
import { type Form, FormCheck, idsForm, list, optionalList, type PacketIds, text, textList, texts } from './pass-packet-form.ts';
import type { Problems } from './pass-packet-problems.ts';
import type { Fields } from './record-checks.ts';

// The form of the leak review packet (CR-006, pass 5, tickets L6 and L7), check 1 of comparison
// check: the packet is a YAML mapping with the fields and the limits of
// docs/design/app-a/pass-records.md, and its attemptId and snapshotRef are those of the
// attempt. The rules of a field and the sentences of a problem are those of the component
// packet (pass-packet-form.ts), with the sentences of the new fields: selection, owner and
// groups. Ticket L7 adds two optional fields of an entry of explanations: publicMember, a text,
// and searchRefs, a list of one or more texts. The check gives the later checks only the values
// that have their form, so a value that breaks the form takes no part in checks 2 to 10. This
// module also names the selections, and the key of each selection in the counts of a leak review.

// The parts of the output, in their order: the form of the header, of the entries of
// explanations and of the entries of notExplained (check 1), and then checks 2 to 10. A problem
// belongs to one part, and to one item of it.
export type ReviewSection = 'header' | 'explanations' | 'notExplained' | 'groups' | 'unnamed' | 'owners' | 'readRecords' |
  'declarations' | 'sites' | 'agreement' | 'publicMembers' | 'searchRecords';
export const reviewSections: readonly ReviewSection[] = ['header', 'explanations', 'notExplained', 'groups', 'unnamed', 'owners',
  'readRecords', 'declarations', 'sites', 'agreement', 'publicMembers', 'searchRecords'];

// An entry of explanations with the values that have their form. `index` is its place in the list, from 0. `owned` is true
// when the entry has the field owner, and `publicNamed` when it has the field publicMember (ticket L7), also with a value
// that breaks the form.
export interface CheckedExplanation {
  index: number; group?: string; selection?: ComparisonReviewSelection; owned: boolean; publicNamed: boolean; publicMember?: string;
  readRefs?: string[]; searchRefs?: string[];
}
// An entry of notExplained with the groups that have their form.
interface CheckedNotExplained { index: number; groups?: string[] }
// The entries of the packet that are mappings. `listed` is the number of items of the list explanations, so that an entry of
// notExplained comes after each entry of explanations in the order of the packet.
export interface CheckedReviewPacket { explanations: CheckedExplanation[]; notExplained: CheckedNotExplained[]; listed: number }

// The selection of a group in a leak review: a selection of the packet, or not-explained.
export type ReviewSelection = ComparisonReviewedGroup['selection'];
// The key of each selection in the counts of a leak review.
export const countKeys: Readonly<Record<ReviewSelection, keyof ComparisonReviewCounts>> = { leak: 'leak',
  'interface-too-narrow': 'interfaceTooNarrow', 'wrong-owner': 'wrongOwner', unclear: 'unclear', 'not-explained': 'notExplained' };
// The counts of a leak review without a group.
export const noCounts = (): ComparisonReviewCounts => ({ leak: 0, interfaceTooNarrow: 0, wrongOwner: 0, unclear: 0, notExplained: 0 });

const selections: readonly unknown[] = ['leak', 'interface-too-narrow', 'wrong-owner', 'unclear'];
const explanationForm: Form = {
  group: text,
  selection: { valid: value => selections.includes(value), must: 'must be leak, interface-too-narrow, wrong-owner or unclear' },
  explanation: text,
  owner: { valid: value => value === 'caller' || value === 'member', must: 'must be caller or member', optional: true },
  publicMember: { ...text, optional: true },
  readRefs: texts,
  searchRefs: { ...texts, optional: true },
};
const notExplainedForm: Form = { groups: textList(1, 1000, 2000, 'must be a list of 1 to 1,000 texts of 1 to 2,000 characters'),
  reason: text };
const headerForm = (ids: PacketIds): Form => ({ ...idsForm(ids), explanations: list, notExplained: optionalList });
// The label of an entry of a list of the packet, by its number from 1.
const entryLabel = (field: string) => (_item: unknown, number: number): string => `the entry ${number} of ${field}`;

export class LeakReviewPacketForm {
  readonly #ids: PacketIds;
  readonly #form: FormCheck<ReviewSection>;

  constructor(ids: PacketIds, problems: Problems<ReviewSection>) {
    this.#ids = ids;
    this.#form = new FormCheck(problems);
  }

  // The values of a packet mapping that have their form.
  check(packet: Fields): CheckedReviewPacket {
    const header = this.#form.fields(packet, headerForm(this.#ids), 'the packet', this.#form.adder('header', 0));
    return {
      explanations: this.#form.items(header.explanations, 'explanations', entryLabel('explanations'), (entry, name, index) => {
        const valid = this.#form.fields(entry, explanationForm, name, this.#form.adder('explanations', index));
        return { index, group: valid.group as string | undefined, selection: valid.selection as ComparisonReviewSelection | undefined,
          owned: Object.hasOwn(entry, 'owner'), publicNamed: Object.hasOwn(entry, 'publicMember'),
          publicMember: valid.publicMember as string | undefined, readRefs: valid.readRefs as string[] | undefined,
          searchRefs: valid.searchRefs as string[] | undefined };
      }),
      notExplained: this.#form.items(header.notExplained, 'notExplained', entryLabel('notExplained'), (entry, name, index) =>
        ({ index, groups: this.#form.fields(entry, notExplainedForm, name, this.#form.adder('notExplained', index)).groups as
          string[] | undefined })),
      listed: Array.isArray(header.explanations) ? header.explanations.length : 0,
    };
  }
}
