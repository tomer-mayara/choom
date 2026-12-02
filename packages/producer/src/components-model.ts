import { pathOwners, type PathSelectors } from './code-units.ts';
import type {
  ComponentModel, ComponentModelFile, ComponentPacket, ComponentPacketComponent, ComponentPacketDeclaration, ComponentPacketNote,
  ComponentPacketSplitCandidate, ComponentPacketUnknownOwner, ComponentScopeFile, PassHiddenPaths,
} from './generated/contracts.ts';
import { assert } from './record-checks.ts';

// The component model of the component pass (CR-006, tickets C5 and C6), which components
// finish saves as component-model.json. It copies the statements of the packet that
// components check accepted, and it gives each file of the scope list its owner: the
// component whose path selectors select the file, or the reason of the entry of
// unknownOwners that selects it. A split candidate is a mark: it does not change the
// components or the owners. In an attempt that hides files, the model copies the hidden
// field of start.json. The module reads and writes no file. Each copied item has the
// fields in the order of the contract, so the same statements give the same bytes.
// docs/design/app-a/pass-records.md gives the fields.

// The inputs of the component model.
export interface ComponentModelInputs {
  // A packet that components check accepted.
  packet: ComponentPacket;
  // The files of the scope list of the attempt, in the order of the paths.
  scope: readonly ComponentScopeFile[];
  // The artifact ID of the saved packet in run.yaml.
  packetRef: string;
  // The hidden field of start.json, or undefined when the attempt hides no file.
  hidden?: PassHiddenPaths;
}

// What the component model shows and does not show.
const limits = [
  'The component model copies the statements of the worker of the component pass: the components, the file notes, the files ' +
    'with an unknown owner, the split candidates and the declarations. Each statement is a proposal of the worker. The tool ' +
    'checked the form of the packet, its path selectors and its read references, and not the meaning of a statement.',
  'A split candidate is a mark on one component that does more than one thing. The component stays one component of the ' +
    'model, and it keeps its files. The mark is not a redesign.',
  'files has only the files of the scope list of the attempt, in the order of the paths: the JavaScript and TypeScript files ' +
    'of the inventory. It has no other file of the inventory. owner is the component whose path selectors select the file, ' +
    'less its excludePaths. A file without an owner has the reason of the entry of unknownOwners that selects it.',
  'A component owns files, and not parts of files. When one file holds parts of two components, the worker gives the file an ' +
    'unknown owner.',
];
// The limit of a model of an attempt that hides files.
const hiddenLimit = 'The attempt hid the files of hidden from the worker, so the worker did not see a hidden file. In the attempt, ' +
  'the read action refuses a hidden path, and the search does not search a hidden file. files has no hidden file.';

const component = ({ id, name, purpose, groupingReason, paths, excludePaths, readRefs }: ComponentPacketComponent):
  ComponentPacketComponent => ({ id, name, purpose, groupingReason, paths, ...excludePaths && { excludePaths }, readRefs });
const note = (item: ComponentPacketNote): ComponentPacketNote => ('notRead' in item ? { path: item.path, notRead: item.notRead }
  : { path: item.path, does: item.does, hides: item.hides, state: item.state, words: item.words, readRefs: item.readRefs });
const unknownOwner = ({ paths, reason }: ComponentPacketUnknownOwner): ComponentPacketUnknownOwner => ({ paths, reason });
const splitCandidate = ({ component: id, reason, parts }: ComponentPacketSplitCandidate): ComponentPacketSplitCandidate =>
  ({ component: id, reason, parts: parts.map(({ name, paths, readRefs }) => ({ name, paths, readRefs })) });
const declaration = ({ path, kept, note: text, readRefs }: ComponentPacketDeclaration): ComponentPacketDeclaration =>
  ({ path, kept, note: text, readRefs });

export class ComponentModelBuilder {
  readonly #inputs: ComponentModelInputs;
  // The path selectors of each component, by its ID, and of each entry of unknownOwners, by its place.
  readonly #owners: ReadonlyMap<string, PathSelectors>;
  readonly #unknown: ReadonlyMap<number, PathSelectors>;

  constructor(inputs: ComponentModelInputs) {
    this.#inputs = inputs;
    this.#owners = new Map(inputs.packet.components.map(({ id, paths, excludePaths }) => [id, { paths, excludePaths }]));
    this.#unknown = new Map((inputs.packet.unknownOwners ?? []).map(({ paths }, index) => [index, { paths }]));
  }

  model(): ComponentModel {
    const { packet, scope, packetRef, hidden } = this.#inputs;
    return { formatVersion: 1, attemptId: packet.attemptId, snapshotRef: packet.snapshotRef, packetRef,
      components: packet.components.map(component), files: scope.map(({ path }) => this.#file(path)),
      fileNotes: packet.fileNotes.map(note), unknownOwners: (packet.unknownOwners ?? []).map(unknownOwner),
      splitCandidates: (packet.splitCandidates ?? []).map(splitCandidate), declarations: (packet.declarations ?? []).map(declaration),
      ...hidden && { hidden: { patterns: [...hidden.patterns], paths: [...hidden.paths] } },
      limits: hidden ? [...limits, hiddenLimit] : limits };
  }

  // The bytes of component-model.json: the model as JSON with two spaces of indent and a final line feed.
  text(): string {
    return JSON.stringify(this.model(), null, 2) + '\n';
  }

  // The owner of a file: the one component that selects it, or the reason of the one entry of unknownOwners that selects it.
  #file(path: string): ComponentModelFile {
    const owners = pathOwners(path, this.#owners) as string[];
    const unknown = pathOwners(path, this.#unknown) as number[];
    assert(owners.length + unknown.length === 1, `The packet does not give the file ${path} one owner.`);
    const [owner] = owners;
    const reason = unknown.length === 1 ? this.#inputs.packet.unknownOwners?.[unknown[0] as number]?.reason : undefined;
    return { path, owner: owner ?? null, reason: reason ?? null };
  }
}
