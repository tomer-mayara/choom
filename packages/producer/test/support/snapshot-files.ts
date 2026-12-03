import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import type * as TsMorph from "ts-morph";
import { virtualRoot } from "../../src/snapshot-project.ts";
import type { SnapshotFiles } from "../../src/stage-1-settings.ts";

// The files of a snapshot of a pass test: a text, bytes, or only the size of a file that the code must not read.
export type PassFiles = Record<string, string | Buffer | number>;
// A saved snapshot of a pass test, and the reader of the bytes of an indexed file.
interface SavedSnapshot { snapshot: SnapshotFiles; bytes(file: { path: string }): Buffer }

const sha256 = (text: string | Buffer): string => createHash("sha256").update(text).digest("hex");

// Saves the files of a pass test in the snapshot folder of the scratch folder (CR-006). A file
// with only a size is not saved: its digest is zeros, and a read of it fails with a sentence
// that names its path, so that a test sees that the builder read a file that it must not read.
export function savedSnapshot(scratch: string, files: PassFiles): SavedSnapshot {
  const snapshotRoot = join(scratch, "snapshot");
  const inventory = Object.entries(files).map(([path, content]) => {
    if (typeof content === "number") return { path, kind: "file", bytes: content, sha256: "0".repeat(64) };
    mkdirSync(dirname(join(snapshotRoot, path)), { recursive: true });
    writeFileSync(join(snapshotRoot, path), content);
    return { path, kind: "file", bytes: Buffer.byteLength(content), sha256: sha256(content) };
  });
  const bytes = (file: { path: string }): Buffer => {
    if (typeof files[file.path] === "number") throw new Error("The builder read " + file.path);
    return readFileSync(join(snapshotRoot, file.path));
  };
  return { snapshot: { files: inventory, snapshotRoot }, bytes };
}

// Parses the saved bytes of one snapshot file as the syntax reader of the snapshot
// project parses the file: as UTF-8 text, without compiler settings, below the virtual
// root. A test parses a file in memory with it, with no snapshot folder. Bytes that are
// not UTF-8 text stop the parse.
export function parseSnapshotText(path: string, bytes: Buffer, tools: typeof TsMorph): TsMorph.ts.SourceFile {
  const virtual = posix.join(virtualRoot, path);
  const memory = new tools.InMemoryFileSystemHost();
  memory.writeFileSync(virtual, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  return new tools.Project({ fileSystem: memory, compilerOptions: {} }).addSourceFileAtPath(virtual).compilerNode;
}
