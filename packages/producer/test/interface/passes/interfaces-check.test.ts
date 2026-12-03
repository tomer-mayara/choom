import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { stringify } from "yaml";
import contracts from "../../../../../cookbook/interfaces/generated/contracts.schema.json";
import type { InterfacePacket, SurfaceInventory } from "../../../src/generated/contracts.ts";
import { type DeclarationReads, reviewedInterfacePacket, seededDeclarationKinds, seededDeclarationLines, seededSignatures }
  from "../../fixtures/passes/interface-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../support/commands.ts";
import { publishSeededComponentPass } from "../../support/component-pass-run.ts";
import { readDeclarations } from "../../support/interface-pass-run.ts";
import { commandOutcome, copyPassRun, interfacesUsage, passCommand, seededPassRun } from "../../support/pass-run.ts";
import type { StageOneRun } from "../../support/stage-1-run.ts";
import { expectRefusal } from "../../support/started-pass-run.ts";

// interfaces check (CR-006, tickets I2 to I4) on copies of one pass run of the seeded
// repository after the published component pass, interfaces start, interfaces collect and a
// read of the declaration of each member that the reviewed interface packet marks public. The
// packets are changed copies of the reviewed interface packet of the seeded repository, in a
// folder outside the run. The check saves nothing, so the run never changes.
const attemptId = "interfaces-001";
// Each case runs the command line, which can be slow on a busy machine.
const commandTimeout = 60_000;
const interfacePacketContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true }))
  .compile({ $ref: "InterfacePacket.json" });
const accepted = "The packet has no problem: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries.\n";
const invoice = (name: string): string => `src/billing/invoice.ts#${name}`;

let scratch: string;
// The run after interfaces collect and the reads of the declarations, and the run after interfaces start only.
let collected: StageOneRun;
let started: StageOneRun;
// The read record of the declaration of each member that the reviewed packet marks public.
let reads: DeclarationReads;
let copies = 0;
let packets = 0;

beforeAll(() => {
  scratch = makeScratch();
  started = seededPassRun(scratch);
  publishSeededComponentPass(started, "components-001", join(scratch, "review"));
  expect(passCommand(started, attemptId, ["interfaces", "start"]).status).toBe(0);
  collected = copyPassRun(started, join(scratch, "collected"));
  expect(passCommand(collected, attemptId, ["interfaces", "collect"]).status).toBe(0);
  reads = readDeclarations(collected, attemptId);
  mkdirSync(join(scratch, "packets"));
}, 300_000);

afterAll(() => removeScratch(scratch));

// A new copy of a pass run, so that a case can change it.
const passRun = (from: StageOneRun = collected): StageOneRun => copyPassRun(from, join(scratch, `run-${++copies}`));
const packet = (): InterfacePacket => reviewedInterfacePacket({ attemptId, snapshotRef: "snapshot-check" }, reads);
const check = (run: StageOneRun, ...args: string[]): CommandResult => passCommand(run, attemptId, ["interfaces", "check", ...args]);
// Writes a packet file in the packet folder, and returns its path.
function packetFile(content: string | Buffer): string {
  const path = join(scratch, "packets", `interface-packet-${++packets}.yaml`);
  writeFileSync(path, content);
  return path;
}
// The outcome of interfaces check on the packet file, with the options after its path, and whether the run changed.
const checked = (run: StageOneRun, value: unknown, ...options: string[]) =>
  commandOutcome(run, () => check(run, packetFile(stringify(value)), ...options));

describe("interfaces check", () => {
  test("accepts the reviewed packet, which the contract accepts, at an absolute or a relative path, also with --all", () => {
    const run = passRun();
    const value = packet();
    expect(interfacePacketContract(value)).toBe(true);
    const absolute = packetFile(stringify(value));
    const relativePath = relative(process.cwd(), absolute);
    expect(relativePath).not.toStartWith("/");
    for (const args of [[absolute], [relativePath], [absolute, "--all"]])
      expect(commandOutcome(run, () => check(run, ...args)), args.join(" ")).toEqual({ status: 0, stdout: accepted, stderr: "",
        changedRun: false });
  }, commandTimeout);

  test("prints the problems of the checks in their order, and ends with exit code 1", () => {
    const run = passRun();
    const value = packet();
    const changed = { ...value,
      classification: value.classification.map((entry) => ({ ...entry, members: entry.members.filter((id) => id !== invoice("loadStore")) })),
      interfaces: value.interfaces.map((item) => item.component === "billing"
        ? { ...item, entries: item.entries.filter(({ member }) => member !== invoice("createInvoice")) } : item) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
      `The member ${invoice("loadStore")} has no classification.`,
      `The interface of billing has an entry for ${invoice("loadStore")}, which no entry of classification marks public.`,
      `The interface of billing has no entry for the public member ${invoice("createInvoice")}.`,
    ].join("\n") + "\n" });
  }, commandTimeout);

  test("prints 20 problems and the number of the others, or each problem with the option --all", () => {
    const run = passRun();
    const value = packet();
    const missing = Array.from({ length: 24 }, (_, number) => `src/missing.ts#m${number + 1}`);
    const changed = { ...value, classification: [...value.classification, { members: missing, class: "unknown", reason: "None." }] };
    const lines = missing.map((member) => `The entry 6 of classification names ${member}, which is not a member of the surface ` +
      "inventory.");
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: [...lines.slice(0, 20), "The packet has 4 more problems."].join("\n") + "\n" });
    expect(checked(run, changed, "--all")).toEqual({ status: 1, stdout: "", changedRun: false, stderr: lines.join("\n") + "\n" });
  }, commandTimeout);

  test("names the field of the form of the component packet, with what the value has", () => {
    const run = passRun();
    const value = packet();
    const changed = { ...value, classification: value.classification.map((entry, index) =>
      (index === 1 ? { ...entry, reason: "r".repeat(2350) } : entry)) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: "The field reason of the entry 2 of " +
      "classification must be a text of 1 to 2,000 characters. It has 2,350 characters.\n" });
  }, commandTimeout);
});

// Ticket D2: check 10 reads the types of the declarations with the type checker of the surface inventory, and names each type
// that the type rule makes public and that the packet does not mark public. Entry 1 has the public members of billing, and
// entry 2 its internal members.
describe("the type rule in interfaces check", () => {
  // The reviewed packet with these members of billing in the internal entry, and without their entries in the interface of billing.
  const internal = (...members: string[]): InterfacePacket => {
    const value = packet();
    return { ...value, classification: value.classification.map((entry, index) => ({ ...entry,
      members: [...entry.members.filter((member) => !members.includes(member)), ...index === 1 ? members : []] })),
    interfaces: value.interfaces.map((item) => ({ ...item, entries: item.entries.filter(({ member }) => !members.includes(member)) })) };
  };
  const madePublic = (type: string, start: string): string =>
    `The type ${invoice(type)} has the class internal. The type rule makes it public: ${invoice(start)} names it in its signature.`;

  test("names an internal type that a public function returns, and an internal class that a public function returns", () => {
    const run = passRun();
    expect(checked(run, internal(invoice("Invoice")))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: madePublic("Invoice", "createInvoice") + "\n" });
    expect(checked(run, internal(invoice("Item"), invoice("InvoiceStore")))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: [madePublic("Item", "createInvoice"), madePublic("InvoiceStore", "loadStore")].join("\n") + "\n" });
  }, commandTimeout);

  // Row is internal in the reviewed packet: only the private field rows of InvoiceStore, the internal members formatLine and
  // InvoiceStore.rawRows, and refund of the component orders name it.
  test("accepts the reviewed packet, whose internal type Row no public member of billing names", () => {
    expect(checked(passRun(), packet())).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
  }, commandTimeout);
});

// Ticket I3: check 7 compares the signature of an entry with the signatures that interfaces collect saved for its member.
describe("the signature of an entry in interfaces check", () => {
  const save = invoice("InvoiceStore.save");
  const saved = "save(invoice: Invoice): Promise<void>";
  // The reviewed packet with a signature in the entry of each of these members, each given as its ID and its signature.
  const signed = (...signatures: [member: string, signature: string][]): InterfacePacket => {
    const value = packet();
    return { ...value, interfaces: value.interfaces.map((item) => ({ ...item, entries: item.entries.map((entry) => {
      const found = signatures.find(([member]) => member === entry.member);
      return found === undefined ? entry : { ...entry, signature: found[1] };
    }) })) };
  };
  const savedInventory = (): SurfaceInventory =>
    JSON.parse(readFileSync(join(collected.work, "evidence", attemptId, "surface.json"), "utf8")) as SurfaceInventory;

  // The facts of the unit tests are the signatures and the lines of the saved inventory: the text from the name to the end of the
  // return type, and the lines of each declaration (ticket I4). Ticket D2: they are also the kinds of the declarations, and each
  // member is public and not static.
  test("saves the signature of each function and method and the lines of each declaration, which the unit tests use", () => {
    const members = savedInventory().components.flatMap(({ members: items }) => items);
    const found = members.flatMap(({ id, declarations }) =>
      declarations.flatMap(({ signature }) => (signature === null ? [] : [[id, signature]])));
    expect(Object.fromEntries(found)).toEqual(seededSignatures);
    expect(members.filter(({ declarations }) => declarations.length !== 1)).toEqual([]);
    expect(Object.fromEntries(members.map(({ id, declarations }) => [id, declarations[0]?.lines]))).toEqual(seededDeclarationLines);
    expect(Object.fromEntries(members.map(({ id, declarations }) => [id, declarations[0]?.kind]))).toEqual(seededDeclarationKinds);
    expect(members.filter((member) => member.visibility !== "public" || member.static)).toEqual([]);
  });

  test("accepts the signature of each entry of the inventory, which the contract accepts, and a signature with other white space", () => {
    const run = passRun();
    const entries = packet().interfaces.flatMap((item) => item.entries.map(({ member }) => member));
    const own = Object.entries(seededSignatures).filter(([member]) => entries.includes(member));
    expect(own).toHaveLength(10);
    expect(interfacePacketContract(signed(...own))).toBe(true);
    expect(checked(run, signed(...own))).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
    const spaced = "  save(invoice:\n    Invoice):\t Promise<void>\n";
    expect(checked(run, signed([save, spaced]))).toEqual({ status: 0, stdout: accepted, stderr: "", changedRun: false });
  }, commandTimeout);

  test("names a changed signature with the text of the packet and the signature of the inventory, and ends with exit code 1", () => {
    const run = passRun();
    expect(checked(run, signed([save, "save(invoice: Invoice): Promise<number>"]))).toEqual({ status: 1, stdout: "", changedRun: false,
      stderr: `The entry of ${save} in the interface of billing has the signature "save(invoice: Invoice): Promise<number>". ` +
        `The inventory has "${saved}".\n` });
  }, commandTimeout);

  // The entries of the interface of billing are in the order of the packet: InvoiceStore.save, and then Invoice.
  test("names a signature of a member that has no signature in the inventory, after the problems of the other checks", () => {
    const run = passRun();
    const value = signed([save, "save(): void"], [invoice("Invoice"), "Invoice(): void"]);
    const changed = { ...value, interfaces: value.interfaces.map((item) => item.component === "plugins"
      ? { ...item, entries: item.entries.filter(({ member }) => member !== "src/plugins/plugins.ts#run") } : item) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
      "The interface of plugins has no entry for the public member src/plugins/plugins.ts#run.",
      `The entry of ${save} in the interface of billing has the signature "save(): void". The inventory has "${saved}".`,
      `The entry of ${invoice("Invoice")} in the interface of billing has a signature, and the inventory has no signature for that member.`,
    ].join("\n") + "\n" });
  }, commandTimeout);

  test("names the field signature of the form of the packet, with what the value has", () => {
    const run = passRun();
    expect(checked(run, signed([save, "s".repeat(2001)]))).toEqual({ status: 1, stdout: "", changedRun: false, stderr: "The field " +
      "signature of the entry 4 of the interface of billing must be a text of 1 to 2,000 characters. It has 2,001 characters.\n" });
  }, commandTimeout);
});

// Ticket I4: checks 8 and 9 compare the read references of an entry of classification with the read records that interfaces read
// saved in the attempt.
describe("the read records of an entry in interfaces check", () => {
  // The reviewed packet with a change to the entry of classification with this number from 1.
  const changedEntry = (number: number, change: (entry: Record<string, unknown>) => Record<string, unknown>): InterfacePacket => {
    const value = packet();
    return { ...value, classification: value.classification.map((entry, index) =>
      (index === number - 1 ? change(entry as unknown as Record<string, unknown>) : entry)) } as InterfacePacket;
  };

  test("names a public member whose declaration the read records of its entry do not hold, with the lines of the declaration", () => {
    const run = passRun();
    const value = changedEntry(1, (entry) => ({ ...entry,
      readRefs: (entry.readRefs as string[]).filter((ref) => ref !== reads[invoice("createInvoice")]) }));
    expect(checked(run, value)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: `The entry 1 of classification marks ` +
      `${invoice("createInvoice")} public, and its read records do not hold the lines 21 to 23 of src/billing/invoice.ts.\n` });
  }, commandTimeout);

  test("names a read reference that is not a read record of the attempt, and a public entry without read references", () => {
    const run = passRun();
    const value = changedEntry(3, ({ readRefs: _refs, ...entry }) => entry);
    const changed = { ...value, classification: value.classification.map((entry, index) =>
      (index === 1 ? { ...entry, readRefs: [`${attemptId}-read-099`] } : entry)) };
    expect(checked(run, changed)).toEqual({ status: 1, stdout: "", changedRun: false, stderr: [
      `The entry 2 of classification cites ${attemptId}-read-099, which is not a read record of this attempt.`,
      "The entry 3 of classification has the class public and cites no read record."].join("\n") + "\n" });
  }, commandTimeout);

  // The read records of the attempt are the records of interfaces read. A file read-NNN.json of another form stops the action, as
  // in the component pass.
  test("refuses an attempt with a read-NNN.json that is not a read record of the attempt", () => {
    const run = passRun();
    const path = join(run.work, "evidence", attemptId, "read-002.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as object, lines: [1] }));
    expectRefusal(run, () => check(run, packetFile(stringify(packet()))),
      `evidence/${attemptId}/read-002.json is not a read record of the attempt ${attemptId}.`);
  }, commandTimeout);
});

describe("the packet file, the attempt and the arguments of interfaces check", () => {
  test.each<[string, () => string, (path: string) => string]>([
    ["a link to a packet", () => {
      const link = join(scratch, "packets", `link-${++packets}.yaml`);
      symlinkSync(packetFile(stringify(packet())), link);
      return link;
    }, (path) => `The packet ${path} is not a regular file.`],
    ["a packet that is not UTF-8 text", () => packetFile(Buffer.from([0x63, 0x3a, 0x20, 0xff, 0x0a])),
      (path) => `The packet ${path} is not UTF-8 text.`],
    ["a packet that is larger than 4 MiB", () => packetFile("#" + "y".repeat(4 * 1024 * 1024) + "\n"),
      (path) => `The packet ${path} is larger than 4 MiB.`],
    ["a packet that is not a YAML mapping", () => packetFile("- classification\n"), () => "The packet is not a YAML mapping."],
  ])("refuses %s with one sentence", (_name, make, message) => {
    const run = passRun();
    const path = make();
    expectRefusal(run, () => check(run, path), message(path));
  }, commandTimeout);

  test.each<[string, () => StageOneRun, string]>([
    ["has no surface.json, after start only", () => passRun(started),
      `Run interfaces collect before interfaces check: the attempt ${attemptId} has no surface.json.`],
    ["has a surface.json of another attempt", () => {
      const run = passRun();
      const path = join(run.work, "evidence", attemptId, "surface.json");
      writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")) as SurfaceInventory, attemptId: "interfaces-002" }));
      return run;
    }, `evidence/${attemptId}/surface.json is not the surface inventory of the attempt ${attemptId}.`],
    ["has a surface.json that is not JSON", () => {
      const run = passRun();
      writeFileSync(join(run.work, "evidence", attemptId, "surface.json"), "{");
      return run;
    }, `evidence/${attemptId}/surface.json is not the surface inventory of the attempt ${attemptId}.`],
    // Ticket I3: check 7 reads the signature of each declaration, so the record needs a signature that is a text or null.
    ["has a surface.json with a signature that is not a text", () => {
      const run = passRun();
      const path = join(run.work, "evidence", attemptId, "surface.json");
      const surface = JSON.parse(readFileSync(path, "utf8")) as SurfaceInventory;
      const [first] = surface.components.flatMap(({ members }) => members);
      if (first?.declarations[0] === undefined) throw new Error("The inventory has no declaration.");
      first.declarations[0].signature = 7 as unknown as string;
      writeFileSync(path, JSON.stringify(surface));
      return run;
    }, `evidence/${attemptId}/surface.json is not the surface inventory of the attempt ${attemptId}.`],
    ["has no start.json", () => {
      const run = passRun();
      rmSync(join(run.work, "evidence", attemptId, "start.json"));
      return run;
    }, `The attempt ${attemptId} has no start.json.`],
  ])("refuses an attempt that %s", (_name, made, message) => {
    const run = made();
    expectRefusal(run, () => check(run, packetFile(stringify(packet()))), message);
  }, commandTimeout);

  test.each([[[]], [["first.yaml", "second.yaml"]], [["--all", "packet.yaml"]], [["packet.yaml", "--every"]]])(
    "refuses the arguments %p with the usage", (args: string[]) => {
      const run = passRun();
      expectRefusal(run, () => check(run, ...args), interfacesUsage);
    }, commandTimeout);
});
