import type { SurfaceDeclaration, SurfaceMember } from './generated/contracts.ts';
import type { MemberClasses, MemberIdentity } from './interfaces-classes.ts';
import type { MemberClass } from './interfaces-packet-form.ts';
import type { TypeFacts } from './interfaces-types.ts';
import { shown } from './pass-packet-problems.ts';

// The type rule of check 10 of interfaces check (CR-006, ticket D2): the rule B-same that the
// owner chose on 2026-12-01. The rule starts from each public member of a component that is not
// a type: a function, a value, a class, or a member that a public class or a public value holds.
// A protected member is not a start member, and a member that a type holds, such as a field of
// an interface, is not one either. A type of the same component that a start member names in its
// signature (in a parameter, in the return value or in its declared type) is public. Each type
// of that component that a field of such a type names is public too, at each depth. A type of
// another component does not change class, and the rule does not follow its fields.
// interfaces-types.ts gives the types that each member and each field name. The check names each
// type of the inventory that the rule makes public and that has another class, in the order of
// the inventory. The sentence names the first start member, in the order of the inventory, that
// names the type in its signature. Without one, it names the start member at the root of the
// nearest chain, the type that this member names (the root of the chain), and the nearest type
// whose field names the type. For a chain of one step, the root and the nearest type are one
// type, and the sentence names it two times. The rule reads and writes no file.
// docs/design/app-a/pass-records.md gives the rule.

// A member of the surface inventory as the rule reads it: its identity, its visibility and the kind of each declaration.
export type RuleMember = MemberIdentity & Pick<SurfaceMember, 'visibility'> & {
  declarations: readonly Pick<SurfaceDeclaration, 'kind'>[];
};
// A component of the surface inventory with its members, in the order of the inventory.
interface RuleComponent { id: string; members: readonly RuleMember[] }
// A problem of check 10: the place of the type in the inventory, from 0, and the sentence.
export interface TypeProblem { position: number; text: string }
// Why the rule makes a type public: the start member that names a type in its signature, and for a type that a field names,
// the chain: its root, the type that the start member names, and the nearest type whose field names the type.
interface Reason { start: string; chain?: { root: string; field: string } }

// The kinds of a declaration that make a member a type that is not a start member. A class is a type and a start member.
const typeKinds: ReadonlySet<string> = new Set(['interface', 'type', 'enum']);
// True when each declaration of the member is an interface, a type alias or an enum.
const onlyType = ({ declarations }: Pick<RuleMember, 'declarations'>): boolean => declarations.every(({ kind }) => typeKinds.has(kind));

// The sentence of a type that the rule makes public and that has the class `value`.
function sentence(type: string, value: MemberClass, { start, chain }: Reason): string {
  const reason = chain === undefined ? `${shown(start)} names it in its signature.`
    : `${shown(start)} names ${shown(chain.root)} in its signature, and a field of ${shown(chain.field)} names it.`;
  return `The type ${shown(type)} has the class ${value}. The type rule makes it public: ${reason}`;
}

export class TypeRule {
  readonly #components: readonly RuleComponent[];
  readonly #classes: MemberClasses;
  readonly #facts: TypeFacts;
  // The component of each file that has a member, and each member by its ID.
  readonly #owners = new Map<string, string>();
  readonly #members = new Map<string, RuleMember>();

  // `classes` gives each member of the inventory its class from the packet.
  constructor(components: readonly RuleComponent[], classes: MemberClasses, facts: TypeFacts) {
    this.#components = components;
    this.#classes = classes;
    this.#facts = facts;
    for (const { id, members } of components) for (const member of members) {
      this.#owners.set(member.path, id);
      this.#members.set(member.id, member);
    }
  }

  // The problems of check 10, in the order of the inventory.
  problems(): TypeProblem[] {
    const reached = this.#reached();
    const problems: TypeProblem[] = [];
    let position = 0;
    for (const { members } of this.#components) for (const member of members) {
      const reason = reached.get(member.id);
      const value = this.#classes.of(member)?.class;
      if (reason !== undefined && value !== undefined && value !== 'public') problems.push({ position, text: sentence(member.id, value, reason) });
      position += 1;
    }
    return problems;
  }

  // The types that the rule makes public, each with its reason. First each start member names its types, in the order of the
  // inventory. Then the rule reads the fields of each type that it reached, in the order in which it reached the types, so
  // that the reason of a type has the nearest type whose field names it, and the root of that chain. A type that a start
  // member names is the root of its own chain.
  #reached(): Map<string, Reason> {
    const reached = new Map<string, Reason>();
    const queue: string[] = [];
    const reach = (type: string, component: string | undefined, reason: Reason): void => {
      if (reached.has(type) || component === undefined || this.#componentOf(type) !== component) return;
      reached.set(type, reason);
      queue.push(type);
    };
    for (const { id, members } of this.#components) for (const member of members)
      if (this.#starts(member)) for (const type of this.#facts.named.get(member.id) ?? []) reach(type, id, { start: member.id });
    for (const type of queue) {
      const { start, chain } = reached.get(type) as Reason;
      const root = chain?.root ?? type;
      for (const named of this.#facts.types.get(type)?.fields ?? [])
        reach(named, this.#componentOf(type), { start, chain: { root, field: type } });
    }
    return reached;
  }

  // The component of a type: the component of the members of its file. A type of a file without a member, or a type that is
  // not a type of the files that the inventory read, has no component.
  #componentOf(type: string): string | undefined {
    const found = this.#facts.types.get(type);
    return found === undefined ? undefined : this.#owners.get(found.path);
  }

  // True for a start member: a member with the class public that is not protected and not only a type, and that no member
  // that is only a type holds.
  #starts(member: RuleMember): boolean {
    return this.#classes.of(member)?.class === 'public' && member.visibility !== 'protected' && !onlyType(member) &&
      !this.#holders(member).some(onlyType);
  }

  // The members of the inventory that hold a member: A and A.b hold A.b.c.
  #holders({ path, symbol, member }: RuleMember): RuleMember[] {
    const steps = member === null ? [] : member.split('.');
    return steps.map((_step, depth) => `${path}#${symbol}` + (depth === 0 ? '' : '.' + steps.slice(0, depth).join('.')))
      .flatMap(id => this.#members.get(id) ?? []);
  }
}
