import { type Form, FormCheck, idsForm, label, list, type PacketIds, text, textList, texts } from './pass-packet-form.ts';
import type { Problems } from './pass-packet-problems.ts';
import type { Fields } from './record-checks.ts';

// The form of the interface packet (CR-006, tickets I2 to I4), check 1 of interfaces check:
// the packet is a YAML mapping with the fields and the limits of docs/design/app-a/pass-records.md,
// and its attemptId and snapshotRef are those of the attempt. The rules of a field and the
// sentences of a problem are those of the component packet (pass-packet-form.ts). The check
// gives the later checks only the values that have their form, so a value that breaks the form
// takes no part in checks 2 to 9. An entry of an interface can have the optional field
// signature, a text (ticket I3). An entry of classification can have the optional field
// readRefs, a list of one or more texts (ticket I4).

// The parts of the output, in their order: the form of the header, of the entries of
// classification and of the interfaces (check 1), and then checks 2 to 10. A problem belongs to
// one part, and to one item of it.
export type InterfaceSection = 'header' | 'classification' | 'interfaces' | 'members' | 'unclassified' | 'components' |
  'interfaced' | 'entries' | 'signatures' | 'readRecords' | 'readRanges' | 'types';
export const interfaceSections: readonly InterfaceSection[] = ['header', 'classification', 'interfaces', 'members', 'unclassified',
  'components', 'interfaced', 'entries', 'signatures', 'readRecords', 'readRanges', 'types'];

// The class of a member.
export type MemberClass = 'public' | 'internal' | 'unknown';
// An entry of classification with the values that have their form. `index` is its place in the list, from 0. `cites` is
// true when the entry has the field readRefs, also with a value that breaks the form (ticket I4).
interface CheckedClassification { index: number; members?: string[]; class?: MemberClass; readRefs?: string[]; cites: boolean }
// An entry of an interface, with its member and its signature when they have their form.
interface CheckedEntry { member?: string; signature?: string }
// An interface with the values that have their form, and the entries that are mappings.
export interface CheckedInterface { index: number; component?: string; entries: CheckedEntry[] }
export interface CheckedInterfacePacket { classification: CheckedClassification[]; interfaces: CheckedInterface[] }

const classes: readonly unknown[] = ['public', 'internal', 'unknown'];
const classificationForm: Form = {
  members: textList(1, 1000, 2000, 'must be a list of 1 to 1,000 texts of 1 to 2,000 characters'),
  class: { valid: value => classes.includes(value), must: 'must be public, internal or unknown' },
  reason: text,
  readRefs: { ...texts, optional: true },
};
// An empty list of entries breaks the form.
const interfaceForm: Form = { component: text, summary: text,
  entries: { valid: value => Array.isArray(value) && value.length > 0, must: 'must be a list of one or more entries' } };
const entryForm: Form = { member: text, description: text, signature: { ...text, optional: true } };
const headerForm = (ids: PacketIds): Form => ({ ...idsForm(ids), classification: list, interfaces: list });

const classificationLabel = (_item: unknown, number: number): string => `the entry ${number} of classification`;
const interfaceLabel = label('component', component => `the interface of ${component}`, number => `the interface number ${number}`);
const entryLabel = (owner: string) => (_item: unknown, number: number): string => `the entry ${number} of ${owner}`;

export class InterfacePacketForm {
  readonly #ids: PacketIds;
  readonly #form: FormCheck<InterfaceSection>;

  constructor(ids: PacketIds, problems: Problems<InterfaceSection>) {
    this.#ids = ids;
    this.#form = new FormCheck(problems);
  }

  // The values of a packet mapping that have their form.
  check(packet: Fields): CheckedInterfacePacket {
    const header = this.#form.fields(packet, headerForm(this.#ids), 'the packet', this.#form.adder('header', 0));
    return {
      classification: this.#form.items(header.classification, 'classification', classificationLabel, (entry, name, index) => {
        const valid = this.#form.fields(entry, classificationForm, name, this.#form.adder('classification', index));
        return { index, members: valid.members as string[] | undefined, class: valid.class as MemberClass | undefined,
          readRefs: valid.readRefs as string[] | undefined, cites: Object.hasOwn(entry, 'readRefs') };
      }),
      interfaces: this.#form.items(header.interfaces, 'interfaces', interfaceLabel, (item, name, index) =>
        this.#interface(item, name, index)),
    };
  }

  // An interface and its entries. The problems of an entry belong to its interface.
  #interface(item: Fields, name: string, index: number): CheckedInterface {
    const add = this.#form.adder('interfaces', index);
    const { component, entries } = this.#form.fields(item, interfaceForm, name, add);
    return { index, component: component as string | undefined,
      entries: this.#form.items(entries, 'interfaces', entryLabel(name), (entry, entryName): CheckedEntry => {
        const { member, signature } = this.#form.fields(entry, entryForm, entryName, add);
        return { member: member as string | undefined, signature: signature as string | undefined };
      }, index) };
  }
}
