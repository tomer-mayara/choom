import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { ComponentPacket } from "../../../src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../../fixtures/passes/component-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { commandOutcome, componentsUsage as usage, copyPassRun, editManifest, passCommand, readWholeFiles, seededPassRun }
  from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// components check (CR-006, tickets C3, C8 and C9) on copies of one pass run of the seeded
// repository after components start, collect and one read of each source file. The
// packets are changed copies of the reviewed packet of the seeded repository, in a
// folder outside the run. The check saves nothing, so the run never changes.
const attemptId = "components-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const packetContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }))
  .compile({ $ref: "ComponentPacket.json" });
const accepted = "The packet has no problem: 4 components, 8 files with an owner, 1 file with an unknown owner and 9 file notes.\n";

let scratch: string;
let base: StageOneRun;
let reads: SeededReads;
let copies = 0;
let packets = 0;

beforeAll(() => {
  scratch = makeScratch();
  base = seededPassRun(scratch);
  for (const action of ["start", "collect"]) expect(passCommand(base, attemptId, ["components", action]).status).toBe(0);
  reads = readWholeFiles(base, attemptId, seededSources);
  mkdirSync(join(scratch, "packets"));
}, 180_000);

afterAll(() => removeScratch(scratch));

// A new copy of the pass run, so that a case can change it.
const passRun = (): StageOneRun => copyPassRun(base, join(scratch, `run-${++copies}`));
const packet = (): ComponentPacket => reviewedPacket({ attemptId, snapshotRef: "snapshot-check" }, reads);
const check = (run: StageOneRun, ...args: string[]): CommandResult => passCommand(run, attemptId, ["components", "check", ...args]);
// Writes the text or the bytes of a packet file in the packet folder, and returns its path.
function packetFile(content: string | Buffer): string {
  const path = join(scratch, "packets", `packet-${++packets}.yaml`);
  writeFileSync(path, content);
  return path;
}
// The outcome of components check on a packet, and whether the run changed.
const checked = (run: StageOneRun, value: unknown) => commandOutcome(run, () => check(run, packetFile(stringify(value))));

describe("components check", () => {
  test("accepts the reviewed packet, which the contract accepts, prints its numbers and changes no file", () => {
    const run = passRun();
    expect(packetContract(packet())).toBe(true);
    expect(checked(run, packet())).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
  }, commandTimeout);

  test("reads a packet path relative to the current folder", () => {
    const run = passRun();
    const path = relative(process.cwd(), packetFile(stringify(packet())));
    expect(path.startsWith("/")).toBe(false);
    expect(commandOutcome(run, () => check(run, path))).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
  }, commandTimeout);

  test("accepts a packet of exactly 4 MiB", () => {
    const run = passRun();
    const text = stringify(packet());
    const path = packetFile(text + "#" + "x".repeat(4 * 1024 * 1024 - Buffer.byteLength(text) - 2) + "\n");
    expect(commandOutcome(run, () => check(run, path))).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
  }, commandTimeout);

  test("prints the file that has no owner and no reason, and ends with exit code 1", () => {
    const run = passRun();
    expect(checked(run, { ...packet(), unknownOwners: [] })).toEqual({ status: 1, stdout: "",
      stderr: "The file src/legacy/exporter.ts has no owner and no reason.\n", changedRun: false });
  }, commandTimeout);

  test("prints one sentence for each problem, in the order of the checks", () => {
    const run = passRun();
    const value = packet();
    const changed = { ...value,
      fileNotes: value.fileNotes.filter(({ path }) => path !== "src/billing/invoice.ts").map((note) =>
        note.path === "src/billing/index.ts" ? { ...note, readRefs: [`${attemptId}-read-099`] } : note),
      components: value.components.map((item) => item.id === "billing" ? { ...item, paths: [...item.paths, "src/orders/orders.ts"],
        readRefs: [...item.readRefs, reads["src/plugins/plugins.ts"] as string] } : item) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
      `The note of src/billing/index.ts cites ${attemptId}-read-099, which is not a read record of this attempt.`,
      "The file src/billing/invoice.ts needs a note.",
      `The component billing cites ${reads["src/plugins/plugins.ts"] as string}, which is a read record of src/plugins/plugins.ts. ` +
        "The component does not own that file.",
      "The file src/orders/orders.ts has two owners: billing and orders.",
    ].join("\n") + "\n" });
  }, commandTimeout);

  // Ticket C8: the problem of a text, or of a list of texts, also says what the value has. Ticket C9: a text of hides has at
  // most 500 characters, so the text of this case has 530.
  test("prints the number of characters of a text and the number of each text of a list that breaks the rule", () => {
    const run = passRun();
    const value = packet();
    const invoice = "src/billing/invoice.ts";
    const changed = { ...value, fileNotes: value.fileNotes.map((note) => note.path === invoice && "hides" in note
      ? { ...note, does: "d".repeat(2350), hides: [...note.hides, "h".repeat(530)] } : note) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
      `The field does of the note of ${invoice} must be a text of 1 to 2,000 characters. It has 2,350 characters.`,
      `The field hides of the note of ${invoice} must be a list of at most 100 texts of 1 to 500 characters. Text 2 has 530 ` +
        "characters.",
    ].join("\n") + "\n" });
  }, commandTimeout);

  // Ticket C9: a text of hides of 500 characters is correct, and a text of words of 201 characters is a problem.
  test("accepts a text of hides of 500 characters, and names a text of words of 201 characters", () => {
    const run = passRun();
    const value = packet();
    const invoice = "src/billing/invoice.ts";
    const withTexts = (hides: string, word: string) => ({ ...value, fileNotes: value.fileNotes.map((note) =>
      note.path === invoice && "hides" in note ? { ...note, hides: [...note.hides, hides], words: [...note.words, word] } : note) });
    expect(checked(run, withTexts("h".repeat(500), "w"))).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
    expect(checked(run, withTexts("h", "w".repeat(201)))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: `The field words of the note of ${invoice} must be a list of at most 100 texts of 1 to 200 characters. Text 5 has 201 ` +
        "characters.\n" });
  }, commandTimeout);

  test("prints 20 problems and then the number of the other problems", () => {
    const run = passRun();
    const value = { ...packet(), fileNotes: [] };
    const result = checked(run, { ...value, unknownOwners: [], extraA: 1, extraB: 2, extraC: 3, extraD: 4, extraE: 5,
      extraF: 6, extraG: 7, extraH: 8, extraI: 9, extraJ: 10, extraK: 11 });
    const lines = result.stderr.split("\n");
    expect({ status: result.status, stdout: result.stdout, changedRun: result.changedRun, count: lines.length, last: lines.at(-2),
      end: lines.at(-1) }).toEqual({ status: 1, stdout: "", changedRun: false, count: 22,
      last: "The packet has 1 more problem.", end: "" });
    expect(lines.slice(11, 20)).toEqual(seededSources.map((path) => `The file ${path} needs a note.`));
  }, commandTimeout);

  // Ticket C9: the option --all after the path prints each problem and no number of other problems.
  test("prints each of 25 problems with the option --all, and 20 and the number of the other problems without it", () => {
    const run = passRun();
    const extra = Object.fromEntries(Array.from({ length: 25 }, (_, number) => [`extra${number + 1}`, true]));
    const path = packetFile(stringify({ ...packet(), ...extra }));
    const problems = Array.from({ length: 25 }, (_, number) =>
      `The packet has the field extra${number + 1}, which the form does not have.`);
    expect(commandOutcome(run, () => check(run, path, "--all"))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: problems.join("\n") + "\n" });
    expect(commandOutcome(run, () => check(run, path))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: [...problems.slice(0, 20), "The packet has 5 more problems."].join("\n") + "\n" });
  }, commandTimeout);

  test("prints the same line for a packet without a problem with the option --all, and changes no file", () => {
    const run = passRun();
    const path = packetFile(stringify(packet()));
    const same = { status: 0, stdout: accepted, stderr: "", changedRun: false };
    expect(commandOutcome(run, () => check(run, path, "--all"))).toEqual(same);
    expect(commandOutcome(run, () => check(run, path))).toEqual(same);
  }, commandTimeout);

  test("prints the one problem of a file that is not a YAML mapping with the option --all", () => {
    const run = passRun();
    expect(commandOutcome(run, () => check(run, packetFile("- formatVersion: 1\n"), "--all"))).toEqual({ status: 1, stdout: "",
      stderr: "The packet is not a YAML mapping.\n", changedRun: false });
  }, commandTimeout);
});

describe("the packet file and the attempt of components check", () => {
  test.each<[string, (run: StageOneRun) => string, (path: string) => string]>([
    ["a symbolic link to the packet", () => {
      const link = join(scratch, "packets", `link-${++packets}.yaml`);
      symlinkSync(packetFile(stringify(packet())), link);
      return link;
    }, (path) => `The packet ${path} is not a regular file.`],
    ["a folder", () => join(scratch, "packets"), (path) => `The packet ${path} is not a regular file.`],
    ["a path with no file", () => join(scratch, "packets", "missing.yaml"), (path) => `The packet ${path} is not a regular file.`],
    ["a file that is larger than 4 MiB", () => packetFile("#" + "x".repeat(4 * 1024 * 1024) + "\n"),
      (path) => `The packet ${path} is larger than 4 MiB.`],
    ["a file that is not UTF-8 text", () => packetFile(Buffer.from([0x61, 0x3a, 0x20, 0xe9, 0x0a])),
      (path) => `The packet ${path} is not UTF-8 text.`],
    ["a file that is not YAML", () => packetFile("formatVersion: 1\nformatVersion: 2\n"),
      () => "The packet is not YAML: Map keys must be unique at line 2, column 1."],
    ["a YAML list", () => packetFile("- formatVersion: 1\n"), () => "The packet is not a YAML mapping."],
  ])("refuses %s with one sentence", (_name, make, message) => {
    const run = passRun();
    const path = make(run);
    expectRefusal(run, () => check(run, path), message(path));
  }, commandTimeout);

  test.each<[string, (run: StageOneRun) => void, string]>([
    ["has no scope.json", (run) => rmSync(join(run.work, "evidence", attemptId, "scope.json")),
      `Run components collect before components check: the attempt ${attemptId} has no scope.json.`],
    ["has no outline.json", (run) => rmSync(join(run.work, "evidence", attemptId, "outline.json")),
      `Run components collect before components check: the attempt ${attemptId} has no outline.json.`],
    ["has a scope.json of another attempt", (run) => writeFileSync(join(run.work, "evidence", attemptId, "scope.json"),
      JSON.stringify({ formatVersion: 1, attemptId: "components-002", snapshotRef: "snapshot-check", reviewRef: "review-001",
        files: [], limits: ["None."] })), `evidence/${attemptId}/scope.json is not a scope list of the attempt ${attemptId}.`],
    // read-003.json is the read record of src/legacy/exporter.ts. The SHA-256 of that file stays in the record.
    ["has a read record whose path is not the path of its file", (run) => {
      const path = join(run.work, "evidence", attemptId, "read-003.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as object, path: "src/billing/index.ts" }));
    }, `evidence/${attemptId}/read-003.json is not a read record of the attempt ${attemptId}.`],
    ["uses the six stages", (run) => editManifest(run, ({ workflow: _workflow, ...manifest }) => manifest),
      "This run uses the six-stage workflow. components is a command of the pass workflow."],
  ])("refuses an attempt that %s", (_name, change, message) => {
    const run = passRun();
    change(run);
    expectRefusal(run, () => check(run, packetFile(stringify(packet()))), message);
  }, commandTimeout);

  // Ticket C9: the option is --all, and it is the second argument. Another second argument, or the option in another place,
  // gets the usage.
  test.each([[[]], [["one.yaml", "two.yaml"]], [["packet.yaml", "--pattern"]], [["--all", "packet.yaml"]], [["--all"]],
    [["packet.yaml", "--all", "--all"]]])("refuses the arguments %p with the usage", (args: string[]) => {
    const run = passRun();
    expectRefusal(run, () => check(run, ...args), usage);
  }, commandTimeout);
});
