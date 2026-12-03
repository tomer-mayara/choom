import { pathOwners, type PathSelectors } from './code-units.ts';
import { type CheckedComponent, type CheckedPacket, type CheckedSplitCandidate, PacketForm, packetSections, type Section }
  from './components-packet-form.ts';
import type { ComponentScopeFile } from './generated/contracts.ts';
import type { PacketIds } from './pass-packet-form.ts';
import { capital, counted, joined, packetMapping, problemLines, Problems, Repeats, several, shown } from './pass-packet-problems.ts';

// The check of the component packet (CR-006, tickets C3, C5 and C9), which components check,
// finish and verify make. The worker of the component pass writes the packet as one YAML
// file. docs/design/app-a/pass-records.md gives the fields, the limits and the eight
// checks: check 1, the form, is in components-packet-form.ts, and this module makes
// checks 2 to 8 on the values that have their form. A path selector selects files as the
// code mapping selects them (pathOwners in code-units.ts), also a file that the attempt
// hides. A note or a declaration of a hidden file is a problem. The check reads and writes
// no file: the action gives it the facts of the attempt and the text of the packet. The
// output prints 20 problems and the number of the others. Only components check can print
// each problem, with its option --all (ticket C9). The list of the problems, the output of
// a packet with problems and the words of the sentences are in pass-packet-problems.ts,
// which the check of the interface packet also uses (ticket I2).

// The facts of the attempt that the checks compare with the packet.
export interface PacketFacts extends PacketIds {
  // The paths of the files of the inventory.
  inventory: readonly string[];
  // The files of the scope list of the attempt, in path order.
  scope: readonly ComponentScopeFile[];
  // The path of the file of each read record of the attempt, by the ID of the record.
  reads: ReadonlyMap<string, string>;
  // The paths of the files that the attempt hides.
  hidden: readonly string[];
}
// The numbers of components, of files of the scope list with an owner and with an unknown owner, and of file notes.
interface PacketCounts { components: number; owned: number; unknown: number; notes: number }
// The problems of a packet, in the order of the output, and its numbers.
export interface PacketReport { problems: string[]; counts: PacketCounts }

// True when the path selectors select the file at `path`.
const selected = (path: string, selectors: PathSelectors): boolean => pathOwners(path, new Map([[0, selectors]])).length > 0;

export class PacketCheck {
  readonly #facts: PacketFacts;
  readonly #parse: (text: string) => unknown;

  // `parse` is the YAML parser of the action. It throws an error for a text that is not YAML.
  constructor(facts: PacketFacts, parse: (text: string) => unknown) {
    this.#facts = facts;
    this.#parse = parse;
  }

  // The output of the action for a report: one line for a packet without a problem, else
  // the first 20 problems, each on its own line, and then the number of the other problems.
  // With `all`, the option --all of components check (ticket C9), each problem and no number.
  // A packet without a problem gets the same line with and without the option.
  static output({ problems, counts }: PacketReport, all = false): string {
    if (problems.length === 0) return `The packet has no problem: ${counted(counts.components, 'component')}, ` +
      `${counted(counts.owned, 'file')} with an owner, ${counted(counts.unknown, 'file')} with an unknown owner and ` +
      `${counted(counts.notes, 'file note')}.`;
    return problemLines(problems, all);
  }

  // The problems of the packet text and its numbers.
  check(text: string): PacketReport {
    const mapping = packetMapping(text, this.#parse);
    if (typeof mapping === 'string') return { problems: [mapping], counts: { components: 0, owned: 0, unknown: 0, notes: 0 } };
    const problems = new Problems(packetSections);
    const packet = new PacketForm(this.#facts, problems).check(mapping);
    const owners = new PacketContents(this.#facts, packet, problems).check();
    return { problems: problems.list(), counts: { components: packet.components.length, ...owners, notes: packet.notes.length } };
  }
}

// Checks 2 to 8 on the values of a packet that have their form.
class PacketContents {
  readonly #facts: PacketFacts;
  readonly #packet: CheckedPacket;
  readonly #problems: Problems<Section>;
  readonly #inventory: ReadonlySet<string>;
  readonly #hidden: ReadonlySet<string>;
  // The path selectors of the packet that select one or more files of the inventory.
  readonly #selecting: ReadonlySet<string>;

  constructor(facts: PacketFacts, packet: CheckedPacket, problems: Problems<Section>) {
    this.#facts = facts;
    this.#packet = packet;
    this.#problems = problems;
    this.#inventory = new Set(facts.inventory);
    this.#hidden = new Set(facts.hidden);
    const selectors = [...packet.components.flatMap(item => [...item.paths ?? [], ...item.excludePaths ?? []]),
      ...packet.unknownOwners.flatMap(entry => entry.paths ?? []),
      ...packet.splitCandidates.flatMap(candidate => candidate.parts.flatMap(part => part.paths ?? []))];
    const each = new Map([...new Set(selectors)].map(selector => [selector, { paths: [selector] }]));
    this.#selecting = new Set(facts.inventory.flatMap(path => pathOwners(path, each) as string[]));
  }

  // Makes the checks, and returns the numbers of files of the scope list with an owner and with an unknown owner.
  check(): Pick<PacketCounts, 'owned' | 'unknown'> {
    this.#notes();
    this.#neededNotes();
    this.#components();
    const counts = this.#owners();
    for (const entry of this.#packet.unknownOwners) this.#select('unknownOwners', entry.index, entry.label, 'paths', entry.paths);
    this.#splitCandidates();
    this.#declarations();
    return counts;
  }

  // Check 2: the path of each note is a file of the inventory that the attempt does not
  // hide, no two notes have the same path, and each read reference of a note names a read
  // record of the file of the note.
  #notes(): void {
    const repeats = new Repeats(this.#packet.notes.map(note => note.path));
    for (const note of this.#packet.notes) {
      const add = (text: string): void => this.#problems.add('notes', note.index, text);
      if (note.path === undefined) continue;
      this.#visibleFile(note.path, note.label, add);
      const count = repeats.second(note.path);
      if (count > 0) add(`The file ${shown(note.path)} has ${several(count, 'note')}.`);
      for (const ref of note.readRefs ?? []) this.#citesReadOf(ref, note.path, note.label, add);
    }
  }

  // Check 3: each file of the scope list with noteRequired has a note.
  #neededNotes(): void {
    const noted = new Set(this.#packet.notes.map(note => note.path));
    this.#facts.scope.forEach(({ path, noteRequired }, index) => {
      if (noteRequired && !noted.has(path)) this.#problems.add('needed', index, `The file ${path} needs a note.`);
    });
  }

  // The ID of each component is its own, its path selectors select files (check 4), and
  // each of its read references names a read record of a file that it owns (check 6).
  #components(): void {
    const repeats = new Repeats(this.#packet.components.map(component => component.id));
    for (const component of this.#packet.components) {
      const add = (text: string): void => this.#problems.add('components', component.index, text);
      const count = component.id === undefined ? 0 : repeats.second(component.id);
      if (count > 0) add(`${capital(several(count, 'component'))} have the ID ${shown(component.id as string)}.`);
      this.#select('components', component.index, component.label, 'paths', component.paths);
      this.#select('components', component.index, component.label, 'excludePaths', component.excludePaths);
      for (const ref of component.readRefs ?? [])
        this.#citesSelectedRead(ref, component.label, component.selectors, 'The component does not own that file.', add);
    }
  }

  // A read reference of a component or of a part names a read record of a file that `selectors` select, when they have
  // their form. `outside` ends the sentence for a read record of another file.
  #citesSelectedRead(ref: string, label: string, selectors: PathSelectors | undefined, outside: string,
    add: (text: string) => void): void {
    const path = this.#facts.reads.get(ref);
    if (path === undefined) add(`${capital(label)} cites ${shown(ref)}, which is not a read record of this attempt.`);
    else if (selectors !== undefined && !selected(path, selectors))
      add(`${capital(label)} cites ${shown(ref)}, which is a read record of ${path}. ${outside}`);
  }

  // Check 5: each file of the scope list has one owner: exactly one component, or one
  // entry of unknownOwners and no component.
  #owners(): Pick<PacketCounts, 'owned' | 'unknown'> {
    const counts = { owned: 0, unknown: 0 };
    const components = new Map(this.#packet.components.flatMap(({ index, selectors }): [number, PathSelectors][] =>
      selectors === undefined ? [] : [[index, selectors]]));
    const names = new Map(this.#packet.components.map(({ index, owner }) => [index, owner]));
    const unknown = new Map(this.#packet.unknownOwners.flatMap(({ index, paths }): [number, PathSelectors][] =>
      paths === undefined ? [] : [[index, { paths }]]));
    this.#facts.scope.forEach(({ path }, index) => {
      const owners = pathOwners(path, components).map(owner => names.get(owner as number) as string);
      const reasons = pathOwners(path, unknown).length;
      const all = reasons > 0 ? [...owners, 'an unknown owner'] : owners;
      const add = (text: string): void => this.#problems.add('owners', index, text);
      if (all.length === 0) add(`The file ${path} has no owner and no reason.`);
      else if (all.length > 1) add(`The file ${path} has ${several(all.length, 'owner')}: ${joined(all)}.`);
      else if (reasons > 1) add(`The file ${path} is in ${reasons === 2 ? 'two' : reasons} entries of unknownOwners.`);
      else counts[reasons === 1 ? 'unknown' : 'owned'] += 1;
    });
    return counts;
  }

  // Check 7: each split candidate names a component of the packet, and a component has
  // one split candidate at most. The problem of a second candidate belongs to it.
  #splitCandidates(): void {
    const components = new Map<string, CheckedComponent>();
    for (const component of this.#packet.components)
      if (component.id !== undefined && !components.has(component.id)) components.set(component.id, component);
    const repeats = new Repeats(this.#packet.splitCandidates.map(candidate => candidate.component));
    for (const candidate of this.#packet.splitCandidates) {
      const add = (text: string): void => this.#problems.add('splitCandidates', candidate.index, text);
      const component = candidate.component === undefined ? undefined : components.get(candidate.component);
      if (candidate.component !== undefined && component === undefined)
        add(`${capital(candidate.label)} names no component of the packet.`);
      const count = candidate.component === undefined ? 0 : repeats.second(candidate.component);
      if (component !== undefined && count > 0) add(`The component ${shown(candidate.component as string)} has ` +
        `${several(count, 'split candidate')}. A component has one split candidate at most.`);
      this.#parts(candidate, component?.selectors, add);
    }
  }

  // Check 7 for the parts of a split candidate: two or more parts, each with its own
  // name. Each file of a part is a file that the component owns (`owned`, when the
  // component of the candidate has paths of their form), and no file is in two parts.
  // Each read reference of a part names a read record of a file of the part. The paths of
  // a part select files (check 4). The files of a part are in the order of the inventory.
  #parts(candidate: CheckedSplitCandidate, owned: PathSelectors | undefined, add: (text: string) => void): void {
    if (candidate.partCount === 1) add(`${capital(candidate.label)} has one part. A split candidate needs two or more parts.`);
    const names = new Repeats(candidate.parts.map(part => part.name));
    const files = candidate.parts.map(part => new Set(part.paths === undefined ? [] :
      this.#facts.inventory.filter(path => selected(path, { paths: part.paths }))));
    candidate.parts.forEach((part, index) => {
      const count = part.name === undefined ? 0 : names.second(part.name);
      if (count > 0) add(`${capital(several(count, 'part'))} of ${candidate.label} have the name ${shown(part.name as string)}.`);
      this.#select('splitCandidates', candidate.index, part.label, 'paths', part.paths);
      for (const path of files[index] ?? []) if (owned !== undefined && !selected(path, owned))
        add(`${capital(part.label)} names ${path}, which the component does not own.`);
      for (const ref of part.readRefs ?? [])
        this.#citesSelectedRead(ref, part.label, part.paths && { paths: part.paths }, 'That file is not in the part.', add);
    });
    for (const path of this.#facts.inventory) {
      const holders = candidate.parts.filter((_part, index) => files[index]?.has(path));
      if (holders.length > 1) add(`The file ${path} is in ${several(holders.length, 'part')} of ${candidate.label}: ` +
        `${joined(holders.map(part => part.listed))}.`);
    }
  }

  // Check 8: the path of each declaration is a file of the inventory that the attempt does
  // not hide, and its read references name read records of that file.
  #declarations(): void {
    for (const declaration of this.#packet.declarations) {
      const add = (text: string): void => this.#problems.add('declarations', declaration.index, text);
      if (declaration.path === undefined) continue;
      this.#visibleFile(declaration.path, declaration.label, add);
      for (const ref of declaration.readRefs ?? []) this.#citesReadOf(ref, declaration.path, declaration.label, add);
    }
  }

  // The path of a note or a declaration is a file of the inventory, and the attempt does not hide it.
  #visibleFile(path: string, label: string, add: (text: string) => void): void {
    if (!this.#inventory.has(path)) add(`${capital(label)} names no file of the inventory.`);
    else if (this.#hidden.has(path)) add(`${capital(label)} names a hidden file.`);
  }

  // A read reference of a note or a declaration names a read record of the file at `path`.
  #citesReadOf(ref: string, path: string, label: string, add: (text: string) => void): void {
    const read = this.#facts.reads.get(ref);
    if (read === undefined) add(`${capital(label)} cites ${shown(ref)}, which is not a read record of this attempt.`);
    else if (read !== path) add(`${capital(label)} cites ${shown(ref)}, which is a read record of ${read}, not of ${shown(path)}.`);
  }

  // Check 4: each path selector of a field selects one or more files of the inventory.
  #select(section: Section, item: number, label: string, field: string, selectors: readonly string[] | undefined): void {
    for (const selector of selectors ?? []) if (!this.#selecting.has(selector))
      this.#problems.add(section, item, `The selector ${shown(selector)} in ${field} of ${label} selects no file of the inventory.`);
  }
}
