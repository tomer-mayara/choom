import { expect, test } from "bun:test";
import { type FindingsProblemCode, validateFindings } from "../../src/findings.ts";
import type { Findings, FindingsSelections } from "../../src/generated/contracts.ts";
import { fixtureItem as item } from "../../../../test/support/baseline-fixtures.ts";
import { copies, findingsFixture, selectWrongOwner, stringBytes, unboundReasons } from "../../../../test/support/findings-fixtures.ts";

type Change = (findings: Findings) => void;

// The fixture record with a change, checked against the saved baseline file of the fixture.
function check(change: Change = () => {}) {
  const { baseline, sha256, findings } = findingsFixture();
  const input = structuredClone(findings);
  change(input);
  return { input, outcome: validateFindings(input, { baseline, sha256 }), sha256 };
}

const invalid = (code: FindingsProblemCode, message: string) => ({ status: "invalid" as const, code, message });
const at = (path: string, message: string) => `The findings record is invalid at ${path}: ${message}`;
const over = (path: string, message: string) => `The findings record exceeds a limit at ${path}: ${message}`;
const group = (findings: Findings, index = 0) => item(findings.leakGroups, index);
const proposal = (findings: Findings, index = 0) => item(findings.proposals, index);
const part = (findings: Findings, index = 0) => item(item(findings.splitCandidates).parts, index);
const texts = (count: number, prefix: string) => Array.from({ length: count }, (_, index) => `${prefix}-${index}`);
const row = "src/billing/invoice.ts#Row";
const notFindings = "The file is not a findings record, because it does not have kind: architecture-findings.";

test("a findings record for the saved baseline file is returned unchanged", () => {
  const { input, outcome } = check();
  expect(outcome).toEqual({ status: "valid", findings: input });
});

test("each kind of proposal is accepted with the fields of its kind", () => {
  const reviewed = check();
  expect(reviewed.input.proposals.map(({ kind }) => kind)).toEqual(["use-public", "make-public"]);
  expect(reviewed.outcome.status).toBe("valid");
  const moved = check(selectWrongOwner);
  expect(moved.input.proposals.map(({ kind }) => kind)).toEqual(["change-owner", "make-public"]);
  expect(moved.outcome).toEqual({ status: "valid", findings: moved.input });
});

test("a leak group with the selection leak can name no public member, and a group from other code counts as other", () => {
  const { input, outcome } = check((value) => {
    group(value).publicMember = null;
    value.proposals.splice(0, 1);
    group(value, 2).callerRole = "other";
    value.counts.test.notExplained = 0;
    value.counts.other.notExplained = 1;
  });
  expect(outcome).toEqual({ status: "valid", findings: input });
});

// Each change breaks one check. A row breaks its check and each later check, and the result names the first.
const breakKind: Change = (value) => { Object.assign(value, { kind: "architecture-discovery" }); };
const breakVersion: Change = (value) => { Object.assign(value, { formatVersion: 2 }); };
const breakField: Change = (value) => { group(value).siteCount = 0; };
const breakLimit: Change = (value) => { value.limits = texts(101, "Limit"); };
const breakBinding: Change = (value) => { value.baselineRef = "baseline-002"; };
const breakReference: Change = (value) => { proposal(value).groupRefs = ["comparison-001-leak-9"]; };
test.each<[string, Change[], FindingsProblemCode, string]>([
  ["the kind", [breakKind, breakVersion, breakField, breakLimit, breakBinding, breakReference], "invalid-document",
    "The file is not a findings record, because its kind is architecture-discovery and not architecture-findings."],
  ["the format version", [breakVersion, breakField, breakLimit, breakBinding, breakReference], "unsupported-version",
    "The findings record has format version 2, but only version 1 is supported."],
  ["the fields", [breakField, breakLimit, breakBinding, breakReference], "invalid-document",
    at("leakGroups.0.siteCount", "Too small: expected number to be >=1")],
  ["the limits", [breakLimit, breakBinding, breakReference], "limit-exceeded", over("limits", "The limit is 100 texts in limits.")],
  ["the baseline ID and the digest", [breakBinding, breakReference], "baseline-mismatch",
    "The findings record is for baseline baseline-002, but the saved baseline is baseline-001."],
  ["the references", [breakReference], "invalid-document",
    at("proposals.0.groupRefs.0", "The record has no leak group with the ID comparison-001-leak-9.")],
])("the checks stop at %s", (_name, changes, code, message) => {
  expect(check((value) => { for (const change of changes) change(value); }).outcome).toEqual(invalid(code, message));
});

test.each<[string, unknown, string]>([
  ["a discovery result", { kind: "architecture-discovery", formatVersion: 2 },
    "The file is not a findings record, because its kind is architecture-discovery and not architecture-findings."],
  ["a baseline file", { formatVersion: 1, id: "baseline-001" }, notFindings],
  ["a list", [{ kind: "architecture-findings" }], notFindings],
  ["an empty file", null, notFindings],
])("%s is not a findings record", (_name, input, message) => {
  const { baseline, sha256 } = findingsFixture();
  expect(validateFindings(input, { baseline, sha256 })).toEqual(invalid("invalid-document", message));
});

test("another format version is refused, and a version that is not a number is a wrong field", () => {
  expect(check((value) => { Object.assign(value, { formatVersion: 3 }); }).outcome).toEqual(invalid("unsupported-version",
    "The findings record has format version 3, but only version 1 is supported."));
  expect(check((value) => { Object.assign(value, { formatVersion: "1" }); }).outcome).toEqual(invalid("invalid-document",
    at("formatVersion", "Invalid input: expected 1")));
});

test.each<[string, Change, string]>([
  ["no run reference", (value) => { Reflect.deleteProperty(value, "runRef"); },
    at("runRef", "Invalid input: expected string, received undefined")],
  ["another top-level field", (value) => { Object.assign(value, { notes: [] }); }, 'The findings record is invalid: Unrecognized key: "notes"'],
  ["another field on a site", (value) => { Object.assign(item(group(value).sites), { column: 3 }); },
    at("leakGroups.0.sites.0", 'Unrecognized key: "column"')],
  ["a blank explanation", (value) => { group(value).explanation = " \n"; }, at("leakGroups.0.explanation", "Expected nonblank text.")],
  ["a component ID that is not an ID", (value) => { item(value.components).componentId = "Billing"; },
    at("components.0.componentId", "Expected a lowercase ID with optional hyphens.")],
  ["a digest with capital letters", (value) => { value.baselineDigest = "0123456789ABCDEF".repeat(4); },
    at("baselineDigest", "Expected a SHA-256 of 64 lowercase hexadecimal digits.")],
  ["a leak group without a site", (value) => { group(value).sites = []; }, at("leakGroups.0.sites", "Expected at least one site.")],
  ["a line of 0", (value) => { item(group(value).sites).line = 0; }, at("leakGroups.0.sites.0.line", "Too small: expected number to be >=1")],
  ["a negative count", (value) => { value.coverage.edges.total = -1; }, at("coverage.edges.total", "Too small: expected number to be >=0")],
  ["a count that is not a whole number", (value) => { value.coverage.files.total = 1.5; },
    at("coverage.files.total", "Invalid input: expected int, received number")],
  ["a count above the safe integer range, which is not a limit", (value) => { value.coverage.callSites.total = 2 ** 53; },
    at("coverage.callSites.total", "Too big: expected int to be <=9007199254740991")],
  ["a split candidate with one part", (value) => { item(value.splitCandidates).parts.pop(); },
    at("splitCandidates.0.parts", "Expected at least two parts.")],
  ["a part without a path", (value) => { part(value).paths = []; }, at("splitCandidates.0.parts.0.paths", "Expected at least one path.")],
  ["a proposal without a leak group", (value) => { proposal(value).groupRefs = []; },
    at("proposals.0.groupRefs", "Expected at least one leak group.")],
  ["a selection that a review does not give", (value) => { Object.assign(group(value), { selection: "maybe" }); },
    at("leakGroups.0.selection", 'Invalid option: expected one of "leak"|"interface-too-narrow"|"wrong-owner"|"unclear"|"not-explained"')],
  ["an owner that is not caller or member", (value) => { Object.assign(group(value), { owner: "nobody" }); },
    at("leakGroups.0.owner", 'Invalid option: expected one of "caller"|"member"')],
  // Ticket S4: the unbound call sites of each reason.
  ["five entries in unboundReasons", (value) => { value.coverage.unboundReasons.pop(); },
    at("coverage.unboundReasons", "Expected an entry for each of the six reasons.")],
  ["a reason that the call graph does not give", (value) => { Object.assign(item(value.coverage.unboundReasons), { reason: "eval" }); },
    at("coverage.unboundReasons.0.reason", `Invalid option: expected one of ${unboundReasons.map((reason) => `"${reason}"`).join("|")}`)],
  ["an entry of unboundReasons without sites", (value) => { Reflect.deleteProperty(item(value.coverage.unboundReasons), "sites"); },
    at("coverage.unboundReasons.0.sites", "Invalid input: expected number, received undefined")],
])("a findings record with %s is refused", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});

test.each<[string, Change, string]>([
  ["501 component summaries", (value) => { value.components = copies(item(value.components), 501); },
    over("components", "The limit is 500 component summaries.")],
  ["501 split candidates", (value) => { value.splitCandidates = copies(item(value.splitCandidates), 501); },
    over("splitCandidates", "The limit is 500 split candidates.")],
  ["5,001 leak groups", (value) => { value.leakGroups = copies(group(value), 5_001); }, over("leakGroups", "The limit is 5000 leak groups.")],
  ["5,001 proposals", (value) => { value.proposals = copies(proposal(value), 5_001); }, over("proposals", "The limit is 5000 proposals.")],
  ["101 limit texts", breakLimit, over("limits", "The limit is 100 texts in limits.")],
  ["5,001 unused public members", (value) => { item(value.components).unusedPublicMembers = texts(5_001, "src/billing/invoice.ts#Member"); },
    over("components.0.unusedPublicMembers", "The limit is 5000 unused public members for each component.")],
  ["101 parts", (value) => { item(value.splitCandidates).parts = copies(part(value), 101); },
    over("splitCandidates.0.parts", "The limit is 100 parts for each split candidate.")],
  ["1,001 paths of a part", (value) => { part(value).paths = texts(1_001, "src/reporting/file"); },
    over("splitCandidates.0.parts.0.paths", "The limit is 1000 paths for each part.")],
  ["101 entries in toParts", (value) => { part(value).toParts = copies(item(part(value).toParts), 101); },
    over("splitCandidates.0.parts.0.toParts", "The limit is 100 entries in toParts for each part.")],
  ["501 users of a part", (value) => { part(value).users = copies(item(part(value).users), 501); },
    over("splitCandidates.0.parts.0.users", "The limit is 500 users for each part.")],
  ["101 sites", (value) => { Object.assign(group(value), { siteCount: 101, sites: copies(item(group(value).sites), 101) }); },
    over("leakGroups.0.sites", "The limit is 100 sites for each leak group.")],
  ["5,001 leak groups of a proposal", (value) => { proposal(value).groupRefs = texts(5_001, "comparison-001-leak"); },
    over("proposals.0.groupRefs", "The limit is 5000 leak groups for each proposal.")],
  ["5,001 paths of a proposal", (value) => { proposal(value).paths = texts(5_001, "src/orders/file"); },
    over("proposals.0.paths", "The limit is 5000 paths for each proposal.")],
  ["a text of 16 KiB and one byte", (value) => { group(value).explanation = "é".repeat(8192) + "x"; },
    over("leakGroups.0.explanation", "The UTF-8 text limit is 16384 bytes.")],
  ["a reference of 4 KiB and one byte", (value) => { item(group(value).sites).path = "é".repeat(2048) + "x"; },
    over("leakGroups.0.sites.0.path", "The UTF-8 text limit is 4096 bytes.")],
  ["an ID of 4 KiB and one byte", (value) => { group(value).id = "g".repeat(4097); },
    over("leakGroups.0.id", "The UTF-8 text limit is 4096 bytes.")],
  ["more than 4 MiB of string values", (value) => {
    value.leakGroups = copies(group(value), 300).map((copy) => ({ ...copy, explanation: "x".repeat(16_000) }));
  }, "The text values of the findings record are more than 4194304 UTF-8 bytes (4 MiB) together."],
  ["seven entries in unboundReasons", (value) => { value.coverage.unboundReasons.push({ reason: "computed-member", sites: 0 }); },
    over("coverage.unboundReasons", "The limit is 6 entries in unboundReasons.")],
])("a findings record with %s is refused without dropping records", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("limit-exceeded", message));
});

// The counts of a record whose leak groups are all from production code with the selection leak.
const onlyLeaks = (leak: number): Findings["counts"] => {
  const none: FindingsSelections = { leak: 0, interfaceTooNarrow: 0, wrongOwner: 0, unclear: 0, notExplained: 0 };
  return { production: { ...none, leak }, test: none, other: none };
};

test("exactly 5,000 leak groups, 100 sites, a text of 16 KiB and a reference of 4 KiB are accepted", () => {
  const many = check((value) => {
    value.leakGroups = copies(group(value), 5_000).map((copy, index) => ({ ...copy, id: `comparison-001-leak-${index + 1}` }));
    value.proposals.splice(1, 1);
    value.counts = onlyLeaks(5_000);
  });
  expect(many.outcome.status === "valid" && many.outcome.findings.leakGroups.length).toBe(5_000);
  const full = check((value) => {
    Object.assign(group(value), { siteCount: 100, sites: copies(item(group(value).sites), 100), explanation: "é".repeat(8192) });
    item(group(value).sites).path = "é".repeat(2048);
  });
  expect(full.outcome).toEqual({ status: "valid", findings: full.input });
});

test("exactly 4 MiB of string values are accepted, and one more byte is refused", () => {
  const atBudget = check((value) => {
    // The unused public members of Plugins take the rest of the budget, in references of at most 4 KiB.
    const rest = 4 * 1024 * 1024 - stringBytes(value);
    const sizes = [...Array<number>(Math.floor(rest / 4096)).fill(4096), rest % 4096].filter((size) => size > 0);
    item(value.components, 3).unusedPublicMembers.push(...sizes.map((size) => "x".repeat(size)));
  });
  expect(stringBytes(atBudget.input)).toBe(4 * 1024 * 1024);
  expect(atBudget.outcome.status).toBe("valid");
  const overBudget = check((value) => { Object.assign(value, structuredClone(atBudget.input), { runRef: "run-0010" }); });
  expect(overBudget.outcome).toEqual(invalid("limit-exceeded",
    "The text values of the findings record are more than 4194304 UTF-8 bytes (4 MiB) together."));
});

test("a findings record for another baseline is refused with both IDs or both digests", () => {
  expect(check(breakBinding).outcome).toEqual(invalid("baseline-mismatch",
    "The findings record is for baseline baseline-002, but the saved baseline is baseline-001."));
  const { outcome, sha256 } = check((value) => { value.baselineDigest = "0".repeat(64); });
  expect(outcome).toEqual(invalid("baseline-mismatch", `The findings record is for the baseline file with SHA-256 ${"0".repeat(64)}, ` +
    `but the saved baseline file has SHA-256 ${sha256}.`));
});

const unknown = (path: string) => at(path, "Baseline baseline-001 has no component shipping.");
test.each<[string, Change, string]>([
  ["a summary", (value) => { item(value.components, 3).componentId = "shipping"; }, unknown("components.3.componentId")],
  ["a split candidate", (value) => { item(value.splitCandidates).componentId = "shipping"; }, unknown("splitCandidates.0.componentId")],
  ["a user of a part", (value) => { item(part(value).users).componentId = "shipping"; },
    unknown("splitCandidates.0.parts.0.users.0.componentId")],
  ["the component of a leak group", (value) => { group(value, 2).componentId = "shipping"; }, unknown("leakGroups.2.componentId")],
  ["the caller component of a leak group", (value) => { group(value, 2).callerComponentId = "shipping"; },
    unknown("leakGroups.2.callerComponentId")],
  ["the from of a proposal", (value) => { selectWrongOwner(value); proposal(value).from = "shipping"; }, unknown("proposals.0.from")],
  ["the to of a proposal", (value) => { selectWrongOwner(value); proposal(value).to = "shipping"; }, unknown("proposals.0.to")],
])("a component ID that the baseline does not have is refused in %s", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});

test.each<[string, Change, string]>([
  ["a component of the baseline without a summary", (value) => { value.components.pop(); },
    at("components", "The component plugins of the baseline has no summary.")],
  ["two summaries of one component", (value) => { value.components.push(structuredClone(item(value.components))); },
    at("components.4.componentId", "The component billing has more than one summary.")],
  ["the summaries in another order", (value) => { value.components.reverse(); },
    at("components.0.componentId", "The summary of plugins is not in the order of the baseline, which has billing at this place.")],
  ["two leak groups with one ID", (value) => { group(value, 2).id = group(value, 1).id; },
    at("leakGroups.2.id", "The ID comparison-001-leak-2 is used by more than one leak group.")],
  ["two proposals with one ID", (value) => { proposal(value, 1).id = proposal(value).id; },
    at("proposals.1.id", "The ID comparison-001-proposal-1 is used by more than one proposal.")],
  ["a proposal that names a leak group that the record does not have", (value) => { proposal(value, 1).groupRefs.push("leak-9"); },
    at("proposals.1.groupRefs.1", "The record has no leak group with the ID leak-9.")],
  ["a wrong-owner group without an owner", (value) => { selectWrongOwner(value); group(value).owner = null; },
    at("leakGroups.0.owner", "The leak group has the selection wrong-owner, so owner must not be null.")],
  ["a leak group with an owner", (value) => { group(value).owner = "member"; },
    at("leakGroups.0.owner", "The leak group has the selection leak, so owner must be null.")],
  ["an interface-too-narrow group with a public member", (value) => { group(value, 1).publicMember = "src/billing/invoice.ts#Item"; },
    at("leakGroups.1.publicMember", "The leak group has the selection interface-too-narrow, so publicMember must be null.")],
  ["more type sites than sites", (value) => { group(value).typeSites = 4; },
    at("leakGroups.0.typeSites", "The leak group has 4 type sites, which is more than its siteCount of 3.")],
  ["more listed sites than sites", (value) => { group(value).siteCount = 2; },
    at("leakGroups.0.sites", "The leak group lists 3 sites, which is more than its siteCount of 2.")],
  ["two parts with one name", (value) => { part(value, 1).name = "PDF rendering"; },
    at("splitCandidates.0.parts.1.name", "The split candidate has more than one part with the name PDF rendering.")],
  ["a part that names itself in toParts", (value) => { item(part(value).toParts).part = "PDF rendering"; },
    at("splitCandidates.0.parts.0.toParts.0.part", "No other part of the split candidate has the name PDF rendering.")],
  ["a part that names a part that the candidate does not have", (value) => { item(part(value).toParts).part = "SMS delivery"; },
    at("splitCandidates.0.parts.0.toParts.0.part", "No other part of the split candidate has the name SMS delivery.")],
  ["a part that names another part two times", (value) => { part(value).toParts.push({ part: "email delivery", edges: 0 }); },
    at("splitCandidates.0.parts.0.toParts.1.part", "toParts names the part email delivery more than once.")],
  ["a part that does not name the other part", (value) => { part(value, 1).toParts = []; },
    at("splitCandidates.0.parts.1.toParts", "toParts does not name the other part PDF rendering.")],
  ["a long component ID, which the message shortens", (value) => { group(value).callerComponentId = "a".repeat(300); },
    at("leakGroups.0.callerComponentId", `Baseline baseline-001 has no component ${"a".repeat(200)}....`)],
])("a findings record with %s is refused", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});

const kindRule = (kind: string, field: string, rule: string) => `The proposal has the kind ${kind}, so ${field} must ${rule}.`;
test.each<[string, Change, string]>([
  ["make-public without a member", (value) => { proposal(value, 1).member = null; },
    at("proposals.1.member", kindRule("make-public", "member", "not be null"))],
  ["make-public with a public member", (value) => { proposal(value, 1).publicMember = row; },
    at("proposals.1.publicMember", kindRule("make-public", "publicMember", "be null"))],
  ["make-public with paths", (value) => { proposal(value, 1).paths = ["src/orders/orders.ts"]; },
    at("proposals.1.paths", kindRule("make-public", "paths", "be empty"))],
  ["make-public with a from", (value) => { proposal(value, 1).from = "billing"; }, at("proposals.1.from", kindRule("make-public", "from", "be null"))],
  ["make-public with a to", (value) => { proposal(value, 1).to = "orders"; }, at("proposals.1.to", kindRule("make-public", "to", "be null"))],
  ["change-owner with a member", (value) => { selectWrongOwner(value); proposal(value).member = row; },
    at("proposals.0.member", kindRule("change-owner", "member", "be null"))],
  ["change-owner with a public member", (value) => { selectWrongOwner(value); proposal(value).publicMember = row; },
    at("proposals.0.publicMember", kindRule("change-owner", "publicMember", "be null"))],
  ["change-owner without paths", (value) => { selectWrongOwner(value); proposal(value).paths = []; },
    at("proposals.0.paths", kindRule("change-owner", "paths", "not be empty"))],
  ["change-owner without a from", (value) => { selectWrongOwner(value); proposal(value).from = null; },
    at("proposals.0.from", kindRule("change-owner", "from", "not be null"))],
  ["change-owner without a to", (value) => { selectWrongOwner(value); proposal(value).to = null; },
    at("proposals.0.to", kindRule("change-owner", "to", "not be null"))],
  ["change-owner from a component to the same component", (value) => { selectWrongOwner(value); proposal(value).to = "orders"; },
    at("proposals.0.to", "The proposal has the kind change-owner, so from and to must be different components.")],
  ["use-public without a member", (value) => { proposal(value).member = null; },
    at("proposals.0.member", kindRule("use-public", "member", "not be null"))],
  ["use-public without a public member", (value) => { proposal(value).publicMember = null; },
    at("proposals.0.publicMember", kindRule("use-public", "publicMember", "not be null"))],
  ["use-public with paths", (value) => { proposal(value).paths = ["src/orders/refunds.ts"]; },
    at("proposals.0.paths", kindRule("use-public", "paths", "be empty"))],
  ["use-public with a from", (value) => { proposal(value).from = "orders"; }, at("proposals.0.from", kindRule("use-public", "from", "be null"))],
  ["use-public with a to", (value) => { proposal(value).to = "billing"; }, at("proposals.0.to", kindRule("use-public", "to", "be null"))],
])("the fields of a proposal agree with its kind: %s is refused", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});

test.each<[string, Change, string]>([
  ["production", (value) => { value.counts.production.leak = 2; }, at("counts.production.leak",
    "The count is 2, but the record has 1 leak group with the caller role production and the selection leak.")],
  ["test", (value) => { value.counts.test.notExplained = 0; }, at("counts.test.notExplained",
    "The count is 0, but the record has 1 leak group with the caller role test and the selection not-explained.")],
  ["other", (value) => { value.counts.other.unclear = 1; }, at("counts.other.unclear",
    "The count is 1, but the record has 0 leak groups with the caller role other and the selection unclear.")],
])("counts gives the number of leak groups of each selection for the caller role %s", (_name, change, message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});

// Ticket S4: the unbound call sites of each reason, from unboundCounts of the call graph record.
const reason = (findings: Findings, index: number) => item(findings.coverage.unboundReasons, index);
test("the six reasons with their unbound call sites are accepted, also with no unbound call site", () => {
  const each = check((value) => {
    value.coverage.callSites.unbound = 21;
    value.coverage.unboundReasons = unboundReasons.map((name, index) => ({ reason: name, sites: index + 1 }));
  });
  expect(each.outcome).toEqual({ status: "valid", findings: each.input });
  const none = check((value) => {
    value.coverage.callSites.unbound = 0;
    reason(value, 0).sites = 0;
  });
  expect(none.outcome).toEqual({ status: "valid", findings: none.input });
});

test.each<[string, Change, string]>([
  ["the reasons in another order", (value) => {
    [reason(value, 0).reason, reason(value, 1).reason] = ["computed-callee", "computed-member"];
  }, at("coverage.unboundReasons.0.reason",
    "The reason computed-callee is not in the order of the reasons, which has computed-member at this place.")],
  ["a reason two times", (value) => { reason(value, 5).reason = "untyped-value"; },
    at("coverage.unboundReasons.5.reason", "unboundReasons names the reason untyped-value more than once.")],
  ["more unbound call sites in the reasons than in callSites", (value) => { reason(value, 4).sites = 2; },
    at("coverage.unboundReasons", "The unbound call sites of the reasons are 3 together, but coverage.callSites.unbound is 1.")],
  ["fewer unbound call sites in the reasons than in callSites", (value) => { reason(value, 0).sites = 0; },
    at("coverage.unboundReasons", "The unbound call sites of the reasons are 0 together, but coverage.callSites.unbound is 1.")],
])("unboundReasons has the six reasons one time each, in their order, with the unbound call sites: %s is refused", (_name, change,
  message) => {
  expect(check(change).outcome).toEqual(invalid("invalid-document", message));
});
