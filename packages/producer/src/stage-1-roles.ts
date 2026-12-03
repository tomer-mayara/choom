import { assert, type Fields, object, text } from './record-checks.ts';

// The role records of the Stage 1 review, the rule of a run for the roles of its
// files. The scope list of the component pass (CR-006) uses this rule, as the behavior
// entry candidates of the retired Stage 4 did. A role record selects a file when its selector is
// the exact path of the file, or a folder that holds the file, as the Stage 1 cookbook
// asks for exact file and directory selectors. The selector of a folder can end with
// /. A selector is text and not a pattern: src/*.ts selects only a file whose path is
// src/*.ts. A record without a text selector or without a list of roles selects no file.
// Stage 1 finish refuses a role record whose selector selects no file of the inventory
// (CR-006, ticket D2).

// Stage 1 finish registers the review that holds the role records of the run with this ID.
export const stageOneReviewRef = 'review-001';

// A role record that selects a file: its reference in the review, such as
// review-001#/roles/3, and the text entries of its roles, in the order of the record.
export interface SelectingRecord { roleRef: string; roles: string[] }

interface RoleRecord extends SelectingRecord {
  // The place of the record in the list of the review, from 0.
  index: number;
  selector: string;
  // The selector as a folder, with one final /.
  folder: string;
}

// The form of a selector, which the refusal of a selector that selects no file gives.
const selectorForm = 'A selector is the exact path of a file or of a folder, such as lib/ or lib. It is text, not a pattern.';
// True when the record selects the file at `path`.
const selects = ({ selector, folder }: RoleRecord, path: string): boolean => path === selector || path.startsWith(folder);

export class StageOneRoles {
  readonly #records: RoleRecord[];

  // `review` is the parsed Stage 1 review, and `reviewRef` its artifact ID in run.yaml.
  constructor(review: Fields, reviewRef: string) {
    this.#records = (Array.isArray(review.roles) ? review.roles as unknown[] : []).flatMap((record, index) => {
      const { selector, roles } = object(record) ? record : {};
      if (!text(selector) || !Array.isArray(roles)) return [];
      return [{ roleRef: reviewRef + '#/roles/' + index, roles: roles.filter(text), index, selector,
        folder: selector.endsWith('/') ? selector : selector + '/' }];
    });
  }

  // The role records that select the file at `path`, in the order of the review.
  of(path: string): SelectingRecord[] {
    return this.#records.filter(record => selects(record, path)).map(({ roleRef, roles }) => ({ roleRef, roles }));
  }

  // Refuses the first role record whose selector selects no file of `paths`, the files of the inventory (ticket D2). The
  // sentence names the selector, the number of the record in the review from 1, and the form of a selector.
  refuseUnselected(paths: readonly string[]): void {
    for (const record of this.#records) assert(paths.some(path => selects(record, path)),
      `The selector ${record.selector} of the role record ${record.index + 1} selects no file of the inventory. ${selectorForm}`);
  }
}
