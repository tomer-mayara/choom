import { isDeepStrictEqual } from 'node:util';
import { baselineSchema } from '@choom/baseline-model';
import { supportsSymbolSelectors } from '@choom/baseline-model/baseline-format';
import type { Baseline, BaselineDecisions } from '@choom/baseline-model/contracts';
import { baselineStatements } from '@choom/baseline-model/item-statements';
import { assert, type Fields, oneOf } from './record-checks.ts';

// The checks of a baseline document. The shared baseline rules in
// @choom/baseline-model check its shape, as the viewer does. The producer adds
// its profile and the viewer display limits. In a run of the six stages, this
// module also checked a proposed baseline against the saved records of the run.
// The six stages are retired (CR-006, ticket R1), and these run checks went with them.
const collectionKeys = ['components', 'interfaces', 'resources', 'rules'] as const;
const itemKinds = new Map<unknown, string>([['components', 'component'], ['interfaces', 'interface'],
  ['resources', 'resource'], ['rules', 'rule']]);
const producerVersions = [1, 2, 3, 4, 5, 6];

/**
 * The decision record that a next baseline version is made from. `link` is what
 * the version record gives: the ID of the record, its path in the run folder and
 * the SHA-256 of its bytes when the version was made. `saved` is the record that
 * the run folder holds: the SHA-256 of its bytes and its checked decisions.
 */
export interface VersionDecisions {
  link: { id: string; path: string; sha256: string };
  saved: { sha256: string; decisions: BaselineDecisions };
}

// Reads value?.[key] from an unchecked value.
const field = (value: unknown, key: string): unknown => (value as Fields | null | undefined)?.[key];
const items = (baseline: Baseline, key: typeof collectionKeys[number]): Fields[] => baseline[key] as unknown as Fields[];

// The parent of a baseline version. A first version has no parent. A next version
// has as its parent the baseline that its decision record decides about.
function checkParent(baseline: unknown, made: VersionDecisions | undefined): void {
  const parentId = field(baseline, 'parentId');
  if (made === undefined) {
    assert(parentId === null, 'Expected a first proposed baseline.');
    return;
  }
  const { link, saved } = made;
  assert(parentId === saved.decisions.baselineRef, 'The next version names ' + JSON.stringify(parentId) + ' as its parent, ' +
    'but the decision record ' + link.path + ' is for the baseline ' + saved.decisions.baselineRef + '.');
}

// Each component has at least one membership path. In version 5, a component can
// own only symbols, so it has at least one path or symbol.
function checkMembershipSelectors(component: unknown, id: string, version: unknown): void {
  const empty = (value: unknown): boolean => Array.isArray(value) && value.length === 0;
  const membership = field(field(component, 'membership'), 'value');
  const paths = field(membership, 'paths');
  const symbols = field(membership, 'symbols');
  if (version === 5 || version === 6) assert(!empty(paths) || (symbols !== undefined && !empty(symbols)), 'Component ' + id +
    ' has no membership paths or symbols. The producer needs at least one path or symbol for each component.');
  else assert(!empty(paths), 'Component ' + id + ' has no membership paths. The producer needs at least one path for each component.');
}

// The producer profile: what the producer writes, on top of the shared baseline
// rules. It writes formatVersion 1 to 6: a first version of a baseline, or a
// next version that a decision record makes. The baseline has at least one
// component. Each component, also a parent that only groups other components,
// has a purpose, a grouping reason and at least one path, or in version 5 at least
// one path or symbol. A question or gap does not replace these values. The profile
// runs first, so that each case has its own message.
function checkProducerProfile(baseline: unknown, made: VersionDecisions | undefined): void {
  const version = field(baseline, 'formatVersion');
  assert(oneOf(producerVersions, version), 'The producer writes baseline formatVersion 1, 2, 3, 4, 5 or 6, not ' +
    JSON.stringify(version) + '.');
  checkParent(baseline, made);
  const components = field(baseline, 'components');
  if (!Array.isArray(components)) return;
  assert(components.length > 0, 'The baseline has no components. The producer needs at least one component.');
  for (const component of components as unknown[]) {
    const id = String(field(component, 'id'));
    assert(field(field(component, 'purpose'), 'value') !== null,
      'Component ' + id + ' has no purpose. The producer needs a purpose for each component.');
    assert(field(field(component, 'groupingReason'), 'value') !== null,
      'Component ' + id + ' has no grouping reason. The producer needs a grouping reason for each component.');
    checkMembershipSelectors(component, id, version);
  }
}

// A symbol has one direct owner: two components cannot name the same symbol of a file.
function checkSymbolOwners(baseline: Baseline): void {
  if (!supportsSymbolSelectors(baseline)) return;
  const owners = new Map<string, string>();
  for (const { id, membership } of baseline.components) {
    for (const { path, symbol } of membership.value.symbols ?? []) {
      const key = JSON.stringify([path, symbol]);
      const owner = owners.get(key);
      assert(owner === undefined, `The symbol ${symbol} of ${path} has two owners: ${owner} and ${id}. A symbol has one direct owner.`);
      owners.set(key, id);
    }
  }
}

// The first problem that the shared rules found: its path, the item that it is in, and the rule.
function sharedRuleMessage(baseline: unknown, issue: { path: PropertyKey[]; message: string } | undefined): string {
  if (!issue) return 'The baseline does not match the shared baseline rules.';
  const path = issue.path.map(String).join('.');
  const [collection, index] = issue.path;
  const kind = itemKinds.get(collection);
  const id = kind === undefined || typeof index !== 'number' ? undefined : field(field(field(baseline, String(collection)), String(index)), 'id');
  const item = typeof id === 'string' ? ' (' + kind + ' ' + id + ')' : '';
  return path ? 'The baseline is invalid at ' + path + item + ': ' + issue.message : 'The baseline is invalid: ' + issue.message;
}

// Fresh intent stays proposed. A v6 baseline with a frozen reference can keep the
// statements that it inherited. In a run of the six stages, the publication of
// Stages 4 to 6 checked each of them against the reference.
function checkProposedIntent(baseline: Baseline): void {
  for (const { itemId, field, statement } of baselineStatements(baseline))
    assert(statement.status === 'proposed' || (baseline.formatVersion === 6 && baseline.boundaryReview.identity.referenceDigest), 'Only proposed intent is supported: ' + itemId + '.' + field);
}

// The ID of a next version is reserved as the ID of a first version is: no item can use it.
function checkVersionId(baseline: Baseline): void {
  for (const key of collectionKeys)
    assert(!items(baseline, key).some(item => item.id === baseline.id), 'The ID ' + baseline.id + ' of the version is also the ID ' +
      'of the ' + itemKinds.get(key) + ' ' + baseline.id + '. The baseline ID is reserved. Use another decision record ID.');
}

// A person accepts the statements of a next version. The version names its
// decision record, and the run folder holds that record with the SHA-256 that
// the version record gives. Each accepted statement names that record in its
// acceptanceRef, and the record has an entry for it: accept, or correct with the
// value of the statement as its new value. A proposed statement needs no entry.
function checkDecidedStatements(baseline: Baseline, { link, saved }: VersionDecisions): void {
  assert(saved.sha256 === link.sha256, 'The decision record ' + link.path + ' changed after the version was made: its SHA-256 is ' +
    saved.sha256 + ', but the version record gives ' + link.sha256 + '.');
  checkVersionId(baseline);
  const entries = new Map(saved.decisions.entries.map(entry => [entry.itemId + '.' + entry.field, entry]));
  for (const { itemId, field, statement } of baselineStatements(baseline)) {
    if (statement.status === 'proposed') continue;
    const name = itemId + '.' + field;
    assert(statement.acceptanceRef === link.id, name + ' is accepted with the acceptanceRef ' + statement.acceptanceRef +
      ', but the version is made from the decision record ' + link.path + '.');
    const entry = entries.get(name);
    assert(entry, name + ' is accepted, but the decision record ' + link.path + ' has no entry for it.');
    assert(entry.action === 'accept' || isDeepStrictEqual(entry.newValue, statement.value),
      name + ' is accepted, but its value is not the new value of its correction in ' + link.path + '.');
  }
}

// The viewer display limits: 500 records, 2,000 explicit links and 16 component levels.
function checkDisplayLimits(baseline: Baseline): void {
  assert(collectionKeys.reduce((sum, key) => sum + baseline[key].length, 0) <= 500,
    'Baseline exceeds the 500-record display limit.');
  const links = baseline.interfaces.reduce((sum, item) => sum + Number(item.owner.value !== null) +
    (item.allowedConsumers.value?.length ?? 0), 0) + baseline.resources.filter(item => item.owner.value !== null).length;
  assert(links <= 2000, 'Baseline exceeds the 2,000-link display limit.');
  const parents = new Map(baseline.components.map(item => [item.id, item.parent?.value ?? null]));
  for (const component of baseline.components) {
    let levels = 1;
    for (let parent = parents.get(component.id); parent; parent = parents.get(parent))
      assert(++levels <= 16, 'Baseline exceeds the 16-parent-level display limit.');
  }
}

// The baseline document: the producer profile first, then the shared baseline
// rules, then the producer rules that need a valid shape. Without `made`, the
// document is a first version, as the save pass publishes it and as Stages 4 to 6
// published it. With `made`, it is the next version that the decision record of
// `made` makes.
export function checkBaselineDocument(value: unknown, made?: VersionDecisions): Baseline {
  checkProducerProfile(value, made);
  const result = baselineSchema.safeParse(value);
  if (!result.success) throw new Error(sharedRuleMessage(value, result.error.issues[0]));
  checkSymbolOwners(result.data);
  if (made === undefined) checkProposedIntent(result.data);
  else checkDecidedStatements(result.data, made);
  checkDisplayLimits(result.data);
  return result.data;
}
