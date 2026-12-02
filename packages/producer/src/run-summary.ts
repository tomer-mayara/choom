import type { RunCoverage } from './generated/contracts.ts';
import { list } from './record-checks.ts';

// The summary of a run: the coverage of run.yaml (DB4). Every publisher makes it from
// the records that it selects, and writes it in place of the summary of the earlier
// publisher, so no text keeps a claim that a later publication made obsolete. The summary names
// records by artifact ID and counts records. It does not give the state of a stage,
// because progress in run.yaml has the state of each stage. Choom does not decide which
// question or gap is answered, so the summary gives the record counts of the question
// and gap lists, which keep their history and linked notes. The values come from saved
// records: the summary checks that a list is a list before it counts it.

// The selected records of a run, as a publisher selects them.
export interface SummaryRecords {
  // The selected inventory of the snapshot. The summary counts its regular files.
  readonly inventory: { readonly files?: unknown };
  // The artifact ID of the selected review with the reviewed source ranges: the Stage 1
  // review. In a run of the six stages, from Stage 2 the selected entry analysis.
  readonly reviewRef: string;
  // The artifact ID of the selected record with the questions and gaps of the discovery, and that record.
  readonly issuesRef: string;
  readonly issues: { readonly questions?: unknown; readonly gaps?: unknown };
}

// The records of a complete pass run that its summary names (CR-006, ticket S1): the inventory of Stage 1, the component model,
// and the fixed discovery result and the fixed findings record by their artifact IDs, with their record counts.
export interface PassSummaryRecords {
  readonly inventory: SummaryRecords['inventory'];
  readonly componentModelRef: string;
  readonly discoveryRef: string;
  readonly discovery: { readonly questions: number; readonly gaps: number };
  readonly findingsRef: string;
  readonly findings: { readonly leakGroups: number; readonly splitCandidates: number; readonly proposals: number };
}

// A count and its noun, such as 1 gap or 2 gaps.
const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

// The number of regular files that the inventory lists, as Stage 1 writes it.
function inventoried({ files }: SummaryRecords['inventory']): string {
  const regular = list(files, 'inventory file').filter(file => (file as { kind?: unknown } | null)?.kind === 'file');
  return `${counted(regular.length, 'regular file')} in the selected capture scope.`;
}

export class RunSummary {
  readonly #records: SummaryRecords;

  constructor(records: SummaryRecords) {
    this.#records = records;
  }

  // The summary, with its fields in the order of run.yaml.
  coverage(): RunCoverage {
    return { inventoried: inventoried(this.#records.inventory), inspected: this.#inspected(), recorded: this.#recorded() };
  }

  // In a run of the six stages, the publishers of Stages 4 to 6 also named the selected code mapping here.
  #inspected(): string {
    return `${this.#records.reviewRef}#/reviewedFiles lists the source ranges that the selected review read. Earlier ` +
      'reviews keep their own ranges. Tool reads are not LLM inspection.';
  }

  #recorded(): string {
    const { issuesRef, issues } = this.#records;
    const questions = list(issues.questions, 'question').length;
    const gaps = list(issues.gaps, 'gap').length;
    return `${issuesRef} records ${counted(questions, 'question')} and ${counted(gaps, 'gap')}, with history and linked notes.`;
  }
}

// The summary of a complete pass run, which save finish writes (CR-006, ticket S1). inventoried has the text of Stage 1. The
// workers of the passes read source ranges with read records, so inspected names the file notes of the component model and
// the read records of the other passes. recorded gives the record counts of the fixed discovery result and of the fixed
// findings record.
export class PassRunSummary {
  readonly #records: PassSummaryRecords;

  constructor(records: PassSummaryRecords) {
    this.#records = records;
  }

  // The summary, with its fields in the order of run.yaml.
  coverage(): RunCoverage {
    const { inventory, componentModelRef, discoveryRef, discovery, findingsRef, findings } = this.#records;
    return { inventoried: inventoried(inventory),
      inspected: `${componentModelRef}#/fileNotes lists the production source files that the workers of the component pass read, ` +
        'with their read records. The read records of the interface pass and of the comparison have the other source ranges that a ' +
        'worker read. Tool reads are not LLM inspection.',
      recorded: `${discoveryRef} records ${counted(discovery.questions, 'question')} and ${counted(discovery.gaps, 'gap')}. ` +
        `${findingsRef} records ${counted(findings.leakGroups, 'leak group')}, ${counted(findings.splitCandidates, 'split candidate')} ` +
        `and ${counted(findings.proposals, 'proposal')}.` };
  }
}
