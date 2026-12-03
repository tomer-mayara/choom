import type { z } from "zod";
import { utf8Length } from "./utf8-limits.ts";

// The checks that the fixed records of a baseline file make in the same way: the
// discovery result (discovery-result.ts) and the findings record (findings.ts).
// Each record keeps its own words for the kind, the version and the baseline.

/** The codes of a problem of a fixed record, as validateDiscoveryResult and validateFindings give them. */
export type FixedRecordProblemCode = "unsupported-version" | "invalid-document" | "limit-exceeded" | "baseline-mismatch";

/** A problem that the schema of a fixed record found: a limit, or a field that does not agree with the contract. */
export interface SchemaProblem {
  readonly status: "invalid";
  readonly code: Extract<FixedRecordProblemCode, "invalid-document" | "limit-exceeded">;
  readonly message: string;
}

/** The params of an issue of a limit, so that a reader can tell a limit from a wrong field. */
export const limitParams: Readonly<{ limit: true }> = { limit: true };

const textBudget = 4 * 1024 * 1024;
const shownLength = 200;

/** A value in a message, shortened after 200 characters. */
export function shownValue(value: string): string {
  return value.length > shownLength ? `${value.slice(0, shownLength)}...` : value;
}

/** An own data field of an unchecked value, without running a getter. */
export function ownField(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
}

// All string values of a record, also those of the fields that a reader does not
// use, counted as for the duplication report: the UTF-8 bytes of each value that
// occurs, and no keys. The walk uses a list, so deep data cannot exhaust the call
// stack, and it stops at the budget.
function withinTextBudget(value: unknown): boolean {
  const pending: unknown[] = [value];
  let bytes = 0;
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === "string") bytes += utf8Length(current);
    else if (current !== null && typeof current === "object") for (const child of Object.values(current)) pending.push(child);
    if (bytes > textBudget) return false;
  }
  return true;
}

/** Adds an issue of a limit when the string values of the record `name` are more than 4 MiB of UTF-8 together. */
export function checkTextBudget(record: unknown, context: z.RefinementCtx, name: string): void {
  if (!withinTextBudget(record)) context.addIssue({ code: "custom", params: limitParams,
    message: `The text values of the ${name} are more than ${textBudget} UTF-8 bytes (4 MiB) together.` });
}

// A list that is longer than its limit, or an issue with the params of a limit. A
// number above its maximum is a wrong field, not a limit.
function isLimit(issue: z.core.$ZodIssue | undefined): boolean {
  return (issue?.code === "too_big" && issue.origin === "array") || (issue?.code === "custom" && issue.params?.limit === true);
}

/** The problem of the first issue of the schema of the record `name`, with the path of the field in the message. */
export function schemaProblem(name: string, issue: z.core.$ZodIssue | undefined): SchemaProblem {
  const path = issue?.path.map(String).join(".") ?? "";
  const message = issue?.message ?? `The ${name} does not match its contract.`;
  if (isLimit(issue)) return { status: "invalid", code: "limit-exceeded", message: path ? `The ${name} exceeds a limit at ${path}: ${message}`
    : message };
  return { status: "invalid", code: "invalid-document", message: path ? `The ${name} is invalid at ${path}: ${message}`
    : `The ${name} is invalid: ${message}` };
}
