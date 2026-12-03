import type { ComparisonCount, ComparisonGroup, ComparisonRole, ComparisonRoleCounts, ComparisonSite }
  from './generated/contracts.ts';

// The groups of the comparison (CR-006, pass 5, tickets L1 to L4): the leak groups, the use
// groups and the unclassified groups while the builder fills them. A group has the sites of the
// edges with one key, in the order of the edges. The list puts its groups in the order of their
// keys, and gives each group its ID. The counts of a list give the groups of each caller role,
// their sites and the sites with the kind type. docs/design/app-a/pass-records.md gives the order
// of each list.

// The key of a group, which is also its order in the list: places in a model, which are numbers, and member IDs, which are
// texts in the order of their UTF-16 code units.
type GroupKey = readonly (number | string)[];
// The fields of a group that the counts read.
type CountedGroup = Pick<ComparisonGroup, 'callerRole' | 'sites'>;

// The caller roles in the order of a list.
export const callerRoles: readonly ComparisonRole[] = ['production', 'test', 'other'];

const byText = (first: string, second: string): number => (first < second ? -1 : Number(first > second));
// The order of two keys of one list: the first part that differs decides.
const byKey = (first: GroupKey, second: GroupKey): number => {
  for (const [index, value] of first.entries()) {
    const other = second[index] as number | string;
    const order = typeof value === 'number' && typeof other === 'number' ? value - other : byText(String(value), String(other));
    if (order !== 0) return order;
  }
  return 0;
};

export class GroupList<Group extends { sites: ComparisonSite[] }> {
  readonly #slots = new Map<string, { key: GroupKey; group: Group }>();

  // Adds the site to the group with the key. `make` makes the group without a site when the list does not have it.
  add(key: GroupKey, make: () => Group, site: ComparisonSite): void {
    const text = JSON.stringify(key);
    let slot = this.#slots.get(text);
    if (slot === undefined) {
      slot = { key, group: make() };
      this.#slots.set(text, slot);
    }
    slot.group.sites.push(site);
  }

  // The groups in the order of their keys, each with the ID <prefix><number> from 1 before its other fields.
  groups(prefix: string): ({ id: string } & Group)[] {
    return [...this.#slots.values()].sort((first, second) => byKey(first.key, second.key))
      .map(({ group }, index) => ({ id: `${prefix}${index + 1}`, ...group }));
  }
}

const count = (): ComparisonCount => ({ groups: 0, sites: 0, typeSites: 0 });

// The counts of each caller role, without a group.
export const roleCounts = (): ComparisonRoleCounts => ({ production: count(), test: count(), other: count() });

// Adds a group to the count of its caller role: one group, its sites and its sites with the kind type.
export function countGroup(counts: ComparisonRoleCounts | undefined, { callerRole, sites }: CountedGroup): void {
  if (counts === undefined) return;
  const counted = counts[callerRole];
  counted.groups += 1;
  counted.sites += sites.length;
  counted.typeSites += sites.filter(site => site.kind === 'type').length;
}

// The counts of each caller role of the groups.
export function countGroups(groups: readonly CountedGroup[]): ComparisonRoleCounts {
  const counts = roleCounts();
  for (const group of groups) countGroup(counts, group);
  return counts;
}
