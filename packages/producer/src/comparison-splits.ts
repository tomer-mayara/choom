import { pathOwners } from './code-units.ts';
import type { ModelFile } from './comparison-files.ts';
import type { ComparisonSplitEvidence, ComparisonSplitPart, ComparisonUnownedSite, ComponentPacketSplitCandidate,
  ComponentPacketSplitPart } from './generated/contracts.ts';

// The split evidence of the comparison (CR-006, pass 5, ticket L5). A split candidate of the
// component model is a mark of the worker of pass 2, from reading only. For each split
// candidate, the evidence counts the edges of the call graph between the files of its parts,
// between each part and the rest of the component, and from other components and from files
// without an owner to each part. The files of a part are the files of the component that the
// path selectors of the part select, as the code mapping selects them (pathOwners in
// code-units.ts). A file of the component that no part selects is in the rest. Each edge whose
// target file is in a part counts one time, and each kind of edge counts. The numbers decide
// nothing. The evidence finds the place of each file in a map, so each edge takes the same
// time. docs/design/app-a/pass-records.md gives the fields.

// A split candidate of the component model, with the fields that the comparison reads.
export type SplitCandidate = Pick<ComponentPacketSplitCandidate, 'component'> &
  { parts: readonly Pick<ComponentPacketSplitPart, 'name' | 'paths'>[] };
// The owner and the role of the caller file of an edge.
type Caller = Pick<ComparisonUnownedSite, 'callerComponent' | 'callerRole'>;
// A part while the evidence fills it: the counts of the record, the edges to each other part, and the edges of each component
// that uses the part from production code.
type PartCounts = Omit<ComparisonSplitPart, 'toParts' | 'users'> & { edgesTo: Map<PartCounts, number>; users: Map<string, number> };
// A split candidate while the evidence fills it.
interface Entry { component: string; parts: PartCounts[]; restFiles: number }
// The place of a file of the component of a split candidate: the candidate, and the part of the file, or undefined for the rest.
interface Place { entry: Entry; part: PartCounts | undefined }

const increment = <Key>(counts: Map<Key, number>, key: Key): void => {
  counts.set(key, (counts.get(key) ?? 0) + 1);
};
const selected = (path: string, paths: readonly string[]): boolean => pathOwners(path, new Map([[0, { paths }]])).length > 0;

export class SplitEvidence {
  // The IDs of the components, in the order of the component model.
  readonly #components: readonly string[];
  readonly #entries: Entry[];
  readonly #places = new Map<string, Place>();

  // `candidates` are in the order of the component model. `files` are the files of the component model with their owners.
  constructor(candidates: readonly SplitCandidate[], files: readonly ModelFile[], components: readonly string[]) {
    this.#components = components;
    const owned = new Map<string, string[]>();
    for (const { path, owner } of files) {
      if (owner === null) continue;
      const paths = owned.get(owner);
      if (paths === undefined) owned.set(owner, [path]);
      else paths.push(path);
    }
    this.#entries = candidates.map(candidate => this.#entry(candidate, owned.get(candidate.component) ?? []));
  }

  // Counts the edge from the caller file `from` to the target file `to`. An edge to a file of a part counts in one field:
  // internalEdges, toParts of the part of the caller file, fromRest, users, otherUses or unownedUses. An edge from a part to the
  // rest of its component counts in toRest.
  add(from: string, to: string, { callerComponent, callerRole }: Caller): void {
    const target = this.#places.get(to);
    if (target === undefined) return;
    const found = this.#places.get(from);
    // The place of the caller file when it is a file of the same component.
    const source = found?.entry === target.entry ? found : undefined;
    const part = target.part;
    if (part === undefined) {
      if (source?.part !== undefined) source.part.toRest += 1;
    } else if (source !== undefined) {
      if (source.part === undefined) part.fromRest += 1;
      else if (source.part === part) part.internalEdges += 1;
      else increment(source.part.edgesTo, part);
    } else if (callerComponent === null) part.unownedUses += 1;
    else if (callerRole === 'production') increment(part.users, callerComponent);
    else part.otherUses += 1;
  }

  // The split evidence of each split candidate, in the order of the component model. The files of a part are in the order of
  // the paths, and its users in the order of the component model.
  entries(): ComparisonSplitEvidence[] {
    return this.#entries.map(({ component, parts, restFiles }) => ({ component, parts: parts.map(part => ({ name: part.name,
      files: [...part.files].sort(), internalEdges: part.internalEdges,
      toParts: parts.filter(other => other !== part).map(other => ({ part: other.name, edges: part.edgesTo.get(other) ?? 0 })),
      toRest: part.toRest, fromRest: part.fromRest,
      users: this.#components.filter(id => part.users.has(id)).map(id => ({ component: id, edges: part.users.get(id) ?? 0 })),
      otherUses: part.otherUses, unownedUses: part.unownedUses })), restFiles }));
  }

  // The entry of a split candidate, with the files of its component. Each file gets its place: the first part whose path
  // selectors select it, or the rest. A model that the tool made has no file in two parts and no component with two split
  // candidates (check 7 of components check). In another model, a file is in the first part and the first candidate.
  #entry({ component, parts }: SplitCandidate, files: readonly string[]): Entry {
    const entry: Entry = { component, restFiles: 0, parts: parts.map(({ name }) => ({ name, files: [], internalEdges: 0,
      edgesTo: new Map(), toRest: 0, fromRest: 0, users: new Map(), otherUses: 0, unownedUses: 0 })) };
    for (const path of files) {
      if (this.#places.has(path)) continue;
      const part = entry.parts[parts.findIndex(({ paths }) => selected(path, paths))];
      if (part === undefined) entry.restFiles += 1;
      else part.files.push(path);
      this.#places.set(path, { entry, part });
    }
    return entry;
  }
}
