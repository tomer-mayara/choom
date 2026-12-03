import type { FindingsCallSites, FindingsSelection, FindingsUnboundCount } from '@choom/baseline-model/contracts';
import { joined } from './pass-packet-problems.ts';

// The rules of the texts and of the names in the report of a pass run (CR-006, pass 6, ticket
// S3), which save-report.ts makes. A text of a record, such as a purpose, a reason or the name
// of a component, has one space for each run of white space and no space at its start and at its
// end, and a backslash before each character that has a meaning in Markdown, so that Markdown
// shows the text as the record has it. An ID, a digest, a path, a path selector or the name of a
// member is a code span, except a value with a backtick, which is a text of a record. A long list
// has at most 20 items and then the number of the other items. A share has one digit after the
// point: the tool calculates with whole numbers, and a half goes up. Ticket S4: a call site has a
// known target when it is not unbound, and the unbound call sites name their reasons.
// docs/design/app-a/pass-records.md gives the rules.

// The white space of a text of a record: a space, a tab, a line feed, a carriage return, a form feed or a vertical tab.
const whiteSpace = /[ \t\n\r\f\v]+/g;
// The 13 characters that get a backslash before them.
const markdownCharacters = /[\\`*_[\]<>&~|#$]/g;
// The most items of a long list before the number of the other items.
const longListItems = 20;

// The words of each result of the leak review.
export const resultWords: Readonly<Record<FindingsSelection, string>> = { leak: 'leak', 'interface-too-narrow': 'interface too narrow',
  'wrong-owner': 'wrong owner', unclear: 'unclear', 'not-explained': 'not explained' };

// A text of a record, such as a purpose, a reason, an explanation, a limit, or the name of a component, of an interface or of a
// part.
export const recordText = (value: string): string =>
  value.replace(whiteSpace, ' ').replace(/^ | $/g, '').replace(markdownCharacters, '\\$&');

// An ID, a digest, a path, a path selector or the name of a member, as a code span. A value with a backtick is a text of a
// record, without a code span.
export const code =(value: string): string => (value.includes('`') ? recordText(value) : `\`${value}\``);

// The name of a member, the text of its ID after the first #, and its path, the text before that #. A member ID without # is
// the name, and the member has no path.
export function memberParts(id: string): { name: string; path: string | null } {
  const mark = id.indexOf('#');
  return mark < 0 ? { name: id, path: null } : { name: id.slice(mark + 1), path: id.slice(0, mark) };
}

// The name of a member, such as `InvoiceStore.save`.
export const memberName = (id: string): string => code(memberParts(id).name);

// A member with its file, such as `Row` in `src/billing/invoice.ts`. A member without a path has its name only.
export function memberWithFile(id: string): string {
  const { name, path } = memberParts(id);
  return path === null ? code(name) : `${code(name)} in ${code(path)}`;
}

// A long list: at most 20 items, and then the number of the other items as the last item, such as "a, b and 5 more".
export function longList(items: readonly string[]): string {
  const others = items.length - longListItems;
  return joined(others > 0 ? [...items.slice(0, longListItems), `${others} more`] : items);
}

// The share of a part in a total that is not 0, such as "96.7%". The number of tenths is the whole part of
// (2000 × part + total) ÷ (2 × total), so a half goes up.
export function percent(part: number, total: number): string {
  const dividend = 2000 * part + total;
  const divisor = 2 * total;
  const tenths = (dividend - (dividend % divisor)) / divisor;
  return `${(tenths - (tenths % 10)) / 10}.${tenths % 10}%`;
}

// The call sites and the share of those with a known target (ticket S4): each call site that is not unbound, so a declaration of
// the snapshot or a target outside it. A record without a call site has one sentence.
export function callSitesText({ total, unbound }: FindingsCallSites): string {
  const known = total - unbound;
  return total === 0 ? 'Call sites: 0.' : `Call sites: ${total}. With a known target: ${known} (${percent(known, total)}).`;
}

// The unbound call sites, and each reason with one or more of them, in the order of the record, as a code span with its number
// (ticket S4). Without such a reason, which is a record without an unbound call site, the text is one sentence.
export function unboundSitesText(unbound: number, reasons: readonly FindingsUnboundCount[]): string {
  const named = reasons.filter(({ sites }) => sites > 0).map(({ reason, sites }) => `${code(reason)} ${sites}`);
  return named.length === 0 ? `Unbound call sites: ${unbound}.` : `Unbound call sites: ${unbound}. By reason: ${joined(named)}.`;
}

// A table with its header row and its rows of cells.
export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
  return [row(header), row(header.map(() => '---')), ...rows.map(row)].join('\n');
}

// "yes" or "no".
export const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
