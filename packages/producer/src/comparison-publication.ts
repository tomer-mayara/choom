import type * as Yaml from 'yaml';
import { ComparisonBuilder, savedMessage } from './comparison.ts';
import { type CheckedRun, classesOf, type ComparisonInputs, type ComparisonRun } from './comparison-inputs.ts';
import { LeakReviewBuilder } from './comparison-review.ts';
import { groupCounts, ReviewListBuilder, savedListMessage, savedReviewList } from './comparison-review-list.ts';
import { LeakReviewPacketCheck, type LeakReviewFacts, type LeakReviewReport } from './comparison-review-packet.ts';
import { LeakReviewPrompt } from './comparison-review-prompt.ts';
import type { Comparison, ComparisonReviewList, ComparisonReviewPacket } from './generated/contracts.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { allOption, packetFileText, packetText } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { PassPublication, ReviewFolder } from './pass-publication.ts';
import { PassReads } from './pass-reads.ts';
import { assert } from './record-checks.ts';
import { TrustedModules } from './trusted-modules.ts';

// The actions of the comparison that make and publish its records (CR-006, pass 5, tickets
// L1 to L6), after the checks of start.json and of the inventory and after the two checks of
// the comparison (comparison-inputs.ts). collect makes the comparison record (comparison.ts),
// the review list (comparison-review-list.ts) and the prompt of the worker
// (comparison-review-prompt.ts) before it saves a file, and it prints six lines. check reads a
// leak review packet and prints its problems (comparison-review-packet.ts): 20 problems and the
// number of the others, or each problem with the option --all after the path of the packet. It
// saves nothing. The check gets the review list of the attempt, its read records, its search
// records and the class of each member of the frozen interface model (ticket L7): check reads the
// component model and the interface model for the classes, and finish and verify take them from
// the records that they make again. finish
// publishes the comparison from a review folder: after checks 1 to 5 it saves the three files
// of the review folder and the leak review (comparison-review.ts) in the attempt, and then
// writes run.yaml (pass-publication.ts). finish and verify make the comparison record and the
// review list again, as collect does, and compare their bytes with the saved files. Thus a
// change of a record that the comparison read stops them. verify checks the published
// comparison and writes nothing. After finish, the attempt is closed: collect, read and search
// refuse it. finish and verify print 20 problems and the number of the others, and have no
// option. docs/design/app-a/pass-records.md gives the rules.

// The records of collect, in the order of the refusals, and the record of the publication.
const collectedNames = ['comparison.json', 'leak-groups.json', 'review-prompt.md'];
const reviewName = 'leak-review.json';

// The comparison record and the review list that the action made from the records of the run, with their bytes.
interface MadeRecords { run: ComparisonRun; comparison: Comparison; list: ComparisonReviewList; comparisonText: string; listText: string }
// The facts of the check of a packet that the records of the attempt give: all but the classes of the frozen model.
type AttemptFacts = Omit<LeakReviewFacts, 'classes'>;

// The bytes of a record as JSON with two spaces of indent and a final line feed, as each pass saves a record.
const jsonText = (record: unknown): string => JSON.stringify(record, null, 2) + '\n';

export class ComparisonPublication {
  readonly #attempt: PassAttempt;
  readonly #inputs: ComparisonInputs;
  #yaml: typeof Yaml | undefined;
  #pass: PassPublication | undefined;

  constructor(attempt: PassAttempt, inputs: ComparisonInputs) {
    this.#attempt = attempt;
    this.#inputs = inputs;
  }

  // collect: refuses a published attempt and an attempt that has one of its three records, then makes the three records and
  // saves them. Returns the six lines to print: four for the comparison record, one for the review list and one for the prompt.
  collect(started: StartedAttempt, checked: CheckedRun): string {
    const { id } = this.#attempt;
    this.#attempt.refusePublished();
    for (const name of collectedNames) this.#attempt.refuseSaved(name);
    const { run, comparison, list, comparisonText, listText } = this.#records('collect', started, checked);
    const prompt = new LeakReviewPrompt({ runRef: started.start.runRef, snapshotRef: started.start.snapshotRef, attemptId: id,
      groups: list.groups.length, ...groupCounts(list), ...run.paths, hiddenFiles: new HiddenFiles(started.start.hidden).size }).text();
    const comparisonPath = this.#attempt.saveText('comparison.json', comparisonText);
    const listPath = this.#attempt.saveText('leak-groups.json', listText);
    const promptPath = this.#attempt.saveText('review-prompt.md', prompt);
    return [savedMessage(comparisonPath, comparison), savedListMessage(listPath, list),
      `Saved ${promptPath} with ${Buffer.byteLength(prompt)} bytes.`].join('\n');
  }

  // check PACKET [--all]: the line of a packet without a problem. A packet with problems ends the action with one sentence for
  // each problem, as a refusal does: 20 problems and the number of the others, or each problem with the option --all. The action
  // reads the review list, the read records, the search records and then the classes of the frozen interface model.
  check(started: StartedAttempt, checked: CheckedRun, [path = '', option]: readonly string[]): string {
    const { id, folder } = this.#attempt;
    this.#collected('check', collectedNames.slice(0, 2));
    const list = savedReviewList(this.#attempt.savedJson('leak-groups.json'), { attemptId: id, snapshotRef: started.start.snapshotRef });
    assert(list !== undefined, `${folder}/leak-groups.json is not the review list of the attempt ${id}.`);
    const facts = { ...this.#facts(started, list), classes: this.#inputs.classes('check', started, checked) };
    return LeakReviewPacketCheck.output(this.#checked(facts, packetFileText(path), option === allOption));
  }

  // finish FOLDER: checks 1 to 5 of finish, then the publication. Returns the line to print.
  finish(started: StartedAttempt, checked: CheckedRun, folder: string): string {
    const { id } = this.#attempt;
    this.#collected('finish', collectedNames);
    this.#publication().refusePublished();
    const made = this.#made('finish', started, checked, name => this.#attempt.savedFile(name));
    const { list } = made;
    const review = new ReviewFolder(folder, this.#attempt.work);
    const report = this.#checked(this.#madeFacts(started, made), review.packet);
    review.checkResponse(this.#parser());
    const leakReview = this.#review(review.packet, list);
    const { warning } = this.#publication().publish(new Map([...review.files, [reviewName, Buffer.from(leakReview.text())]]),
      reviewName);
    return `Published the comparison of ${id}: ${LeakReviewPacketCheck.summary(report.groups, report.counts)}, and ` +
      `${counted(leakReview.review().proposals.length, 'proposal')}. Run comparison verify.` + (warning ? '\n' + warning : '');
  }

  // verify: checks 1 and 2 of verify (pass-publication.ts), then the comparison record and the review list that the tool makes
  // again have the bytes of the saved files, the saved packet has no problem, and the saved leak review has the bytes that the
  // tool makes from it.
  verify(started: StartedAttempt, checked: CheckedRun): string {
    const { id, folder } = this.#attempt;
    const registered = this.#publication().verify(reviewName);
    const saved = (name: string): Buffer => this.#attempt.registeredBytes(this.#attempt.fileRef(name));
    const made = this.#made('verify', started, checked, saved);
    const { list } = made;
    const text = packetText(saved('packet.yaml'), `${folder}/packet.yaml`);
    this.#checked(this.#madeFacts(started, made), text);
    assert(Buffer.from(this.#review(text, list).text()).equals(saved(reviewName)),
      `The saved ${reviewName} of the attempt ${id} is not the leak review that the tool makes from the saved packet.`);
    return `Verified the comparison of ${id}: ${counted(registered, 'registered file')}, and the ${checked.frozen.length} frozen ` +
      'records have their SHA-256.';
  }

  // Refuses an attempt that does not have the records of collect that the action needs.
  #collected(action: string, names: readonly string[]): void {
    for (const name of names) assert(this.#attempt.has(name),
      `Run comparison collect before comparison ${action}: the attempt ${this.#attempt.id} has no ${name}.`);
  }

  // The comparison record and the review list of the records of the run, as collect makes them.
  #records(action: string, started: StartedAttempt, checked: CheckedRun): MadeRecords {
    const run = this.#inputs.sources(action, started, checked);
    const comparison = new ComparisonBuilder(run.sources).record();
    const list = new ReviewListBuilder(run.list).list(comparison);
    return { run, comparison, list, comparisonText: jsonText(comparison), listText: jsonText(list) };
  }

  // Check 3 of finish and of verify: the comparison record and the review list that the tool makes again have the bytes of the
  // saved files, which `saved` gives. Thus no record that the comparison read changed after collect.
  #made(action: string, started: StartedAttempt, checked: CheckedRun, saved: (name: string) => Buffer | undefined): MadeRecords {
    const made = this.#records(action, started, checked);
    const records: [name: string, text: string, record: string][] = [['comparison.json', made.comparisonText, 'comparison record'],
      ['leak-groups.json', made.listText, 'review list']];
    for (const [name, text, record] of records)
      assert(saved(name)?.equals(Buffer.from(text)) === true, `The file ${this.#attempt.folder}/${name} is not the ${record} that ` +
        'comparison collect makes from the records of the run.');
    return made;
  }

  // The facts of the check of a packet that the attempt gives: the groups of the review list, the read records and the search
  // records of the attempt (ticket L7), in this order. The action refuses an attempt whose read-NNN.json is not a read record of
  // the attempt, or whose search-NNN.json is not a search record of the attempt.
  #facts(started: StartedAttempt, list: ComparisonReviewList): AttemptFacts {
    const reads = new PassReads(this.#attempt);
    return { attemptId: this.#attempt.id, snapshotRef: started.start.snapshotRef, groups: list.groups, reads: reads.ranges(started),
      searches: reads.searches(started) };
  }

  // The facts of the check of a packet in finish and verify: the facts of the attempt with the review list that the action made
  // again, and the class of each member of the interface model that it read again (ticket L7).
  #madeFacts(started: StartedAttempt, { list, run }: MadeRecords): LeakReviewFacts {
    return { ...this.#facts(started, list), classes: classesOf(run.sources.members) };
  }

  // The report of a packet without a problem. A packet with problems ends the action with its problems: 20 of them and the
  // number of the others, or each problem with `all`, the option of check.
  #checked(facts: LeakReviewFacts, text: string, all = false): LeakReviewReport {
    const yaml = this.#parser();
    const report = new LeakReviewPacketCheck(facts, source => yaml.parse(source, { logLevel: 'error' })).check(text);
    assert(report.problems.length === 0, LeakReviewPacketCheck.output(report, all));
    return report;
  }

  // The leak review of a packet that the check accepted, with the review list of the attempt.
  #review(text: string, list: ComparisonReviewList): LeakReviewBuilder {
    const packet = this.#parser().parse(text, { logLevel: 'error' }) as ComparisonReviewPacket;
    return new LeakReviewBuilder({ packet, groups: list.groups, refs: { packetRef: this.#attempt.fileRef('packet.yaml'),
      comparisonRef: this.#attempt.fileRef('comparison.json'), listRef: this.#attempt.fileRef('leak-groups.json') } });
  }

  // The YAML parser of the trusted checkout. An action loads it when it first reads a YAML text.
  #parser(): typeof Yaml {
    this.#yaml ??= new TrustedModules(this.#attempt.tools).load('yaml', 'YAML') as typeof Yaml;
    return this.#yaml;
  }

  // The publication of the comparison in run.yaml.
  #publication(): PassPublication {
    this.#pass ??= new PassPublication(this.#attempt, { key: 'comparison', name: 'comparison' }, this.#parser());
    return this.#pass;
  }
}
