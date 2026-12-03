import { capital, type Problems, shown } from './pass-packet-problems.ts';
import { type Fields, object } from './record-checks.ts';

// Check 1 of the packet of an LLM pass (CR-006, tickets C3, C8, C9 and I2): the form. The
// packet is a YAML mapping with the fields and the limits of docs/design/app-a/pass-records.md,
// and its attemptId and snapshotRef are those of the attempt. The check adds one problem for
// each value that breaks the form. The problem of a text or of a list of texts ends with what
// the value has (ticket C8): the number of characters of a text, the number of texts of a list,
// or each text of the list that breaks the rule. The check gives the later checks only the
// values that have their form, so that a later check does not report the same problem again.
// Ticket I2 moved the rules of a field and the check of a form from the check of the component
// packet, so that the check of the interface packet uses them too. Each packet gives its forms.

// The attempt of the packet.
export interface PacketIds { attemptId: string; snapshotRef: string }
// The rule of a field: the check of its value, and the end of the sentence for a value that breaks it. `has` gives the
// sentences that follow, which say what the value has.
export interface FieldRule { valid(value: unknown): boolean; must: string; optional?: boolean; has?(value: unknown): string }
export type Form = Record<string, FieldRule>;

// The number of characters of a text: its code points.
const characters = (value: string): number => [...value].length;
const textOf = (most: number) => (value: unknown): value is string =>
  typeof value === 'string' && characters(value) >= 1 && characters(value) <= most;
export const isText = textOf(2000);
// A number in the en-US form, and the number with its noun: "1 character", "2,350 characters".
const numeral = (count: number): string => count.toLocaleString('en-US');
const numbered = (count: number, noun: string): string => `${numeral(count)} ${noun}${count === 1 ? '' : 's'}`;
// What a text has (ticket C8): its number of characters. A value that is not a text gets no sentence.
export const textHas = (value: unknown): string =>
  (typeof value === 'string' ? ` It has ${numbered(characters(value), 'character')}.` : '');
// What an entry of a list of texts has when it breaks the rule, by its place in the list from 1.
const entryHas = (value: unknown, place: number): string => ` Text ${numeral(place)} ` +
  (typeof value === 'string' ? `has ${numbered(characters(value), 'character')}.` : 'is not a text.');

// The rule of a list of `least` to `most` texts, each of 1 to `longest` characters. A list that breaks the rule gets
// the sentence of its number of texts, or when that number is correct, one sentence for each entry that breaks the
// rule, in the order of the list. A value that is not a list gets no sentence.
export function textList(least: number, most: number, longest: number, must: string): FieldRule {
  const entry = textOf(longest);
  const counts = (value: unknown[]): boolean => value.length >= least && value.length <= most;
  return {
    valid: value => Array.isArray(value) && counts(value) && value.every(entry),
    must,
    has: value => {
      if (!Array.isArray(value)) return '';
      if (!counts(value)) return ` It has ${numbered(value.length, 'text')}.`;
      return value.map((item: unknown, index) => (entry(item) ? '' : entryHas(item, index + 1))).join('');
    },
  };
}

export const text: FieldRule = { valid: isText, must: 'must be a text of 1 to 2,000 characters', has: textHas };
export const texts = textList(1, Infinity, 2000, 'must be a list of one or more texts of 1 to 2,000 characters');
export const list: FieldRule = { valid: Array.isArray, must: 'must be a list' };
export const optionalList: FieldRule = { ...list, optional: true };

// The fields of a packet that name its attempt: the format version, the attempt ID and the snapshot ID.
export const idsForm = ({ attemptId, snapshotRef }: PacketIds): Form => ({
  formatVersion: { valid: value => value === 1, must: 'must be 1' },
  attemptId: { valid: value => value === attemptId, must: `must be ${attemptId}, the ID of the attempt` },
  snapshotRef: { valid: value => value === snapshotRef, must: `must be ${snapshotRef}, the snapshot ID of the attempt` },
});

// The text of a field of an item that names the item in a sentence, when it is a text that is not blank.
export const named = (item: unknown, field: string): string | undefined => {
  const value = object(item) ? item[field] : undefined;
  return typeof value === 'string' && value.trim() !== '' ? shown(value) : undefined;
};
// The label of an item: with the text of one of its fields, or with its number from 1.
export const label = (field: string, withName: (name: string) => string, withNumber: (number: number) => string) =>
  (item: unknown, number: number): string => {
    const name = named(item, field);
    return name === undefined ? withNumber(number) : withName(name);
  };

// The check of the form of the fields and of the items of a packet. Each problem goes to a part of the output and to
// one item of that part.
export class FormCheck<Section extends string> {
  readonly #problems: Problems<Section>;

  constructor(problems: Problems<Section>) {
    this.#problems = problems;
  }

  // The items of a list of the packet, each a mapping. `item` gives the problems of each
  // item to one item of the output, such as the parts of a split candidate.
  items<Checked>(value: unknown, section: Section, name: (item: unknown, number: number) => string,
    check: (item: Fields, label: string, index: number) => Checked, item?: number): Checked[] {
    if (!Array.isArray(value)) return [];
    return value.flatMap((entry: unknown, index) => {
      const entryName = name(entry, index + 1);
      if (object(entry)) return [check(entry, entryName, index)];
      this.#problems.add(section, item ?? index, `${capital(entryName)} must be a mapping.`);
      return [];
    });
  }

  // Checks the fields of a mapping against its form: each field that it needs, each value that breaks its rule, and
  // each field that the form does not have. Returns the fields whose values have their form.
  fields(value: Fields, form: Form, name: string, add: (text: string) => void): Fields {
    const valid: Fields = {};
    for (const [field, rule] of Object.entries(form)) {
      if (!Object.hasOwn(value, field)) {
        if (!rule.optional) add(`${capital(name)} needs the field ${field}.`);
      } else if (rule.valid(value[field])) valid[field] = value[field];
      else add(`The field ${field} of ${name} ${rule.must}.${rule.has?.(value[field]) ?? ''}`);
    }
    for (const field of Object.keys(value))
      if (!Object.hasOwn(form, field)) add(`${capital(name)} has the field ${shown(field)}, which the form does not have.`);
    return valid;
  }

  // The function that adds a problem to one item of a part of the output.
  adder(section: Section, item: number): (text: string) => void {
    return text => this.#problems.add(section, item, text);
  }
}
