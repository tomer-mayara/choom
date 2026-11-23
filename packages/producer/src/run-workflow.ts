import { lstatSync, readFileSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { RunManifest } from './generated/contracts.ts';
import { refuseChangedProducerCode } from './producer-code.ts';
import { assert, object } from './record-checks.ts';

// The workflow of a run (CR-006): the six stages or the passes. Stage 1 start
// selects it from CHOOM_WORKFLOW. The Stage 1 inputs and run.yaml of a pass run
// have the field `workflow: passes`. A record without the field is a run of the
// six stages, so the records of a run of the six stages keep their bytes.
type Workflow = 'stages' | 'passes';

const descriptions: Record<Workflow, string> = { stages: 'the six-stage workflow', passes: 'the pass workflow' };

export class RunWorkflow {
  readonly workflow: Workflow;

  private constructor(workflow: Workflow) {
    this.workflow = workflow;
  }

  // The workflow that CHOOM_WORKFLOW selects: passes, or stages for the value
  // stages or no value. Stage 1 start refuses another value before it makes the
  // run folder.
  static selected(setting: string | undefined): RunWorkflow {
    assert(setting === undefined || setting === 'stages' || setting === 'passes', 'Unknown workflow in CHOOM_WORKFLOW: ' +
      JSON.stringify(setting) + '. Set it to passes or stages, or leave it unset for stages.');
    return new RunWorkflow(setting === 'passes' ? 'passes' : 'stages');
  }

  // The workflow of a saved record: run.yaml or the Stage 1 inputs. `name` names
  // the record in a refusal.
  static recorded(record: object, name: string): RunWorkflow {
    if (!Object.hasOwn(record, 'workflow')) return new RunWorkflow('stages');
    const { workflow } = record as { workflow: unknown };
    assert(workflow === 'passes', name + ' names an unknown workflow: ' + JSON.stringify(workflow) +
      '. A pass run has workflow: passes, and a run of the six stages has no workflow field.');
    return new RunWorkflow('passes');
  }

  // The field of a saved record of this workflow: `workflow: passes` for a pass
  // run, and no field for a run of the six stages.
  field(): Pick<RunManifest, 'workflow'> {
    return this.workflow === 'passes' ? { workflow: 'passes' } : {};
  }
}

// The parsed run.yaml of a run, or undefined while the run has no run.yaml.
function readManifest(work: string): object | undefined {
  const path = join(work, 'run.yaml');
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry === undefined) return undefined;
  assert(entry.isFile(), 'run.yaml is not a regular file.');
  let manifest: unknown;
  try {
    manifest = parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error('Cannot read run.yaml: ' + (error as Error).message);
  }
  assert(object(manifest), 'run.yaml is not a run manifest.');
  return manifest;
}

// The guard of one command: it finds the workflow of the run from run.yaml and
// refuses a run of the other workflow. Each action of a stage command after
// Stage 1 calls it before it reads or writes other files of the run.
export class WorkflowGuard {
  readonly #command: string;
  readonly #workflow: Workflow;

  // `command` is the name of the command on the command line, such as stage-2.
  constructor(command: string, workflow: Workflow) {
    this.#command = command;
    this.#workflow = workflow;
  }

  // Throws when the run uses the other workflow, or when its run.yaml is not a run
  // manifest or names an unknown workflow. Before Stage 1 finish writes run.yaml,
  // a command of the six stages continues, and its own checks refuse the run. A
  // command of the pass workflow refuses, because it needs a pass run.
  check(work: string): void {
    const manifest = readManifest(work);
    if (manifest === undefined) {
      assert(this.#workflow === 'stages', 'This run has no run.yaml. ' + this.#command + ' is a command of ' +
        descriptions.passes + '. Complete Stage 1 with CHOOM_WORKFLOW=passes first.');
      return;
    }
    const { workflow } = RunWorkflow.recorded(manifest, 'run.yaml');
    assert(workflow === this.#workflow, 'This run uses ' + descriptions[workflow] + '. ' + this.#command +
      ' is a command of ' + descriptions[this.#workflow] + '.');
  }

  // The form of check for a helper: a refusal prints its reason and ends the
  // process with exit code 1. The direct write keeps the reason when the process
  // ends at once.
  refuse(work: string): void {
    try {
      this.check(work);
    } catch (error) {
      writeSync(2, (error as Error).message + '\n');
      process.exit(1);
    }
  }

  // The checks of a helper that runs from the tool checkout: first the check of
  // the producer code that started the run, then this guard.
  refuseAfterProducerCode(work: string, tools: string): void {
    refuseChangedProducerCode(work, tools);
    this.refuse(work);
  }
}
