import { describe, expect, test } from "bun:test";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { ComponentModelBuilder } from "../../src/components-model.ts";
import type { ComponentPacket, ComponentScopeFile, PassHiddenPaths } from "../../src/generated/contracts.ts";
import { packet, seededFacts } from "../support/component-packet-check.ts";

// The component model of the component pass (CR-006, tickets C5 and C6), which components
// finish saves as component-model.json: the statements of the checked packet, the owner of
// each file of the scope list, and the hidden paths of the attempt. The tests use the
// reviewed packet of the seeded repository.
const modelContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ComponentModel.json" });
const packetRef = "components-001-file@packet.yaml";
const exporterReason = "The exporter formats a stored row of Billing for an old export. The README names no component that exports " +
  "rows.";
const build = (value: ComponentPacket, scope: readonly ComponentScopeFile[] = seededFacts.scope): ComponentModelBuilder =>
  new ComponentModelBuilder({ packet: value, scope, packetRef });

describe("the component model", () => {
  test("has the fields of the contract, the statements of the packet and the owner of each file of the scope list", () => {
    const value = packet();
    const model = build(value).model();
    expect(modelContract(model)).toBe(true);
    const { limits, ...fields } = model;
    expect(fields).toEqual({ formatVersion: 1, attemptId: "components-001", snapshotRef: "snapshot-check", packetRef,
      components: value.components, files: [
        { path: "src/billing/index.ts", owner: "billing", reason: null },
        { path: "src/billing/invoice.ts", owner: "billing", reason: null },
        { path: "src/legacy/exporter.ts", owner: null, reason: exporterReason },
        { path: "src/orders/orders.ts", owner: "orders", reason: null },
        { path: "src/orders/refunds.ts", owner: "orders", reason: null },
        { path: "src/plugins/plugins.ts", owner: "plugins", reason: null },
        { path: "src/reporting/email.ts", owner: "reporting", reason: null },
        { path: "src/reporting/pdf.ts", owner: "reporting", reason: null },
        { path: "test/orders.test.ts", owner: "orders", reason: null },
      ], fileNotes: value.fileNotes, unknownOwners: value.unknownOwners ?? [], splitCandidates: value.splitCandidates ?? [],
      declarations: [] });
    expect(limits.length).toBeGreaterThan(0);
  });

  test("has only the files of the scope list, in the order of the scope list", () => {
    const scope = seededFacts.scope.filter(({ path }) => path.startsWith("src/reporting/"));
    expect(build(packet(), scope).model().files).toEqual([{ path: "src/reporting/email.ts", owner: "reporting", reason: null },
      { path: "src/reporting/pdf.ts", owner: "reporting", reason: null }]);
  });

  test("gives empty lists for the optional lists that the packet does not have", () => {
    const { unknownOwners: _owners, splitCandidates: _candidates, ...value } = packet();
    const scope = seededFacts.scope.filter(({ path }) => path !== "src/legacy/exporter.ts");
    const model = build(value, scope).model();
    expect(modelContract(model)).toBe(true);
    expect({ unknownOwners: model.unknownOwners, splitCandidates: model.splitCandidates, declarations: model.declarations })
      .toEqual({ unknownOwners: [], splitCandidates: [], declarations: [] });
  });

  test("keeps a component that a split candidate marks as one component with its files", () => {
    const value = packet();
    const unmarked = build({ ...value, splitCandidates: [] }).model();
    const model = build(value).model();
    expect(model.splitCandidates.map(({ component }) => component)).toEqual(["reporting"]);
    expect({ components: model.components, files: model.files }).toEqual({ components: unmarked.components, files: unmarked.files });
  });

  test("copies excludePaths and a note of a file that the worker did not read, and a declaration", () => {
    const value = packet();
    const changed: ComponentPacket = { ...value,
      components: value.components.map((item) => (item.id === "billing" ? { ...item, excludePaths: [] } : item)),
      fileNotes: value.fileNotes.map((note) => (note.path === "src/billing/index.ts" ? { path: note.path, notRead: "A barrel." } : note)),
      declarations: [{ path: "README.md", kept: true, note: "The README names the shop.", readRefs: ["components-001-read-010"] }] };
    const model = build(changed).model();
    expect(modelContract(model)).toBe(true);
    expect({ components: model.components, fileNotes: model.fileNotes, declarations: model.declarations })
      .toEqual({ components: changed.components, fileNotes: changed.fileNotes, declarations: changed.declarations ?? [] });
  });
});

describe("the text of the component model", () => {
  test("is JSON with two spaces of indent and a final line feed", () => {
    const builder = build(packet());
    expect(builder.text()).toBe(JSON.stringify(builder.model(), null, 2) + "\n");
  });

  test("has the same bytes for the same inputs, also when the packet writes the fields in another order", () => {
    const value = packet();
    const reversed = Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, Array.isArray(item)
      ? item.map((entry: object) => Object.fromEntries(Object.entries(entry).reverse())) : item])) as unknown as ComponentPacket;
    expect(build(value).text()).toBe(build(packet()).text());
    expect(build(reversed).text()).toBe(build(value).text());
  });

  test("says that the statements are proposals, that a split candidate is a mark, which files it has and what a component owns", () => {
    const limits = build(packet()).model().limits.join("\n");
    for (const words of ["proposal", "not a redesign", "files of the scope list", "not parts of files"]) expect(limits).toContain(words);
  });
});

describe("the component model of an attempt that hides files", () => {
  const exporter = "src/legacy/exporter.ts";
  const hidden: PassHiddenPaths = { patterns: ["src/legacy/**"], paths: [exporter] };
  const hiddenLimit = "The attempt hid the files of hidden from the worker, so the worker did not see a hidden file. In the attempt, " +
    "the read action refuses a hidden path, and the search does not search a hidden file. files has no hidden file.";
  // The reviewed packet without the note of the hidden file and without an owner for it.
  const { unknownOwners: _owners, ...value } = packet();
  const hiddenPacket: ComponentPacket = { ...value, fileNotes: value.fileNotes.filter(({ path }) => path !== exporter) };
  const scope = seededFacts.scope.filter(({ path }) => path !== exporter);

  test("has a copy of the hidden field of start.json before its limits, which the contract accepts", () => {
    const model = new ComponentModelBuilder({ packet: hiddenPacket, scope, packetRef, hidden }).model();
    expect(modelContract(model)).toBe(true);
    expect(model.hidden).toEqual(hidden);
    expect(model.hidden === hidden || model.hidden?.paths === hidden.paths).toBe(false);
    expect(Object.keys(model).slice(-2)).toEqual(["hidden", "limits"]);
    expect(model.files.map(({ path }) => path)).toEqual(scope.map(({ path }) => path));
    expect(model.limits).toEqual([...build(packet()).model().limits, hiddenLimit]);
  });

  test("has no hidden field and no limit of hidden files when the attempt hides no file", () => {
    const model = new ComponentModelBuilder({ packet: packet(), scope: seededFacts.scope, packetRef, hidden: undefined }).model();
    expect(Object.hasOwn(model, "hidden")).toBe(false);
    expect(model.limits).not.toContain(hiddenLimit);
    expect(JSON.stringify(model)).toBe(JSON.stringify(build(packet()).model()));
  });
});

describe("a packet that does not give a file one owner", () => {
  test("is refused, because components check refuses it first", () => {
    const { unknownOwners: _owners, ...value } = packet();
    expect(() => build(value).model()).toThrow(new Error("The packet does not give the file src/legacy/exporter.ts one owner."));
  });
});
