import type * as Yaml from 'yaml';
import { savedSettings, settingsRef } from './compiler-settings.ts';
import { FrozenModel } from './frozen-model.ts';
import type { InterfacePacket, SurfaceInventory } from './generated/contracts.ts';
import { PublishedComponents, surfaceOfBytes } from './interfaces-inputs.ts';
import { InterfaceModelBuilder } from './interfaces-model.ts';
import { InterfacePacketCheck, type InterfacePacketFacts, type InterfacePacketReport } from './interfaces-packet.ts';
import { type TypeFacts, typeFacts } from './interfaces-types.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { HiddenFiles } from './pass-hidden-paths.ts';
import { allOption, packetFileText, packetText } from './pass-packet-file.ts';
import { counted } from './pass-packet-problems.ts';
import { PassPublication, ReviewFolder } from './pass-publication.ts';
import { PassReads } from './pass-reads.ts';
import { assert, hash } from './record-checks.ts';
import { TrustedModules } from './trusted-modules.ts';

// The actions of the interface pass on the packet of the worker (CR-006, tickets I2 to I4).
// check reads a packet and prints its problems (interfaces-packet.ts): 20 problems and the
// number of the others, or each problem with the option --all after the path of the packet. It
// saves nothing. The check gets the surface inventory of the attempt and the read records of
// the attempt (ticket I4). finish publishes the interface pass from a review folder and freezes
// the model: after checks 1 to 5 it saves the three files of the review folder, the interface
// model (interfaces-model.ts) and the freeze record (frozen-model.ts) in the attempt, and then
// writes run.yaml (pass-publication.ts). verify checks the published interface pass, with the
// check of the frozen model, and writes nothing. After finish, the attempt is closed: collect,
// read and search refuse it. finish and verify print 20 problems and the number of the others,
// and have no option. Ticket D2: check, finish and verify give the check the types that the
// members of the surface inventory name, from the type checker of the inventory, for check 10.
// docs/design/app-a/pass-records.md gives the rules.

// The records of the pass.
const modelName = 'interface-model.json';
const freezeName = 'freeze.json';

// The surface inventory of the attempt with the SHA-256 of its bytes, and the facts of the check of a packet.
interface AttemptFacts { surface: SurfaceInventory; sha256: string; facts: InterfacePacketFacts }

export class InterfacePublication {
  readonly #attempt: PassAttempt;
  #yaml: typeof Yaml | undefined;
  #pass: PassPublication | undefined;

  constructor(attempt: PassAttempt) {
    this.#attempt = attempt;
  }

  // check PACKET [--all]: the line of a packet without a problem. A packet with problems ends the action with one sentence for
  // each problem, as a refusal does: 20 problems and the number of the others, or each problem with the option --all.
  check([path = '', option]: readonly string[]): string {
    const started = this.#attempt.started();
    this.#collected('check', ['surface.json']);
    const { facts } = this.#facts(started);
    return InterfacePacketCheck.output(this.#checked(facts, packetFileText(path), option === allOption));
  }

  // finish FOLDER: checks 1 to 5 of finish, then the publication with the freeze of the model. Returns the line to print.
  finish(folder: string): string {
    const { id } = this.#attempt;
    const started = this.#attempt.started();
    this.#collected('finish', ['surface.json', 'review-prompt.md']);
    this.#publication().refusePublished();
    const published = PublishedComponents.read(this.#attempt, 'finish', started.files);
    const { surface, sha256, facts } = this.#facts(started);
    assert(surface.componentModelRef === published.recordRef && surface.componentModelSha256 === published.sha256,
      `The surface inventory of the attempt ${id} does not name the component model of run.yaml.`);
    const review = new ReviewFolder(folder, this.#attempt.work);
    const report = this.#checked(facts, review.packet);
    review.checkResponse(this.#parser());
    const model = this.#model(review.packet, surface, published);
    const freeze = FrozenModel.text(facts, [{ kind: 'component-model', ref: published.recordRef, sha256: published.sha256 },
      { kind: 'surface-inventory', ref: this.#attempt.fileRef('surface.json'), sha256 },
      { kind: 'interface-model', ref: this.#attempt.fileRef(modelName), sha256: hash(model) }]);
    const { warning } = this.#publication().publish(new Map([...review.files, [modelName, Buffer.from(model)],
      [freezeName, Buffer.from(freeze)]]), modelName);
    return `Published the interface pass of ${id}: ${InterfacePacketCheck.summary(report.counts)}. The model is frozen. ` +
      'Run interfaces verify.' + (warning ? '\n' + warning : '');
  }

  // verify: checks 1 and 2 of verify (pass-publication.ts), then the check of the frozen model, then the saved packet has no
  // problem, and the saved interface model has the bytes that the tool makes from it.
  verify(): string {
    const { id, folder } = this.#attempt;
    const started = this.#attempt.started();
    const registered = this.#publication().verify(modelName);
    const frozen = FrozenModel.of(this.#attempt.work).check();
    const { surface, facts } = this.#facts(started);
    const text = packetText(this.#attempt.registeredBytes(this.#attempt.fileRef('packet.yaml')), `${folder}/packet.yaml`);
    this.#checked(facts, text);
    const model = this.#model(text, surface, PublishedComponents.read(this.#attempt, 'verify', started.files));
    assert(Buffer.from(model).equals(this.#attempt.registeredBytes(this.#attempt.fileRef(modelName))),
      `The saved ${modelName} of the attempt ${id} is not the interface model that the tool makes from the saved packet.`);
    return `Verified the interface pass of ${id}: ${counted(registered, 'registered file')}, and the ${frozen.length} frozen ` +
      'records have their SHA-256.';
  }

  // Refuses an attempt that does not have the records of collect that the action needs.
  #collected(action: string, names: readonly string[]): void {
    for (const name of names) assert(this.#attempt.has(name),
      `Run interfaces collect before interfaces ${action}: the attempt ${this.#attempt.id} has no ${name}.`);
  }

  // The surface inventory of the attempt, with members in files of the inventory that the attempt does not hide and the
  // signature and the lines of each of their declarations, and the SHA-256 of its bytes. The read records of the attempt
  // (ticket I4), and the types that the members of the inventory name (ticket D2). The action refuses an attempt whose
  // surface.json is not the surface inventory of the attempt, or whose read-NNN.json is not a read record of the attempt.
  #facts(started: StartedAttempt): AttemptFacts {
    const { id, folder } = this.#attempt;
    const { start, files } = started;
    const ids = { attemptId: id, snapshotRef: start.snapshotRef };
    const hidden = new HiddenFiles(start.hidden);
    const bytes = this.#attempt.savedFile('surface.json');
    const surface = surfaceOfBytes(bytes, ids, new Set(files.map(file => file.path).filter(path => !hidden.has(path))));
    assert(surface !== undefined && bytes !== undefined, `${folder}/surface.json is not the surface inventory of the attempt ${id}.`);
    return { surface, sha256: hash(bytes), facts: { ...ids, components: surface.components,
      reads: new PassReads(this.#attempt).ranges(started), types: this.#types(started, surface) } };
  }

  // The types that the members of the surface inventory name (ticket D2), with the type checker of the inventory, as collect
  // made it: ts-morph of the trusted checkout, the settings record of Stage 1 with the SHA-256 that run.yaml registers, and the
  // checked bytes of the snapshot files.
  #types({ start, files }: StartedAttempt, surface: SurfaceInventory): TypeFacts {
    const { tsMorph } = new TrustedModules(this.#attempt.tools).syntaxParser();
    const settings = savedSettings(this.#attempt.registeredBytes(settingsRef), start.snapshotRef);
    return typeFacts({ tsMorph, snapshot: { files, snapshotRoot: this.#attempt.snapshotRoot }, settings,
      bytes: indexed => this.#attempt.snapshotBytes(indexed) }, surface);
  }

  // The report of a packet without a problem. A packet with problems ends the action with its problems: 20 of them and the
  // number of the others, or each problem with `all`, the option of check.
  #checked(facts: InterfacePacketFacts, text: string, all = false): InterfacePacketReport {
    const yaml = this.#parser();
    const report = new InterfacePacketCheck(facts, source => yaml.parse(source, { logLevel: 'error' })).check(text);
    assert(report.problems.length === 0, InterfacePacketCheck.output(report, all));
    return report;
  }

  // The bytes of the interface model of a packet that the check accepted, with the surface inventory of the attempt and the
  // names of the components of the published component model.
  #model(text: string, surface: SurfaceInventory, published: PublishedComponents): string {
    const packet = this.#parser().parse(text, { logLevel: 'error' }) as InterfacePacket;
    return new InterfaceModelBuilder({ packet, components: surface.components,
      names: new Map(published.model.components.map(({ id, name }) => [id, name])),
      refs: { packetRef: this.#attempt.fileRef('packet.yaml'), surfaceRef: this.#attempt.fileRef('surface.json'),
        componentModelRef: published.recordRef } }).text();
  }

  // The YAML parser of the trusted checkout. An action loads it when it first reads a YAML text.
  #parser(): typeof Yaml {
    this.#yaml ??= new TrustedModules(this.#attempt.tools).load('yaml', 'YAML') as typeof Yaml;
    return this.#yaml;
  }

  // The publication of the interface pass in run.yaml.
  #publication(): PassPublication {
    this.#pass ??= new PassPublication(this.#attempt, { key: 'interfaces', name: 'interface pass' }, this.#parser());
    return this.#pass;
  }
}
