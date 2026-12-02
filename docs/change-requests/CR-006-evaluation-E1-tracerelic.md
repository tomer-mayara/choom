# CR-006 evaluation E1 — blind recovery of components on TraceRelic

**Date:** 2026-11-24

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E1. This record is for the TraceRelic repository only. E1 on Choom and
evaluation E2 are open.

**Result.** One worker ran the component pass on TraceRelic with the
declarations of the target hidden. It had no import graph, no reference list
and no call graph. Its components agree with the components of the earlier
six-stage run in 96.2% of the pairs of production source files, and in 99.2% of
the pairs of all source files. The two declared components of the target are
coarse: the worker divided the declared collector into the four parts that the
hidden declaration names. The worker also marked one split candidate with
evidence. TraceRelic is small and has clear folders, so this result is
necessary, but it is not sufficient for a large repository.

[Setup](#setup) · [Components](#the-components-that-the-worker-found) ·
[Comparison](#comparison) · [Cost](#what-the-worker-did) ·
[Limits](#limits-of-this-evaluation) · [Findings](#findings-for-the-prompt-and-the-tools) ·
[Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Target | The saved snapshot of the six-stage run `run-003` of TraceRelic: 105 regular files, 64 JavaScript and TypeScript files. |
| Run | `run-pass-001`, a pass run. Its folder is `~/git/work-tracerelic/pass-run-001` on the computer of the owner. It is not in this repository. |
| Tool code | Commit `80b4609` with the work of tickets W2, C1 to C6, G1 to G3 and G5, which was not committed. The producer code digest of the run starts with `cec14ebe`. |
| Stage 1 | One worker made the role review: 34 role records and 36 excerpts of 20 files. It did not read the declarations of the target. |
| Attempt | `components-001`. The scope list has 64 files, and 16 of them are production source files. The prompt has 6,143 bytes. |
| Hidden files | 13 files, with the patterns `**/component.yaml`, `.dependency-cruiser.collector.json` and `docs/specs/**`. These files declare the components, the dependency rules and the interfaces of the target. `README.md`, `AGENTS.md` and the engineering guidelines were not hidden. |
| Worker | One run of Claude Opus 5.5 at the highest effort setting, as a subagent with shell and file tools. Its instructions were the saved prompt of the attempt, and one message with the settings and the limits of its work. |
| Manager review | The manager read the 16 production source files, the files with an unknown owner and the parts of the split candidate, and compared them with the packet before `components finish`. The manager changed nothing in the packet. |

`components finish` published the packet, and `components verify` found 96
registered files. The SHA-256 of `component-model.json` starts with `ef27fd86`.

## The components that the worker found

| Component | Purpose | Production source files |
| --- | --- | --- |
| `collector-command` | Run the `collector history` command. | `apps/collector/src/cli.ts` |
| `collector-config` | Load and check the configuration file, and give the Codex folder that it selects. | The four files of `apps/collector/src/config` |
| `collector-history` | Read the records of local Codex sessions in a time window. | The three files of `apps/collector/src/history`, and `apps/collector/src/recorded-timestamp.ts` |
| `collector-storage` | Define how a collector commits a batch and reads a session. | `apps/collector/src/storage/collector-storage.ts` |
| `shared-logging` | Record a diagnostic and deliver it to the console or to a file. | The four files of `packages/shared/src/logging` |
| `database-check` | Report the database that `DATABASE_URL` selects. | `apps/api/scripts/check-db.mjs` |

Each component also owns its tests and its test fixtures. Four files have an
unknown owner, each with a reason:

- `packages/shared/src/index.ts` holds only the list of harness IDs. Two
  components take a type from it, and neither owns it alone.
- Two environment tests check only external libraries.
- `.habit-hooks/eslint.config.mjs` is tool configuration.

The worker marked `shared-logging` as a split candidate with three parts: the
base logger, the console output and the file output. Its reason is that the
parts have different state, different external systems and different formats.
The worker called this mark a judgment.

The manager review found no statement of the packet that the code contradicts.

## Comparison

The measure is the measure of the plan. For each pair of files, do both
groupings put the two files together, or do both put them apart? A file with an
unknown owner, and a file that the reference does not group, is in no pair.

### With the declared components

The target declares two components, each with one `component.yaml` file:
`local-collector` for `apps/collector`, and `shared` for `packages/shared`.

| Files | Pairs | Agree | Together in both | Apart in both | Together only in the pass | Apart only in the pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 14 production source files | 91 | 58 (63.7%) | 18 | 40 | 0 | 33 |
| 59 source files | 1,711 | 1,500 (87.7%) | 660 | 840 | 0 | 211 |

Each disagreement has one cause. The pass divides the declared
`local-collector` into four components: the command, the configuration, the
history reader and the storage contract. No pair is together in the pass and
apart in the declaration.

This division is not an error of the worker. The hidden `component.yaml` of the
collector names the same parts (`cli`, `configLoader`, `configSchema`,
`historyReader`, `storagePort`). Its hidden dependency rules keep the history
code apart from the configuration loader and from the storage code. The worker
found these parts from the code.

### With the components of the six-stage run

The six-stage run `run-003` had the declarations, a dependency graph and
reference queries. It recorded nine components.

| Files | Pairs | Agree | Together in both | Apart in both | Together only in the pass | Apart only in the pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 15 production source files | 105 | 101 (96.2%) | 15 | 86 | 3 | 1 |
| 60 source files | 1,770 | 1,756 (99.2%) | 650 | 1,106 | 10 | 4 |

The disagreements:

1. **`apps/collector/src/recorded-timestamp.ts`.** The pass gives the file to
   the history reader. The six-stage run gave it to the collector with
   `cli.ts`. Both `cli.ts` and the history filter use the file. The worker
   named this file as a doubt, and gave its reason: the history filter adds its
   own rule to the validator, so a new form of timestamp changes both files.
   This file causes each of the 4 disagreements of the production source files.
2. **The storage contract and its test fixture.** The pass has one component.
   The six-stage run had two: the storage port, and the in-memory fixture with
   its scenarios. The worker put them together because the fixture is the only
   implementation of the port.

Three more differences are not in the numbers:

- The six-stage run gave an owner to the four files that have an unknown owner
  in the pass.
- The six-stage run recorded a parent for the configuration, the history and
  the storage components. The component model of the pass has no parent.
- The six-stage run could not record a split candidate.

## What the worker did

| Measure | Value |
| --- | --- |
| Time | Approximately 12 minutes |
| Tokens of the worker session | Approximately 326,000 |
| Read records | 80, one for each of 80 files: the 64 source files and 16 documents. 3,797 lines. |
| Search records | 8 |
| Runs of `components check` | The packet passed, with no change by the manager. |

The worker read each test file, although the packet needs a note only for the
16 production source files.

## Limits of this evaluation

- **The target is small and tidy.** It has 16 production source files with 562
  lines, and its folders agree with its components. The prompt forbids a folder
  name as a grouping reason, but a tidy target does not test the pass on code
  with bad isolation. Choom is the stronger test.
- **One run.** Evaluation E2 measures how much two runs differ.
- **The references are not the truth.** The declaration is coarse, and the
  six-stage result is another LLM result.
- **The names of the hidden files were visible.** Each search record lists the
  13 hidden paths in the arguments of ripgrep. The worker saw the names of both
  `component.yaml` files. It said that it read none of them, and the read
  records agree.
- **The worker session had more context than the prompt.** As a subagent of the
  manager session, it got the `AGENTS.md` and `CLAUDE.md` files of the tool
  checkout and the titles of the memory notes of the manager. None has
  information about the components of TraceRelic.
- **The README was visible.** It names a collector, an API and a shared
  package. The worker did not keep this division, because the snapshot has no
  API code.
- **The authors of the prompt ran the evaluation.** Evaluation E3 uses a new
  manager and an independent reviewer.

## Findings for the prompt and the tools

| No. | Finding | Proposed action |
| --- | --- | --- |
| F1 | A search record lists each hidden path in `tool.arguments`. | The record keeps the number of hidden files, and not the exclusions. |
| F2 | The prompt asks for one `declarations` entry for each declaration of the target. It does not say what to write when the worker finds none. | Add one sentence to the prompt: write an empty list. |
| F3 | The outline and the scope list name only JavaScript and TypeScript files. The worker had no list of the documents, and used text searches to find them. One search was a pattern for YAML keys. | Give the worker a list of the other files of the snapshot with their Stage 1 roles. |
| F4 | A search for a setting name (`codexPath`) gave each use of the field. This is a reference list in effect. | No tool change. The manager reads the search records in the review. |
| F5 | The prompt does not show `excludePaths` in its example. It does not say what counts as state, or if a test file can get an owner without a read. | Add these rules to the prompt. The second rule decides the cost of a large repository. |
| F6 | The packet has no place for a question or an observation about the target. The worker put four such facts in reasons and in its response (see below). | Add an optional list of questions to the packet. The save pass makes discovery questions from it. |
| F7 | Stage 1 saves each excerpt in the run evidence. An excerpt of a hidden file would stay readable for a later worker. The Stage 1 worker of this run saw the risk and did not read the declarations. | Decide in the guide (ticket D1): the manager tells the Stage 1 worker, or the hidden paths become a setting of the run. |
| F8 | Stage 1 has no role for a development script. `apps/api/scripts/check-db.mjs` counts as a production source file. | No change now. The pass gave the script its own component. |

The worker reported these facts about the target, which no field of the packet
holds:

- The storage port has no implementation in production code. A test fixture
  holds each rule of the storage.
- The command line, the history filter and the storage fixture accept different
  forms of timestamp.
- The collector declares `better-sqlite3` as a production dependency, but only
  a test uses it.
- The README names an API, but the snapshot has no API code.

## Next steps

1. Correct F1, F2 and F5 before the next evaluation run. They are small changes
   of the prompt and of one record.
2. Run E1 on Choom, with the patterns for its declarations. Choom has
   approximately 190 source files outside its test folders, and it declares
   fewer components than its dependency rules imply.
3. Run E2: two new workers on one snapshot.
4. Decide F3 and F6 as tickets of the plan.
