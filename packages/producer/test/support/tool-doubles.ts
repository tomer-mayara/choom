import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// The Stage 1 capture runs rsync. This helper puts a Python test double for it on a
// PATH, so Stage 1 can run without rsync. See doubles/rsync.py.
const doubles = fileURLToPath(new URL("./doubles/", import.meta.url));

// Returns a PATH that finds the rsync double before any real program.
export function pathWithDoubles(scratch: string): string {
  const bin = join(scratch, "doubles-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "rsync"), `#!/bin/sh\nexec python3 '${join(doubles, "rsync.py")}' "$@"\n`, { mode: 0o755 });
  return `${bin}:${process.env.PATH ?? ""}`;
}
