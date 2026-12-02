import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// One command line for the producer helpers that run from the tool checkout.
// It starts the helper with the same arguments, environment and terminal and
// exits with the helper's exit code. The helper keeps all producer behavior.

interface ProducerCommand {
  readonly helper: string;
  readonly use: string;
}

export interface HelperCall {
  readonly program: string;
  readonly args: readonly string[];
}

export const producerCommands: ReadonlyMap<string, ProducerCommand> = new Map([
  ["stage-1", { helper: "stage-1-commands.ts", use: "Capture the snapshot and review its settings." }],
  ["components", { helper: "components-commands.ts", use: "Start a component pass attempt, save the outline and the scope list of the source files, the prompt of the worker and each read and search, check the packet of the worker, and publish and verify the component pass." }],
  ["interfaces", { helper: "interfaces-commands.ts", use: "Start an interface pass attempt, save the surface inventory of the components, the prompt of the worker and each read and search, check the packet of the worker, publish the interface pass and freeze the model, and verify the interface pass." }],
  ["call-graph", { helper: "call-graph-commands.ts", use: "Start a call graph pass attempt on a run with a frozen model, save the call graph of the source files, and publish and verify the call graph." }],
  ["comparison", { helper: "comparison-commands.ts", use: "Start a comparison attempt on a run with a frozen model and a published call graph, save the comparison of the call graph with the frozen model, the review list of the leak groups, the prompt of the worker and each read and search, check the packet of the worker, and publish and verify the comparison with its leak review." }],
  ["save", { helper: "save-commands.ts", use: "Start a save attempt on a run with a published comparison, save the candidates of the fixed baseline, the fixed discovery result and the fixed findings record from the records of the run, and publish and verify the fixed files." }],
  ["baseline", { helper: "baseline-commands.ts", use: "Record human decisions about the published baseline of a run, and make the next version." }],
  ["duplication", { helper: "duplication-commands.mjs", use: "Run the separate duplication assessment." }],
  ["recover-capture", { helper: "recover-capture.ts", use: "Recover inputs from a damaged earlier capture." }],
]);

const helperFolder = fileURLToPath(new URL(".", import.meta.url));
const helpRequests = new Set(["help", "--help", "-h"]);

// Returns the process that runs a known command, or undefined for an unknown command.
export function helperCall(argv: readonly string[], node: string = process.execPath): HelperCall | undefined {
  const [name, ...args] = argv;
  const command = name === undefined ? undefined : producerCommands.get(name);
  if (command === undefined) return undefined;
  const helper = join(helperFolder, command.helper);
  return command.helper.endsWith(".py") ? { program: "python3", args: [helper, ...args] } : { program: node, args: [helper, ...args] };
}

export function usage(): string {
  const width = Math.max(...[...producerCommands.keys()].map((name) => name.length));
  const lines = [...producerCommands].map(([name, { helper, use }]) => `  ${name.padEnd(width)}  ${use} (${helper})`);
  return [
    "Usage: producer <command> [action] [arguments...]",
    "",
    "Runs a producer helper from this tool checkout with the same arguments,",
    "environment and terminal, and exits with its exit code.",
    "",
    "Commands:",
    ...lines,
    "",
    "Each Stage 1 action after start and each pass action first checks that the",
    "producer code is the code that started the run. A pass action then checks",
    "that the run uses the pass workflow. The cookbooks and the pass records in",
    "docs/design/app-a give each command.",
    "",
  ].join("\n");
}

function main(argv: readonly string[]): number {
  if (argv[0] !== undefined && helpRequests.has(argv[0])) {
    process.stdout.write(usage());
    return 0;
  }
  const call = helperCall(argv);
  if (call === undefined) {
    process.stderr.write((argv[0] === undefined ? "" : `Unknown producer command: ${argv[0]}\n\n`) + usage());
    return 1;
  }
  const result = spawnSync(call.program, call.args, { stdio: "inherit" });
  if (result.error) {
    process.stderr.write(`Cannot run ${call.program}: ${result.error.message}\n`);
    return 1;
  }
  // End with the same signal as the helper, so a caller sees the same outcome.
  if (result.signal) process.kill(process.pid, result.signal);
  return result.status ?? 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
