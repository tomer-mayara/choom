import type { CallGraphSkippedFile } from './generated/contracts.ts';
import { PassSources } from './pass-sources.ts';
import type { InventoryFile } from './stage-1-settings.ts';

// The files that call-graph collect reads (CR-006, tickets G3 and G5): each JavaScript and
// TypeScript file of the inventory, each package.json and pnpm-workspace.yaml of the
// inventory for the packages of the snapshot (call-graph-packages.ts), and each other file
// that the type checker reads, such as a JSON module. The call graph checks each file one
// time with the rule of pass-sources.ts, and it does not read a file that is not UTF-8 text
// or that is larger than 2 MiB. It reads no other file.

// A file that the call graph reads, with its text.
export interface ReadFile { path: string; text: string }

export class CallGraphFiles {
  readonly #inventory: readonly InventoryFile[];
  readonly #reader: PassSources;
  // Why the call graph does not read each file that it checked, by path: undefined for a file that it reads.
  readonly #reasons = new Map<string, string | undefined>();

  // `bytes` gives the checked bytes of an indexed file.
  constructor(inventory: readonly InventoryFile[], bytes: (file: InventoryFile) => Buffer) {
    this.#inventory = inventory;
    this.#reader = new PassSources(bytes);
  }

  // The JavaScript and TypeScript files of the inventory that the call graph reads, in path order.
  scope(): InventoryFile[] {
    return this.#reader.files(this.#inventory).filter(file => this.unread(file) === undefined);
  }

  // Why the call graph does not read a file, or undefined when it reads the file.
  unread(file: InventoryFile): string | undefined {
    if (!this.#reasons.has(file.path)) this.#reasons.set(file.path, this.#reader.unread(file));
    return this.#reasons.get(file.path);
  }

  // The text of each regular file of the inventory whose path `select` accepts and that the call graph reads, in the
  // order of the inventory. The call graph checks a file that `select` accepts, so a file that it does not read is in skipped.
  texts(select: (path: string) => boolean): ReadFile[] {
    return this.#inventory.filter(file => file.kind === 'file' && select(file.path) && this.unread(file) === undefined)
      .map(file => ({ path: file.path, text: this.#reader.text(file) }));
  }

  // The files that the call graph checked and did not read, in path order.
  skipped(): CallGraphSkippedFile[] {
    return [...this.#reasons].flatMap(([path, reason]) => reason === undefined ? [] : [{ path, reason }])
      .sort((first, second) => first.path < second.path ? -1 : Number(first.path > second.path));
  }
}
