import type { BaselineComponentV5, BaselineDocumentedEntry, BaselineInterface, BaselineV6 } from '@choom/baseline-model/contracts';
import type { InterfaceModelEntry, InterfaceModelInterface, SaveBaselineNumbers } from './generated/contracts.ts';
import { assert } from './record-checks.ts';
import { AccessSelection, mergedSites, type SaveLimits, type SelectedAccess, sharedLimits } from './save-accesses.ts';
import { BoundaryReviewBuilder, type PublicOperation } from './save-review.ts';
import { readRecordRef, SaveFiles, type SaveSources } from './save-sources.ts';

// The candidate of the fixed baseline of a pass run (CR-006, pass 6, ticket S1): a baseline of
// format version 6 with the ID of the Stage 1 inputs record and no parent. It has the components
// of the component model and the interfaces of the interface model, each statement proposed,
// and a boundary review (save-review.ts) with the accesses that the selection keeps
// (save-accesses.ts). The evidence of a statement of a component or of an interface is the read
// records of its worker. An interface documents 32 entries at most: first the entries whose
// member has a use group from production code, in the order of the interface model. publicAccess
// and the operations have each entry. Two problems of the model have their own sentences: an
// interface ID that is also the ID of a component, and a path selector that the baseline cannot
// hold. The builder reads and writes no file, so the same sources give the same baseline.
// docs/design/app-a/pass-records.md gives the rules.

// The baseline and its numbers in save.json.
export interface FixedBaseline { baseline: BaselineV6; numbers: SaveBaselineNumbers }

const documentationLimit = 32;

// True when a path selector of a component can be a membership selector of a baseline, by the rule of the shared model
// (baseline.ts): a relative path without a drive letter, a control character, a backslash or the characters ? * [ ] { } #, and
// without an empty part, a . or a .., or such a path with /** at its end.
function membershipSelector(selector: string): boolean {
  const path = selector.endsWith('/**') ? selector.slice(0, -3) : selector;
  return /\S/.test(path) && !/^[A-Za-z]:/.test(path) && !/[\\\u0000-\u001f\u007f?*[\]{}#]/.test(path) &&
    path.split('/').every(part => part !== '' && part !== '.' && part !== '..');
}

// A proposed statement with its evidence.
const proposed = <Value>(value: Value, evidenceRefs: readonly string[]) => ({ value, status: 'proposed' as const,
  evidenceRefs: [...evidenceRefs] });

export class FixedBaselineBuilder {
  readonly #sources: SaveSources;
  readonly #limits: SaveLimits;

  // `limits` are the limits of the shared model. A test can give smaller limits.
  constructor(sources: SaveSources, limits: SaveLimits = sharedLimits) {
    this.#sources = sources;
    this.#limits = limits;
  }

  build(): FixedBaseline {
    this.#checkModel();
    const { run, components: { components }, interfaces: { interfaces } } = this.#sources;
    const publics = this.#publicOperations();
    const selection = new AccessSelection(this.#sources);
    const totals = selection.totals();
    const builder = new BoundaryReviewBuilder(this.#sources, new SaveFiles(this.#sources), publics, { totals,
      wide: interfaces.filter(({ entries }) => entries.length > documentationLimit).map(({ id, entries }) => ({ id,
        entries: entries.length })) });
    const list = selection.list(builder.fixedNotes, this.#limits);
    const count = builder.fitting(list.accesses, this.#limits.reviewBytes);
    const accesses = list.accesses.slice(0, count);
    const boundaryReview = builder.review(accesses);
    const baseline: BaselineV6 = { formatVersion: 6, id: run.baselineId, parentId: null,
      components: components.map(component => this.#component(component)),
      interfaces: interfaces.map(item => this.#interface(item, publics, builder)), resources: [], rules: [], boundaryReview };
    const kept = (category: SelectedAccess['category']): number => accesses.filter(access => access.category === category).length;
    const documented = publics.filter(({ entryId }) => entryId !== undefined).length;
    return { baseline, numbers: { id: run.baselineId, components: components.length, interfaces: interfaces.length,
      entries: publics.length, documentedEntries: documented, publicOperations: publics.length,
      privateOperations: boundaryReview.operations.length - publics.length, units: boundaryReview.units.length,
      accesses: { leakSites: { kept: kept('leak'), total: totals.leakSites }, useGroups: { kept: kept('use'), total: totals.useGroups },
        unownedUses: { kept: kept('unowned'), total: totals.unownedUses }, mergedSites: mergedSites(list, count) },
      sourceNotes: boundaryReview.sourceNotes.length, reviewBytes: Buffer.byteLength(JSON.stringify(boundaryReview)) } };
  }

  // The two problems of the model that a baseline cannot hold, in this order: a path selector of a component that is not a
  // membership selector, and an interface ID that is also the ID of a component.
  #checkModel(): void {
    const { components: { components }, interfaces: { interfaces } } = this.#sources;
    for (const { id, paths, excludePaths = [] } of components) for (const selector of [...paths, ...excludePaths])
      assert(membershipSelector(selector), `The path selector ${selector} of the component ${id} cannot be a membership selector of ` +
        'a baseline.');
    const ids = new Set(components.map(({ id }) => id));
    for (const { id } of interfaces)
      assert(!ids.has(id), `The interface ID ${id} of the interface model is also the ID of a component. A baseline needs different IDs.`);
  }

  // One public operation for each entry of each interface, in the order of the interface model. An entry of the documentation
  // of its interface gives the operation its entry ID.
  #publicOperations(): PublicOperation[] {
    return this.#sources.interfaces.interfaces.flatMap(({ id: interfaceId, entries }) => {
      const documented = this.#documented(entries);
      return entries.map(({ id, member }) => ({ id: `${interfaceId}-${id}`, member, interfaceId,
        ...documented.has(id) && { entryId: id } }));
    });
  }

  // The IDs of the entries that the documentation of an interface has: each entry of an interface with 32 entries or fewer.
  // Else 32 entries: first those whose member has a use group from production code, and then the others, each in the order of
  // the interface model.
  #documented(entries: readonly InterfaceModelEntry[]): Set<string> {
    if (entries.length <= documentationLimit) return new Set(entries.map(({ id }) => id));
    const used = new Set(this.#sources.comparison.useGroups.filter(({ callerRole }) => callerRole === 'production')
      .map(({ member }) => member));
    return new Set([...entries.filter(({ member }) => used.has(member)), ...entries.filter(({ member }) => !used.has(member))]
      .slice(0, documentationLimit).map(({ id }) => id));
  }

  #component({ id, name, purpose, groupingReason, paths, excludePaths, readRefs }: SaveSources['components']['components'][number]):
    BaselineComponentV5 {
    const evidence = readRefs.map(readRecordRef);
    return { id, name, purpose: proposed(purpose, evidence),
      membership: proposed({ paths: [...paths], ...excludePaths !== undefined && { excludePaths: [...excludePaths] } }, evidence),
      groupingReason: proposed(groupingReason, evidence) };
  }

  // An interface with the read records that the entries of the classification of its public members cite as its evidence, and
  // its documentation: the summary, the documented entries and their declaration notes.
  #interface(item: InterfaceModelInterface, publics: readonly PublicOperation[], builder: BoundaryReviewBuilder): BaselineInterface {
    const { classification, members } = this.#sources.interfaces;
    const entryOf = new Map(members.map(({ id, entry }) => [id, entry]));
    const evidence = [...new Set(item.publicAccess.flatMap(id => classification[(entryOf.get(id) ?? 0) - 1]?.readRefs ?? []))]
      .map(readRecordRef);
    const operations = new Map(publics.filter(({ interfaceId }) => interfaceId === item.id).map(operation => [operation.member, operation]));
    return { id: item.id, name: item.name, owner: proposed(item.component, evidence), publicAccess: proposed([...item.publicAccess], evidence),
      allowedConsumers: proposed(null, evidence), promises: proposed(null, evidence),
      documentation: { summary: proposed(item.summary, evidence), entries: item.entries.flatMap(entry => {
        const operation = operations.get(entry.member);
        return operation?.entryId === undefined ? [] : [this.#entry(entry, `declaration-${operation.id}`)];
      }), sourceNotes: builder.documentationNotes(item.id) } };
  }

  // A documentation entry with the declaration note of its member as its evidence. Only an entry with the kind function has a
  // signature.
  #entry({ id, name, member, kind, description, signature }: InterfaceModelEntry, note: string): BaselineDocumentedEntry {
    const evidence = [note];
    return { id, name, accessPoint: member, kind: proposed(kind, evidence), description: proposed(description, evidence),
      ...kind === 'function' && { signature: proposed(signature, evidence) }, examples: [] };
  }
}
