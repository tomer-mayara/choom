import type { SurfaceMember } from './generated/contracts.ts';
import type { MemberClass } from './interfaces-packet-form.ts';

// The class of each member of the surface inventory (CR-006, tickets I2 and I4), as the
// classification of the interface packet gives it. A member that an entry of classification
// names has the class of the first such entry. A member that no entry names has the class of
// the nearest member that holds it and that an entry names: A.b.c is held by A.b and by A.
// interfaces check counts the members of each class (interfaces-packet.ts), and the interface
// model gives each member its class, the entry that gives it and whether that entry names a
// member that holds it (interfaces-model.ts). docs/design/app-a/pass-records.md gives the rule.

// The identity of a member of the surface inventory: its ID, its file, its top-level declaration and its member path.
export type MemberIdentity = Pick<SurfaceMember, 'id' | 'path' | 'symbol' | 'member'>;
// An entry of classification: its place in the list from 0, and its members and its class when they have their form.
export interface ClassEntry { index: number; members?: readonly string[]; class?: MemberClass }
// The class of a member (undefined when the entry that gives it has no class of its form), the number from 1 of the entry
// that gives it, and true when that entry names a member that holds the member, and not the member.
export interface MemberClassing { class?: MemberClass; entry: number; inherited: boolean }

// The key of a member by its path, its symbol and its member path.
const identity = (path: string, symbol: string, member: string | null): string => JSON.stringify([path, symbol, member]);

export class MemberClasses {
  // Each member of the inventory by its identity, and the class and the number of the first entry that names each member.
  readonly #named = new Map<string, MemberIdentity>();
  readonly #entries = new Map<string, { class?: MemberClass; entry: number }>();

  constructor(members: Iterable<MemberIdentity>, classification: readonly ClassEntry[]) {
    const known = new Set<string>();
    for (const member of members) {
      this.#named.set(identity(member.path, member.symbol, member.member), member);
      known.add(member.id);
    }
    for (const { index, members: named = [], class: value } of classification)
      for (const member of named) if (known.has(member) && !this.#entries.has(member))
        this.#entries.set(member, { ...value !== undefined && { class: value }, entry: index + 1 });
  }

  // The class of a member and the entry that gives it, or undefined when neither the member nor a member that holds it is in an
  // entry. The nearest member that holds it and that is in an entry gives the class.
  of({ id, path, symbol, member }: MemberIdentity): MemberClassing | undefined {
    const own = this.#entries.get(id);
    if (own !== undefined) return { ...own, inherited: false };
    const steps = member === null ? [] : member.split('.');
    for (let depth = steps.length - 1; depth >= 0; depth--) {
      const holder = this.#named.get(identity(path, symbol, depth === 0 ? null : steps.slice(0, depth).join('.')));
      const entry = holder === undefined ? undefined : this.#entries.get(holder.id);
      if (entry !== undefined) return { ...entry, inherited: true };
    }
    return undefined;
  }
}
