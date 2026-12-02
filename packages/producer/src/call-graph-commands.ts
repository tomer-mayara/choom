import type * as Yaml from 'yaml';
import { CallGraphBuilder, savedMessage } from './call-graph.ts';
import { CallGraphPublication } from './call-graph-publication.ts';
import { savedSettings, settingsRef } from './compiler-settings.ts';
import { PassAttempt } from './pass-attempt.ts';
import { assert } from './record-checks.ts';
import type { Picomatch } from './stage-4-graph-profile.ts';
import { checkerTool } from './stage-4-references.ts';
import { TrustedModules } from './trusted-modules.ts';

// The call-graph command (CR-006, pass 4). No LLM takes part. The command works only on a run
// with a frozen model: each action makes the check of the frozen model (ticket C4,
// call-graph-publication.ts). start makes the attempt folder and saves start.json. collect saves
// call-graph.json: the edges from each use site of a JavaScript or TypeScript file of the
// inventory to the declaration of another file that the TypeScript type checker binds it to, the
// call sites of each file, the call sites that the type checker cannot bind and the links of the
// workspace members. finish publishes the call graph in run.yaml, and verify checks the published
// call graph (ticket G6). After finish, the attempt is closed: collect refuses it. start refuses
// CHOOM_HIDE_PATHS, because the call graph needs each file. A refusal prints one sentence and
// ends with exit code 1.
const [action, ...args] = process.argv.slice(2);
const usage = 'Use call-graph start, call-graph collect, call-graph finish, or call-graph verify.';
const actions = ['start', 'collect', 'finish', 'verify'];

// Saves the call graph of the attempt and returns the message to print. After the checks of start.json, of the inventory and
// of the frozen model, collect refuses a published attempt and an attempt that has the record.
function collect(attempt: PassAttempt, publication: CallGraphPublication): string {
  const { start, files } = publication.started();
  attempt.refusePublished();
  attempt.refuseSaved('call-graph.json');
  // The registered settings record of Stage 1 gives the compiler settings of each file.
  const settings = savedSettings(attempt.registeredBytes(settingsRef), start.snapshotRef);
  // ts-morph from the trusted checkout. The record names the type checker with the files that loading it read.
  const trusted = new TrustedModules(attempt.tools);
  const { tsMorph, parser } = trusted.syntaxParser();
  // picomatch and the YAML parser from the trusted checkout find the workspace members. They load after ts-morph:
  // ts-morph also loads picomatch, and the record of the type checker names the files that loading ts-morph read.
  const picomatch = trusted.load('picomatch', 'picomatch') as Picomatch;
  const { parse } = trusted.load('yaml', 'YAML') as typeof Yaml;
  const graph = new CallGraphBuilder({ tsMorph, picomatch, parseYaml: parse, snapshot: { files, snapshotRoot: attempt.snapshotRoot },
    settings, bytes: indexed => attempt.snapshotBytes(indexed) })
    .graph({ attemptId: attempt.id, snapshotRef: start.snapshotRef, tool: { ...parser, name: checkerTool } });
  return savedMessage(attempt.save('call-graph.json', graph), graph);
}

function main(): string {
  assert(actions.includes(action ?? '') && args.length === 0, usage);
  assert(action !== 'start' || process.env.CHOOM_HIDE_PATHS === undefined,
    'The call graph needs each file of the snapshot, so call-graph start refuses CHOOM_HIDE_PATHS.');
  const attempt = PassAttempt.open('call-graph', import.meta.url);
  const publication = new CallGraphPublication(attempt);
  const run: Record<string, () => string> = {
    // start makes the check of the frozen model after check 4 and before check 5, so a refused start makes no attempt folder.
    start: () => `Saved ${attempt.start(() => {
      publication.frozen();
      return undefined;
    })}.`,
    collect: () => collect(attempt, publication),
    finish: () => publication.finish(),
    verify: () => publication.verify(),
  };
  return (run[action as string] as () => string)();
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
