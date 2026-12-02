import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync, rmdirSync,
  type Stats } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { assert, text } from './record-checks.ts';

// The file operations that the pass commands use: bounded reads of canonical regular
// files that check that a file did not change while it was read, new folders, and the
// publication lock. In a run of the six stages, the Stage 6 helper also used this
// module to list, save and remove the files of an action. The six stages are retired
// (CR-006, ticket R1), and those operations went with them.
const maxArtifactBytes = 128 * 1024 * 1024;

export const present = (path: string): boolean => Boolean(lstatSync(path, { throwIfNoEntry: false }));

export function safe(name: unknown): name is string {
  return text(name) && !isAbsolute(name) && !/[\\\u0000-\u001f\u007f]/.test(name) &&
    name.split('/').every(part => part && part !== '.' && part !== '..');
}

function directory(path: string | undefined): string {
  assert(isAbsolute(path ?? '') && lstatSync(path as string).isDirectory() && realpathSync(path as string) === path,
    'Expected a canonical directory: ' + path);
  return path as string;
}

// Opens the canonical regular file `name` below `root` without following links,
// gives its descriptor and its state to `read`, and checks that the file did not
// change before the end of the read.
function readChecked<T>(root: string, name: unknown, read: (fd: number, before: Stats) => T): T {
  assert(safe(name), 'Invalid saved path: ' + name);
  const path = join(root, name);
  const listed = lstatSync(path);
  assert(listed.isFile() && realpathSync(path) === path, 'Expected a canonical regular file: ' + path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = fstatSync(fd);
    assert(before.isFile() && before.dev === listed.dev && before.ino === listed.ino,
      'File changed before opening: ' + path);
    const result = read(fd, before);
    const after = fstatSync(fd);
    const current = lstatSync(path);
    assert(after.size === before.size && after.mtimeMs === before.mtimeMs && after.ctimeMs === before.ctimeMs &&
      current.dev === before.dev && current.ino === before.ino && realpathSync(path) === path,
    'Saved file changed while reading: ' + path);
    return result;
  } finally { closeSync(fd); }
}

// The bytes of a saved file of at most `maxBytes` bytes.
export function file(root: string, name: unknown, maxBytes = maxArtifactBytes): Buffer {
  return readChecked(root, name, (fd, before) => {
    assert(before.size <= maxBytes, 'Saved file exceeds byte limit: ' + name);
    const bytes = Buffer.allocUnsafe(before.size);
    for (let offset = 0; offset < bytes.length;) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, null);
      assert(count > 0, 'Saved file shrank while reading: ' + name);
      offset += count;
    }
    return bytes;
  });
}

// A canonical folder at `path`, which the function makes when it is not present.
export function ensureDirectory(path: string): string {
  if (!present(path)) mkdirSync(path);
  return directory(path);
}

// Runs `invoke` while it holds the publication lock, a folder that only one
// publication can create. A lock that cannot be removed afterwards stays: the
// result or the failure says so.
export function withLock<T extends object>(lockPath: string, invoke: () => T): T {
  try { mkdirSync(lockPath, { mode: 0o700 }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error('Another publication owns the lock or cleanup is pending: ' + lockPath);
    throw error;
  }
  const lock = lstatSync(lockPath);
  let result: T | undefined;
  let failure: Error | undefined;
  try { result = invoke(); } catch (error) { failure = error as Error; }
  let cleanup: string | undefined;
  try {
    const current = lstatSync(lockPath, { throwIfNoEntry: false });
    assert(current?.isDirectory() && current.dev === lock.dev && current.ino === lock.ino, 'Lock identity changed.');
    rmdirSync(lockPath);
  } catch (error) {
    cleanup = 'Publication lock cleanup pending at ' + lockPath + ': ' + (error as Error).message;
  }
  if (failure) throw new Error(failure.message + (cleanup ? ' ' + cleanup : ''));
  if (cleanup) return { ...result, lockCleanup: 'pending', warning: cleanup } as T;
  return result as T;
}
