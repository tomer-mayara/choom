import type { InterfaceModel, InterfaceModelEntry, InterfaceModelInterface, InterfaceModelMember, InterfacePacket,
  InterfacePacketClassification, InterfacePacketEntry, InterfacePacketInterface, SurfaceDeclaration } from './generated/contracts.ts';
import { MemberClasses, type MemberIdentity } from './interfaces-classes.ts';
import { assert } from './record-checks.ts';

// The interface model of the interface pass (CR-006, ticket I4), which interfaces finish
// saves as interface-model.json. It copies the classification of the packet that interfaces
// check accepted, it gives each member of the surface inventory its class with the entry that
// gives it (interfaces-classes.ts), and it gives each component with a public member its
// interface, with the fields that an interface of the baseline needs. The tool makes the ID and
// the name of an interface, publicAccess, and the ID, the name, the kind and the signature of
// an entry, from the packet, the surface inventory and the names of the components of the
// component model. The module reads and writes no file. Each item has the fields in the order of
// the contract, so the same inputs give the same bytes. docs/design/app-a/pass-records.md gives
// the fields and the rules.

// A member of the surface inventory with the kind and the signature of each of its declarations.
export type ModelMember = MemberIdentity & { declarations: readonly Pick<SurfaceDeclaration, 'kind' | 'signature'>[] };
// A component of the surface inventory with its members, in the order of the inventory.
export interface ModelComponent { id: string; members: readonly ModelMember[] }
// The inputs of the interface model.
export interface InterfaceModelInputs {
  // A packet that interfaces check accepted.
  packet: InterfacePacket;
  // The components of the surface inventory of the attempt, in the order of the inventory.
  components: readonly ModelComponent[];
  // The name of each component of the component model, by its ID.
  names: ReadonlyMap<string, string>;
  // The artifact IDs in run.yaml of the saved packet, of the surface inventory of the attempt and of the component model.
  refs: Pick<InterfaceModel, 'packetRef' | 'surfaceRef' | 'componentModelRef'>;
}

// What the interface model shows and does not show.
const limits = [
  'The interface model copies the statements of the worker of the interface pass: the classification and the interfaces. ' +
    'Each statement is a proposal of the worker. The tool checked the form of the packet, that each top-level member of the ' +
    'surface inventory has a class, the entries of each interface, the signatures and the read references, and not the ' +
    'meaning of a statement.',
  'members gives each member of the surface inventory its class: the class of the entry of classification that names it, or ' +
    'the class of the nearest member that holds it and that an entry names. entry is the number of that entry, from 1, and ' +
    'inherited is true when the entry names a member that holds the member.',
  'The tool makes the ID and the name of an interface, publicAccess, and the ID, the name, the kind and the signature of an ' +
    'entry. publicAccess has the members of the entries in their order, so the two lists cannot differ. A member that is ' +
    'public only from the member that holds it has no entry of its own.',
  'The kind of an entry is function for a member with a signature in the surface inventory, type for a class, an interface, ' +
    'a type, an enum or a namespace, and data for each other member. The signature of an entry is the signature of the ' +
    'packet, or the first signature of the member in the surface inventory: text of the source. The tool computes no type.',
  'The actions of the interface pass give the worker no usage data: no import graph, no reference list and no call graph. ' +
    'The prompt tells the worker to decide from the purpose of the component, its hidden decisions, its declarations and its ' +
    'documents, and not from the callers of a member.',
];
// The kinds of a declaration that give an entry the kind type.
const typeKinds: ReadonlySet<string> = new Set(['class', 'interface', 'type', 'enum', 'namespace']);

// The local ID of an entry from the name of its member: a capital letter after a lowercase letter or a digit starts a word,
// the letters are lowercase, and each run of other characters is one hyphen. InvoiceStore.save gives invoice-store-save. A
// name without a letter or a digit gives entry.
const localId = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '') || 'entry';
const classification = ({ members, class: value, reason, readRefs }: InterfacePacketClassification): InterfacePacketClassification =>
  ({ members: [...members], class: value, reason, ...readRefs && { readRefs: [...readRefs] } });

export class InterfaceModelBuilder {
  readonly #inputs: InterfaceModelInputs;
  // Each member of the inventory by its ID.
  readonly #members = new Map<string, ModelMember>();

  constructor(inputs: InterfaceModelInputs) {
    this.#inputs = inputs;
    for (const { members } of inputs.components) for (const member of members) this.#members.set(member.id, member);
  }

  model(): InterfaceModel {
    const { packet, components, refs } = this.#inputs;
    return { formatVersion: 1, attemptId: packet.attemptId, snapshotRef: packet.snapshotRef, packetRef: refs.packetRef,
      surfaceRef: refs.surfaceRef, componentModelRef: refs.componentModelRef,
      classification: packet.classification.map(classification), members: this.#classes(),
      interfaces: components.flatMap(({ id }) => packet.interfaces.filter(item => item.component === id).slice(0, 1)
        .map(item => this.#interface(item))),
      limits };
  }

  // The bytes of interface-model.json: the model as JSON with two spaces of indent and a final line feed.
  text(): string {
    return JSON.stringify(this.model(), null, 2) + '\n';
  }

  // The class of each member of the inventory, in the order of the inventory, with the entry that gives it.
  #classes(): InterfaceModelMember[] {
    const classes = new MemberClasses(this.#members.values(), this.#inputs.packet.classification.map(({ members, class: value },
      index) => ({ index, members, class: value })));
    return this.#inputs.components.flatMap(({ id: component, members }) => members.map(member => {
      const found = classes.of(member);
      assert(found?.class !== undefined, `The packet gives the member ${member.id} no class.`);
      return { id: member.id, component, class: found.class, entry: found.entry, inherited: found.inherited };
    }));
  }

  // The interface of a component: its ID and its name, the summary of the packet, the members of its entries, and its entries.
  #interface({ component, summary, entries }: InterfacePacketInterface): InterfaceModelInterface {
    const name = this.#inputs.names.get(component);
    assert(name !== undefined, `The component model has no component ${component}.`);
    const ids = new Set<string>();
    return { id: `${component}-api`, name: `${name} interface`, component, summary, publicAccess: entries.map(({ member }) => member),
      entries: entries.map(entry => this.#entry(entry, ids)) };
  }

  // An entry of an interface. Its ID is the first ID of the interface that `ids` does not have: the local ID of its name, or
  // that ID with a number at the end, from 2.
  #entry({ member: id, description, signature }: InterfacePacketEntry, ids: Set<string>): InterfaceModelEntry {
    const member = this.#members.get(id);
    assert(member !== undefined, `The surface inventory has no member ${id}.`);
    const name = member.symbol + (member.member === null ? '' : `.${member.member}`);
    const base = localId(name);
    let local = base;
    for (let number = 2; ids.has(local); number++) local = `${base}-${number}`;
    ids.add(local);
    const signatures = member.declarations.flatMap(declaration => (declaration.signature === null ? [] : [declaration.signature]));
    const kind = signatures.length > 0 ? 'function' : member.declarations.some(declaration => typeKinds.has(declaration.kind))
      ? 'type' : 'data';
    return { id: local, name, member: id, kind, description, signature: signature ?? signatures[0] ?? null };
  }
}
