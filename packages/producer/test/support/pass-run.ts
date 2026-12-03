import { createHash } from "node:crypto";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse, stringify } from "yaml";
import { seededRepository } from "../fixtures/passes/seeded-repository.ts";
import { type CommandResult, runCli } from "./commands.ts";
import { folderState } from "./producer-record.ts";
import { newStageOneRun, reviewPacket, settingsAndExcerpt, stageOne, type StageOneRun, startAndCapture, writeReview }
  from "./stage-1-run.ts";

type Json = Record<string, unknown>;

// A pass run (CR-006) and the actions of the pass commands on it. Stage 1 runs
// through the command line, as the step-1 cookbook does. The capture uses the rsync
// test double. Each pass ticket reuses these helpers.

// A pass run of the target before Stage 1 start. A test can add files to
// run.target first, such as bytes that are not UTF-8 text. A run without
// CHOOM_WORKFLOW is a pass run (ticket D1). This helper sets the value passes, which
// stays valid (ticket R1).
export function newPassRun(scratch: string, target: Record<string, string> = seededRepository): StageOneRun {
  const run = newStageOneRun(scratch, target);
  run.env.CHOOM_WORKFLOW = "passes";
  return run;
}

// The usage of the components command, which it prints for an unknown action or wrong arguments. Since ticket C9, the
// usage names the option --all of components check.
export const componentsUsage = "Use components start, components collect, components read PATH [FIRST LAST], " +
  "components search TEXT [--pattern], components check PACKET [--all], components finish FOLDER, or components verify.";
// The usage of the interfaces command. Since ticket I2, the usage names the read actions and check, and since ticket I4
// finish and verify.
export const interfacesUsage = "Use interfaces start, interfaces collect, interfaces read PATH [FIRST LAST], " +
  "interfaces search TEXT [--pattern], interfaces check PACKET [--all], interfaces finish FOLDER, or interfaces verify.";
// The usage of the call-graph command. Since ticket G6, the usage names finish and verify.
export const callGraphUsage = "Use call-graph start, call-graph collect, call-graph finish, or call-graph verify.";
// The usage of the comparison command (ticket L1). Since ticket L6, the usage names the actions of the leak review.
export const comparisonUsage = "Use comparison start, comparison collect, comparison read PATH [FIRST LAST], " +
  "comparison search TEXT [--pattern], comparison check PACKET [--all], comparison finish FOLDER, or comparison verify.";
// The usage of the save command (ticket S1).
export const saveUsage = "Use save start, save collect, save finish, or save verify.";

// A role record of the Stage 1 review: the selector and its roles, such as ["test", ["tests"]].
export type RoleRecord = readonly [selector: string, roles: string[]];

// Completes Stage 1 of a pass run: start, capture, settings, one excerpt of
// package.json, finish with a complete review packet, and verify. The review has the
// role record of reviewPacket, and then a role record for each item of `roles`, with
// the same evidence and use review.
export function completeStageOne(run: StageOneRun, roles: readonly RoleRecord[] = []): StageOneRun {
  const { excerpt } = settingsAndExcerpt(startAndCapture(run));
  const packet = reviewPacket(excerpt);
  const [first] = packet.review.roles as Json[];
  packet.review.roles = [first, ...roles.map(([selector, names]) => ({ ...first, selector, roles: names }))];
  const actions: [string, ...string[]][] = [["finish", writeReview(run, packet)], ["verify"]];
  for (const [action, ...args] of actions) {
    const result = stageOne(run, action, ...args);
    if (result.status !== 0) throw new Error(`Stage 1 ${action} failed: ${result.stderr}`);
  }
  return run;
}

// A pass run of the seeded repository after Stage 1, in the scratch folder.
export const seededPassRun = (scratch: string, roles: readonly RoleRecord[] = []): StageOneRun =>
  completeStageOne(newPassRun(scratch), roles);

// A copy of the run folder of a pass run in `work`, so that each case of a test can change its own copy.
export function copyPassRun(run: StageOneRun, work: string): StageOneRun {
  cpSync(run.work, work, { recursive: true });
  return { ...run, work, env: { ...run.env, CHOOM_WORK: work } };
}

// Runs one action of a pass command on the run, in the attempt `attemptId`, such as
// ["components", "start"]. The command gets only CHOOM_TOOLS, CHOOM_WORK and CHOOM_ATTEMPT_ID,
// and the other `settings`, such as CHOOM_HIDE_PATHS.
export function passCommand(run: Pick<StageOneRun, "work" | "tools">, attemptId: string, args: readonly string[],
  settings: Record<string, string> = {}): CommandResult {
  return runCli(args, { CHOOM_TOOLS: run.tools, CHOOM_WORK: run.work, CHOOM_ATTEMPT_ID: attemptId, ...settings }, run.tools);
}

// Runs a read or a search action in the attempt, and returns the ID of the record of the kind that it saved.
function savedRecord(run: Pick<StageOneRun, "work" | "tools">, attemptId: string, args: readonly string[], kind: "read" | "search"):
  string {
  const result = passCommand(run, attemptId, args);
  const name = new RegExp(`^Saved evidence/[a-z0-9-]+/(${kind}-[0-9]+)\\.json[ .]`).exec(result.stdout)?.[1];
  if (result.status !== 0 || name === undefined) throw new Error(`${args.join(" ")} failed: ${result.stderr}`);
  return `${attemptId}-${name}`;
}

// Runs a read action in the attempt, such as ["components", "read", PATH], and returns the ID of the read record that it saved.
export const savedRead = (run: Pick<StageOneRun, "work" | "tools">, attemptId: string, args: readonly string[]): string =>
  savedRecord(run, attemptId, args, "read");

// Runs a search action in the attempt, such as ["comparison", "search", TEXT], and returns the ID of the search record that it
// saved (CR-006, ticket L7).
export const savedSearch = (run: Pick<StageOneRun, "work" | "tools">, attemptId: string, args: readonly string[]): string =>
  savedRecord(run, attemptId, args, "search");

// Saves a read record of each whole file in the attempt with components read, in the
// order of the paths, and returns the ID of the read record of each path.
export function readWholeFiles(run: Pick<StageOneRun, "work" | "tools">, attemptId: string, paths: readonly string[]):
  Record<string, string> {
  return Object.fromEntries(paths.map((path) => [path, savedRead(run, attemptId, ["components", "read", path])]));
}

// Changes run.yaml of the run, such as for a test of a refusal.
export function editManifest(run: Pick<StageOneRun, "work">, change: (manifest: Json) => Json): void {
  const path = join(run.work, "run.yaml");
  writeFileSync(path, stringify(change(parse(readFileSync(path, "utf8")) as Json)));
}

// Changes the entry of the artifact `ref` in run.yaml. A change that gives undefined removes the entry.
export function editArtifact(run: Pick<StageOneRun, "work">, ref: string, change: (entry: Json) => Json | undefined): void {
  editManifest(run, (manifest) => {
    const artifacts = { ...manifest.artifacts as Record<string, Json> };
    const entry = change(artifacts[ref] as Json);
    if (entry === undefined) delete artifacts[ref];
    else artifacts[ref] = entry;
    return { ...manifest, artifacts };
  });
}

// Saves new bytes in the file of the artifact `ref` and registers their SHA-256 in run.yaml, as a person who changes a
// record and the manifest can do.
export function replaceArtifact(run: Pick<StageOneRun, "work">, ref: string, text: string | Buffer): void {
  const { artifacts } = parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as { artifacts: Record<string, { path: string }> };
  writeFileSync(join(run.work, artifacts[ref]?.path ?? ""), text);
  editArtifact(run, ref, (entry) => ({ ...entry, sha256: createHash("sha256").update(text).digest("hex") }));
}

// The exit code and the output of a command on the run, and whether the command
// changed a file or a folder of the run. A refused command changes nothing.
export function commandOutcome(run: Pick<StageOneRun, "work">, command: () => CommandResult): CommandResult & { changedRun: boolean } {
  const before = folderState(run.work);
  const { status, stdout, stderr } = command();
  return { status, stdout, stderr, changedRun: !isDeepStrictEqual(folderState(run.work), before) };
}
