import type { SurfaceDeclaration, SurfaceMember } from './generated/contracts.ts';
import { MemberClasses, type MemberIdentity } from './interfaces-classes.ts';
import { type CheckedInterface, type CheckedInterfacePacket, InterfacePacketForm, type InterfaceSection, interfaceSections }
  from './interfaces-packet-form.ts';
import { TypeRule } from './interfaces-type-rule.ts';
import type { TypeFacts } from './interfaces-types.ts';
import type { PacketIds } from './pass-packet-form.ts';
import { counted, joined, packetMapping, problemLines, Problems, Repeats, several, shown } from './pass-packet-problems.ts';
import { held, type LineRange, type ReadRange } from './pass-reads.ts';

// The check of the interface packet (CR-006, tickets I2 to I4 and D2), which interfaces check makes.
// The worker of the interface pass writes the packet as one YAML file: the class of the members
// of the surface inventory, and the interface of each component with a public member.
// docs/design/app-a/pass-records.md gives the fields, the limits and the ten checks: check 1,
// the form, is in interfaces-packet-form.ts, and this module makes checks 2 to 10 on the values
// that have their form. Check 10 (ticket D2) applies the type rule (interfaces-type-rule.ts) to
// the types that the members name. A member that is in no entry of classification has the class of the
// nearest member that holds it and that is in an entry (interfaces-classes.ts). The public
// members of a component are its members that are in an entry with the class public. When
// check 4 finds a component that the inventory does not have, or a second interface of a
// component, checks 5 and 6 leave that interface out. Check 7 (ticket I3) compares the
// signature of an entry with the signatures of its member in the inventory: it reads each entry
// of each interface whose member is a member of the component of the interface, also an entry
// that check 6 names and an entry of a second interface. Checks 8 and 9 (ticket I4) compare the
// read references of an entry of classification with the read records of the attempt: an entry
// with the class public cites read records that hold each line of each declaration of each of
// its members. The problems are in the order of the checks: in the order of the packet in a
// check, and in the order of the inventory for a member or a component that the packet does
// not name. The check reads and writes no file: the action gives it the components of the
// surface inventory, the read records of the attempt, the types that the members name and the
// text of the packet.

// The facts of a member of the surface inventory that the checks use: its identity, its visibility, and the kind, the signature
// and the lines of each of its declarations, in source order (tickets I3, I4 and D2). A declaration that is not a function, a
// method or an accessor has no signature.
type InventoryMember = MemberIdentity & Pick<SurfaceMember, 'visibility'> & {
  declarations: readonly Pick<SurfaceDeclaration, 'kind' | 'signature' | 'lines'>[];
};
// The facts of the attempt that the checks compare with the packet: the components of the surface inventory, in its order,
// the file and the lines of each read record of the attempt by its ID (ticket I4), and the types that the members and the
// types of the inventory name (ticket D2).
export interface InterfacePacketFacts extends PacketIds {
  components: readonly { id: string; members: readonly InventoryMember[] }[];
  reads: ReadonlyMap<string, ReadRange>;
  types: TypeFacts;
}
// The numbers of members of each class, over each member of the inventory, and the numbers of interfaces and of their entries.
export interface InterfaceCounts { public: number; internal: number; unknown: number; interfaces: number; entries: number }
// The problems of a packet, in the order of the output, and its numbers.
export interface InterfacePacketReport { problems: string[]; counts: InterfaceCounts }

// A signature as check 7 compares it: each run of white space as one space, and no white space at the start and at the end.
const normal = (signature: string): string => signature.trim().replace(/\s+/g, ' ');
// The signatures of the declarations of a member, in the order of the declarations, each text one time.
const signaturesOf = ({ declarations }: InventoryMember): string[] =>
  [...new Set(declarations.flatMap(({ signature }) => (signature === null ? [] : [normal(signature)])))];
// A text of the packet or of the inventory between double quotes in a sentence: as it is, or in JSON quotes when it has a
// control character.
const quoted = (value: string): string => {
  const text = shown(value);
  return text === value ? `"${value}"` : text;
};

export class InterfacePacketCheck {
  readonly #facts: InterfacePacketFacts;
  readonly #parse: (text: string) => unknown;

  // `parse` is the YAML parser of the action. It throws an error for a text that is not YAML.
  constructor(facts: InterfacePacketFacts, parse: (text: string) => unknown) {
    this.#facts = facts;
    this.#parse = parse;
  }

  // The output of the action for a report: one line for a packet without a problem, else the
  // first 20 problems and the number of the others, or each problem with `all`, the option --all.
  static output({ problems, counts }: InterfacePacketReport, all = false): string {
    return problems.length > 0 ? problemLines(problems, all) : `The packet has no problem: ${InterfacePacketCheck.summary(counts)}.`;
  }

  // The numbers of a packet in a line: the members of each class, and the interfaces with their entries. interfaces finish
  // prints them too (ticket I4).
  static summary(counts: InterfaceCounts): string {
    return `${counts.public} public, ${counts.internal} internal and ${counts.unknown} unknown members, and ` +
      `${counted(counts.interfaces, 'interface')} with ${counted(counts.entries, 'entry', 'entries')}`;
  }

  // The problems of the packet text and its numbers.
  check(text: string): InterfacePacketReport {
    const mapping = packetMapping(text, this.#parse);
    if (typeof mapping === 'string')
      return { problems: [mapping], counts: { public: 0, internal: 0, unknown: 0, interfaces: 0, entries: 0 } };
    const problems = new Problems(interfaceSections);
    const packet = new InterfacePacketForm(this.#facts, problems).check(mapping);
    const contents = new InterfacePacketContents(this.#facts, packet, problems);
    contents.check();
    return { problems: problems.list(), counts: contents.counts() };
  }
}

// Checks 2 to 9 on the values of a packet that have their form, and the class of each member.
class InterfacePacketContents {
  readonly #components: InterfacePacketFacts['components'];
  readonly #reads: InterfacePacketFacts['reads'];
  readonly #types: TypeFacts;
  readonly #packet: CheckedInterfacePacket;
  readonly #problems: Problems<InterfaceSection>;
  // The component of each member of the inventory and each member, by the ID of the member.
  readonly #owners = new Map<string, string>();
  readonly #members = new Map<string, InventoryMember>();
  // The numbers from 1 of the entries of classification that name each member of the inventory, each entry one time.
  readonly #entries = new Map<string, number[]>();
  // The class of each member of the inventory.
  readonly #classes: MemberClasses;
  // The members that an entry with the class public names.
  readonly #public = new Set<string>();
  // The first interface of each component of the inventory, in the order of the packet.
  readonly #interfaces = new Map<string, CheckedInterface>();
  // The signatures of each member of the inventory by its ID (ticket I3): each text with its white space normalized.
  readonly #signatures = new Map<string, string[]>();

  constructor(facts: InterfacePacketFacts, packet: CheckedInterfacePacket, problems: Problems<InterfaceSection>) {
    this.#components = facts.components;
    this.#reads = facts.reads;
    this.#types = facts.types;
    this.#packet = packet;
    this.#problems = problems;
    for (const { id, members } of facts.components) for (const member of members) {
      this.#owners.set(member.id, id);
      this.#members.set(member.id, member);
      this.#signatures.set(member.id, signaturesOf(member));
    }
    this.#classes = new MemberClasses(this.#members.values(), packet.classification);
    for (const { index, members = [], class: value } of packet.classification) for (const member of new Set(members)) {
      if (!this.#owners.has(member)) continue;
      this.#entries.set(member, [...this.#entries.get(member) ?? [], index + 1]);
      if (value === 'public') this.#public.add(member);
    }
  }

  check(): void {
    this.#classification();
    this.#unclassified();
    this.#interfaceComponents();
    this.#interfaced();
    for (const [component, item] of this.#interfaces) this.#interfaceEntries(component, item);
    this.#signed();
    this.#readRecords();
    this.#readRanges();
    this.#typeRule();
  }

  // The numbers of members of each class, of interfaces and of their entries.
  counts(): InterfaceCounts {
    const counts: InterfaceCounts = { public: 0, internal: 0, unknown: 0, interfaces: this.#packet.interfaces.length,
      entries: this.#packet.interfaces.reduce((total, item) => total + item.entries.length, 0) };
    for (const { members } of this.#components) for (const member of members) {
      const value = this.#classes.of(member)?.class;
      if (value !== undefined) counts[value] += 1;
    }
    return counts;
  }

  // Check 2: each member of an entry of classification is a member of the inventory, and a
  // member is in one entry at most, one time. The problem of a member in two entries belongs to
  // the second entry.
  #classification(): void {
    for (const { index, members = [] } of this.#packet.classification) {
      const add = (text: string): void => this.#problems.add('members', index, text);
      const times = new Map<string, number>();
      for (const member of members) times.set(member, (times.get(member) ?? 0) + 1);
      for (const [member, count] of times) {
        const entries = this.#entries.get(member);
        if (entries === undefined) {
          add(`The entry ${index + 1} of classification names ${shown(member)}, which is not a member of the surface inventory.`);
          continue;
        }
        if (entries[1] === index + 1) add(`The member ${shown(member)} is in ${several(entries.length, 'entry', 'entries')} of ` +
          `classification: ${joined(entries.map(String))}.`);
        if (count > 1) add(`The entry ${index + 1} of classification names ${shown(member)} ${several(count, 'time')}.`);
      }
    }
  }

  // Check 3: each top-level member of the inventory is in an entry of classification. The problems are in the order of the inventory.
  #unclassified(): void {
    this.#components.forEach(({ members }, index) => {
      for (const { id, member } of members) if (member === null && !this.#entries.has(id))
        this.#problems.add('unclassified', index, `The member ${shown(id)} has no classification.`);
    });
  }

  // Check 4: the component of each interface is a component of the inventory, and no two
  // interfaces have the same component. The first interface of each component of the inventory
  // takes part in checks 5 and 6.
  #interfaceComponents(): void {
    const known = new Set(this.#components.map(({ id }) => id));
    const repeats = new Repeats(this.#packet.interfaces.map(({ component }) =>
      (component !== undefined && known.has(component) ? component : undefined)));
    for (const item of this.#packet.interfaces) {
      const { index, component } = item;
      if (component === undefined) continue;
      const add = (text: string): void => this.#problems.add('components', index, text);
      if (!known.has(component)) {
        add(`The interface number ${index + 1} names the component ${shown(component)}, which the surface inventory does not have.`);
        continue;
      }
      const count = repeats.second(component);
      if (count > 0) add(`The packet has ${several(count, 'interface')} of ${component}.`);
      if (!this.#interfaces.has(component)) this.#interfaces.set(component, item);
    }
  }

  // Check 5: each component with a public member has an interface, and a component without a
  // public member has no interface. The problems are in the order of the components of the inventory.
  #interfaced(): void {
    this.#components.forEach(({ id, members }, index) => {
      const add = (text: string): void => this.#problems.add('interfaced', index, text);
      const open = members.some(member => this.#public.has(member.id));
      if (open && !this.#interfaces.has(id)) add(`The component ${id} has a public member and no interface.`);
      if (!open && this.#interfaces.has(id)) add(`The component ${id} has no public member, and the packet has an interface of it.`);
    });
  }

  // Check 6: each entry of the interface names a public member of its component, no member has
  // two entries, and each public member of the component has an entry. The public members
  // without an entry follow the problems of the entries, in the order of the inventory.
  #interfaceEntries(component: string, { index, entries }: CheckedInterface): void {
    const add = (text: string): void => this.#problems.add('entries', index, text);
    const named = `The interface of ${component}`;
    const listed = entries.flatMap(({ member }) => (member === undefined ? [] : [member]));
    const repeats = new Repeats(listed);
    for (const member of listed) {
      if (this.#owners.get(member) !== component) add(`${named} has an entry for ${shown(member)}, which is not a member of ${component}.`);
      else if (!this.#public.has(member)) add(`${named} has an entry for ${shown(member)}, which no entry of classification marks public.`);
      else {
        const count = repeats.second(member);
        if (count > 0) add(`${named} has ${several(count, 'entry', 'entries')} for ${shown(member)}.`);
      }
    }
    const described = new Set(listed);
    for (const { id } of this.#components.find(item => item.id === component)?.members ?? [])
      if (this.#public.has(id) && !described.has(id)) add(`${named} has no entry for the public member ${shown(id)}.`);
  }

  // Check 7 (ticket I3): the signature of an entry equals a signature of its member in the inventory, and an entry of a
  // member that has no signature in the inventory has no signature. The check compares the texts with each run of white
  // space as one space, and without white space at the start and at the end. It reads each entry that has a signature
  // and whose member is a member of the component of its interface, in the order of the interfaces of the packet and then
  // of their entries. The sentence shows the text of the packet as it is.
  #signed(): void {
    for (const { index, component, entries } of this.#packet.interfaces) {
      if (component === undefined) continue;
      const add = (text: string): void => this.#problems.add('signatures', index, text);
      for (const { member, signature } of entries) {
        if (member === undefined || signature === undefined || this.#owners.get(member) !== component) continue;
        const named = `The entry of ${shown(member)} in the interface of ${component}`;
        const known = this.#signatures.get(member) ?? [];
        if (known.length === 0) add(`${named} has a signature, and the inventory has no signature for that member.`);
        else if (!known.includes(normal(signature))) add(`${named} has the signature ${quoted(signature)}. ` +
          `The inventory has ${joined(known.map(quoted))}.`);
      }
    }
  }

  // Check 8 (ticket I4): each read reference of an entry of classification names a read record of the attempt. An entry gets
  // one problem for each read reference that is not a read record, in the order of its list. As check 2 names a member one time
  // for each entry, check 8 names a read reference one time for each entry, also when the entry cites it two times.
  #readRecords(): void {
    for (const { index, readRefs = [] } of this.#packet.classification) for (const ref of new Set(readRefs)) if (!this.#reads.has(ref))
      this.#problems.add('readRecords', index, `The entry ${index + 1} of classification cites ${shown(ref)}, which is not a read ` +
        'record of this attempt.');
  }

  // Check 9 (ticket I4): an entry with the class public has one or more read references, and its read records hold each line of
  // each declaration of each of its members that is a member of the inventory. Two or more read records of the file of the
  // member can hold the lines of one declaration together. A read reference that is not a read record holds no line. An entry
  // without read references gets one problem, and an entry gets one problem for each declaration that its read records do not
  // hold. A member that the entry does not name needs no read record: the declaration of the member that holds it holds it.
  #readRanges(): void {
    for (const { index, members, class: value, readRefs, cites } of this.#packet.classification) {
      if (value !== 'public') continue;
      const add = (text: string): void => this.#problems.add('readRanges', index, text);
      if (!cites) add(`The entry ${index + 1} of classification has the class public and cites no read record.`);
      if (readRefs === undefined || members === undefined) continue;
      const reads = readRefs.flatMap(ref => this.#reads.get(ref) ?? []);
      for (const member of [...new Set(members)].flatMap(id => this.#members.get(id) ?? [])) {
        const ranges = reads.filter(({ path }) => path === member.path).map(({ lines }) => lines);
        for (const { lines } of member.declarations) if (!held(ranges, lines as LineRange))
          add(`The entry ${index + 1} of classification marks ${member.id} public, and its read records do not hold the lines ` +
            `${lines.join(' to ')} of ${member.path}.`);
      }
    }
  }

  // Check 10 (ticket D2): each type that the type rule makes public has the class public (interfaces-type-rule.ts). The
  // problems are in the order of the inventory.
  #typeRule(): void {
    for (const { position, text } of new TypeRule(this.#components, this.#classes, this.#types).problems())
      this.#problems.add('types', position, text);
  }
}
