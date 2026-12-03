import { type FieldRule, type Form, FormCheck, idsForm, isText, label, list, named, optionalList, type PacketIds, text, textHas,
  textList, texts } from './pass-packet-form.ts';
import { capital, type Problems } from './pass-packet-problems.ts';
import type { Fields } from './record-checks.ts';

// The form of the component packet (CR-006, tickets C3, C8 and C9), check 1 of components
// check: the packet is a YAML mapping with the fields and the limits of
// docs/design/app-a/pass-records.md, and its attemptId and snapshotRef are those of the
// attempt. The check adds one problem for each value that breaks the form. The problem of
// a text or of a list of texts ends with what the value has (ticket C8): the number of
// characters of a text, the number of texts of a list, or each text of the list that
// breaks the rule. A text of the list hides has at most 500 characters, and a text of the
// list words has at most 200 (ticket C9). The check gives the later checks only the values
// that have their form, so that a later check does not report the same problem again. The
// rules of a field and the check of a form are in pass-packet-form.ts, which the check of
// the interface packet also uses (ticket I2).

// The parts of the output, in their order. A problem belongs to one part, and to one item of it.
export type Section = 'header' | 'notes' | 'needed' | 'components' | 'owners' | 'unknownOwners' | 'splitCandidates' |
  'declarations';
// The path selectors of a component: the files that it owns are the files of `paths`, less those of `excludePaths`.
interface Selectors { paths: string[]; excludePaths: string[] }

// The items of the packet with the values that have their form. `index` is the place of
// the item in its list, from 0, and `label` names the item in a sentence.
interface Item { index: number; label: string }
export interface CheckedNote extends Item { path?: string; readRefs?: string[] }
export interface CheckedComponent extends Item {
  // The ID as the packet writes it, and the name of the component in a list of owners.
  id?: string; owner: string;
  paths?: string[]; excludePaths?: string[];
  // The selectors of the owned files, when paths and excludePaths have their form.
  selectors?: Selectors;
  readRefs?: string[];
}
interface CheckedUnknownOwner extends Item { paths?: string[] }
interface CheckedPart {
  label: string;
  // The name when it has its form, and the name of the part in a list: the name, or the part with its number.
  name?: string; listed: string;
  paths?: string[]; readRefs?: string[];
}
export interface CheckedSplitCandidate extends Item {
  component?: string;
  // The number of entries of the list of parts when the list has its form, else 0.
  partCount: number;
  parts: CheckedPart[];
}
interface CheckedDeclaration extends Item { path?: string; readRefs?: string[] }
export interface CheckedPacket {
  notes: CheckedNote[]; components: CheckedComponent[]; unknownOwners: CheckedUnknownOwner[];
  splitCandidates: CheckedSplitCandidate[]; declarations: CheckedDeclaration[];
}

// The fields of an item that the later checks read, when their values have their form.
interface CheckedTexts { path?: string; name?: string; paths?: string[]; excludePaths?: string[]; readRefs?: string[] }

export const packetSections: readonly Section[] = ['header', 'notes', 'needed', 'components', 'owners', 'unknownOwners',
  'splitCandidates', 'declarations'];

// The rule of the lists hides and words of a note: at most 100 texts, each of 1 to `longest` characters. The two lists have
// their own limit (ticket C9, finding F22 of evaluation E2): 500 characters for a text of hides, and 200 for a text of words.
const noteTexts = (longest: number): FieldRule =>
  textList(0, 100, longest, `must be a list of at most 100 texts of 1 to ${longest} characters`);
const hides = noteTexts(500);
const words = noteTexts(200);
const componentId: FieldRule = { valid: value => typeof value === 'string' && value.length <= 64 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value), must: 'must be lowercase letters, digits and hyphens, with at most 64 characters' };

const state: FieldRule = { valid: value => value === null || isText(value),
  must: 'must be null or a text of 1 to 2,000 characters', has: textHas };
const readForm: Form = { path: text, does: text, hides, state, words, readRefs: texts };
const unreadForm: Form = { path: text, notRead: text };
// The fields of the note of a read file that the note of a file that the worker did not read does not have.
const readFields = Object.keys(readForm).filter(field => field !== 'path');
// A note with the fields of both forms: the check names the problem one time, and then checks only the path.
const bothForms: Form = Object.fromEntries(Object.keys({ ...readForm, ...unreadForm }).map(name =>
  [name, name === 'path' ? text : { valid: () => true, must: '', optional: true }]));
const componentForm: Form = { id: componentId, name: text, purpose: text, groupingReason: text, paths: texts,
  excludePaths: { ...textList(0, Infinity, 2000, 'must be a list of texts of 1 to 2,000 characters'), optional: true },
  readRefs: texts };
const unknownOwnerForm: Form = { paths: texts, reason: text };
// An empty list of parts breaks the form. Check 7 names a list of one part with its own sentence.
const splitCandidateForm: Form = { component: text, reason: text,
  parts: { valid: value => Array.isArray(value) && value.length > 0, must: 'must be a list of two or more parts' } };
const partForm: Form = { name: text, paths: texts, readRefs: texts };
const declarationForm: Form = { path: text, kept: { valid: value => typeof value === 'boolean', must: 'must be true or false' },
  note: text, readRefs: texts };

const headerForm = (ids: PacketIds): Form => ({ ...idsForm(ids), fileNotes: list, components: list, unknownOwners: optionalList,
  splitCandidates: optionalList, declarations: optionalList });

const noteLabel = label('path', path => `the note of ${path}`, number => `the note number ${number}`);
const componentLabel = label('id', id => `the component ${id}`, number => `the component number ${number}`);
const unknownOwnerLabel = (_item: unknown, number: number): string => `the entry ${number} of unknownOwners`;
const splitCandidateLabel = label('component', id => `the split candidate of ${id}`, number => `the split candidate number ${number}`);
const partLabel = (candidate: string) => label('name', name => `the part ${name} of ${candidate}`,
  number => `the part number ${number} of ${candidate}`);
const declarationLabel = label('path', path => `the declaration ${path}`, number => `the declaration number ${number}`);

export class PacketForm {
  readonly #ids: PacketIds;
  readonly #form: FormCheck<Section>;

  constructor(ids: PacketIds, problems: Problems<Section>) {
    this.#ids = ids;
    this.#form = new FormCheck(problems);
  }

  // The values of a packet mapping that have their form.
  check(packet: Fields): CheckedPacket {
    const header = this.#form.fields(packet, headerForm(this.#ids), 'the packet', this.#form.adder('header', 0));
    return {
      notes: this.#form.items(header.fileNotes, 'notes', noteLabel, (note, name, index) => this.#note(note, name, index)),
      components: this.#form.items(header.components, 'components', componentLabel, (component, name, index) =>
        this.#component(component, name, index)),
      unknownOwners: this.#form.items(header.unknownOwners, 'unknownOwners', unknownOwnerLabel, (entry, name, index) =>
        ({ index, label: name, ...this.#checked(entry, unknownOwnerForm, name, this.#form.adder('unknownOwners', index)) })),
      splitCandidates: this.#form.items(header.splitCandidates, 'splitCandidates', splitCandidateLabel, (candidate, name, index) =>
        this.#splitCandidate(candidate, name, index)),
      declarations: this.#form.items(header.declarations, 'declarations', declarationLabel, (declaration, name, index) =>
        ({ index, label: name, ...this.#checked(declaration, declarationForm, name, this.#form.adder('declarations', index)) })),
    };
  }

  // A note of a read file or of a file that the worker did not read.
  #note(note: Fields, name: string, index: number): CheckedNote {
    const add = this.#form.adder('notes', index);
    const unread = Object.hasOwn(note, 'notRead');
    const both = unread && readFields.some(field => Object.hasOwn(note, field));
    if (both) add(`${capital(name)} has the fields of both forms of a note.`);
    const { path, readRefs } = this.#checked(note, both ? bothForms : unread ? unreadForm : readForm, name, add);
    return { index, label: name, path, readRefs: both ? undefined : readRefs };
  }

  #component(component: Fields, name: string, index: number): CheckedComponent {
    const { paths, excludePaths, readRefs } = this.#checked(component, componentForm, name, this.#form.adder('components', index));
    const owns = paths !== undefined && (excludePaths !== undefined || !Object.hasOwn(component, 'excludePaths'));
    return { index, label: name, id: typeof component.id === 'string' ? component.id : undefined,
      owner: named(component, 'id') ?? `the component number ${index + 1}`, paths, excludePaths, readRefs,
      selectors: owns ? { paths, excludePaths: excludePaths ?? [] } : undefined };
  }

  // A split candidate and its parts. The problems of a part belong to its split candidate.
  #splitCandidate(candidate: Fields, name: string, index: number): CheckedSplitCandidate {
    const add = this.#form.adder('splitCandidates', index);
    const { component, parts } = this.#form.fields(candidate, splitCandidateForm, name, add);
    return { index, label: name, component: component as string | undefined, partCount: Array.isArray(parts) ? parts.length : 0,
      parts: this.#form.items(parts, 'splitCandidates', partLabel(name), (part, partName, partIndex) =>
        ({ label: partName, listed: named(part, 'name') ?? `the part number ${partIndex + 1}`,
          ...this.#checked(part, partForm, partName, add) }), index) };
  }

  // The values of the text fields and the lists of texts of a mapping that have their form.
  #checked(value: Fields, form: Form, name: string, add: (text: string) => void): CheckedTexts {
    return this.#form.fields(value, form, name, add) as CheckedTexts;
  }
}
