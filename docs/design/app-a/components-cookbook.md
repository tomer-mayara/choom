# Pass 2: components

Pass 2 finds the components of the target by reading its code. It comes after
Stage 1 and before the [interface pass](interfaces-cookbook.md) in the workflow
of the [guide](start-here.md). LLM workers write a note for each production
source file, group the files into components and mark split candidates. The
tool saves what they read, and it checks and publishes their packet.

## Contents

- [Goal and method](#goal-and-method)
- [Inputs and result](#inputs-and-result)
- [Commands](#commands)
- [The worker](#the-worker)
- [Review before finish](#review-before-finish)
- [Problems and what to do](#problems-and-what-to-do)
- [Records](#records)

## Goal and method

An LLM finds the components because it understands the code. A real component
can have a bad definition, a bad abstraction or bad isolation. So the workers
use no call graph and no dependency graph
([CR-006, goal](../../change-requests/CR-006-component-passes-and-leak-findings.md#goal)).
Passes 4 and 5 later make a call graph and compare it with the model. That
comparison proves nothing when the model comes from the graph.

A component is a unit of code that owns one behavior and the implementation
decisions behind it. It can own state. In this version a component owns whole
files. A file with parts of two components gets an unknown owner, and the
reason names the two components. Two behaviors with different reasons to change
are two components, unless they share a hidden decision. Then they stay one
component with a split candidate mark of two or more parts (ticket C10). The
mark is not a redesign proposal, and the component stays one component
(decision O2).

| The tool | The workers |
| --- | --- |
| `collect` saves the outline: the declarations, exports and members of each JavaScript and TypeScript file. It lists no import, no caller and no reference. | Read each production source file with `components read`, or record why not. Write a note: what the file does, the decisions that it hides, its state and its domain words. |
| `collect` saves the scope list: each JavaScript and TypeScript file with its Stage 1 roles. A production source file has `noteRequired: true`. | Group the files by the decision that they share. The component of a format holds the files that define or repeat its rule, and not the files that only call its code. Give each component a purpose (one behavior) and a grouping reason (the decision that it hides). |
| `collect` saves the prompt of the workers, at most 8 KiB. | Give each file of the scope list one owner, or an unknown owner with a reason. |
| `read` and `search` save each source range and each text search as a record of the attempt. | When the notes show two behaviors with different reasons to change, give each its own component. Mark a split candidate instead when the two share a hidden decision. Give its parts, their files and a reason. |
| `check` checks the packet. `finish` publishes it as the component model. | Write the packet, run `check` and correct each problem. |

These rules make the result useful. The
[decisions](../../change-requests/CR-006-component-passes-and-leak-findings.md#decisions)
of CR-006 give their reasons.

- **Independence (decision O3).** Passes 2 and 3 finish before the call graph
  exists. The outline, the read records and the search records list no import,
  no caller and no reference. A worker sees the import lines of a file that it
  reads: that is reading, not a graph.
- **No other analysis.** The prompt forbids an import graph, a reference list, a
  call graph and the output of another analyzer.
- **No search for users (decision M10).** A worker searches for a domain word, a
  setting name or a data name. It does not search for the callers or the
  importers of a file or a symbol, also not in the saved read records. That list
  is a reference list. A search for a table or a column finds the file that
  defines it; the other files of its result are not a grouping reason (D2).
  The rows of a table are the state of the component that defines the table.
- **Grouping reasons.** A folder name, a file name or an import alone is not a
  grouping reason. A component declaration of the target is a claim: the worker
  compares it with the code and records if it kept it.
- **Evidence.** The note of a file that the worker read cites a read record of
  the attempt. So do each component and each part of a split candidate. A packet
  can cite no other record.
- **One component pass.** After `finish`, the attempt is closed, and the run has
  one published component pass. `interfaces finish` later freezes the component
  model with the interfaces (decision M3).

Two runs on Choom made 37 and 31 components, mostly a difference of level. The
owner decided the level with ticket C10 (question 6): the finest division that
the notes support. Some rules are still
[open questions](../../change-requests/CR-006-component-passes-and-leak-findings.md#open-questions-for-the-owner)
for the owner. The owner of a helper file that many components use is open
(question 9). One grouping worker reads all notes, so a target of two times the
size of Choom needs another method (question 7).

## Inputs and result

| Part | Records |
| --- | --- |
| Reads | `run.yaml` of a pass run with a complete Stage 1, and the inventory with its registered SHA-256. The role records of the Stage 1 review `review-001`, and the snapshot files. |
| Saves in the attempt | `start.json`, `outline.json`, `scope.json`, `review-prompt.md`, and each `read-NNN.json` and `search-NNN.json`. |
| Publishes with `finish` | `packet.yaml`, `llm-response.md` and `llm-call.yaml` from the review folder, and `component-model.json`. |
| Changes in `run.yaml` | One entry of `artifacts` for each file of the attempt, `components: complete` in `progress`, and `passes.components` with `attemptRef` and `recordRef`. `coverage` does not change. |

The interface pass finds the component model through `passes.components`.
[Records of the pass workflow](pass-records.md) give the fields of each record.

## Commands

Set these values in each new shell. Use canonical absolute paths, and keep the
tool checkout out of the run folder.
[Prepare the environment](start-here.md#prepare-the-environment) gives the tools.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-folder"
export CHOOM_ATTEMPT_ID="components-001"
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components start
```

Run each later action in the same way:
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components <action>`. Each
action first checks the settings, the producer code and the workflow of the run.
A refusal prints one sentence and ends with exit code 1.

1. `start` makes the attempt folder `evidence/<attempt ID>` and saves
   `start.json`. It needs a complete Stage 1 and a new attempt ID. For a run
   with hidden declarations, give `CHOOM_HIDE_PATHS` to this action only:

   ```sh
   CHOOM_HIDE_PATHS='["**/component.yaml"]' node "$CHOOM_TOOLS/packages/producer/src/cli.ts" components start
   ```

   The value is a JSON list of 1 to 100 picomatch patterns. `start` refuses a
   pattern that matches no file. `start.json` keeps the patterns and the hidden
   paths. In the attempt, `read` refuses a hidden path, and `search` does not
   search a hidden file. The outline and the scope list leave a hidden file out.
   The interface pass hides the same files. Evaluation E2 hid 172 files of Choom
   with 17 patterns.
   [A run with hidden declarations](start-here.md#a-run-with-hidden-declarations)
   gives the rules of such a run.
2. `collect` saves `outline.json`, `scope.json` and `review-prompt.md`. It
   prints one line for each record, with the size of the prompt in bytes.
3. `read PATH [FIRST LAST]` saves `read-NNN.json` with the lines that the worker
   read, and prints them. Without a range, it reads the whole file. A range has
   at most 300 lines and 100 KiB of numbered text.

   ```text
   Saved evidence/components-001/read-004.json with lines 1 to 19 of src/orders/orders.ts.
   The ID of the record is components-001-read-004. The file has 19 lines.
   1: import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';
   …
   ```

4. `search TEXT [--pattern]` saves `search-NNN.json`: one ripgrep search of the
   snapshot for the exact text, or for a pattern. It prints the outcome, the ID
   of the record and each match:

   ```text
   Saved evidence/components-001/search-001.json. The outcome is match, and ripgrep searched 12 files.
   The ID of the record is components-001-search-001. The record holds 5 of 5 matching lines.
   src/billing/invoice.ts:26: export function formatLine(row: Row): string {
   …
   ```

5. `check PACKET [--all]` checks the packet file and saves nothing. It prints
   at most 20 problems and the number of the others, or each problem with
   `--all`. A packet without a problem gets one line with its numbers.
6. `finish FOLDER` publishes the pass from the [review folder](#the-worker). It
   checks the packet, the response and the call record. It saves the three
   files and `component-model.json`, and writes `run.yaml` last.
7. `verify` checks the published pass, the registered files and their SHA-256,
   and writes nothing. It also makes the model again from the saved packet.

Then record the result in the progress report
([Keep the progress report current](start-here.md#keep-the-progress-report-current)).

## The worker

[Manager and workers](start-here.md#manager-and-workers) gives the rules for
the workers and their messages. The workers read the prompt that `collect`
saves, and not this cookbook. On a small target, one worker can make the whole
pass. On TraceRelic, with 16 production source files, one worker took
approximately 12 minutes. On Choom, evaluations E1 and E2 divided the work among
six workers:

- **Five reading workers.** Each got the prompt, a list of 23 to 49 files, and a
  message with the settings and the limits. Each read each file of its list
  completely, and wrote one note for each file.
- **One grouping worker.** It got all notes, the reports of the reading workers
  and the scope list. It made the components, the owners and the split
  candidates.

At most four workers ran at one time. In E2, each worker also had a work folder
of its own. `components check` needs each note that the scope list requires,
and an owner for each file. So in E2, a script of the manager put the notes of
one reading worker in a temporary packet for the check. Another script made
`packet.yaml` from the notes and the file of the grouping worker.

A message for a reading worker:

```text
You are reading worker <N> of the component pass of the run <run ID>.
Read <run folder>/evidence/<attempt ID>/review-prompt.md, and do step 1 of its method.
Your files are in <list file>. Read each file completely with the read command.
Write one note for each file, as a fileNotes list, in <notes file>. Make no component.
Give each command with its settings in one shell command:
CHOOM_TOOLS=<tool checkout> CHOOM_WORK=<run folder> CHOOM_ATTEMPT_ID=<attempt ID> node "<tool checkout>/packages/producer/src/cli.ts" components read PATH [FIRST LAST]
Check your notes with <check command>, and correct each problem.
Keep your files in <work folder>. Do not open a file of another worker or of the manager.
In your last message, give the check result, your counts and the files that you did not read completely.
Give your observations for the worker who makes the components, the unclear points of the prompt and the command problems.
Name each file that you opened in another way than with the read command.
```

A message for the grouping worker:

```text
You make the components of the component pass of the run <run ID>.
Read <run folder>/evidence/<attempt ID>/review-prompt.md, and do steps 2 to 4 of its method.
Use the notes in <notes files>, the reports in <report files> and the scope list of the attempt.
You can print a read record that a note cites.
Write components, unknownOwners, splitCandidates and declarations in <parts file>.
Then run <join command>, and check the packet with its settings in one shell command:
CHOOM_TOOLS=<tool checkout> CHOOM_WORK=<run folder> CHOOM_ATTEMPT_ID=<attempt ID> node "<tool checkout>/packages/producer/src/cli.ts" components check <review folder>/packet.yaml --all
Keep your files in <work folder>.
In your last message, give the check result, the components, the unknown owners and the split candidates.
Say what you were not sure about, and the problems with the prompt, the commands, the notes and the reports.
Name each file that you opened in another way than with the read command.
```

Before `finish`, put three files in a review folder outside the run folder. The
[component model](pass-records.md#component-model) gives their rules.

- `packet.yaml`: the complete packet.
- `llm-response.md`: the complete visible response of each worker, such as its
  last message. It does not have to hold the packet. In E2, the manager added
  one note at the start.
- `llm-call.yaml`: the call record. Use `unknown` for a value that is not
  available. In E2, the manager wrote it.

When two runs must not see each other, put each run and its review folder in a
parent folder of its own.

**Cost on Choom.** Choom has 172 production source files with approximately
21,000 lines. In E2, one run of the pass took 63 to 70 minutes and approximately
2.1 million tokens. The reading took 32 to 37 minutes and approximately 1.6
million tokens, about 76 tokens for each line of source. The grouping worker took
30 to 32 minutes and approximately 0.5 million tokens.

## Review before finish

Review the complete packet before `finish`, because `finish` publishes it.
[Review before finish](start-here.md#review-before-finish) gives the general
rules. Steps 7 to 9 are the steps of ticket D1, and step 10 is the step of
ticket C10. The other steps come from the evaluations and from the independence
rules.

1. Run `components check` on the packet of the review folder. It must print no problem.
2. Read the last message of each worker. Note each doubt and each file that it opened in another way.
3. Read the list of tool calls of each worker session. Each read of a snapshot file uses `components read`.
4. Read the query of each search record. A query is a domain word, a setting name or a data name.
5. Refuse a grouping reason that is only an import, a folder name or a file name.
6. Compare some statements of the notes and the reports with the code. E2 compared eleven.
7. Select three components. Read two files of each. Compare the files with the purpose and the grouping reason.
8. Read one file of each unknown owner.
9. Read the parts of each split candidate. Check that they share a hidden decision. Two parts that share none are two components.
10. For each component of a format, check that its files define or repeat the rule of the format. A file that only calls the code of the format is not in the component.
11. In a run with hidden declarations, check that `declarations` is empty and that no worker looked for a hidden file.

In E1 and E2, the manager changed nothing in a packet. Give each problem back to
the worker who wrote that part, and then review the new packet. In E1, one
grouping worker searched the saved read records for the name of a file, and the
output listed the files that import it. Step 3 looks for such a search.

## Problems and what to do

[Handle a refusal or a stopped action](start-here.md#handle-a-refusal-or-a-stopped-action)
gives the general rules.

| Refusal or problem | What to do |
| --- | --- |
| `Set CHOOM_TOOLS to the canonical path of the tool checkout.` | Give the command again with its three settings in the same shell command (finding F29 of E2). |
| `The attempt folder evidence/components-001 already exists.` | Use a new attempt ID, such as `components-002`. |
| `The pattern "<pattern>" of CHOOM_HIDE_PATHS matches no regular file of the inventory.` | Correct the pattern. A wrong pattern must not make the evaluation worthless. |
| `The path <path> is not a regular file of the inventory, or this attempt hides it.` | Use a path of the inventory. Documents of the snapshot are valid too. The worker does not look for a hidden file. |
| `The file <path> has <N> lines, so give a range of at most 300 lines.` | Read the file in ranges of at most 300 lines. |
| `The field hides of the note of <path> must be a list of at most 100 texts of 1 to 500 characters. Text 2 has 530 characters.` | The worker makes each long text shorter. `check PACKET --all` prints each problem. |
| `The file <path> has no owner and no reason.`, or `The file <path> has two owners: <A> and <B>.` | Give the file exactly one component, or one entry of `unknownOwners`. |
| `The note of <path> cites <read ID>, which is not a read record of this attempt.` | Cite only read records of this attempt. A search record is not a read record. |
| `finish` prints the problems of the packet. | Give the packet back to the worker. Run `finish` again after `check` prints no problem. |
| `llm-response.md contains a hidden reasoning block. Save only the visible response.` | Save only the visible messages of the workers. |
| `The review folder <folder> is in the run folder. Use a folder outside the run folder.` | Move the review folder out of the run folder. |
| `finish` stopped after it saved a file and before it wrote `run.yaml`. | Run `finish` again with the same review folder. It saves the other files and completes the publication. |
| `The run already has a published component pass.` | A run has one component pass. For another component model, make a new run. |
| `The producer code changed after this run started. …` | Continue with the producer version that the sentence names, or start a new run. |
| A worker stops with an error of the API. | Resume the same worker with one message. Its notes file and the read records of the attempt stay. In E2, the worker continued from its notes. |
| Before `finish`, you find that a worker read a file that repeats a declaration. | Start a new attempt that also hides that file. In E1, a script repeated the reads, and a new worker grouped the notes again. |
| Before `start`, your search of the Stage 1 evidence finds an excerpt of a hidden file. | The blind run ends. Make a new run. |

## Records

| Record | Section of the record text |
| --- | --- |
| `start.json` | [Attempts](pass-records.md#attempts) and [Hidden paths](pass-records.md#hidden-paths) |
| `outline.json` | [Outline](pass-records.md#outline) |
| `review-prompt.md` | [Component prompt](pass-records.md#component-prompt) |
| `scope.json` | [Component scope](pass-records.md#component-scope) |
| `read-NNN.json` | [Read records](pass-records.md#read-records) |
| `search-NNN.json` | [Search records](pass-records.md#search-records) |
| `packet.yaml` | [Component packet](pass-records.md#component-packet) and [The checks of the packet](pass-records.md#the-checks-of-the-packet) |
| `llm-response.md`, `llm-call.yaml`, `component-model.json` | [Component model](pass-records.md#component-model) |
| `run.yaml` | [The run manifest of a pass run](pass-records.md#the-run-manifest-of-a-pass-run) |
| The checks of `verify` | [Verify the component pass](pass-records.md#verify-the-component-pass) |

The text of the prompt is in
[components-prompt.ts](../../../packages/producer/src/components-prompt.ts). The
[file guide](start-here.md#file-guide) lists the other documents.
