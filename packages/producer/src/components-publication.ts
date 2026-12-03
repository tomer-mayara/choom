import type * as Yaml from 'yaml';
import { ComponentModelBuilder } from './components-model.ts';
import { PacketCheck, type PacketFacts, type PacketReport } from './components-packet.ts';
import { ScopeList } from './components-scope.ts';
import type { ComponentPacket } from './generated/contracts.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { allOption, packetFileText, packetText } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { PassPublication, ReviewFolder } from './pass-publication.ts';
import { PassReads } from './pass-reads.ts';
import { assert } from './record-checks.ts';
import { stageOneReviewRef } from './stage-1-roles.ts';
import { TrustedModules } from './trusted-modules.ts';

// The actions of the component pass on the packet of the worker (CR-006, tickets C3, C5
// and C9). check reads a packet and prints its problems: 20 of them and the number of the
// others, or each problem with its option --all (ticket C9). It saves nothing. finish
// publishes the component pass from a review folder: it checks the packet, the visible
// response and the call record (ReviewFolder in pass-publication.ts), and saves them with
// the component model (components-model.ts) in the attempt, and then writes run.yaml
// (pass-publication.ts). The response does not have to hold the packet. verify checks the
// published component pass and writes nothing. finish and verify print 20 problems and the
// number of the others, and have no option. In an attempt that hides files, the check gets
// the hidden paths, and the model copies the hidden field of start.json. The packet file of
// check, and the rule of UTF-8 text, are in pass-packet-file.ts, which interfaces check also
// uses (ticket I2). docs/design/app-a/pass-records.md gives the rules.

// The record of the pass.
const modelName = 'component-model.json';

export class ComponentPublication {
  readonly #attempt: PassAttempt;
  #yaml: typeof Yaml | undefined;
  #pass: PassPublication | undefined;

  constructor(attempt: PassAttempt) {
    this.#attempt = attempt;
  }

  // check PACKET [--all]: the line of a packet without a problem, which is the same with and
  // without the option. A packet with problems ends the action with one sentence for each
  // problem, as a refusal does: the first 20 problems and the number of the others, or with
  // the option each problem and no number (ticket C9).
  check([path = '', option]: readonly string[]): string {
    const started = this.#attempt.started();
    this.#collected('check', ['outline.json', 'scope.json']);
    const facts = this.#facts(started);
    return PacketCheck.output(this.#checked(facts, packetFileText(path), option === allOption));
  }

  // finish FOLDER: checks 1 to 4 of finish, then the publication. Returns the line to print.
  finish(folder: string): string {
    const started = this.#attempt.started();
    this.#collected('finish', ['outline.json', 'scope.json', 'review-prompt.md']);
    this.#publication().refusePublished();
    const facts = this.#facts(started);
    const review = new ReviewFolder(folder, this.#attempt.work);
    const report = this.#checked(facts, review.packet);
    review.checkResponse(this.#parser());
    const { model, packet } = this.#model(started, facts, review.packet);
    const { warning } = this.#publication().publish(new Map([...review.files, [modelName, Buffer.from(model)]]), modelName);
    const { components, owned, unknown } = report.counts;
    return `Published the component pass of ${this.#attempt.id}: ${counted(components, 'component')}, ` +
      `${counted(owned, 'file')} with an owner, ${counted(unknown, 'file')} with an unknown owner and ` +
      `${counted(packet.splitCandidates?.length ?? 0, 'split candidate')}. Run components verify.` + (warning ? '\n' + warning : '');
  }

  // verify: checks 1 and 2 of verify (pass-publication.ts), then the saved packet has no
  // problem, and the saved component model has the bytes that the tool makes from it.
  verify(): string {
    const { id, folder } = this.#attempt;
    const started = this.#attempt.started();
    const registered = this.#publication().verify(modelName);
    const facts = this.#facts(started);
    const text = packetText(this.#attempt.registeredBytes(this.#attempt.fileRef('packet.yaml')), `${folder}/packet.yaml`);
    this.#checked(facts, text);
    assert(Buffer.from(this.#model(started, facts, text).model).equals(this.#attempt.registeredBytes(this.#attempt.fileRef(modelName))),
      `The saved ${modelName} of the attempt ${id} is not the component model that the tool makes from the saved packet.`);
    return `Verified the component pass of ${id}: ${counted(registered, 'registered file')}.`;
  }

  // Refuses an attempt that does not have the records of collect that the action needs.
  #collected(action: string, names: readonly string[]): void {
    for (const name of names) assert(this.#attempt.has(name),
      `Run components collect before components ${action}: the attempt ${this.#attempt.id} has no ${name}.`);
  }

  // The facts of the attempt that the packet check compares with a packet: the inventory,
  // the scope list, the read records and the hidden paths. A scope list with a hidden file
  // is not a scope list of the attempt.
  #facts(started: StartedAttempt): PacketFacts {
    const { id, folder } = this.#attempt;
    const { start, files } = started;
    const inventory = files.map(indexed => indexed.path);
    const hidden = new HiddenFiles(start.hidden);
    const scope = ScopeList.saved(this.#attempt.savedJson('scope.json'),
      { attemptId: id, snapshotRef: start.snapshotRef, reviewRef: stageOneReviewRef },
      new Set(inventory.filter(path => !hidden.has(path))));
    assert(scope !== undefined, `${folder}/scope.json is not a scope list of the attempt ${id}.`);
    return { attemptId: id, snapshotRef: start.snapshotRef, inventory, scope: scope.files,
      reads: new PassReads(this.#attempt).saved(started), hidden: [...hidden.paths] };
  }

  // The report of a packet without a problem. A packet with problems ends the action with its problems: 20 of them and
  // the number of the others, or each problem with `all`, the option of check (ticket C9).
  #checked(facts: PacketFacts, text: string, all = false): PacketReport {
    const yaml = this.#parser();
    const report = new PacketCheck(facts, source => yaml.parse(source, { logLevel: 'error' })).check(text);
    assert(report.problems.length === 0, PacketCheck.output(report, all));
    return report;
  }

  // The packet that the check accepted, and the bytes of its component model, with the hidden field of start.json.
  #model({ start }: StartedAttempt, facts: PacketFacts, text: string): { model: string; packet: ComponentPacket } {
    const packet = this.#parser().parse(text, { logLevel: 'error' }) as ComponentPacket;
    return { packet, model: new ComponentModelBuilder({ packet, scope: facts.scope, packetRef: this.#attempt.fileRef('packet.yaml'),
      hidden: start.hidden }).text() };
  }

  // The YAML parser of the trusted checkout. An action loads it when it first reads a YAML text.
  #parser(): typeof Yaml {
    this.#yaml ??= new TrustedModules(this.#attempt.tools).load('yaml', 'YAML') as typeof Yaml;
    return this.#yaml;
  }

  // The publication of the component pass in run.yaml.
  #publication(): PassPublication {
    this.#pass ??= new PassPublication(this.#attempt, { key: 'components', name: 'component pass' }, this.#parser());
    return this.#pass;
  }
}
