import { savedSettings, settingsRef } from './compiler-settings.ts';
import { PublishedComponents } from './interfaces-inputs.ts';
import { InterfacePrompt } from './interfaces-prompt.ts';
import { InterfacePublication } from './interfaces-publication.ts';
import { savedMessage, SurfaceBuilder } from './interfaces-surface.ts';
import { PassAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { acceptsCheck } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { PassReads } from './pass-reads.ts';
import { assert } from './record-checks.ts';
import { checkerTool } from './stage-4-references.ts';
import { TrustedModules } from './trusted-modules.ts';

// The interfaces command (CR-006, pass 3), the command of the interface pass. Ticket I1
// adds start and collect. start makes the attempt folder and saves start.json. It needs a
// published component pass, and it refuses CHOOM_HIDE_PATHS: the attempt hides the files
// that the component pass hid, so start.json gets a copy of the field hidden of the
// component model. collect saves surface.json, the surface inventory: each member of each
// component that code outside the component can name (interfaces-surface.ts). Ticket I2:
// collect also saves review-prompt.md, the prompt of the worker (interfaces-prompt.ts). read
// saves a source range that the worker read, and search saves a text search of the snapshot,
// as in the component pass (pass-reads.ts). check reads the packet of the worker and prints
// its problems: 20 problems and the number of the others, or each problem with the option
// --all after the path of the packet. It saves nothing. Ticket I3: check also compares the
// signature of an entry with the signatures that surface.json gives to its member. Ticket I4:
// check also compares the read references of the packet with the read records of the attempt.
// Ticket D2: check also applies the type rule to the types that the members of the inventory
// name, with the type checker of the inventory (check 10). finish and verify make it too.
// finish publishes the interface pass from a review folder and freezes the model, and verify
// checks the published interface pass (interfaces-publication.ts). After finish, the attempt
// is closed: collect, read and search refuse it. A refusal prints one sentence and ends with
// exit code 1. docs/design/app-a/pass-records.md gives the rules.
const [action, ...args] = process.argv.slice(2);
const usage = 'Use interfaces start, interfaces collect, interfaces read PATH [FIRST LAST], interfaces search TEXT [--pattern], ' +
  'interfaces check PACKET [--all], interfaces finish FOLDER, or interfaces verify.';

// Makes the attempt folder and saves start.json, and returns the line to print. After check 4 and before check 5, start
// reads the published component pass, and start.json gets the field hidden of its component model.
function start(attempt: PassAttempt): string {
  let hidden = 0;
  const path = attempt.start(files => {
    const { model } = PublishedComponents.read(attempt, 'start', files);
    hidden = model.hidden?.paths.length ?? 0;
    return model.hidden;
  });
  return hidden === 0 ? `Saved ${path}.` : `Saved ${path}. The attempt hides ${counted(hidden, 'file')}.`;
}

// Saves the surface inventory and the prompt of the attempt, and returns the two lines to print. collect reads three
// records, each with the SHA-256 that run.yaml registers: the component model, the scope list of the attempt of the
// component pass, for the Stage 1 role tests, and the settings record of Stage 1, for the compiler settings of each file.
// collect makes the two records before it saves a file, so a refusal saves no file (ticket I2).
function collect(attempt: PassAttempt): string {
  const { start: started, files } = attempt.started();
  attempt.refusePublished();
  for (const name of ['surface.json', 'review-prompt.md']) attempt.refuseSaved(name);
  const published = PublishedComponents.read(attempt, 'collect', files);
  const scope = published.scope(attempt, files);
  const settings = savedSettings(attempt.registeredBytes(settingsRef), started.snapshotRef);
  // ts-morph from the trusted checkout. The record names the type checker with the files that loading it read.
  const { tsMorph, parser } = new TrustedModules(attempt.tools).syntaxParser();
  const header = { attemptId: attempt.id, snapshotRef: started.snapshotRef, componentModelRef: published.recordRef,
    componentModelSha256: published.sha256, tool: { ...parser, name: checkerTool } };
  const surface = new SurfaceBuilder({ tsMorph, snapshot: { files, snapshotRoot: attempt.snapshotRoot }, settings,
    bytes: indexed => attempt.snapshotBytes(indexed) })
    .inventory(header, { components: published.model.components, owners: published.model.files, roles: scope.files });
  const members = surface.components.flatMap(component => component.members);
  const prompt = new InterfacePrompt({ runRef: started.runRef, snapshotRef: started.snapshotRef, attemptId: attempt.id,
    components: surface.components.length, members: members.length, topLevel: members.filter(item => item.member === null).length,
    modelPath: published.recordPath, hiddenFiles: new HiddenFiles(started.hidden).size }).text();
  const surfacePath = attempt.save('surface.json', surface);
  const promptPath = attempt.saveText('review-prompt.md', prompt);
  return `${savedMessage(surfacePath, surface)}\nSaved ${promptPath} with ${Buffer.byteLength(prompt)} bytes.`;
}

// The actions that take no argument. finish takes one argument, the review folder.
const plainActions = ['start', 'collect', 'verify'];

function main(): string {
  assert((plainActions.includes(action ?? '') && args.length === 0) || (action === 'finish' && args.length === 1) ||
    (action === 'check' && acceptsCheck(args)) || PassReads.accepts(action, args), usage);
  assert(action !== 'start' || process.env.CHOOM_HIDE_PATHS === undefined,
    'The interface pass hides the files that the component pass hid, so interfaces start refuses CHOOM_HIDE_PATHS.');
  const attempt = PassAttempt.open('interfaces', import.meta.url);
  const reads = new PassReads(attempt);
  const publication = new InterfacePublication(attempt);
  const actions: Record<string, () => string> = { start: () => start(attempt), collect: () => collect(attempt),
    read: () => reads.read(args), search: () => reads.search(args), check: () => publication.check(args),
    finish: () => publication.finish(args[0] as string), verify: () => publication.verify() };
  return (actions[action as string] as () => string)();
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
