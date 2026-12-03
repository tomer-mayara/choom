import { sourceExtension } from './record-checks.ts';
import type { InventoryFile } from './stage-1-settings.ts';

// The JavaScript and TypeScript files of the inventory that a pass command reads
// (CR-006), and the rule of the files that it does not read. components collect reads
// them with the parser for the outline, and call-graph collect with the type checker.
// The read action of a pass command (pass-reads.ts) reads any file of the inventory
// with the same rule.
const sourceLimit = 2 * 1024 * 1024;
const byPath = (first: InventoryFile, second: InventoryFile): number =>
  first.path < second.path ? -1 : Number(first.path > second.path);
// UTF-8 text without a byte order mark at the start, as the parser reads a file. A
// decode of bytes that are not UTF-8 text fails.
const utf8 = new TextDecoder('utf-8', { fatal: true });

export class PassSources {
  readonly #bytes: (file: InventoryFile) => Buffer;

  // `bytes` gives the checked bytes of an indexed file.
  constructor(bytes: (file: InventoryFile) => Buffer) {
    this.#bytes = bytes;
  }

  // The regular JavaScript and TypeScript files of the inventory, in the order of their paths.
  files(inventory: readonly InventoryFile[]): InventoryFile[] {
    return inventory.filter(item => item.kind === 'file' && sourceExtension.test(item.path)).sort(byPath);
  }

  // Why the pass does not read a file, or undefined when it reads the file. The bytes
  // of a file that is larger than 2 MiB are not read.
  unread(file: InventoryFile): string | undefined {
    const source = this.#source(file);
    return typeof source === 'string' ? undefined : 'The file ' + source.unread;
  }

  // The text of a file that the pass reads, as the parser reads it: the checked bytes as
  // UTF-8 text without a byte order mark at the start. Refuses another file with one
  // sentence that names its path.
  text(file: InventoryFile): string {
    const source = this.#source(file);
    if (typeof source !== 'string') throw new Error(`The file ${file.path} ${source.unread}`);
    return source;
  }

  // The text of a file, or the end of the sentence that says why the pass does not read it.
  #source(file: InventoryFile): string | { unread: string } {
    if (file.bytes > sourceLimit) return { unread: 'is larger than 2 MiB.' };
    const bytes = this.#bytes(file);
    try {
      return utf8.decode(bytes);
    } catch {
      return { unread: 'is not UTF-8 text.' };
    }
  }
}
