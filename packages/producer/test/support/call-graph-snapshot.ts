import { expect } from "bun:test";
import { createRequire } from "node:module";
import * as tsMorph from "ts-morph";
import { parse } from "yaml";
import { CallGraphBuilder } from "../../src/call-graph.ts";
import type { CallGraph, CallGraphEdge, CallGraphUnboundSite } from "../../src/generated/contracts.ts";
import { sourceExtension } from "../../src/record-checks.ts";
import type { Picomatch } from "../../src/stage-4-graph-profile.ts";
import { withScratch } from "./commands.ts";
import { savedSnapshot } from "./snapshot-files.ts";
import { rangeIn } from "./source-ranges.ts";

// The call graph builder of call-graph collect (CR-006, tickets G1 to G3 and G5) on small
// snapshots in a scratch folder. Each case gives the files and, if necessary, the
// settings record and the limits of size. « and » mark the name at a site in the text
// of the caller file.
const picomatch = createRequire(import.meta.url)("picomatch") as Picomatch;
export type Files = Record<string, string | Buffer | number>;
type Settings = Record<string, unknown>;
// The limits of size of the builder: the number of edges, and of unbound call sites of each reason, that the record holds.
type Limits = ConstructorParameters<typeof CallGraphBuilder>[1];
// An expected edge: the caller path, the marked name at the site, the kind, the target as
// <path>#<symbol> or <path>#<symbol>.<member>, and the written path.
export interface Expected { path: string; at: string; kind: CallGraphEdge["kind"]; to: string; written: string | null }
// An expected unbound call site: the caller path, the marked name of the member or the callee, the kind, the
// reason, the expression and the written path.
export interface ExpectedSite {
  path: string; at: string; kind: CallGraphUnboundSite["kind"]; reason: CallGraphUnboundSite["reason"]; expression: string;
  written: string | null;
}

export const header = { attemptId: "call-graph-001", snapshotRef: "snapshot-check",
  tool: { name: "checker", node: "v26.13.0", tsMorph: "28.0.0", typescript: "6.0.2", modules: {} } };
// ES modules with bundler resolution, so that a relative import needs no extension, and JSX for .tsx files.
export const bundlerOptions = { target: 99, module: 99, moduleResolution: 100, jsx: 4 };

// A settings record with one parsed configuration for each group: its compiler options and the source files that it selects.
export function settingsWith(...groups: [Record<string, unknown>, string[]][]): Settings {
  return { formatVersion: 2, snapshotId: "snapshot-check", virtualRoot: "/repo", parsingProfile: null,
    configs: groups.map(([compilerOptions, fileNames], index) => ({ path: `/repo/tsconfig.${index}.json`, status: "parsed",
      diagnostics: [], declared: {}, compilerOptions, fileNames, references: [] })) };
}

// A settings record whose parsed configurations select the source files of each group, in order, with the bundler options.
export const settingsOf = (...groups: string[][]): Settings =>
  settingsWith(...groups.map((fileNames): [Record<string, unknown>, string[]] => [bundlerOptions, fileNames]));

// The call graph of the files: a text, bytes, or only the size of a file that the builder must not read.
export function graphOf(files: Files, settings = settingsOf(Object.keys(files).filter((path) => sourceExtension.test(path))),
  limits?: Limits): CallGraph {
  return withScratch((scratch) => {
    const { snapshot, bytes } = savedSnapshot(scratch, files);
    return new CallGraphBuilder({ tsMorph, picomatch, parseYaml: parse, snapshot, settings, bytes }, limits).graph(header);
  });
}

// The unbound call sites in the order of the record: the caller path, the range of the member name or the callee, the
// kind, the reason, the expression and the written path.
export function expectUnbound(files: Files, graph: CallGraph, expected: ExpectedSite[]): void {
  expect(graph.unbound.map(({ from, kind, reason, expression, writtenPath }) => ({ path: from.path, range: [from.start, from.end],
    kind, reason, expression, written: writtenPath })))
    .toEqual(expected.map(({ path, at, kind, reason, expression, written }) =>
      ({ path, range: rangeIn(String(files[path]), at), kind, reason, expression, written })));
}

// The coverage entries of the record as [path, callSites, bound, outside, unbound].
export const coverageOf = (graph: CallGraph): [string, number, number, number, number][] =>
  graph.coverage.map(({ path, callSites, bound, outside, unbound }) => [path, callSites, bound, outside, unbound]);

// The edges in the order of the record: the caller path, the range of the name, the kind, the target and the written path.
export function expectEdges(files: Files, graph: CallGraph, expected: Expected[]): void {
  expect(graph.edges.map(({ from, kind, to, writtenPath }) => ({ path: from.path, range: [from.start, from.end], kind,
    to: `${to.path}#${to.symbol}${to.member === null ? "" : "." + to.member}`, written: writtenPath })))
    .toEqual(expected.map(({ path, at, kind, to, written }) => ({ path, range: rangeIn(String(files[path]), at), kind, to, written })));
}

// The callers of the edges: the top-level declaration and the function or method that hold each site.
export const callers = (graph: CallGraph): [string | null, string | null][] =>
  graph.edges.map(({ from }) => [from.symbol, from.declaration]);
