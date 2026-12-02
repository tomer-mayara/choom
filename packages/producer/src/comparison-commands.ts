import { ComparisonInputs } from './comparison-inputs.ts';
import { ComparisonPublication } from './comparison-publication.ts';
import { PublishedComponents } from './interfaces-inputs.ts';
import { PassAttempt } from './pass-attempt.ts';
import { acceptsCheck } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { PassReads } from './pass-reads.ts';
import { assert } from './record-checks.ts';

// The comparison command (CR-006, pass 5). Tickets L1 and L2 add start and collect. No LLM
// takes part in them. The command works only on a run with a frozen model and a published call
// graph: each action after start makes the check of the frozen model, and then the check that
// run.yaml names a published call graph (comparison-inputs.ts), after its checks of start.json
// and of the inventory. start makes the two checks after check 4 and before check 5, and saves
// start.json. It refuses CHOOM_HIDE_PATHS: the attempt hides the files that the component pass
// hid, so start.json gets a copy of the field hidden of the component model. collect compares
// each edge of the call graph with the frozen model and saves comparison.json (comparison.ts).
// Tickets L3 and L4 add the role of each file, the lists of the uses that the leak list does
// not have, and the call sites that the call graph did not bind. Ticket L5 adds the split
// evidence of each split candidate of the component model. Ticket L6 adds the leak review:
// collect also saves the review list and the prompt of the worker, read and search save the
// records of the worker as in the other passes (pass-reads.ts), check reads the packet of the
// worker, finish publishes the comparison with the leak review, and verify checks the
// publication (comparison-publication.ts). Ticket L7: check also reads the search records of the
// attempt and the classes of the frozen interface model. After finish, the attempt is closed:
// collect, read and search refuse it. A refusal prints one sentence and ends with exit code 1.
// docs/design/app-a/pass-records.md gives the rules.
const [action, ...args] = process.argv.slice(2);
const usage = 'Use comparison start, comparison collect, comparison read PATH [FIRST LAST], comparison search TEXT [--pattern], ' +
  'comparison check PACKET [--all], comparison finish FOLDER, or comparison verify.';

// Makes the attempt folder and saves start.json, and returns the line to print. After check 4 and before check 5, start makes
// the two checks of the comparison, and then start.json gets the field hidden of the published component model.
function start(attempt: PassAttempt, inputs: ComparisonInputs): string {
  let hidden = 0;
  const path = attempt.start(files => {
    inputs.checked('start');
    const { model } = PublishedComponents.read(attempt, 'start', files);
    hidden = model.hidden?.paths.length ?? 0;
    return model.hidden;
  });
  return hidden === 0 ? `Saved ${path}.` : `Saved ${path}. The attempt hides ${counted(hidden, 'file')}.`;
}

// The actions that take no argument. finish takes one argument, the review folder.
const plainActions = ['start', 'collect', 'verify'];

function main(): string {
  assert((plainActions.includes(action ?? '') && args.length === 0) || (action === 'finish' && args.length === 1) ||
    (action === 'check' && acceptsCheck(args)) || PassReads.accepts(action, args), usage);
  assert(action !== 'start' || process.env.CHOOM_HIDE_PATHS === undefined,
    'The comparison hides the files that the component pass hid, so comparison start refuses CHOOM_HIDE_PATHS.');
  const attempt = PassAttempt.open('comparison', import.meta.url);
  const inputs = new ComparisonInputs(attempt);
  if (action === 'start') return start(attempt, inputs);
  const started = attempt.started();
  const checked = inputs.checked(action as string);
  const reads = new PassReads(attempt);
  const publication = new ComparisonPublication(attempt, inputs);
  const actions: Record<string, () => string> = { collect: () => publication.collect(started, checked), read: () => reads.read(args),
    search: () => reads.search(args), check: () => publication.check(started, checked, args),
    finish: () => publication.finish(started, checked, args[0] as string), verify: () => publication.verify(started, checked) };
  return (actions[action as string] as () => string)();
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
