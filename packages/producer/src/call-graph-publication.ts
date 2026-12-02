import type * as Yaml from 'yaml';
import { FrozenModel, type FrozenRecord } from './frozen-model.ts';
import type { CallGraph } from './generated/contracts.ts';
import type { PassAttempt, StartedAttempt } from './pass-attempt.ts';
import { counted } from './pass-packet-problems.ts';
import { PassPublication } from './pass-publication.ts';
import { assert, object } from './record-checks.ts';
import { TrustedModules } from './trusted-modules.ts';

// The gate and the publication of the call graph (CR-006, tickets C4 and G6). The call graph
// command works only on a run with a frozen model: each action makes the check of the frozen
// model (frozen-model.ts). start makes it after check 4 and before check 5 of the start
// checks, so a refused start makes no attempt folder. collect, finish and verify make it after
// their checks of start.json and of the inventory (started), and before each other check.
// finish publishes the call graph of the attempt: it takes no review folder, because no LLM
// takes part, and it saves no file in the attempt. It registers each file of the attempt folder
// in run.yaml, with callGraph in progress and in passes (pass-publication.ts). After finish, the
// attempt is closed. verify checks the published call graph and writes nothing. It does not
// make the call graph again: it shows that the saved record did not change after finish.
// finish and verify check the record only as far as they read it. docs/design/app-a/pass-records.md
// gives the checks and the lines that the two actions print.

// The record of the pass, and the fields of the record that finish and verify read.
const recordName = 'call-graph.json';
type ReadGraph = Pick<CallGraph, 'formatVersion' | 'attemptId' | 'snapshotRef' | 'edges' | 'omittedEdges'>;

// The value of JSON bytes, or undefined when the bytes are not JSON.
function parsedJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return undefined;
  }
}

export class CallGraphPublication {
  readonly #attempt: PassAttempt;
  #pass: PassPublication | undefined;

  constructor(attempt: PassAttempt) {
    this.#attempt = attempt;
  }

  // The check of the frozen model of the run. Returns the frozen records.
  frozen(): FrozenRecord[] {
    return FrozenModel.of(this.#attempt.work).check();
  }

  // The checks of start.json and of the inventory of a later action, and then the check of the frozen model.
  started(): StartedAttempt {
    const started = this.#attempt.started();
    this.frozen();
    return started;
  }

  // finish: after the check of the frozen model, checks 1 to 3, then the publication. Returns the line to print.
  finish(): string {
    const { id } = this.#attempt;
    const { start } = this.started();
    assert(this.#attempt.has(recordName), `Run call-graph collect before call-graph finish: the attempt ${id} has no ${recordName}.`);
    this.#publication().refusePublished();
    const { graph, bytes } = this.#graph(this.#attempt.savedFile(recordName), start.snapshotRef);
    // The publication saves no file. It refuses a call-graph.json whose bytes changed after the check.
    const { warning } = this.#publication().publish(new Map([[recordName, bytes]]), recordName);
    return `Published the call graph of ${id}: ${counted(graph.edges.length, 'edge')}. Run call-graph verify.` +
      (warning ? '\n' + warning : '');
  }

  // verify: after the check of the frozen model, checks 1 and 2 of verify (pass-publication.ts), then the registered
  // call-graph.json is the call graph of the attempt.
  verify(): string {
    const { id } = this.#attempt;
    const { start } = this.#attempt.started();
    const frozen = this.frozen();
    const registered = this.#publication().verify(recordName);
    this.#graph(this.#attempt.registeredBytes(this.#attempt.fileRef(recordName)), start.snapshotRef);
    return `Verified the call graph of ${id}: ${counted(registered, 'registered file')}, and the ${frozen.length} frozen ` +
      'records have their SHA-256.';
  }

  // Check 3 of finish: the bytes of call-graph.json, or undefined for a file that is not a regular file, are a JSON record with
  // formatVersion 1, the attempt ID and the snapshot ID of the attempt, the list edges and the number omittedEdges, which is a
  // count. Returns the record and its bytes.
  #graph(bytes: Buffer | undefined, snapshotRef: string): { graph: ReadGraph; bytes: Buffer } {
    const { id, folder } = this.#attempt;
    const value = bytes === undefined ? undefined : parsedJson(bytes);
    assert(bytes !== undefined && object(value) && value.formatVersion === 1 && value.attemptId === id &&
      value.snapshotRef === snapshotRef && Array.isArray(value.edges) && Number.isSafeInteger(value.omittedEdges) &&
      (value.omittedEdges as number) >= 0, `${folder}/${recordName} is not the call graph of the attempt ${id}.`);
    return { graph: value as unknown as ReadGraph, bytes };
  }

  // The publication of the call graph in run.yaml, with the YAML module of the trusted checkout, which writes run.yaml.
  #publication(): PassPublication {
    this.#pass ??= new PassPublication(this.#attempt, { key: 'callGraph', name: 'call graph' },
      new TrustedModules(this.#attempt.tools).load('yaml', 'YAML') as typeof Yaml);
    return this.#pass;
  }
}
