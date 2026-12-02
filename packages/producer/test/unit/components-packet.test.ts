import { describe, expect, test } from "bun:test";
import { PacketCheck, type PacketFacts } from "../../src/components-packet.ts";
import type { ComponentPacket, ComponentPacketComponent } from "../../src/generated/contracts.ts";
import { packet, problems, readIds, readmeRead, report, seededFacts } from "../support/component-packet-check.ts";

// Checks 2 to 8 of components check (CR-006, ticket C3) on changed copies of the
// reviewed packet of the seeded repository, the order of the problems, the limit of 20
// problems, the option that prints each problem (ticket C9) and the line of a packet
// without a problem.
const missingRead = "components-001-read-099";
const read = (path: string): string => readIds[path] as string;
// The packet with a change to one component.
const component = (id: string, change: (item: ComponentPacketComponent) => ComponentPacketComponent) =>
  (value: ComponentPacket): ComponentPacket =>
    ({ ...value, components: value.components.map((item) => (item.id === id ? change({ ...item }) : item)) });

describe("a packet without a problem", () => {
  test("gives the numbers of components, files with an owner, files with an unknown owner and file notes", () => {
    const result = report(packet());
    expect(result).toEqual({ problems: [], counts: { components: 4, owned: 8, unknown: 1, notes: 9 } });
    expect(PacketCheck.output(result)).toBe("The packet has no problem: 4 components, 8 files with an owner, 1 file with an " +
      "unknown owner and 9 file notes.");
  });

  test("uses the singular for one of each", () => {
    const facts: PacketFacts = { attemptId: "components-001", snapshotRef: "snapshot-check", inventory: ["a.ts", "b.ts"],
      scope: [{ path: "a.ts", roles: [], roleRefs: [], noteRequired: true },
        { path: "b.ts", roles: ["tests"], roleRefs: ["review-001#/roles/1"], noteRequired: false }],
      reads: new Map([["components-001-read-001", "a.ts"]]), hidden: [] };
    const value = { formatVersion: 1, attemptId: "components-001", snapshotRef: "snapshot-check",
      fileNotes: [{ path: "a.ts", does: "Adds.", hides: [], state: null, words: [], readRefs: ["components-001-read-001"] }],
      components: [{ id: "a", name: "A", purpose: "Adds.", groupingReason: "The sum.", paths: ["a.ts"],
        readRefs: ["components-001-read-001"] }],
      unknownOwners: [{ paths: ["b.ts"], reason: "A test of the sum." }] };
    expect(PacketCheck.output(report(value, facts))).toBe("The packet has no problem: 1 component, 1 file with an owner, 1 file " +
      "with an unknown owner and 1 file note.");
  });

  test("accepts excludePaths, a note of a file outside the scope list, and a declaration of a file of the inventory", () => {
    const orders = component("orders", (item) => ({ ...item, paths: ["src/**", "test/orders.test.ts"],
      excludePaths: ["src/billing/**", "src/legacy/**", "src/plugins/**", "src/reporting/**"] }));
    const result = report({ ...orders(packet()), fileNotes: [...packet().fileNotes, { path: "README.md", notRead: "A document." }],
      declarations: [{ path: "README.md", kept: true, note: "The README names the four components.", readRefs: [readmeRead] }] });
    expect(result).toEqual({ problems: [], counts: { components: 4, owned: 8, unknown: 1, notes: 10 } });
  });
});

describe("the notes of the files", () => {
  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a note of a path that is not in the inventory", (value) => ({ ...value, fileNotes: [...value.fileNotes,
      { path: "src/missing.ts", notRead: "The worker found no such file." }] }),
    ["The note of src/missing.ts names no file of the inventory."]],
    ["two notes of one path", (value) => ({ ...value, fileNotes: [...value.fileNotes, value.fileNotes[1]] }),
      ["The file src/billing/invoice.ts has two notes."]],
    ["a missing note", (value) => ({ ...value, fileNotes: value.fileNotes.filter(({ path }) => path !== "src/orders/orders.ts") }),
      ["The file src/orders/orders.ts needs a note."]],
    ["a read reference that is not a read record of the attempt", (value) => ({ ...value, fileNotes: value.fileNotes.map((note) =>
      note.path === "src/billing/invoice.ts" ? { ...note, readRefs: [missingRead] } : note) }),
    [`The note of src/billing/invoice.ts cites ${missingRead}, which is not a read record of this attempt.`]],
    ["a read reference of another file", (value) => ({ ...value, fileNotes: value.fileNotes.map((note) =>
      note.path === "src/billing/invoice.ts" ? { ...note, readRefs: [read("src/orders/orders.ts")] } : note) }),
    [`The note of src/billing/invoice.ts cites ${read("src/orders/orders.ts")}, which is a read record of src/orders/orders.ts, ` +
      "not of src/billing/invoice.ts."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });
});

describe("the components and the owners of the files", () => {
  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a selector that selects no file", component("plugins", (item) => ({ ...item, paths: ["src/plugins"] })),
      ["The selector src/plugins in paths of the component plugins selects no file of the inventory.",
        `The component plugins cites ${read("src/plugins/plugins.ts")}, which is a read record of src/plugins/plugins.ts. The ` +
        "component does not own that file.", "The file src/plugins/plugins.ts has no owner and no reason."]],
    ["two components that select one file", component("billing", (item) => ({ ...item, paths: [...item.paths,
      "src/orders/orders.ts"] })), ["The file src/orders/orders.ts has two owners: billing and orders."]],
    ["a component and an unknown owner that select one file", (value) => ({ ...value, unknownOwners: [...value.unknownOwners ?? [],
      { paths: ["src/plugins/**"], reason: "The plugins are old." }] }),
    ["The file src/plugins/plugins.ts has two owners: plugins and an unknown owner."]],
    ["two entries of unknownOwners that select one file", (value) => ({ ...value, unknownOwners: [...value.unknownOwners ?? [],
      { paths: ["src/legacy/exporter.ts"], reason: "The exporter is old." }] }),
    ["The file src/legacy/exporter.ts is in two entries of unknownOwners."]],
    ["a file with no owner", (value) => ({ ...value, unknownOwners: [] }),
      ["The file src/legacy/exporter.ts has no owner and no reason."]],
    ["a file that excludePaths takes out of a component", component("orders", (item) => ({ ...item,
      excludePaths: ["test/orders.test.ts"] })), [`The component orders cites ${read("test/orders.test.ts")}, which is a read ` +
      "record of test/orders.test.ts. The component does not own that file.",
    "The file test/orders.test.ts has no owner and no reason."]],
    ["a selector of excludePaths that selects no file", component("orders", (item) => ({ ...item,
      excludePaths: ["test/fixtures/**"] })),
    ["The selector test/fixtures/** in excludePaths of the component orders selects no file of the inventory."]],
    ["a component that cites a read record of a file that it does not own", component("billing", (item) => ({ ...item,
      readRefs: [...item.readRefs, read("src/orders/orders.ts")] })),
    [`The component billing cites ${read("src/orders/orders.ts")}, which is a read record of src/orders/orders.ts. The ` +
      "component does not own that file."]],
    ["a component that cites a reference that is not a read record of the attempt", component("billing", (item) => ({ ...item,
      readRefs: [missingRead] })), [`The component billing cites ${missingRead}, which is not a read record of this attempt.`]],
    ["two components with one ID", (value) => ({ ...value, components: [...value.components, { id: "billing", name: "Readme",
      purpose: "Describes the shop.", groupingReason: "One document.", paths: ["README.md"], readRefs: [readmeRead] }] }),
    ["Two components have the ID billing."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  test("names the three owners of a file", () => {
    expect(problems((value) => ({ ...component("billing", (item) => ({ ...item, paths: [...item.paths, "src/legacy/**"] }))(
      component("orders", (item) => ({ ...item, paths: [...item.paths, "src/legacy/exporter.ts"] }))(value)) })))
      .toEqual(["The file src/legacy/exporter.ts has 3 owners: billing, orders and an unknown owner."]);
  });
});

describe("the unknown owners, the split candidates and the declarations", () => {
  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a selector of an unknown owner that selects no file", (value) => ({ ...value, unknownOwners: [{ paths: ["src/legacy/**",
      "src/old/**"], reason: "Old code." }] }),
    ["The selector src/old/** in paths of the entry 1 of unknownOwners selects no file of the inventory."]],
    ["a split candidate of a component that the packet does not have", (value) => ({ ...value, splitCandidates: [{
      ...value.splitCandidates?.[0], component: "shipping" }] }),
    ["The split candidate of shipping names no component of the packet."]],
    ["a part with a selector that selects no file and a reference that is not a read record", (value) => ({ ...value,
      splitCandidates: [{ component: "reporting", reason: "Two parts.", parts: [{ name: "PDF rendering",
        paths: ["src/reporting/pdf"], readRefs: [missingRead] }, ...value.splitCandidates?.[0]?.parts.slice(1) ?? []] }] }),
    ["The selector src/reporting/pdf in paths of the part PDF rendering of the split candidate of reporting selects no file of " +
      "the inventory.", `The part PDF rendering of the split candidate of reporting cites ${missingRead}, which is not a read ` +
      "record of this attempt."]],
    ["a declaration of a path that is not in the inventory", (value) => ({ ...value, declarations: [{
      path: "src/billing/component.yaml", kept: false, note: "The declaration names a store component.",
      readRefs: [readmeRead] }] }),
    ["The declaration src/billing/component.yaml names no file of the inventory.", `The declaration src/billing/component.yaml ` +
      `cites ${readmeRead}, which is a read record of README.md, not of src/billing/component.yaml.`]],
    ["a declaration that cites a reference that is not a read record", (value) => ({ ...value, declarations: [{
      path: "README.md", kept: true, note: "The README names four parts.", readRefs: [missingRead] }] }),
    [`The declaration README.md cites ${missingRead}, which is not a read record of this attempt.`]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });
});

describe("a packet of an attempt that hides files", () => {
  // The attempt hides src/legacy/exporter.ts and README.md, so its scope list does not have the exporter.
  const hidden = ["README.md", "src/legacy/exporter.ts"];
  const facts: PacketFacts = { ...seededFacts, hidden, scope: seededFacts.scope.filter(({ path }) => !hidden.includes(path)) };
  const hiddenProblems = (change: (value: ComponentPacket) => unknown): string[] => report(change(packet()), facts).problems;
  const withoutExporterNote = (value: ComponentPacket): ComponentPacket =>
    ({ ...value, fileNotes: value.fileNotes.filter(({ path }) => path !== "src/legacy/exporter.ts") });

  test("needs no note and no owner for a hidden file", () => {
    expect(report({ ...withoutExporterNote(packet()), unknownOwners: [] }, facts))
      .toEqual({ problems: [], counts: { components: 4, owned: 8, unknown: 0, notes: 8 } });
  });

  test("accepts a path selector that selects a hidden file", () => {
    expect(hiddenProblems(withoutExporterNote)).toEqual([]);
    expect(hiddenProblems((value) => component("orders", (item) => ({ ...item, paths: [...item.paths, "src/legacy/exporter.ts"] }))(
      { ...withoutExporterNote(value), unknownOwners: [] }))).toEqual([]);
  });

  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a note of a hidden file that cites a read record", (value) => value, ["The note of src/legacy/exporter.ts names a hidden file."]],
    ["a note of a hidden file that the worker did not read", (value) => ({ ...value, fileNotes: value.fileNotes.map((note) =>
      note.path === "src/legacy/exporter.ts" ? { path: note.path, notRead: "The file is hidden." } : note) }),
    ["The note of src/legacy/exporter.ts names a hidden file."]],
    ["a declaration of a hidden file", (value) => ({ ...withoutExporterNote(value), declarations: [{ path: "README.md", kept: true,
      note: "The README names the four components.", readRefs: [readmeRead] }] }), ["The declaration README.md names a hidden file."]],
  ])("names %s", (_name, change, expected) => {
    expect(hiddenProblems(change)).toEqual(expected);
  });
});

describe("the output of a packet with problems", () => {
  // The output for a packet with `count` fields that the form does not have, as lines. `all` is the option --all.
  const extraFields = (count: number, all = false): string[] => PacketCheck.output(report({ ...packet(),
    ...Object.fromEntries(Array.from({ length: count }, (_, number) => [`extra${number + 1}`, true])) }), all).split("\n");
  const extraProblem = (number: number): string => `The packet has the field extra${number}, which the form does not have.`;

  test.each([[20, []], [21, ["The packet has 1 more problem."]], [25, ["The packet has 5 more problems."]]])(
    "prints at most 20 of %p problems, and then the number of the other problems", (count, end) => {
      expect(extraFields(count)).toEqual([...Array.from({ length: 20 }, (_, number) => extraProblem(number + 1)), ...end]);
    });

  // Ticket C9: the option --all prints each problem, each on its own line, and no number of other problems.
  test.each([1, 20, 21, 25, 100])("prints each of %p problems with the option all, and no number of other problems", (count) => {
    expect(extraFields(count, true)).toEqual(Array.from({ length: count }, (_, number) => extraProblem(number + 1)));
  });

  test("prints the same line for a packet without a problem, with and without the option all", () => {
    const result = report(packet());
    expect(PacketCheck.output(result, true)).toBe(PacketCheck.output(result));
    expect(PacketCheck.output(result, true)).toStartWith("The packet has no problem: 4 components, ");
  });

  test("gives the problems in the order of the parts: header, notes, needed notes, components, owners, unknown owners, split " +
    "candidates and declarations", () => {
    const value = packet();
    expect(problems(() => ({
      declarations: [{ path: "src/missing.yaml", kept: true, note: "A note.", readRefs: [readmeRead] }],
      splitCandidates: [{ component: "shipping", reason: "Two parts.", parts: [{ name: "A", paths: ["src/reporting/**"],
        readRefs: [readmeRead] }] }],
      unknownOwners: [{ paths: ["src/old/**"], reason: "Old code." }],
      components: [{ ...value.components[0], readRefs: [missingRead] }, ...value.components.slice(1)],
      fileNotes: [{ path: "src/missing.ts", notRead: "None." }, ...value.fileNotes.filter(({ path }) => !path.startsWith("src/o"))],
      snapshotRef: "snapshot-check", attemptId: "components-001", formatVersion: 1, extra: true,
    }))).toEqual([
      "The packet has the field extra, which the form does not have.",
      "The note of src/missing.ts names no file of the inventory.",
      "The file src/orders/orders.ts needs a note.",
      "The file src/orders/refunds.ts needs a note.",
      `The component billing cites ${missingRead}, which is not a read record of this attempt.`,
      "The file src/legacy/exporter.ts has no owner and no reason.",
      "The selector src/old/** in paths of the entry 1 of unknownOwners selects no file of the inventory.",
      "The split candidate of shipping names no component of the packet.",
      "The split candidate of shipping has one part. A split candidate needs two or more parts.",
      `The part A of the split candidate of shipping cites ${readmeRead}, which is a read record of README.md. That file is not ` +
        "in the part.",
      "The declaration src/missing.yaml names no file of the inventory.",
      `The declaration src/missing.yaml cites ${readmeRead}, which is a read record of README.md, not of src/missing.yaml.`,
    ]);
  });

  test("shows a text with a control character in JSON quotes, so that each problem is one line", () => {
    expect(problems((value) => ({ ...value, fileNotes: [...value.fileNotes, { path: "src/a\nb.ts", notRead: "None." }] })))
      .toEqual(['The note of "src/a\\nb.ts" names no file of the inventory.']);
  });
});
