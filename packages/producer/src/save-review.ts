import type { BaselineBoundaryReview, BoundaryAccess, BoundaryComponentScope, BoundaryOperation, BoundaryRole, BoundarySourceNote,
  BoundaryUnit } from '@choom/baseline-model/contracts';
import type { InterfaceModelMember } from './generated/contracts.ts';
import { counted } from './pass-packet-problems.ts';
import { assert } from './record-checks.ts';
import type { AccessTotals, SelectedAccess } from './save-accesses.ts';
import { unboundSites } from './save-records.ts';
import { known, memberName, notComparison, readRecordRef, type SavedMember, type SaveFiles, type SaveSources, testScopeRole,
  unknownFileRole, unknownScopeRole } from './save-sources.ts';

// The boundary review of the fixed baseline (CR-006, pass 6, ticket S1) for the accesses
// that the selection keeps (save-accesses.ts). The review has the identity of the snapshot,
// one scope for each component, a unit for each file that an operation or an access names, a
// public operation for each entry of each interface and a private operation for each internal
// member that an access names, the accesses, and the source notes that the tool makes: a scope
// note from the first read record of each component, a declaration note from the surface
// inventory and a use note from the call graph. The declaration note of a member with a
// documentation entry is a note of the documentation of its interface. The review has no rules,
// no checks, no caller searches and no matches. fitting finds the most accesses that keep the
// review within the size limit of the shared model. The module reads and writes no file.
// docs/design/app-a/pass-records.md gives the fields.

// A public operation: its ID, the ID of its member, its interface, and its documentation entry when it has one.
export interface PublicOperation { id: string; member: string; interfaceId: string; entryId?: string }
// An operation of the review before its fields: a public operation, or a private operation without an interface.
type PlannedOperation = Pick<PublicOperation, 'id' | 'member'> & Partial<PublicOperation>;
// The facts of the run that the limitations of the review give.
export interface ReviewFacts { totals: AccessTotals; wide: readonly { id: string; entries: number }[] }

const roleOrder: readonly BoundaryRole[] = ['production', 'test', 'unknown'];
const fixedLimitations = {
  tool: 'A tool made this review from the records of a pass run: the frozen model, the call graph and the comparison. It has no ' +
    'rules and no checks. The findings record of the run has the leak groups, with the result of their review.',
  private: 'A private operation is a member that the proposed interface of its component does not list. A caller of it from ' +
    'another component is a leak against that proposed interface. It is not a rule violation.',
  kinds: 'The kinds new and jsx of the call graph are the kind call here, and the kind value is the kind import.',
  identity: 'The identity names the snapshot. The Git identity record of Stage 1 has the commit, when Stage 1 found one.',
};

const byText = (first: string, second: string): number => (first < second ? -1 : Number(first > second));

export class BoundaryReviewBuilder {
  readonly #sources: SaveSources;
  readonly #files: SaveFiles;
  readonly #publics: readonly PublicOperation[];
  readonly #facts: ReviewFacts;
  // Each member of the interface model by its ID, with its place in the model, and the sentence of a record that does not fit.
  readonly #members = new Map<string, { index: number; member: InterfaceModelMember }>();
  readonly #missing: string;
  readonly #scopeNotes: BoundarySourceNote[];

  constructor(sources: SaveSources, files: SaveFiles, publics: readonly PublicOperation[], facts: ReviewFacts) {
    this.#sources = sources;
    this.#files = files;
    this.#publics = publics;
    this.#facts = facts;
    sources.interfaces.members.forEach((member, index) => this.#members.set(member.id, { index, member }));
    this.#missing = notComparison(sources);
    this.#scopeNotes = sources.components.components.map(component => this.#scopeNote(component));
  }

  // The number of source notes of the review without an access and without a private operation: the scope notes, and the
  // declaration notes of the public operations without a documentation entry.
  get fixedNotes(): number {
    return this.#scopeNotes.length + this.#publics.filter(({ entryId }) => entryId === undefined).length;
  }

  // The declaration notes of the public operations of the interface that have a documentation entry, in their order.
  documentationNotes(interfaceId: string): BoundarySourceNote[] {
    return this.#publics.filter(item => item.interfaceId === interfaceId && item.entryId !== undefined)
      .map(item => this.#declarationNote(item));
  }

  // The number of the first accesses of the list whose review is at most `limit` bytes as compact JSON. A larger review
  // without an access stops the action. Each access makes the review larger, so the number is found by bisection.
  fitting(accesses: readonly SelectedAccess[], limit: number): number {
    const bytes = (count: number): number => Buffer.byteLength(JSON.stringify(this.review(accesses.slice(0, count))));
    if (bytes(accesses.length) <= limit) return accesses.length;
    const empty = bytes(0);
    assert(empty <= limit, `The boundary review of the baseline candidate is larger than ${limit} bytes as compact JSON without an ` +
      `access: it has ${empty} bytes.`);
    let [fits, larger] = [0, accesses.length];
    while (larger - fits > 1) {
      const middle = Math.floor((fits + larger) / 2);
      if (bytes(middle) <= limit) fits = middle;
      else larger = middle;
    }
    return fits;
  }

  review(accesses: readonly SelectedAccess[]): BaselineBoundaryReview {
    const operations = [...this.#publics, ...this.#privates(accesses)];
    const sourceNotes = [...this.#scopeNotes, ...operations.filter(({ entryId }) => entryId === undefined)
      .map(item => this.#declarationNote(item)), ...accesses.map(access => this.#useNote(access))];
    const units = this.#units(operations, accesses, [...this.#publics.filter(({ entryId }) => entryId !== undefined)
      .map(item => this.#declarationNote(item)), ...sourceNotes]);
    const unitIds = new Map(units.map(({ id, path }) => [path, id]));
    const operationIds = new Map(operations.map(({ id, member }) => [member, id]));
    return { status: 'current', identity: this.#identity(), componentScopes: this.#scopes(), units,
      operations: operations.map(item => this.#operation(item, unitIds)),
      accesses: accesses.map(access => this.#access(access, unitIds, known(operationIds, access.member, this.#missing))),
      rules: [], checks: [], callerSearches: [], sourceNotes, matches: [], limitations: this.#limitations(accesses) };
  }

  #identity(): BaselineBoundaryReview['identity'] {
    const { run, inventory, refs } = this.#sources;
    return { projectKey: run.projectKey, snapshotRef: run.snapshotRef, inventoryDigest: inventory.sha256, sourceKind: 'snapshot',
      baseCommit: null, analysisRoots: ['.'], mappingRef: refs.componentModel };
  }

  // One scope for each component, with the roles of the files that it owns in the component model. A component that owns no file
  // of the component model has the role unknown. The shared model permits the role test alone only with a declaration or a
  // complete review, and the component pass has neither: a component whose files are all test code has the roles test and
  // unknown and the basis unknown.
  #scopes(): BoundaryComponentScope[] {
    const { components: { components, files } } = this.#sources;
    return components.map(({ id, name, purpose }, index) => {
      const owned = new Set(files.filter(({ owner }) => owner === id).map(({ path }) => this.#files.role(path)));
      const tests = owned.size === 1 && owned.has('test');
      if (tests) owned.add('unknown');
      const roles = owned.size === 0 ? ['unknown' as const] : roleOrder.filter(role => owned.has(role));
      return { componentId: id, name, purpose, roles, basis: tests ? 'unknown' : 'observed',
        evidenceRefs: [this.#scopeNotes[index]?.evidenceRef ?? ''],
        ...roles.includes('unknown') && { reason: tests ? testScopeRole : unknownScopeRole } };
    });
  }

  // The private operations: one for each internal member that an access of a leak group or of a file without an owner names, in
  // the order of the interface model, numbered from 1 for each component.
  #privates(accesses: readonly SelectedAccess[]): PlannedOperation[] {
    const named = [...new Set(accesses.filter(({ category }) => category !== 'use').map(({ member }) => member))]
      .map(id => known(this.#members, id, this.#missing)).sort((first, second) => first.index - second.index);
    const numbers = new Map<string, number>();
    return named.map(({ member: { id, component } }) => {
      numbers.set(component, (numbers.get(component) ?? 0) + 1);
      return { id: `${component}-internal-${numbers.get(component)}`, member: id };
    });
  }

  // One unit for each file that an operation or an access names, in the order of the paths. Its evidence is the first source
  // note of the baseline on its path: the notes of the documentation, and then the notes of the review.
  #units(operations: readonly PlannedOperation[], accesses: readonly SelectedAccess[], notes: readonly BoundarySourceNote[]):
    BoundaryUnit[] {
    const paths = new Set([...operations.map(({ member }) => this.#member(member).path), ...accesses.map(({ site }) => site.from.path)]);
    const first = new Map<string, string>();
    for (const { evidenceRef, location } of notes) if (!first.has(location.path)) first.set(location.path, evidenceRef);
    return [...paths].sort(byText).map((path, index) => {
      const ownerId = this.#files.owner(path);
      const role = this.#files.role(path);
      const reasons = [...ownerId === null ? [this.#files.ownerReason(path)] : [], ...role === 'unknown' ? [unknownFileRole] : []];
      return { id: `unit-${index + 1}`, path, unitKind: 'file', ownerId, roles: [role], evidenceRefs: [first.get(path) ?? ''],
        ...reasons.length > 0 && { reason: reasons.join(' ') } };
    });
  }

  #operation({ id, member: memberId, interfaceId, entryId }: PlannedOperation, unitIds: ReadonlyMap<string, string>):
    BoundaryOperation {
    const member = this.#member(memberId);
    const name = memberName(memberId, member);
    const role = this.#files.role(member.path);
    const reasons = [...interfaceId === undefined ? [`The proposed interface of ${this.#componentName(memberId)} does not list this ` +
      'member.'] : [], ...role === 'unknown' ? [unknownFileRole] : []];
    return { id, unitId: unitIds.get(member.path) ?? '', member: name, name, roles: [role],
      visibility: interfaceId === undefined ? 'private' : 'public', ...interfaceId !== undefined && { interfaceId },
      ...entryId !== undefined && { entryId }, evidenceRefs: [`declaration-${id}`], ...reasons.length > 0 && { reason: reasons.join(' ') } };
  }

  #access(access: SelectedAccess, unitIds: ReadonlyMap<string, string>, operationId: string): BoundaryAccess {
    const { id, category, site: { from }, path, kind, writtenPath, context } = access;
    const callerRef = `use-${id}`;
    return { id, callerUnitId: unitIds.get(from.path) ?? '', writtenPath, targetUnitId: unitIds.get(path) ?? '',
      member: memberName(access.member, this.#member(access.member)), operationId, kind, context, callerRole: this.#files.role(from.path),
      targetRole: this.#files.role(path), callerRef, evidenceRefs: [callerRef, `declaration-${operationId}`],
      ...category === 'unowned' && { reason: 'No component owns the caller file.' } };
  }

  #scopeNote({ name, readRefs: [first = ''] }: SaveSources['components']['components'][number]): BoundarySourceNote {
    const ref = readRecordRef(first);
    const read = known(this.#sources.reads, ref, `The record ${ref} is not a read record of the attempt ` +
      `${this.#sources.components.attemptId}.`);
    return this.#note(ref, `A source range of ${name} that the worker of the component pass read.`, read.path, [...read.lines]);
  }

  #declarationNote({ id, member: memberId }: PlannedOperation): BoundarySourceNote {
    const member = this.#member(memberId);
    const [declaration] = member.declarations;
    assert(declaration !== undefined, this.#missing);
    return this.#note(`declaration-${id}`, `The declaration of ${memberName(memberId, member)} in ${member.path}.`, member.path,
      [...declaration.lines]);
  }

  #useNote({ id, site: { kind, from }, target }: SelectedAccess): BoundarySourceNote {
    return this.#note(`use-${id}`, `A use of ${target} in ${from.path}, of the kind ${kind}.`, from.path,
      [from.start.line, from.start.line]);
  }

  #note(evidenceRef: string, description: string, path: string, lines: number[]): BoundarySourceNote {
    return { evidenceRef, description, location: { snapshotRef: this.#sources.run.snapshotRef, path, sha256: this.#files.sha256(path),
      lines } };
  }

  // The name of the component of a member of the interface model.
  #componentName(memberId: string): string {
    const { component } = known(this.#members, memberId, this.#missing).member;
    return this.#sources.components.components.find(({ id }) => id === component)?.name ?? component;
  }

  #member(id: string): SavedMember {
    return known(this.#sources.surface, id, this.#missing);
  }

  // What the review shows and does not show: the numbers of the accesses, the call sites that the call graph did not bind, and
  // the interfaces with more entries than their documentation.
  #limitations(accesses: readonly SelectedAccess[]): string[] {
    const { totals, wide } = this.#facts;
    const kept = (category: SelectedAccess['category']): number => accesses.filter(item => item.category === category).length;
    const { callSites } = this.#sources.comparison;
    const listed = wide.map(({ id, entries }) => `${id} (${entries})`).join(', ');
    return [fixedLimitations.tool, fixedLimitations.private,
      `The review has ${counted(accesses.length, 'access', 'accesses')}: ${kept('leak')} of the ${counted(totals.leakSites,
        'leak site')}, one site for ${kept('use')} of the ${counted(totals.useGroups, 'group')} of uses of a public member, and ` +
      `${kept('unowned')} of the ${counted(totals.unownedUses, 'use')} of an internal member from a file without an owner. The ` +
      `comparison record ${this.#sources.refs.comparison} has each use site.`,
      fixedLimitations.kinds,
      `The review has no caller search. The call graph is static, and it did not bind ${unboundSites(callSites)}, so the list of ` +
      'the callers of an operation can be incomplete.',
      ...wide.length === 0 ? [] : [`The documentation of an interface has at most 32 entries. ${wide.length === 1
        ? 'This interface has' : 'These interfaces have'} more public members: ${listed}. The interface model ` +
        `${this.#sources.refs.interfaceModel} has each entry.`],
      fixedLimitations.identity];
  }
}
