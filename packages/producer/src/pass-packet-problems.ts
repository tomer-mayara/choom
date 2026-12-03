import { type Fields, object } from './record-checks.ts';

// The problems of the packet of an LLM pass (CR-006, tickets C3, C9 and I2), as the check
// actions components check and interfaces check print them, and the words of their
// sentences. Each problem is one sentence. The output prints 20 problems and then the number
// of the other problems, or each problem with the option --all of the check action (ticket
// C9). Ticket I2 moved this code from the check of the component packet, so that the check of
// the interface packet uses it too. docs/design/app-a/pass-records.md gives the rules.

const maxPrinted = 20;

// The problems of a packet, in the order of the output: by part, then by item, and then in
// the order in which the checks add them. `sections` are the parts of the output, in order.
export class Problems<Section extends string> {
  readonly #sections: readonly Section[];
  readonly #found: { section: number; item: number; text: string }[] = [];

  constructor(sections: readonly Section[]) {
    this.#sections = sections;
  }

  add(section: Section, item: number, text: string): void {
    this.#found.push({ section: this.#sections.indexOf(section), item, text });
  }

  list(): string[] {
    return [...this.#found].sort((first, second) => first.section - second.section || first.item - second.item)
      .map(found => found.text);
  }
}

// The items with each key, such as the notes of each path. The problem of a repeated key
// belongs to the second item with that key.
export class Repeats {
  readonly #counts = new Map<string, number>();
  readonly #seen = new Map<string, number>();

  constructor(keys: readonly (string | undefined)[]) {
    for (const key of keys) if (key !== undefined) this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  // Called for each item in order: the number of items with the key when this item is the second one, else 0.
  second(key: string): number {
    const seen = (this.#seen.get(key) ?? 0) + 1;
    this.#seen.set(key, seen);
    return seen === 2 ? this.#counts.get(key) ?? 0 : 0;
  }
}

// A text of the packet in a sentence: as the packet writes it, or in JSON quotes when it has a control character.
export const shown = (value: string): string => (/[\u0000-\u001f\u007f]/.test(value) ? JSON.stringify(value) : value);
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
// A number and its noun: "1 file", "2 files", or with the plural of the noun: "2 entries".
export const counted = (count: number, noun: string, plural = noun + 's'): string => `${count} ${count === 1 ? noun : plural}`;
// Two or more items: "two owners", "3 owners", or with the plural of the noun: "two entries".
export const several = (count: number, noun: string, plural = noun + 's'): string => `${count === 2 ? 'two' : count} ${plural}`;
// Items in a sentence: "billing", "billing and orders", "1, 3 and 5".
export const joined = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1) as string}`;

// The packet mapping of the text, or the one problem of a text that is not a YAML mapping.
// `parse` is the YAML parser of the action. It throws an error for a text that is not YAML.
export function packetMapping(text: string, parse: (text: string) => unknown): Fields | string {
  let value: unknown;
  try {
    value = parse(text);
  } catch (error) {
    const [reason = ''] = (error as Error).message.split('\n');
    return `The packet is not YAML: ${reason.replace(/[.:]\s*$/, '')}.`;
  }
  return object(value) ? value : 'The packet is not a YAML mapping.';
}

// The output of a packet with problems: the first 20 problems, each on its own line, and then
// the number of the other problems. With `all`, the option --all of the check action (ticket
// C9), each problem and no number.
export function problemLines(problems: readonly string[], all = false): string {
  const printed = all ? problems.length : maxPrinted;
  const more = problems.length - printed;
  return [...problems.slice(0, printed), ...more > 0 ? [`The packet has ${counted(more, 'more problem')}.`] : []].join('\n');
}
