import { z } from "zod";
import { baselineFileDigestSchema } from "./baseline-decisions.ts";
import { baselineId, baselineText } from "./baseline-statements.ts";
import {
  checkTextBudget, type FixedRecordProblemCode, limitParams, ownField, schemaProblem, shownValue,
} from "./fixed-record-checks.ts";
import type { DiscoveryResult } from "./generated/contracts.ts";
import { utf8Bounded } from "./utf8-limits.ts";

// The part of a fixed discovery result that the viewer reads (CR-004). TypeSpec
// owns the structure (discovery-result.tsp). This schema also checks the UTF-8
// byte limits, the limit of questions and gaps together, the text budget and the
// unique IDs. An issue of a limit is a list that is too long (too_big) or has the
// params `limitParams` (fixed-record-checks.ts).

const recordLimit = 5_000;

const reference = utf8Bounded(baselineText, 4 * 1024, limitParams);
const text = utf8Bounded(baselineText, 16 * 1024, limitParams);
const subjectRefs = z.array(reference).min(1, "Expected at least one subject reference.")
  .max(100, "The limit is 100 subject references for each question or gap.");
const evidenceRefs = z.array(reference).min(1, "Expected at least one evidence reference.");
const records = <Item extends z.ZodType>(item: Item) => z.array(item).max(recordLimit, `The limit is ${recordLimit} questions and gaps together.`);
const question = z.strictObject({ id: reference, subjectRefs, text, evidenceRefs });
const gap = z.strictObject({ id: reference, kind: reference, subjectRefs, reason: text, evidenceRefs });

/** Why a discovery result cannot be shown with a saved baseline. */
export type DiscoveryProblemCode = FixedRecordProblemCode;

/** The saved baseline file that a discovery result must name: the baseline ID and the SHA-256 of the file bytes. */
export interface DiscoveryBaseline {
  readonly baseline: { readonly id: string };
  readonly sha256: string;
}

/** The checked discovery result, or the first problem that the checks found. */
export type DiscoveryCheck =
  | { readonly status: "valid"; readonly result: DiscoveryResult }
  | { readonly status: "invalid"; readonly code: DiscoveryProblemCode; readonly message: string };

function checkRecords(result: Pick<DiscoveryResult, "questions" | "gaps">, context: z.RefinementCtx): void {
  const count = result.questions.length + result.gaps.length;
  if (count > recordLimit) context.addIssue({ code: "custom", params: limitParams,
    message: `The discovery result has ${count} questions and gaps. The limit is ${recordLimit} together.` });
  const ids = new Set<string>();
  for (const key of ["questions", "gaps"] as const) {
    result[key].forEach(({ id }, index) => {
      if (ids.has(id)) context.addIssue({ code: "custom", path: [key, index, "id"],
        message: `The ID ${shownValue(id)} is used more than once. Each question and gap needs its own ID.` });
      ids.add(id);
    });
  }
  // The budget counts all string values of the value, also those of the fields that the viewer does not read.
  checkTextBudget(result, context, "discovery result");
}

export const discoveryResultSchema = z.strictObject({
  formatVersion: z.literal(2),
  kind: z.literal("architecture-discovery"),
  baselineRef: baselineId,
  baselineDigest: baselineFileDigestSchema,
  runRef: z.unknown(),
  entryAnalysisRef: z.unknown(),
  codeMappingRef: z.unknown(),
  dependenciesRef: z.unknown(),
  resourceAccessRef: z.unknown(),
  overview: z.unknown(),
  inspectedPaths: z.unknown(),
  questions: records(question),
  gaps: records(gap),
}).superRefine(checkRecords) satisfies z.ZodType<DiscoveryResult>;

const invalid = (code: DiscoveryProblemCode, message: string): DiscoveryCheck => ({ status: "invalid", code, message });
const notDiscovery = "The file is not a discovery result.";
const reopen = "Open the discovery result of the run that saved this baseline file.";

function kindProblem(kind: unknown): DiscoveryCheck | undefined {
  if (kind === "architecture-discovery") return undefined;
  return invalid("invalid-document", typeof kind === "string"
    ? `${notDiscovery} Its kind is ${shownValue(kind)}; a discovery result has kind: architecture-discovery.`
    : `${notDiscovery} A discovery result has kind: architecture-discovery.`);
}

// Decision D20: version 1 names the baseline by its ID only, and IDs repeat across runs.
function versionProblem(version: unknown): DiscoveryCheck | undefined {
  if (typeof version !== "number" || version === 2) return undefined;
  return invalid("unsupported-version", version === 1 ? "The discovery result has formatVersion: 1. Version 1 gives no " +
    "baseline digest, so the viewer cannot bind it to the open baseline file. Open the version 2 discovery result of a new run."
    : `The discovery result format version ${version} is unsupported. The viewer opens version 2.`);
}

const shapeProblem = (issue: z.core.$ZodIssue | undefined) => schemaProblem("discovery result", issue);

function bindingProblem({ baselineRef, baselineDigest }: DiscoveryResult, { baseline, sha256 }: DiscoveryBaseline): DiscoveryCheck | undefined {
  if (baselineRef !== baseline.id) return invalid("baseline-mismatch", "The discovery result is for baseline " +
    `${shownValue(baselineRef)}, but the open baseline is ${shownValue(baseline.id)}. ${reopen}`);
  if (baselineDigest !== sha256) return invalid("baseline-mismatch", "The discovery result is for the baseline file with " +
    `SHA-256 ${baselineDigest}, but the open baseline file has SHA-256 ${shownValue(sha256)}. ${reopen}`);
  return undefined;
}

// The questions and gaps of any value, with the record rules of the fixed result. The
// other fields are kept, so that the text budget counts them too.
const questionsAndGapsSchema = z.looseObject({ questions: records(question), gaps: records(gap) }).superRefine(checkRecords);

/** The questions and gaps of a discovery are valid, or the first problem that the checks found. */
export type QuestionsAndGapsCheck = { readonly status: "valid" } | Extract<DiscoveryCheck, { status: "invalid" }>;

/**
 * Checks the questions and gaps of a discovery with the rules of
 * validateDiscoveryResult, before the fixed result exists: the exact fields and
 * the limits of each question and gap, at most 5,000 of them together, unique IDs,
 * and at most 4 MiB for all text values of the input. It checks no other field.
 * The producer stages check each question and gap with it where the record enters
 * a run, because later stages keep each question and gap unchanged.
 */
export function validateQuestionsAndGaps(input: unknown): QuestionsAndGapsCheck {
  const parsed = questionsAndGapsSchema.safeParse(input);
  return parsed.success ? { status: "valid" } : shapeProblem(parsed.error.issues[0]);
}

/**
 * Checks a discovery result against one saved baseline file. It reads no file,
 * so the viewer and the producer can both use it. The checks run in this order:
 * the kind, the format version (version 1 has no baseline digest, decision
 * D20), the shape with its limits and unique IDs, and then the baseline ID and
 * the SHA-256 of the baseline file. The result keeps every record in its saved
 * order; a limit refuses the file and never drops a record.
 */
export function validateDiscoveryResult(input: unknown, saved: DiscoveryBaseline): DiscoveryCheck {
  const early = kindProblem(ownField(input, "kind")) ?? versionProblem(ownField(input, "formatVersion"));
  if (early) return early;
  const parsed = discoveryResultSchema.safeParse(input);
  if (!parsed.success) return shapeProblem(parsed.error.issues[0]);
  return bindingProblem(parsed.data, saved) ?? { status: "valid", result: parsed.data };
}
