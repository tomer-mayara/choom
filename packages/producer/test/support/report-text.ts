import { readFileSync } from "node:fs";

// The parts of the text of a report of a pass run (CR-006, ticket S3), for the tests of the
// report and the scenario of ticket S3: the report of the seeded repository, the blocks of the
// text, the blocks under a heading and one line of a block. docs/design/app-a/pass-records.md
// gives the blocks of the report. This module does not load the test runner.

// The report of the seeded repository of the tests, fixed-report.md, with the SHA-256 of the file of the fixed baseline and the
// inventory digest of the run in the place of the two marks. These two values change with each run.
export function seededReport({ baseline, inventory }: { baseline: string; inventory: string }): string {
  return readFileSync(new URL("../fixtures/passes/fixed-report.md", import.meta.url), "utf8").replace("<baseline SHA-256>", baseline)
    .replace("<inventory digest>", inventory);
}

// The blocks of a report: one empty line is between two blocks, and the report ends with one line feed.
export const blocks = (text: string): string[] => text.replace(/\n$/, "").split("\n\n");

// The blocks under a heading, with the heading, up to the next heading of the same level or of a higher level.
export function under(text: string, heading: string): string[] {
  const all = blocks(text);
  const start = all.indexOf(heading);
  const level = heading.indexOf(" ");
  const end = all.findIndex((block, index) => index > start && /^#+ /.test(block) && block.indexOf(" ") <= level);
  return start < 0 ? [] : all.slice(start, end < 0 ? undefined : end);
}

// The line of a block that starts with `start`.
export const line = (block: string | undefined, start: string): string | undefined =>
  block?.split("\n").find((item) => item.startsWith(start));
