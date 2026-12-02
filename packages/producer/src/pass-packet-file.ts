import { lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { assert } from './record-checks.ts';
import { file } from './stage-6-files.ts';

// The packet file of the check action of an LLM pass (CR-006, tickets C3, C9 and I2), as
// components check PACKET [--all] and interfaces check PACKET [--all] read it. PACKET is an
// absolute path, or a path relative to the current folder. The file is a regular file and
// not a link, with at most 4 MiB of UTF-8 text. The option --all after the path prints each
// problem of the packet (ticket C9). Ticket I2 moved this code from the actions of the
// component pass, so that interfaces check reads its packet in the same way.
// docs/design/app-a/pass-records.md gives the rules.

const maxPacketBytes = 4 * 1024 * 1024;
// The option of check that prints each problem (ticket C9).
export const allOption = '--all';
// UTF-8 text, as the YAML parser reads it. A decode of bytes that are not UTF-8 text fails.
const utf8 = new TextDecoder('utf-8', { fatal: true });

// True when `args` are the arguments of check: the path of the packet, and then the option
// --all (ticket C9). The option is the second argument, and the first argument is a path. A
// packet in a file with the name --all has the path ./--all.
export function acceptsCheck(args: readonly string[]): boolean {
  return args[0] !== allOption && (args.length === 1 || (args.length === 2 && args[1] === allOption));
}

// The UTF-8 text of bytes, or the refusal of bytes that are not UTF-8 text.
export function utf8Text(bytes: Buffer, refusal: string): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new Error(refusal);
  }
}

// The text of the bytes of a packet. `path` names the packet in the refusal of bytes that are not UTF-8 text.
export const packetText = (bytes: Buffer, path: string): string => utf8Text(bytes, `The packet ${path} is not UTF-8 text.`);

// The text of the packet file of check at `path`, absolute or relative to the current folder: a regular file that is not
// a link, with at most 4 MiB of UTF-8 text.
export function packetFileText(path: string): string {
  const absolute = resolve(path);
  const stat = lstatSync(absolute, { throwIfNoEntry: false });
  assert(stat !== undefined && stat.isFile(), `The packet ${path} is not a regular file.`);
  assert(stat.size <= maxPacketBytes, `The packet ${path} is larger than 4 MiB.`);
  // The checked read refuses a file that changes or that a link replaces while the action reads it.
  return packetText(file(realpathSync(dirname(absolute)), basename(absolute), maxPacketBytes), path);
}
