import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { assert } from './record-checks.ts';

// The bounded read and the path check that the pass commands and the text search
// use, with the records of the inventory and of a registered artifact. In a run of
// the six stages, a Stage 3 action also checked its inputs in this module: the
// working drafts after Stage 2, the registered artifacts, the inventory of the saved
// snapshot and the selected entry analysis with its plan and Knip runs. The six
// stages are retired (CR-006, ticket R1), and those checks went with them.
export interface IndexedFile { path: string; kind: string; bytes: number; sha256: string }
export interface RegisteredArtifact { path: string; ref: string; bytes: Buffer }

export function safePath(path: unknown): path is string {
  return typeof path === 'string' && !/[\\\u0000-\u001f\u007f]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..');
}

export function read(path: string): Buffer {
  assert(lstatSync(path).isFile() && realpathSync(path) === path, 'Expected a canonical regular file: ' + path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    assert(fstatSync(fd).isFile(), 'Expected a regular file: ' + path);
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}
