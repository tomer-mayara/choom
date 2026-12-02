import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import contracts from "../../../../cookbook/interfaces/generated/contracts.schema.json";
import { FrozenModel, type FrozenRun } from "../../src/frozen-model.ts";
import type { ModelFreezeRecord } from "../../src/generated/contracts.ts";

// The freeze of the model of a pass run (CR-006, ticket I4): the freeze record that interfaces
// finish saves as freeze.json, and the check of the frozen model that each later action that
// reads the model makes first. The run double has a run.yaml with a published component pass
// and a published interface pass, and the bytes of each registered file.
type Json = Record<string, unknown>;
const freezeContract = addFormats(new Ajv2020({ schemas: [contracts], ownProperties: true })).compile({ $ref: "ModelFreeze.json" });
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const ids = { attemptId: "interfaces-001", snapshotRef: "snapshot-check" };
const refs = { component: "components-001-file@component-model.json", surface: "interfaces-001-file@surface.json",
  model: "interfaces-001-file@interface-model.json", freeze: "interfaces-001-file@freeze.json" };
const pathOf = (ref: string): string => `evidence/${ref.replace("-file@", "/")}`;
const notFrozen = "The model of the run is not frozen: run interfaces finish.";
const changed = (name: string, ref: string): string => `The ${name} ${ref} changed after the freeze of the model.`;
const unregistered = `run.yaml does not register the freeze record ${refs.freeze} with the SHA-256 of its bytes.`;
const notFreeze = `The record ${refs.freeze} is not a freeze record of the attempt interfaces-001.`;

// The bytes of the three records of the model.
const texts: Record<string, string> = { [refs.component]: '{"components":[]}\n', [refs.surface]: '{"members":[]}\n',
  [refs.model]: '{"interfaces":[]}\n' };
const frozenRecords = (): ModelFreezeRecord[] => [{ kind: "component-model", ref: refs.component, sha256: sha256(texts[refs.component] ?? "") },
  { kind: "surface-inventory", ref: refs.surface, sha256: sha256(texts[refs.surface] ?? "") },
  { kind: "interface-model", ref: refs.model, sha256: sha256(texts[refs.model] ?? "") }];

// A run whose files have these texts by artifact ID, each registered with the SHA-256 of its text, with the freeze record of the
// three records of the model. `change` changes run.yaml.
function frozenRun(files: Record<string, string> = {}, change: (manifest: Json) => Json = (manifest) => manifest): FrozenRun {
  const all: Record<string, string> = { ...texts, [refs.freeze]: FrozenModel.text(ids, frozenRecords()), ...files };
  const manifest = change({ id: "run-check", snapshot: { id: "snapshot-check" },
    progress: { inventory: "complete", components: "complete", interfaces: "complete" },
    passes: { components: { attemptRef: "components-001", recordRef: refs.component },
      interfaces: { attemptRef: "interfaces-001", recordRef: refs.model } },
    artifacts: Object.fromEntries(Object.entries(all).map(([ref, text]) => [ref, { path: pathOf(ref), sha256: sha256(text) }])) });
  const bytes = new Map(Object.entries(all).map(([ref, text]) => [pathOf(ref), Buffer.from(text)]));
  return { manifest, bytes: (path) => bytes.get(path) };
}
// The run with a change to one entry of artifacts.
const withArtifact = (ref: string, change: (entry: Json) => Json | undefined) => (manifest: Json): Json => {
  const artifacts = { ...manifest.artifacts as Record<string, Json> };
  const entry = change(artifacts[ref] as Json);
  if (entry === undefined) delete artifacts[ref];
  else artifacts[ref] = entry;
  return { ...manifest, artifacts };
};
const checked = (run: FrozenRun) => () => new FrozenModel(run).check();

describe("the freeze record", () => {
  test("names the component model, the surface inventory and the interface model with their SHA-256, in this order", () => {
    const record = FrozenModel.record(ids, frozenRecords());
    expect(freezeContract(record)).toBe(true);
    expect(Object.keys(record)).toEqual(["formatVersion", "attemptId", "snapshotRef", "records", "limits"]);
    expect({ ...record, limits: record.limits.length > 0 }).toEqual({ formatVersion: 1, ...ids, records: frozenRecords(), limits: true });
  });

  test("gives the same bytes for the same records: JSON with two spaces of indent and a final line feed", () => {
    expect(FrozenModel.text(ids, frozenRecords())).toBe(JSON.stringify(FrozenModel.record(ids, frozenRecords()), null, 2) + "\n");
  });
});

describe("the check of the frozen model", () => {
  test("gives the three records with their paths and bytes when no record changed", () => {
    expect(new FrozenModel(frozenRun()).check()).toEqual(frozenRecords().map((record) => ({ ...record, path: pathOf(record.ref),
      bytes: Buffer.from(texts[record.ref] ?? "") })));
  });

  test.each<[string, (manifest: Json) => Json]>([
    ["no interfaces: complete", (manifest) => ({ ...manifest, progress: { inventory: "complete", components: "complete" } })],
    ["no published interface pass", ({ passes: _passes, ...manifest }) => manifest],
    ["an interface pass without an attempt", (manifest) => ({ ...manifest, passes: { ...manifest.passes as Json,
      interfaces: { recordRef: refs.model } } })],
    ["an interface pass whose record is not its interface model", (manifest) => ({ ...manifest, passes: { ...manifest.passes as Json,
      interfaces: { attemptRef: "interfaces-001", recordRef: refs.freeze } } })],
  ])("refuses a run with %s", (_name, change) => {
    expect(checked(frozenRun({}, change))).toThrow(notFrozen);
  });

  test.each<[string, Record<string, string>, (manifest: Json) => Json]>([
    ["that run.yaml does not register", {}, withArtifact(refs.freeze, () => undefined)],
    ["whose bytes changed", { [refs.freeze]: "{}\n" }, withArtifact(refs.freeze, (entry) => ({ ...entry, sha256: sha256("{ }\n") }))],
    ["with a path that is not a path in the run", {}, withArtifact(refs.freeze, (entry) => ({ ...entry, path: "/freeze.json" }))],
  ])("refuses a freeze record %s with one sentence that names it", (_name, files, change) => {
    expect(checked(frozenRun(files, change))).toThrow(unregistered);
  });

  test.each<[string, (record: Json) => unknown]>([
    ["of another attempt", (record) => ({ ...record, attemptId: "interfaces-002" })],
    ["of another snapshot", (record) => ({ ...record, snapshotRef: "snapshot-other" })],
    ["with two records", (record) => ({ ...record, records: (record.records as Json[]).slice(0, 2) })],
    ["with the records in another order", (record) => ({ ...record, records: [...record.records as Json[]].reverse() })],
    ["with a field that the contract does not have", (record) => ({ ...record, extra: true })],
    ["with a record without a SHA-256", (record) => ({ ...record, records: (record.records as Json[]).map((item, index) =>
      (index === 1 ? { ...item, sha256: "abc" } : item)) })],
    ["that is not JSON", () => undefined],
  ])("refuses a freeze record %s", (_name, change) => {
    const value = change(JSON.parse(FrozenModel.text(ids, frozenRecords())) as Json);
    const text = value === undefined ? "{" : JSON.stringify(value);
    expect(checked(frozenRun({ [refs.freeze]: text }))).toThrow(notFreeze);
  });

  test.each<[string, (manifest: Json) => Json, string]>([
    ["passes.components names another component model", (manifest) => ({ ...manifest, passes: { ...manifest.passes as Json,
      components: { attemptRef: "components-002", recordRef: "components-002-file@component-model.json" } } }),
    changed("component model", refs.component)],
    ["passes names no component model", (manifest) => ({ ...manifest, passes: { interfaces: (manifest.passes as Json).interfaces } }),
      changed("component model", refs.component)],
  ])("refuses a run in which %s", (_name, change, message) => {
    expect(checked(frozenRun({}, change))).toThrow(message);
  });

  test("refuses a run whose interface pass names another interface model than the freeze record", () => {
    const records = frozenRecords().map((record) => (record.kind === "interface-model"
      ? { ...record, ref: "interfaces-001-file@other-model.json" } : record));
    expect(checked(frozenRun({ [refs.freeze]: FrozenModel.text(ids, records) })))
      .toThrow(changed("interface model", "interfaces-001-file@other-model.json"));
  });

  test.each<[string, string]>([["component model", refs.component], ["surface inventory", refs.surface],
    ["interface model", refs.model]])("refuses a %s with other bytes and their SHA-256 in run.yaml", (name, ref) => {
    expect(checked(frozenRun({ [ref]: '{"changed":true}\n' }))).toThrow(changed(name, ref));
  });

  test.each<[string, (ref: string) => (manifest: Json) => Json]>([
    ["with another SHA-256 in run.yaml", (ref) => withArtifact(ref, (entry) => ({ ...entry, sha256: "0".repeat(64) }))],
    ["that run.yaml does not register", (ref) => withArtifact(ref, () => undefined)],
    ["whose registered path has no file", (ref) => withArtifact(ref, (entry) => ({ ...entry, path: "evidence/missing.json" }))],
  ])("refuses a record of the model %s", (_name, change) => {
    expect(checked(frozenRun({}, change(refs.surface)))).toThrow(changed("surface inventory", refs.surface));
  });

  test("refuses a record whose bytes changed and whose SHA-256 in run.yaml did not change", () => {
    const run = frozenRun();
    const bytes = (path: string): Buffer | undefined => (path === pathOf(refs.model) ? Buffer.from("{}\n") : run.bytes(path));
    expect(checked({ manifest: run.manifest, bytes })).toThrow(changed("interface model", refs.model));
  });
});
