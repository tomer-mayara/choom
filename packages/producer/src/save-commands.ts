import { PassAttempt } from './pass-attempt.ts';
import { assert } from './record-checks.ts';
import { SaveInputs } from './save-inputs.ts';
import { SavePublication } from './save-publication.ts';

// The save command (CR-006, pass 6, tickets S1 and S3). A tool makes the fixed files of a pass run
// from its registered records: no LLM takes part. The command has four actions: start, collect,
// finish and verify, and none takes an argument. start makes the attempt and saves start.json,
// after the five checks of the save pass (save-inputs.ts): the frozen model, a published call
// graph, a published comparison, a run that is not complete and a run without a reference
// baseline. It refuses CHOOM_HIDE_PATHS: the save pass reads no file of the snapshot and hides
// nothing, so start.json has no field hidden. Each later action makes checks 1 to 3 again after
// its checks of start.json and of the inventory, and collect and finish also make checks 4 and 5.
// collect makes the candidates of the four fixed files (the baseline, the discovery result, the
// findings record and the report) and the two records of the attempt, finish writes the fixed
// files and completes the run, and verify checks the complete run (save-publication.ts). A refusal
// prints one sentence and ends with exit code 1. docs/design/app-a/pass-records.md gives the
// rules.
const [action, ...args] = process.argv.slice(2);
const usage = 'Use save start, save collect, save finish, or save verify.';
const actions = ['start', 'collect', 'finish', 'verify'];

function main(): string {
  assert(actions.includes(action ?? '') && args.length === 0, usage);
  assert(action !== 'start' || process.env.CHOOM_HIDE_PATHS === undefined,
    'The save pass hides no file, so save start refuses CHOOM_HIDE_PATHS.');
  const attempt = PassAttempt.open('save', import.meta.url);
  const inputs = new SaveInputs(attempt);
  // After check 4 and before check 5, start makes the five checks of the save pass. start.json gets no field hidden.
  if (action === 'start') return `Saved ${attempt.start(() => {
    inputs.checked('start', true);
    return undefined;
  })}.`;
  const started = attempt.started();
  const publication = new SavePublication(attempt, inputs);
  const run: Record<string, () => string> = { collect: () => publication.collect(started), finish: () => publication.finish(started),
    verify: () => publication.verify(started) };
  return (run[action as string] as () => string)();
}

try {
  console.log(main());
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
