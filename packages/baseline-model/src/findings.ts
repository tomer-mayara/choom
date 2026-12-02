import { z } from "zod";
import { baselineFileDigestSchema } from "./baseline-decisions.ts";
import { baselineId, baselineText } from "./baseline-statements.ts";
import {
  checkTextBudget, type FixedRecordProblemCode, limitParams, ownField, schemaProblem, shownValue,
} from "./fixed-record-checks.ts";
import type {
  Findings, FindingsProposal, FindingsSelection, FindingsSelections, FindingsSplitCandidate,
} from "./generated/contracts.ts";
import { utf8Bounded } from "./utf8-limits.ts";

// The fixed findings record of a pass run (CR-006, ticket S1). TypeSpec owns the
// structure (findings.tsp). This schema also checks the UTF-8 byte limits and the
// text budget. The rules of the references need the baseline, so validateFindings
// checks them after the schema and the baseline binding (baseline.md).

const reference = utf8Bounded(baselineText, 4 * 1024, limitParams);
const text = utf8Bounded(baselineText, 16 * 1024, limitParams);
const count = z.int().min(0);
const callerRoles = ["production", "test", "other"] as const;
const selections = ["leak", "interface-too-narrow", "wrong-owner", "unclear", "not-explained"] as const;
// The reasons of an unbound call site, in the order of the call graph record (ticket S4).
const unboundReasons = ["computed-member", "computed-callee", "untyped-value", "unresolved-type", "unknown-member",
  "unresolved-import"] as const;
// A list of at most `max` items. A longer list exceeds a limit of the file.
const list = <Item extends z.ZodType>(item: Item, max: number, items: string) => z.array(item).max(max, `The limit is ${max} ${items}.`);
const byRole = <Value extends z.ZodType>(value: Value) => z.strictObject({ production: value, test: value, other: value });
const callSites = z.strictObject({ total: count, unbound: count });
const roleCounts = byRole(z.strictObject({ groups: count, sites: count, typeSites: count }));

const component = z.strictObject({
  componentId: baselineId, leaky: z.boolean(), leaksIn: roleCounts, leaksOut: roleCounts, usesIn: roleCounts, publicMembers: count,
  unusedPublicMembers: list(reference, 5000, "unused public members for each component"), callSites,
});
const part = z.strictObject({
  name: text, paths: list(reference, 1000, "paths for each part").min(1, "Expected at least one path."), files: count,
  internalEdges: count, toParts: list(z.strictObject({ part: text, edges: count }), 100, "entries in toParts for each part"),
  toRest: count, fromRest: count, users: list(z.strictObject({ componentId: baselineId, edges: count }), 500, "users for each part"),
  otherUses: count, unownedUses: count,
});
const splitCandidate = z.strictObject({
  componentId: baselineId, reason: text, restFiles: count,
  parts: list(part, 100, "parts for each split candidate").min(2, "Expected at least two parts."),
});
const site = z.strictObject({ path: reference, line: z.int().min(1), kind: z.enum(["call", "new", "jsx", "type", "value"]) });
const leakGroup = z.strictObject({
  id: reference, componentId: baselineId, member: reference, classReason: text, callerComponentId: baselineId,
  callerRole: z.enum(callerRoles), siteCount: z.int().min(1), typeSites: count,
  sites: list(site, 100, "sites for each leak group").min(1, "Expected at least one site."), selection: z.enum(selections),
  explanation: text, owner: z.enum(["caller", "member"]).nullable(), publicMember: reference.nullable(),
});
const proposal = z.strictObject({
  id: reference, kind: z.enum(["make-public", "change-owner", "use-public"]),
  groupRefs: list(reference, 5000, "leak groups for each proposal").min(1, "Expected at least one leak group."),
  member: reference.nullable(), publicMember: reference.nullable(), paths: list(reference, 5000, "paths for each proposal"),
  from: baselineId.nullable(), to: baselineId.nullable(),
});

export const findingsSchema = z.strictObject({
  formatVersion: z.literal(1),
  kind: z.literal("architecture-findings"),
  runRef: reference,
  baselineRef: baselineId,
  baselineDigest: baselineFileDigestSchema,
  records: z.strictObject({
    componentModel: reference, interfaceModel: reference, callGraph: reference, comparison: reference, leakReview: reference,
  }),
  coverage: z.strictObject({
    callSites,
    unboundReasons: list(z.strictObject({ reason: z.enum(unboundReasons), sites: count }), unboundReasons.length,
      "entries in unboundReasons").min(unboundReasons.length, "Expected an entry for each of the six reasons."),
    edges: z.strictObject({
      total: count, sameOwner: count, publicUses: count, leaks: count, unclassified: count, unowned: count, omitted: count,
    }),
    files: z.strictObject({ total: count, withoutOwner: count }),
    members: z.strictObject({ public: count, internal: count, unknown: count }),
  }),
  components: list(component, 500, "component summaries"),
  splitCandidates: list(splitCandidate, 500, "split candidates"),
  leakGroups: list(leakGroup, 5000, "leak groups"),
  proposals: list(proposal, 5000, "proposals"),
  counts: byRole(z.strictObject({ leak: count, interfaceTooNarrow: count, wrongOwner: count, unclear: count, notExplained: count })),
  limits: list(text, 100, "texts in limits"),
}).superRefine((findings, context) => checkTextBudget(findings, context, "findings record")) satisfies z.ZodType<Findings>;

/** Why a findings record cannot be used with a saved baseline. */
export type FindingsProblemCode = FixedRecordProblemCode;

/**
 * The saved baseline file that a findings record must name: the baseline ID with
 * the IDs of its components in their order, and the SHA-256 of the file bytes.
 */
export interface FindingsBaseline {
  readonly baseline: { readonly id: string; readonly components: readonly { readonly id: string }[] };
  readonly sha256: string;
}

/** The checked findings record, or the first problem that the checks found. */
export type FindingsCheck =
  | { readonly status: "valid"; readonly findings: Findings }
  | { readonly status: "invalid"; readonly code: FindingsProblemCode; readonly message: string };

// A broken rule of the references: the place, as a path of fields and indexes, and one sentence.
interface ReferenceProblem { readonly path: string; readonly message: string }

// The fields that each kind of proposal has: true for a value, or one or more paths;
// false for null, or an empty list of paths.
const proposalFields = ["member", "publicMember", "paths", "from", "to"] as const;
const kindFields: Readonly<Record<FindingsProposal["kind"], Readonly<Record<(typeof proposalFields)[number], boolean>>>> = {
  "make-public": { member: true, publicMember: false, paths: false, from: false, to: false },
  "change-owner": { member: false, publicMember: false, paths: true, from: true, to: true },
  "use-public": { member: true, publicMember: true, paths: false, from: false, to: false },
};
// The field of each selection in the counts of a caller role.
const countFields: Readonly<Record<FindingsSelection, keyof FindingsSelections>> = { leak: "leak",
  "interface-too-narrow": "interfaceTooNarrow", "wrong-owner": "wrongOwner", unclear: "unclear", "not-explained": "notExplained" };

// The first value that an earlier value repeats, with its index.
function firstRepeated(values: readonly string[]): { readonly index: number; readonly value: string } | undefined {
  const seen = new Set<string>();
  for (const [index, value] of values.entries()) {
    if (seen.has(value)) return { index, value };
    seen.add(value);
  }
  return undefined;
}

/**
 * The rules of the references of a findings record that has the shape of the
 * contract and names the saved baseline. firstProblem checks the rules in the
 * order of baseline.md, and each rule in the order of the record.
 */
class FindingsReferences {
  private readonly findings: Findings;
  private readonly baseline: FindingsBaseline["baseline"];
  private readonly componentIds: ReadonlySet<string>;

  constructor(findings: Findings, baseline: FindingsBaseline["baseline"]) {
    this.findings = findings;
    this.baseline = baseline;
    this.componentIds = new Set(baseline.components.map(({ id }) => id));
  }

  /** The first rule that the record breaks, or undefined when it keeps each rule. */
  firstProblem(): ReferenceProblem | undefined {
    return this.unknownComponent() ?? this.summaryProblem() ?? this.repeatedId() ?? this.unknownGroup() ?? this.proposalProblem()
      ?? this.reviewProblem() ?? this.siteProblem() ?? this.partProblem() ?? this.countProblem() ?? this.reasonProblem();
  }

  // Each component ID of the record with its place, in the order of the record.
  private *componentRefs(): Generator<readonly [path: string, id: string]> {
    const { components, splitCandidates, leakGroups, proposals } = this.findings;
    for (const [index, { componentId }] of components.entries()) yield [`components.${index}.componentId`, componentId];
    for (const [index, { componentId, parts }] of splitCandidates.entries()) {
      yield [`splitCandidates.${index}.componentId`, componentId];
      for (const [partIndex, { users }] of parts.entries()) {
        for (const [userIndex, user] of users.entries())
          yield [`splitCandidates.${index}.parts.${partIndex}.users.${userIndex}.componentId`, user.componentId];
      }
    }
    for (const [index, { componentId, callerComponentId }] of leakGroups.entries()) {
      yield [`leakGroups.${index}.componentId`, componentId];
      yield [`leakGroups.${index}.callerComponentId`, callerComponentId];
    }
    for (const [index, { from, to }] of proposals.entries()) {
      if (from !== null) yield [`proposals.${index}.from`, from];
      if (to !== null) yield [`proposals.${index}.to`, to];
    }
  }

  // Each component ID of the record is a component of the baseline.
  private unknownComponent(): ReferenceProblem | undefined {
    for (const [path, id] of this.componentRefs()) {
      if (!this.componentIds.has(id)) return { path, message: `Baseline ${shownValue(this.baseline.id)} has no component ${shownValue(id)}.` };
    }
    return undefined;
  }

  // Each component of the baseline has one summary, in the order of the baseline.
  private summaryProblem(): ReferenceProblem | undefined {
    const summaries = this.findings.components.map(({ componentId }) => componentId);
    const repeated = firstRepeated(summaries);
    if (repeated) return { path: `components.${repeated.index}.componentId`,
      message: `The component ${shownValue(repeated.value)} has more than one summary.` };
    const summarized = new Set(summaries);
    const missing = this.baseline.components.find(({ id }) => !summarized.has(id));
    if (missing) return { path: "components", message: `The component ${shownValue(missing.id)} of the baseline has no summary.` };
    for (const [index, id] of summaries.entries()) {
      const expected = this.baseline.components[index]?.id;
      if (expected !== undefined && id !== expected) return { path: `components.${index}.componentId`, message:
        `The summary of ${shownValue(id)} is not in the order of the baseline, which has ${shownValue(expected)} at this place.` };
    }
    return undefined;
  }

  // The IDs of the leak groups are unique, and so are the IDs of the proposals.
  private repeatedId(): ReferenceProblem | undefined {
    for (const [field, record] of [["leakGroups", "leak group"], ["proposals", "proposal"]] as const) {
      const repeated = firstRepeated(this.findings[field].map(({ id }) => id));
      if (repeated) return { path: `${field}.${repeated.index}.id`,
        message: `The ID ${shownValue(repeated.value)} is used by more than one ${record}.` };
    }
    return undefined;
  }

  // A proposal names leak groups of the record.
  private unknownGroup(): ReferenceProblem | undefined {
    const groups = new Set(this.findings.leakGroups.map(({ id }) => id));
    for (const [index, { groupRefs }] of this.findings.proposals.entries()) {
      for (const [refIndex, ref] of groupRefs.entries()) {
        if (!groups.has(ref)) return { path: `proposals.${index}.groupRefs.${refIndex}`,
          message: `The record has no leak group with the ID ${shownValue(ref)}.` };
      }
    }
    return undefined;
  }

  // The fields of a proposal agree with its kind, and a change of owner moves files to another component.
  private proposalProblem(): ReferenceProblem | undefined {
    for (const [index, proposal] of this.findings.proposals.entries()) {
      const problem = this.proposalFieldProblem(proposal, `proposals.${index}`);
      if (problem) return problem;
    }
    return undefined;
  }

  private proposalFieldProblem(proposal: FindingsProposal, place: string): ReferenceProblem | undefined {
    const expected = kindFields[proposal.kind];
    for (const field of proposalFields) {
      const value = proposal[field];
      if ((Array.isArray(value) ? value.length > 0 : value !== null) === expected[field]) continue;
      const rule = `${expected[field] ? "not " : ""}be ${field === "paths" ? "empty" : "null"}`;
      return { path: `${place}.${field}`, message: `The proposal has the kind ${proposal.kind}, so ${field} must ${rule}.` };
    }
    if (proposal.kind !== "change-owner" || proposal.from !== proposal.to) return undefined;
    return { path: `${place}.to`, message: "The proposal has the kind change-owner, so from and to must be different components." };
  }

  // Only a group with the selection wrong-owner has an owner, and each such group has one.
  // Only a group with the selection leak can have a public member.
  private reviewProblem(): ReferenceProblem | undefined {
    for (const [index, { selection, owner, publicMember }] of this.findings.leakGroups.entries()) {
      if ((selection === "wrong-owner") !== (owner !== null)) return { path: `leakGroups.${index}.owner`,
        message: `The leak group has the selection ${selection}, so owner must ${owner === null ? "not " : ""}be null.` };
      if (selection !== "leak" && publicMember !== null) return { path: `leakGroups.${index}.publicMember`,
        message: `The leak group has the selection ${selection}, so publicMember must be null.` };
    }
    return undefined;
  }

  // A leak group has typeSites and sites of at most its siteCount.
  private siteProblem(): ReferenceProblem | undefined {
    for (const [index, { siteCount, typeSites, sites }] of this.findings.leakGroups.entries()) {
      if (typeSites > siteCount) return { path: `leakGroups.${index}.typeSites`,
        message: `The leak group has ${typeSites} type sites, which is more than its siteCount of ${siteCount}.` };
      if (sites.length > siteCount) return { path: `leakGroups.${index}.sites`,
        message: `The leak group lists ${sites.length} sites, which is more than its siteCount of ${siteCount}.` };
    }
    return undefined;
  }

  // Each part of a split candidate has its own name, and toParts names each other part of the candidate one time.
  private partProblem(): ReferenceProblem | undefined {
    for (const [index, candidate] of this.findings.splitCandidates.entries()) {
      const problem = this.candidateProblem(candidate, `splitCandidates.${index}`);
      if (problem) return problem;
    }
    return undefined;
  }

  private candidateProblem({ parts }: FindingsSplitCandidate, place: string): ReferenceProblem | undefined {
    const names = parts.map(({ name }) => name);
    const repeated = firstRepeated(names);
    if (repeated) return { path: `${place}.parts.${repeated.index}.name`,
      message: `The split candidate has more than one part with the name ${shownValue(repeated.value)}.` };
    for (const [index, { name, toParts }] of parts.entries()) {
      const problem = this.toPartsProblem(names.filter((other) => other !== name), toParts.map(({ part }) => part),
        `${place}.parts.${index}.toParts`);
      if (problem) return problem;
    }
    return undefined;
  }

  private toPartsProblem(others: readonly string[], named: readonly string[], place: string): ReferenceProblem | undefined {
    const seen = new Set<string>();
    for (const [index, name] of named.entries()) {
      if (!others.includes(name)) return { path: `${place}.${index}.part`,
        message: `No other part of the split candidate has the name ${shownValue(name)}.` };
      if (seen.has(name)) return { path: `${place}.${index}.part`, message: `toParts names the part ${shownValue(name)} more than once.` };
      seen.add(name);
    }
    const missing = others.find((name) => !seen.has(name));
    return missing === undefined ? undefined : { path: place, message: `toParts does not name the other part ${shownValue(missing)}.` };
  }

  // counts has, for each caller role, the number of leak groups of each selection.
  private countProblem(): ReferenceProblem | undefined {
    const groups = new Map<string, number>();
    for (const { callerRole, selection } of this.findings.leakGroups)
      groups.set(`${callerRole} ${selection}`, (groups.get(`${callerRole} ${selection}`) ?? 0) + 1);
    for (const role of callerRoles) {
      for (const selection of selections) {
        const [field, actual] = [countFields[selection], groups.get(`${role} ${selection}`) ?? 0];
        const given = this.findings.counts[role][field];
        if (given !== actual) return { path: `counts.${role}.${field}`, message: `The count is ${given}, but the record has ${actual} ` +
          `leak ${actual === 1 ? "group" : "groups"} with the caller role ${role} and the selection ${selection}.` };
      }
    }
    return undefined;
  }

  // coverage.unboundReasons has the six reasons of the call graph, each one time and in their order, and their sites together are
  // coverage.callSites.unbound (ticket S4). The schema gives it six entries. A sum above the largest safe integer is never equal
  // to a safe count, so the sum needs no big integer.
  private reasonProblem(): ReferenceProblem | undefined {
    const { unboundReasons: entries, callSites } = this.findings.coverage;
    const repeated = firstRepeated(entries.map(({ reason }) => reason));
    if (repeated) return { path: `coverage.unboundReasons.${repeated.index}.reason`,
      message: `unboundReasons names the reason ${repeated.value} more than once.` };
    for (const [index, { reason }] of entries.entries()) {
      const expected = unboundReasons[index];
      if (expected !== undefined && reason !== expected) return { path: `coverage.unboundReasons.${index}.reason`,
        message: `The reason ${reason} is not in the order of the reasons, which has ${expected} at this place.` };
    }
    const sites = entries.reduce((sum, entry) => sum + entry.sites, 0);
    return sites === callSites.unbound ? undefined : { path: "coverage.unboundReasons",
      message: `The unbound call sites of the reasons are ${sites} together, but coverage.callSites.unbound is ${callSites.unbound}.` };
  }
}

const invalid = (code: FindingsProblemCode, message: string): FindingsCheck => ({ status: "invalid", code, message });
const findingsKind = "architecture-findings";

function kindProblem(kind: unknown): FindingsCheck | undefined {
  if (kind === findingsKind) return undefined;
  return invalid("invalid-document", typeof kind === "string"
    ? `The file is not a findings record, because its kind is ${shownValue(kind)} and not ${findingsKind}.`
    : `The file is not a findings record, because it does not have kind: ${findingsKind}.`);
}

function versionProblem(version: unknown): FindingsCheck | undefined {
  if (typeof version !== "number" || version === 1) return undefined;
  return invalid("unsupported-version", `The findings record has format version ${version}, but only version 1 is supported.`);
}

function bindingProblem({ baselineRef, baselineDigest }: Findings, { baseline, sha256 }: FindingsBaseline): FindingsCheck | undefined {
  if (baselineRef !== baseline.id) return invalid("baseline-mismatch",
    `The findings record is for baseline ${shownValue(baselineRef)}, but the saved baseline is ${shownValue(baseline.id)}.`);
  if (baselineDigest !== sha256) return invalid("baseline-mismatch", "The findings record is for the baseline file with " +
    `SHA-256 ${baselineDigest}, but the saved baseline file has SHA-256 ${shownValue(sha256)}.`);
  return undefined;
}

/**
 * Checks a findings record against one saved baseline file. It reads no file, so
 * the producer and a later reader of the viewer can both use it. The checks run in
 * this order: the kind, the format version, the shape with its limits, the
 * baseline ID and the SHA-256 of the baseline file, and then the rules of the
 * references (baseline.md). The result is the record unchanged, or the first
 * problem; a limit refuses the file and never drops a record.
 */
export function validateFindings(input: unknown, saved: FindingsBaseline): FindingsCheck {
  const early = kindProblem(ownField(input, "kind")) ?? versionProblem(ownField(input, "formatVersion"));
  if (early) return early;
  const parsed = findingsSchema.safeParse(input);
  if (!parsed.success) return schemaProblem("findings record", parsed.error.issues[0]);
  const binding = bindingProblem(parsed.data, saved);
  if (binding) return binding;
  const problem = new FindingsReferences(parsed.data, saved.baseline).firstProblem();
  return problem ? invalid("invalid-document", `The findings record is invalid at ${problem.path}: ${problem.message}`)
    : { status: "valid", findings: parsed.data };
}
