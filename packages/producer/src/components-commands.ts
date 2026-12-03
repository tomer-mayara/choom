import type * as Yaml from 'yaml';
import { OutlineBuilder } from './components-outline.ts';
import { ComponentPrompt } from './components-prompt.ts';
import { ComponentPublication } from './components-publication.ts';
import { ScopeList } from './components-scope.ts';
import { PassAttempt } from './pass-attempt.ts';
import { HiddenFiles, HidePatterns, type Picomatch } from './pass-hidden-paths.ts';
import { acceptsCheck } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { parsedYaml } from './pass-publication.ts';
import { PassReads } from './pass-reads.ts';
import { PassSources } from './pass-sources.ts';
import { assert, object } from './record-checks.ts';
import { openSyntaxReader } from './snapshot-project.ts';
import { StageOneRoles, stageOneReviewRef } from './stage-1-roles.ts';
import type { InventoryFile } from './stage-1-settings.ts';
import { TrustedModules } from './trusted-modules.ts';

// The components command (CR-006, pass 2), the first command of the pass workflow.
// start makes the attempt folder and saves start.json. With CHOOM_HIDE_PATHS, the
// attempt hides the files that the patterns match (pass-hidden-paths.ts). collect saves
// outline.json: what each JavaScript and TypeScript file of the inventory declares, from
// the syntax of that file alone, with no usage data. collect also saves scope.json, the
// files with their Stage 1 roles (components-scope.ts), and review-prompt.md, the prompt
// of the worker of the pass (components-prompt.ts). read saves a source range that the
// worker read, and search saves a text search of the snapshot (pass-reads.ts). check
// reads the packet of the worker and prints its problems (components-packet.ts): 20
// problems and the number of the others, or each problem with the option --all after the
// path of the packet (ticket C9). It saves nothing. finish publishes the component pass
// from a review folder, and verify checks the published component pass
// (components-publication.ts). After finish, the attempt is closed: collect, read and
// search refuse it. A refusal prints one sentence and ends with exit code 1.
const [action, ...args] = process.argv.slice(2);
const usage = 'Use components start, components collect, components read PATH [FIRST LAST], components search TEXT [--pattern], ' +
  'components check PACKET [--all], components finish FOLDER, or components verify.';

// Makes the attempt folder and saves start.json, and returns the line to print. With
// CHOOM_HIDE_PATHS, start checks the form of the setting before checks 3 to 5. After check
// 4, picomatch of the trusted checkout matches the patterns with the files of the
// inventory, and start.json gets the hidden paths.
function start(attempt: PassAttempt): string {
  const setting = process.env.CHOOM_HIDE_PATHS;
  if (setting === undefined) return `Saved ${attempt.start()}.`;
  const patterns = HidePatterns.parse(setting);
  let hidden = 0;
  const path = attempt.start(files => {
    const paths = patterns.hidden(files, new TrustedModules(attempt.tools).load('picomatch', 'picomatch') as Picomatch);
    hidden = paths.paths.length;
    return paths;
  });
  return `Saved ${path}. The attempt hides ${counted(hidden, 'file')}.`;
}

// The role records of the Stage 1 review that run.yaml registers, from the bytes with the SHA-256 that run.yaml registers.
function stageOneRoles(attempt: PassAttempt, yaml: typeof Yaml): StageOneRoles {
  const review = parsedYaml(attempt.registeredBytes(stageOneReviewRef), yaml);
  assert(object(review), `The Stage 1 review ${stageOneReviewRef} is not a YAML mapping.`);
  return new StageOneRoles(review, stageOneReviewRef);
}

// Saves the outline, the scope list and the prompt of the attempt, and returns the three lines to print. collect
// makes the three records before it saves a file, so a refusal saves no file. The outline skips a hidden file,
// the scope list leaves it out, and the prompt gives the number of hidden files.
function collect(attempt: PassAttempt): string {
  const { start, files } = attempt.started();
  attempt.refusePublished();
  for (const name of ['outline.json', 'scope.json', 'review-prompt.md']) attempt.refuseSaved(name);
  const hidden = new HiddenFiles(start.hidden);
  // ts-morph from the trusted checkout, with its parser record.
  const trusted = new TrustedModules(attempt.tools);
  const { tsMorph, parser } = trusted.syntaxParser();
  const bytes = (indexed: InventoryFile): Buffer => attempt.snapshotBytes(indexed);
  const parse = openSyntaxReader({ files, snapshotRoot: attempt.snapshotRoot }, tsMorph);
  const outline = new OutlineBuilder({ ts: tsMorph.ts, parse, bytes })
    .outline({ attemptId: attempt.id, snapshotRef: start.snapshotRef, tool: parser }, files, hidden.paths);
  const roles = stageOneRoles(attempt, trusted.load('yaml', 'YAML') as typeof Yaml);
  const scope = new ScopeList(roles).scope({ attemptId: attempt.id, snapshotRef: start.snapshotRef, reviewRef: stageOneReviewRef },
    new PassSources(bytes).files(files).map(indexed => indexed.path), hidden.paths);
  const notes = scope.files.filter(entry => entry.noteRequired).length;
  const prompt = new ComponentPrompt({ runRef: start.runRef, snapshotRef: start.snapshotRef, attemptId: attempt.id,
    files: outline.files.length, skipped: outline.skipped.length, scopeFiles: scope.files.length, noteFiles: notes,
    hiddenFiles: hidden.size }).text();
  const outlinePath = attempt.save('outline.json', outline);
  const scopePath = attempt.save('scope.json', scope);
  const promptPath = attempt.saveText('review-prompt.md', prompt);
  const declarations = outline.files.reduce((count, entry) => count + entry.declarations.length, 0);
  return `Saved ${outlinePath} with ${outline.files.length} files, ${declarations} declarations and ${outline.skipped.length} ` +
    `skipped files.\nSaved ${scopePath} with ${scope.files.length} files, ${notes} of them with a note required.\n` +
    `Saved ${promptPath} with ${Buffer.byteLength(prompt)} bytes.`;
}

function main(): string {
  assert((['start', 'collect', 'verify'].includes(action ?? '') && args.length === 0) || (action === 'finish' && args.length === 1) ||
    (action === 'check' && acceptsCheck(args)) || PassReads.accepts(action, args), usage);
  const attempt = PassAttempt.open('components', import.meta.url);
  if (action === 'start') return start(attempt);
  if (action === 'collect') return collect(attempt);
  if (action === 'read' || action === 'search') {
    const reads = new PassReads(attempt);
    return action === 'read' ? reads.read(args) : reads.search(args);
  }
  const publication = new ComponentPublication(attempt);
  if (action === 'check') return publication.check(args);
  return action === 'finish' ? publication.finish(args[0] as string) : publication.verify();
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
