import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { ICruiseResult } from "dependency-cruiser";

type ImportForm = "runtime" | "type" | "inline-type" | "type-query";
type Probe = readonly [from: string, to: string, form: ImportForm, rule?: string];
// A chain for a rule with `reachable`: the first module imports the second, and the second imports the third. The rule
// rejects the first module, because it reaches the third module through the second.
type Chain = readonly [from: string, through: string, to: string, rule: string];

const view = "src/architecture/workspace-view.ts";
const workflow = "src/architecture/load-workflow.ts";
const workspace = "src/architecture/workspace.ts";
const publication = "src/architecture/load-publication.ts";
const codec = "src/lib/baseline-yaml.ts";
const reportCodec = "src/lib/interface-duplication-yaml.ts";
const discoveryCodec = "src/lib/discovery-result-yaml.ts";
const parser = "src/lib/architecture-yaml/parse.ts";
const layout = "src/lib/architecture-layout.ts";
const domain = "src/domain/interface-duplication.ts";
const domainContracts = "src/domain/generated/contracts.ts";
const model = "packages/baseline-model/src/baseline.ts";
const modelContracts = "packages/baseline-model/src/generated/contracts.ts";
const modelData = "packages/baseline-model/src/readonly-data.ts";
const controls = "src/components/workspace-controls.tsx";
const diagram = "src/components/architecture-diagram.tsx";
const platformContracts = "src/platform/generated/contracts.ts";
const applicationBoundary = "application-does-not-import-ui-or-composition";
const codecBoundary = "baseline-codec-uses-domain-and-yaml";
const viewBoundary = "workspace-view-uses-data-bindings";
const analyzerBoundary = "development-analyzers-stay-out-of-app";
const layoutBoundary = "layout-engine-loads-through-composition";
const modelBoundary = "baseline-model-imports-no-app-code";
const modelIndependence = "baseline-model-is-platform-independent";
// The save pass (CR-006) stands for a producer command of the pass workflow.
const producerSave = "packages/producer/src/save-commands.ts";
const producerCli = "packages/producer/src/cli.ts";
const producerFiles = "packages/producer/src/duplication-files.mjs";
const producerCommands = "packages/producer/src/duplication-commands.mjs";
const producerBoundary = "producer-imports-no-app-code";
const producerDuplicationBoundary = "producer-duplication-helpers-use-fixed-app-modules";
// The model passes of the pass workflow (CR-006, ticket C4), the modules that the pass commands share, the check of the
// frozen model, and the graph modules.
const componentPass = "packages/producer/src/components-model.ts";
const interfacePass = "packages/producer/src/interfaces-publication.ts";
const passAttempt = "packages/producer/src/pass-attempt.ts";
const frozenModel = "packages/producer/src/frozen-model.ts";
const callGraph = "packages/producer/src/call-graph.ts";
const callGraphCommands = "packages/producer/src/call-graph-commands.ts";
const comparison = "packages/producer/src/comparison-commands.ts";
const producerChecks = "packages/producer/src/record-checks.ts";
const passBoundary = "producer-model-passes-use-no-graph-module";

const allowed: readonly Probe[] = [
  ["src/App.tsx", workspace, "runtime"],
  ["src/App.tsx", "src/platform/desktop.ts", "runtime"],
  [workspace, workflow, "runtime"],
  [workspace, "src/platform/documents.ts", "runtime"],
  [workspace, layout, "runtime"],
  [controls, view, "type"],
  [controls, "src/architecture/generated/workflow.ts", "type"],
  [view, layout, "type-query"],
  [view, "src/architecture/generated/workflow.ts", "type"],
  [view, domainContracts, "type"],
  [view, modelContracts, "type"],
  [view, modelData, "type"],
  [workflow, platformContracts, "type"],
  [workflow, codec, "runtime"],
  [workflow, reportCodec, "runtime"],
  [workflow, layout, "type"],
  [workflow, publication, "runtime"],
  [publication, domainContracts, "type"],
  [publication, modelContracts, "type"],
  [layout, modelContracts, "type"],
  [layout, "node_modules/elkjs/index.js", "runtime"],
  [diagram, layout, "type"],
  [codec, parser, "runtime"],
  [reportCodec, parser, "runtime"],
  [reportCodec, domain, "runtime"],
  [discoveryCodec, parser, "runtime"],
  [discoveryCodec, "packages/baseline-model/src/discovery-result.ts", "runtime"],
  [codec, model, "runtime"],
  [codec, "src/lib/generated/contracts.ts", "type"],
  [parser, "node_modules/yaml/index.js", "runtime"],
  [domain, "node_modules/zod/index.js", "runtime"],
  [domain, modelContracts, "type"],
  [domainContracts, modelContracts, "type"],
  [model, "node_modules/zod/index.js", "runtime"],
  [model, modelContracts, "type"],
  ["src/platform/browser-documents.ts", platformContracts, "type"],
  [producerSave, "node_modules/yaml/index.js", "runtime"],
  [producerSave, model, "runtime"],
  [producerCli, modelContracts, "type"],
  [producerFiles, codec, "runtime"],
  [producerFiles, parser, "runtime"],
  [producerCommands, domain, "runtime"],
  [producerCommands, reportCodec, "runtime"],
  [callGraphCommands, passAttempt, "runtime"],
  [callGraphCommands, frozenModel, "runtime"],
  [comparison, frozenModel, "runtime"],
  [comparison, callGraph, "runtime"],
  [interfacePass, frozenModel, "runtime"],
  [componentPass, "packages/producer/src/generated/contracts.ts", "type"],
];

const forbidden: readonly Probe[] = [
  [workflow, "src/components/architecture-diagram.tsx", "runtime", applicationBoundary],
  [publication, workspace, "type", applicationBoundary],
  [publication, "node_modules/react/index.js", "type", applicationBoundary],
  [publication, "node:fs", "runtime", "application-does-not-import-runtime-builtins"],
  [publication, "src/platform/generated/unrelated.ts", "type", "application-architecture-uses-platform-contracts"],
  [workflow, "src/platform/documents.ts", "type", "application-architecture-uses-platform-contracts"],
  [workflow, platformContracts, "runtime", "application-platform-imports-are-erased"],
  [publication, platformContracts, "inline-type", "application-platform-imports-are-erased"],
  [view, workflow, "type", viewBoundary],
  [view, "src/platform/documents.ts", "type", viewBoundary],
  [view, "node_modules/react/index.js", "type", viewBoundary],
  [view, modelData, "inline-type", "workspace-view-imports-are-erased"],
  [view, layout, "runtime", "workspace-view-imports-are-erased"],
  [controls, workflow, "type", "components-use-workspace-view"],
  [controls, workspace, "type", "components-use-workspace-view"],
  ["src/App.tsx", workflow, "type", "app-uses-workspace-composition"],
  ["src/App.tsx", "src/platform/documents.ts", "runtime", "app-uses-workspace-composition"],
  ["src/components/architecture-details.tsx", view, "type", "diagram-renders-prepared-data"],
  [workflow, layout, "runtime", layoutBoundary],
  [diagram, layout, "runtime", layoutBoundary],
  [diagram, "node_modules/elkjs/index.js", "runtime", layoutBoundary],
  [codec, layout, "runtime", codecBoundary],
  [codec, "src/lib/generated/unrelated.ts", "type", codecBoundary],
  [codec, "src/platform/documents.ts", "runtime", codecBoundary],
  [codec, workspace, "type", codecBoundary],
  [codec, "node:fs", "runtime", codecBoundary],
  [reportCodec, "node:fs", "runtime", codecBoundary],
  [reportCodec, "src/platform/documents.ts", "runtime", codecBoundary],
  [discoveryCodec, "node:fs", "runtime", codecBoundary],
  [discoveryCodec, layout, "runtime", codecBoundary],
  [parser, layout, "type", codecBoundary],
  [parser, "node_modules/elkjs/index.js", "runtime", codecBoundary],
  ["src/lib/generated/contracts.ts", "src/platform/documents.ts", "type", codecBoundary],
  [domain, "node_modules/yaml/index.js", "runtime", "domain-is-platform-independent"],
  [model, codec, "runtime", modelBoundary],
  [model, domain, "type", modelBoundary],
  [modelContracts, domainContracts, "type", modelBoundary],
  [model, platformContracts, "type", modelBoundary],
  [model, "node_modules/yaml/index.js", "runtime", modelIndependence],
  [model, "node:fs", "runtime", modelIndependence],
  [workspace, "node_modules/dependency-cruiser/index.js", "runtime", analyzerBoundary],
  [workspace, "node_modules/jscpd/index.js", "runtime", analyzerBoundary],
  [workflow, "node_modules/ts-morph/index.js", "type", analyzerBoundary],
  [layout, "src/App.tsx", "type", "libraries-do-not-depend-on-ui-or-platform"],
  [controls, "src/App.tsx", "runtime", "components-do-not-import-app-entrypoints"],
  [domain, platformContracts, "type", "domain-is-platform-independent"],
  ["src/platform/documents.ts", workflow, "type", "platform-does-not-depend-on-workspace"],
  ["src/App.tsx", "node_modules/@tauri-apps/api/index.js", "runtime", "desktop-access-through-adapter"],
  [workspace, "test/support/baseline-fixtures.ts", "type", "no-test-code-in-app"],
  [producerSave, codec, "runtime", producerBoundary],
  [producerSave, "src/platform/documents.ts", "runtime", producerBoundary],
  [producerCli, domainContracts, "type", producerBoundary],
  [producerFiles, "src/platform/documents.ts", "runtime", producerDuplicationBoundary],
  [producerCommands, layout, "runtime", producerDuplicationBoundary],
  [componentPass, callGraph, "runtime", passBoundary],
  [interfacePass, comparison, "type", passBoundary],
  [passAttempt, callGraphCommands, "runtime", passBoundary],
  [frozenModel, callGraph, "type", passBoundary],
];

// A model pass reaches a graph module through a module that is not a pass module.
const reached: readonly Chain[] = [
  ["packages/producer/src/interfaces-surface.ts", producerChecks, "packages/producer/src/call-graph-sites.ts", passBoundary],
  ["packages/producer/src/components-outline.ts", producerChecks, "packages/producer/src/comparison-leaks.ts", passBoundary],
];

function moduleSpecifier(source: string, target: string): string {
  if (target.startsWith("src/") && source.startsWith("src/")) return `@/${target.slice(4)}`;
  if (target.startsWith("node_modules/")) return target.slice("node_modules/".length, -"/index.js".length);
  if (/^(src|test|packages)\//.test(target)) {
    const path = relative(dirname(source), target).replaceAll("\\", "/");
    return path.startsWith(".") ? path : `./${path}`;
  }
  return target;
}

function importStatement(source: string, target: string, form: ImportForm, index: number): string {
  const specifier = JSON.stringify(moduleSpecifier(source, target));
  const alias = `Imported${index}`;
  switch (form) {
    case "runtime": return `import * as ${alias} from ${specifier}; export const value${index} = ${alias};`;
    case "type": return `import type { Marker as ${alias} } from ${specifier}; export type Value${index} = ${alias};`;
    case "inline-type": return `import { type Marker as ${alias} } from ${specifier}; export type Value${index} = ${alias};`;
    case "type-query": return `export type ${alias} = import(${specifier}).Marker;`;
  }
}

async function writeProbeModules(root: string, probes: readonly Probe[]): Promise<void> {
  const modules = new Map<string, string[]>();
  for (const [index, [from, to, form]] of probes.entries()) {
    const statements = modules.get(from) ?? [];
    statements.push(importStatement(from, to, form, index));
    modules.set(from, statements);
    if (!to.startsWith("node:") && !modules.has(to)) modules.set(to, []);
  }
  for (const [path, statements] of modules) {
    const modulePath = join(root, path);
    const folder = dirname(modulePath);
    await mkdir(folder, { recursive: true });
    if (path.startsWith("node_modules/")) {
      await writeFile(join(folder, "package.json"), '{"type":"module","main":"index.js"}\n');
    }
    await writeFile(modulePath, ["export class Marker {}", ...statements, ""].join("\n"));
  }
}

function verifyProbes(report: ICruiseResult, probes: readonly Probe[]): void {
  for (const [from, to, form, rule] of probes) {
    const label = `${form} import ${from} -> ${to}`;
    const builtin = to.startsWith("node:");
    const resolved = builtin ? to.slice("node:".length) : to;
    const edge = report.modules.find((module) => module.source === from)?.dependencies.find((dependency) => dependency.resolved === resolved);
    if (!edge || edge.couldNotResolve) throw new Error(`Probe could not resolve ${label}.`);
    if (builtin && (!edge.coreModule || edge.protocol !== "node:" || !edge.dependencyTypes.includes("core"))) {
      throw new Error(`Probe expected a Node built-in edge for ${label}.`);
    }
    const erased = form === "type" || form === "type-query";
    const typeOnly = form === "type" || form === "inline-type";
    if (edge.preCompilationOnly !== erased || edge.dependencyTypes.includes("type-only") !== typeOnly) {
      throw new Error(`Probe reported unexpected import flags for ${label}.`);
    }
    const violations = report.summary.violations.filter((violation) => violation.from === from && violation.to === resolved);
    if (rule && !violations.some((violation) => violation.rule.name === rule && violation.rule.severity === "error")) {
      throw new Error(`Expected ${rule} to reject ${label}.`);
    }
    if (!rule && violations.length > 0) {
      throw new Error(`Expected ${label} to pass, got ${violations.map((violation) => violation.rule.name).join(", ")}.`);
    }
  }
}

// Each chain is rejected: the report has a violation of the rule from the first module to the third.
function verifyChains(report: ICruiseResult, chains: readonly Chain[]): void {
  for (const [from, through, to, rule] of chains) {
    const rejected = report.summary.violations.some((violation) => violation.from === from && violation.to === to &&
      violation.rule.name === rule && violation.rule.severity === "error");
    if (!rejected) throw new Error(`Expected ${rule} to reject ${from}, which reaches ${to} through ${through}.`);
  }
}

async function checkProbes(repository: string, direct: readonly Probe[], chains: readonly Chain[] = []): Promise<void> {
  // The two imports of a chain are probes without a rule: no rule rejects one of them alone.
  const probes: readonly Probe[] = [...direct, ...chains.flatMap(([from, through, to]): Probe[] =>
    [[from, through, "runtime"], [through, to, "runtime"]])];
  const root = await mkdtemp(join(tmpdir(), "choom-dependency-probes-"));
  try {
    await copyFile(join(repository, "tsconfig.json"), join(root, "tsconfig.json"));
    await copyFile(join(repository, "package.json"), join(root, "package.json"));
    await writeProbeModules(root, probes);
    // Cruise the same source folders as check:dependencies.
    const inputs = ["src", "packages/baseline-model/src", "packages/producer/src"];
    for (const input of inputs) await mkdir(join(root, input), { recursive: true });
    const cruise = Bun.spawnSync([
      "node", join(repository, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs"),
      ...inputs, "--config", join(repository, ".dependency-cruiser.cjs"), "--output-type", "json",
    ], { cwd: root, stdout: "pipe", stderr: "pipe" });
    if (cruise.exitCode !== 0) throw new Error(`Dependency probe cruise failed.\n${cruise.stderr.toString()}`);
    // The JSON reporter uses exit status zero even when a rule rejects an edge.
    const report = JSON.parse(cruise.stdout.toString()) as ICruiseResult;
    verifyProbes(report, probes);
    verifyChains(report, chains);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const repository = fileURLToPath(new URL("..", import.meta.url));
await checkProbes(repository, allowed);
await checkProbes(repository, forbidden, reached);
console.log(`Verified ${allowed.length} allowed and ${forbidden.length} forbidden dependency probes, and ${reached.length} chains.`);
