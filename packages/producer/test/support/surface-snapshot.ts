import * as tsMorph from "ts-morph";
import type { SurfaceInventory, SurfaceMember } from "../../src/generated/contracts.ts";
import { SurfaceBuilder, type SurfaceSources } from "../../src/interfaces-surface.ts";
import { type TypeFacts, typeFacts } from "../../src/interfaces-types.ts";
import { sourceExtension } from "../../src/record-checks.ts";
import { settingsOf } from "./call-graph-snapshot.ts";
import { withScratch } from "./commands.ts";
import { type PassFiles, savedSnapshot } from "./snapshot-files.ts";

// The surface inventory of interfaces collect (CR-006, ticket I1) on small snapshots in a
// scratch folder. Each case gives the files and the files that each component owns, and if
// necessary the files with the Stage 1 role tests, the settings record and the limit of
// members. The files of a case are in one group of compiler settings with the bundler options.
// Ticket D2: the types that the members of such an inventory and the types of its files name,
// which check 10 of interfaces check reads with the same type checker.

// The files that each component owns, by the ID of the component, in the order of the model.
export type Owners = Record<string, readonly string[]>;
interface SurfaceCase { tests?: readonly string[]; limit?: number; settings?: Record<string, unknown> }

export const surfaceHeader = { attemptId: "interfaces-001", snapshotRef: "snapshot-check",
  componentModelRef: "components-001-file@component-model.json", componentModelSha256: "0".repeat(64),
  tool: { name: "checker", node: "v26.13.0", tsMorph: "28.0.0", typescript: "6.0.2", modules: {} } };

// The sources of the builder for the files, saved in the scratch folder, and the paths of their source files.
function sourcesOf(scratch: string, files: PassFiles, settings?: Record<string, unknown>): { sources: SurfaceSources; paths: string[] } {
  const paths = Object.keys(files).filter((path) => sourceExtension.test(path)).sort();
  const { snapshot, bytes } = savedSnapshot(scratch, files);
  return { sources: { tsMorph, snapshot, settings: settings ?? settingsOf(paths), bytes }, paths };
}

// The surface inventory of the files from their sources.
function inventoryOf({ sources, paths }: ReturnType<typeof sourcesOf>, owners: Owners, { tests = [], limit }: SurfaceCase):
  SurfaceInventory {
  const ownerOf = (path: string): string | null => Object.keys(owners).find((id) => owners[id]?.includes(path)) ?? null;
  return new SurfaceBuilder(sources, limit).inventory(surfaceHeader,
    { components: Object.keys(owners).map((id) => ({ id })), owners: paths.map((path) => ({ path, owner: ownerOf(path) })),
      roles: paths.map((path) => ({ path, roles: tests.includes(path) ? ["tests"] : [] })) });
}

// The surface inventory of the files.
export const surfaceOf = (files: PassFiles, owners: Owners, item: SurfaceCase = {}): SurfaceInventory =>
  withScratch((scratch) => inventoryOf(sourcesOf(scratch, files, item.settings), owners, item));

// The types that the members of the surface inventory of the files and the types of its files name (ticket D2).
export const typeFactsOf = (files: PassFiles, owners: Owners, item: SurfaceCase = {}): TypeFacts => withScratch((scratch) => {
  const found = sourcesOf(scratch, files, item.settings);
  return typeFacts(found.sources, inventoryOf(found, owners, item));
});

// The members of each component of an inventory, in the order of the record.
export const allMembers = (surface: SurfaceInventory): SurfaceMember[] => surface.components.flatMap(({ members }) => members);

// The name of a member in its file: its symbol, and then its member after a dot.
export const nameOf = ({ symbol, member }: SurfaceMember): string => symbol + (member === null ? "" : "." + member);
