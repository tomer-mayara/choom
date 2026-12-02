import type { ComparisonFiles } from './comparison-files.ts';
import type { CallGraphEdge, ComparisonSite, ComparisonUnownedFile, ComparisonUnownedSite } from './generated/contracts.ts';

// The unowned uses of the comparison (CR-006, pass 5, ticket L4): the edges whose caller file
// or target file has no owner. Each unowned use is one site, in the order of the edges. Each
// file without an owner at an end of an unowned use has one entry, in the order of the paths:
// its reason and its role, the uses that go out with those of them to an internal member, and
// the uses that come in with the components of their caller files. An edge between two files
// without an owner counts in the entry of each file. docs/design/app-a/pass-records.md gives
// the fields.

// The fields of an unowned site after the fields of a site: the owner and the role of each end, and the class of the target.
export type UnownedEnds = Omit<ComparisonUnownedSite, 'edgeRef' | 'kind' | 'from' | 'target' | 'writtenPath'>;
// A file while the list fills it, with the set of the components of its callers.
interface UnownedEntry { file: ComparisonUnownedFile; callers: Set<string> }

const byText = (first: string, second: string): number => (first < second ? -1 : Number(first > second));

export class UnownedUses {
  readonly #files: ComparisonFiles;
  readonly #components: readonly string[];
  readonly #sites: ComparisonUnownedSite[] = [];
  readonly #entries = new Map<string, UnownedEntry>();

  // `components` has the IDs of the components in the order of the component model.
  constructor(files: ComparisonFiles, components: readonly string[]) {
    this.#files = files;
    this.#components = components;
  }

  // Adds the unowned site of the edge, whose site is `site`, and counts it in the entry of each end without an owner.
  add(edge: CallGraphEdge, site: ComparisonSite, ends: UnownedEnds): void {
    this.#sites.push({ ...site, ...ends });
    if (ends.callerComponent === null) {
      const { file } = this.#entry(edge.from.path, ends.callerRole);
      file.usesOut += 1;
      if (ends.class === 'internal') file.internalUsesOut += 1;
    }
    if (ends.component === null) {
      const entry = this.#entry(edge.to.path, ends.targetRole);
      entry.file.usesIn += 1;
      if (ends.callerComponent !== null) entry.callers.add(ends.callerComponent);
    }
  }

  // The unowned sites, in the order of the edges.
  sites(): ComparisonUnownedSite[] {
    return [...this.#sites];
  }

  // The files without an owner, in the order of the paths, each with the components of its callers in the order of the model.
  files(): ComparisonUnownedFile[] {
    return [...this.#entries.values()].sort((first, second) => byText(first.file.path, second.file.path))
      .map(({ file, callers }) => ({ ...file, callerComponents: this.#components.filter(id => callers.has(id)) }));
  }

  // The entry of a file without an owner, which the first call makes.
  #entry(path: string, role: ComparisonUnownedFile['role']): UnownedEntry {
    let entry = this.#entries.get(path);
    if (entry === undefined) {
      entry = { file: { path, reason: this.#files.reason(path), role, usesOut: 0, internalUsesOut: 0, usesIn: 0, callerComponents: [] },
        callers: new Set() };
      this.#entries.set(path, entry);
    }
    return entry;
  }
}
