# CR-006 evaluation E1 — blind recovery of components on Choom

**Date:** 2026-11-24

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E1. This record is for the Choom repository. The
[record for TraceRelic](CR-006-evaluation-E1-tracerelic.md) is separate.
The [record of evaluation E2](CR-006-evaluation-E2-choom.md) is later than
this record.

**Result.** Six workers ran the component pass on a saved snapshot of Choom:
172 production source files with approximately 21,000 lines. Five workers read
each file completely and wrote the file notes. One worker made the components
from the notes. It had no import graph, no reference list and no call graph,
and the declarations of the target were hidden.

- The worker found 28 components. In no pair of files does it join two files
  that the declared components keep apart.
- Four path groups of the hidden dependency rules are each exactly one
  component of the pass: the baseline model, the duplication report rules, the
  platform access and the YAML decoding.
- The pass is much finer than the declaration. It divides the declared
  workspace into 9 components and the declared producer into 16.

The first attempt was not blind, because of an error of the manager in the
setup. The worker who made the components read a part of `README.md`, and that
part describes the declared components. A second attempt hid that file, and a
new worker made the components again from the same notes. The two groupings
give a first number for the variation between two workers: 31 of the 34
components of the first grouping are inside one component of the second
grouping.

No reference says if the 28 components are correct. The result shows that the
method works on a repository of this size, and that it does not break a
declared boundary. It does not show that each component is the best division.

[Setup](#setup) · [Two attempts](#two-attempts) ·
[Components](#the-components-of-the-blind-attempt) · [Comparison](#comparison) ·
[Two groupings](#the-two-groupings-compared) · [Cost](#what-the-workers-did) ·
[Limits](#limits-of-this-evaluation) · [Findings](#findings-for-the-prompt-and-the-tools) ·
[Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Target | The saved snapshot of the six-stage run `analysis-run-007` of Choom: 745 regular files, 527 JavaScript and TypeScript files. It is an earlier state of this repository. |
| Run | `run-pass-001`, a pass run. Its folder is `~/git/work-choom/pass-run-001` on the computer of the owner. It is not in this repository. |
| Tool code | Commit `80b4609` with the work of tickets W2, C1 to C7, G1 to G3 and G5, which was not committed. The producer code digest of the run starts with `f4404598`. |
| Stage 1 | One worker made the role review: 88 role records and 22 excerpts of 22 files. No excerpt is of a declaration or of `README.md`. |
| Production source files | 173 files with 21,260 lines. 15 files have more than 300 lines. The second attempt has 172 of these files. |
| Workers | Runs of Claude Opus 5.5 at the highest effort setting, as subagents with shell and file tools. At most four workers ran at one time. |
| Reading | Five reading workers. Each got a list of 23 to 49 files, the saved prompt of the attempt and one message with the settings and the limits of its work. Each worker read each file of its list completely with the read action, wrote one note for each file, and checked its notes with `components check`. |
| Grouping | One more worker got the notes, the reports of the reading workers and the scope list. It made the components, the owners and the split candidates. |
| Manager review | The manager compared six statements of each grouping with the code of the snapshot, and read the files with an unknown owner and the split candidates as lists. The manager changed nothing in a packet. The manager also read the list of tool calls of each worker session. |
| Comparison files | The reference groupings, the comparison scripts and their output are in `~/git/work-choom/e1-evaluation` on the computer of the owner. |

## Two attempts

| Item | Attempt `components-001` | Attempt `components-002` |
| --- | --- | --- |
| Hidden files | 145 | 163 |
| Patterns | `**/component.yaml`, `.dependency-cruiser.cjs`, `scripts/check-dependency-boundaries.ts`, `docs/**`, `cookbook/**` | The same, and `README.md`, `src/domain/starter-baseline.ts`, `test/fixtures/**` |
| Scope list | 525 files, 173 of them need a note | 524 files, 172 of them need a note |
| Prompt | 6,563 bytes | 6,563 bytes |
| File notes | The five reading workers: 188 read records, 173 notes | The same notes. The manager repeated 187 of the reads with a script. |
| Worker who made the components | It read lines 1120 to 1298 of `README.md` first. Then it made 79 reads of the first lines of test files, and 2 text searches. | A new worker. It made no read and no search. |
| Result | 34 components, 16 split candidates, 38 files with an unknown owner | 28 components, 15 split candidates, 81 files with an unknown owner |
| Published | No. The packet is in the review folder of the attempt. | Yes. `components verify` found 195 registered files. The SHA-256 of `component-model.json` starts with `0ede2993`. |

**Why the first attempt is not blind.** The hide list had the declaration
files, the dependency rules and the folders `docs` and `cookbook`. It did not
have `README.md`. The section "Project structure" of that file names each
declared component and its folder, and it names the helper files of each stage
of the producer. The worker who made the components looked for the
declarations, because the prompt asks for one entry for each declaration. One
text search for `component.yaml` gave lines of `README.md`. The worker also
tried to read 14 paths with that name, and the refusals showed which 7 paths
are hidden files.

The worker used the README as the prompt tells it to use a declaration: as a
claim. It kept 2 of the 7 declared components (the baseline model and the
platform adapter) and divided the others, with a reason for each. So the first
attempt shows how the pass works when the declarations are visible. It is not a
test of blind recovery.

**How the second attempt reuses the notes.** The five reading workers were
blind in the first attempt: the list of tool calls of each session shows only
reads of the files of its list. The manager started attempt `components-002`
with the longer hide list. A script repeated each read of the reading workers
in the new attempt, and compared each new record with the first one. The path,
the lines, the SHA-256 and the text are equal. The notes are copies with the
new read IDs. Two things are left out: the note of
`src/domain/starter-baseline.ts`, which the new attempt hides, and one item
about that file in the report of reading worker 5. That file is the built-in
example of the viewer, and it lists three of the declared components.

The message for the new worker said that the declarations are hidden on
purpose. It told the worker to write an empty `declarations` list. It also told
the worker not to look for a declaration or for a description of the structure.

## The components of the blind attempt

Attempt `components-002`. Each of the 172 production source files has one
owner.

| Component | Purpose | Production source files |
| --- | --- | ---: |
| `baseline-contract` | Define and check the saved baseline, the decision file and the discovery result. | 12 |
| `viewer-shell` | Start the viewer and show its frame, the welcome view and the shared button. | 6 |
| `load-workflow` | Open a baseline, attach or remove a report or a discovery result, and publish each state as a frozen snapshot. | 4 |
| `document-access` | Select and read a document file on the desktop or in the browser. | 5 |
| `document-codecs` | Decode the YAML text of a saved document into checked data, or into a failure. | 7 |
| `duplication-report-contract` | Define and check the duplication report, and bind it to the open baseline. | 4 |
| `architecture-diagram` | Draw the baseline as nested boxes with interface arcs, and let the user move the boxes. | 15 |
| `inspection-panel` | Show the details of the selected item with a back path, and the reading views of one interface. | 17 |
| `discovery-reading` | Show the recorded questions and gaps of a discovery result. | 3 |
| `duplication-reading` | Show an attached duplication report. | 3 |
| `system-entry-reading` | Show the system entry points of the baseline. | 2 |
| `decision-copy` | Copy the text of a decision-file entry. | 2 |
| `producer-cli` | Start the helper that a command name selects. | 1 |
| `producer-code-receipt` | Record the producer code of a run, and refuse a later action when the code is different. | 1 |
| `stage-1-capture` | Start a run, capture the snapshot and publish the first records. | 8 |
| `snapshot-typescript` | Read the snapshot as a TypeScript project, with the compiler settings of each file. | 4 |
| `stage-2-entry-analysis` | Find the entry points with Knip in a locked container, and publish them. | 10 |
| `stage-3-inspection-priorities` | Collect the Stage 3 evidence and publish the inspection priorities. | 9 |
| `attempt-files` | Give Stages 3 and 5 the review prompt of the cookbook and the command log. | 1 |
| `stage-4-component-evidence` | Collect the Stage 4 evidence: the source graph, the source sites and the references. | 10 |
| `rule-candidates` | Find behavior entry candidates and resource access candidates with the pinned rule lists, and check their records. | 16 |
| `stage-4-5-publication` | Check and publish a reviewed Stage 4 or Stage 5 packet. | 1 |
| `stage-5-remaining-code` | Collect the Stage 5 evidence about code that has no owner. | 4 |
| `code-units` | Divide a file into code units, place its loading sites, and check a code mapping. | 5 |
| `stage-6-fixed-records` | Publish the fixed baseline and the fixed discovery result. | 3 |
| `discovery-records` | Check the records that a stage saves or publishes. | 6 |
| `baseline-versions` | Record the decisions of a person, and make the next baseline version. | 8 |
| `duplication-assessment` | Assess the interfaces of a completed run for duplication. | 5 |

The worker marked 15 of the 28 components as split candidates, with 2 to 4
parts each. Examples: the diagram has the parts layout, interface arcs and
canvas; the platform access has the parts desktop host and browser host.

81 files have an unknown owner. None is a production source file. They are
configuration files and scripts, shared test support, and tests whose name does
not show one component. This worker read no test file, so it gave an owner only
when the name or the place of a test shows its code.

The manager compared six statements of this grouping with the code and found no
statement that the code contradicts. Two placements are weak:
`run-layout.mjs` is in `stage-1-capture`, and `llm-response.ts` is in
`discovery-records`. Four or five files of other components use each of these
two files. The first grouping made each of them a component of its own.

## Comparison

The measure is the measure of the plan. For each pair of files, do both
groupings put the two files together, or do both put them apart? The numbers
are for the production source files. Each of them has an owner in both attempts.

The references:

- **Declared components.** The seven `component.yaml` files of the target. The
  production source files are in five of the declared components: the
  workspace, the architecture model, the desktop adapter, the baseline model
  and the producer.
- **Rule scopes.** The path groups that the hidden dependency rules
  (`.dependency-cruiser.cjs`) use as the scope of a rule. The manager made this
  reference from the patterns of the file. It has ten groups. The plan says
  that Choom declares fewer components than its dependency rules imply; this
  reference is the division that the rules imply.
- **Folders.** The folder of each file, at the level of `src/lib` and
  `packages/producer/src`. It has eight groups.

The six-stage run `analysis-run-007` recorded the declared components for these
files. Its numbers are equal to the numbers of the declared components.

### The blind attempt

172 files, 14,706 pairs, 28 components.

| Reference | Agree | Together in both | Apart in both | Together only in the pass | Apart only in the pass |
| --- | ---: | ---: | ---: | ---: | ---: |
| Declared components (5 groups) | 9,452 (64.3%) | 725 | 8,727 | 0 | 5,254 |
| Rule scopes (10 groups) | 10,387 (70.6%) | 627 | 9,760 | 98 | 4,221 |
| Folders (8 groups) | 10,278 (69.9%) | 630 | 9,648 | 95 | 4,333 |

**With the declared components.** No pair is together in the pass and apart in
the declaration. Each disagreement has one cause: the pass divides the declared
workspace into 9 components and the declared producer into 16. The three other
declared components are each one component of the pass.

**With the rule scopes.**

- Four scopes are each exactly one component of the pass: the baseline model,
  `src/domain`, `src/platform`, and the YAML decoding files of `src/lib` with
  their generated contract types. The worker found the last group from the
  code: these files are in the same folder as the layout and view logic.
- The pass joins 98 pairs that the rules keep apart. In 87 of them, a view of
  `src/components` is together with its logic in `src/lib`. The rules treat
  these two folders as two layers. The pass puts a view and its logic in one
  component when they hide one decision.
- The manager checked one such join in the code. The legend text of
  `architecture-diagram.tsx` says that the canvas shows application and tooling
  value references. `interface-arcs.ts` has the same rule as code. A change of
  the rule must change both files.
- The other 11 pairs are the entry files of the app with the frame views, and
  `workspace.ts` with the other files of `src/architecture`.

### The first attempt

173 files, 14,878 pairs, 34 components. This attempt is not blind.

| Reference | Agree | Together in both | Apart in both | Together only in the pass | Apart only in the pass |
| --- | ---: | ---: | ---: | ---: | ---: |
| Declared components (5 groups) | 9,462 (63.6%) | 571 | 8,891 | 4 | 5,412 |
| Rule scopes (10 groups) | 10,499 (70.6%) | 524 | 9,975 | 51 | 4,328 |
| Folders (8 groups) | 10,390 (69.8%) | 527 | 9,863 | 48 | 4,440 |

The 4 pairs come from one file. The worker put the built-in example baseline
(`src/domain/starter-baseline.ts`) with the frame views that show it. The
declaration has it in the architecture model.

### What the measure does not show

The share of pairs that agree is low because the pass is finer than each
reference. The column "Together only in the pass" is the useful number: it
counts the pairs where the pass breaks a boundary of the reference.

For the tests and the other files that need no note, the comparison with the
declaration has no meaning. The root declaration owns the folder `test`, but
the pass gives a test to the component of the code that it tests.

## The two groupings compared

The two workers got the same notes. The first worker also had the README.

| Measure | Value |
| --- | --- |
| Pairs that agree | 14,390 of 14,706 (97.9%) |
| Pairs together in both | 490 |
| Pairs together only in the first grouping | 81 |
| Pairs together only in the second grouping | 235 |
| Share of the pairs that are together in a grouping, and together in both | 490 of 806 (60.8%) |
| Components of the first grouping inside one component of the second | 31 of 34 |
| Components of the second grouping inside one component of the first | 19 of 28 |

The first grouping is almost a finer form of the second. The differences:

1. **The level of a component.** In five places the second worker made one
   component where the first made two or three: the diagram canvas with the
   layout, the inspection panel with the interface reading views, the frame
   with the button control, Stage 3 with the text search and the exports list,
   and Stage 1 with the run layout. In four of these places the second worker
   marked a split candidate; the run layout is the exception. When each part
   of a split candidate counts as a group, 45 of the 53 groups of the second
   grouping are inside one component of the first.
2. **The checks of a record.** This is the one real difference. The first
   worker made one component `record-validation` with ten files. Its reason
   names the README: one validator runs all the checks. The second worker put
   each check with the code that makes the record. The graph check is with the
   source graph, the candidate checks are with the rule candidates, and the
   mapping check is with the code units. The first worker named this second
   option and rejected it.
3. **Stage 4.** The first worker put the source sites and the references with
   the rule candidates. The second put them with the Stage 4 attempt.
4. **Tests.** The first worker made 79 reads of the first lines of test files
   and gave an owner to 314 of the 352 files that need no note. The second gave
   an owner to 271 of them from the name and the place only.

The second difference shows an effect of the README on the first grouping. The
other differences can come from the README or from the variation between two
workers. This evaluation cannot tell them apart.

## What the workers did

| Step | Workers | Time | Tokens of the sessions | Records |
| --- | ---: | --- | --- | --- |
| Reading | 5 | 9 to 19 minutes each. 20 minutes in all, with at most four at one time. | Approximately 1.58 million (229,000 to 374,000 each) | 188 read records with 21,260 lines. 173 notes with 280 KB. |
| Grouping, first attempt | 1 | 35 minutes | Approximately 530,000 | 81 read records with 1,768 lines, and 2 search records |
| Grouping, second attempt | 1 | 25 minutes | Approximately 453,000 | None |

One pass with the reading and one grouping costs approximately 2.1 million
tokens and 55 minutes. The reading costs approximately 74 tokens for each line
of source.

Each reading worker read each file of its list completely. A script of each
worker compared its read records with its list. Each notes file passed
`components check` before the worker stopped. Each of the two packets passed
the check with no change by the manager.

## Limits of this evaluation

- **The first attempt was not blind.** See [Two attempts](#two-attempts). The
  hide list was an error of the manager.
- **The two groupings share the notes.** The second attempt did not read the
  code again. So the comparison of the two groupings does not measure the
  variation of the reading. Evaluation E2 must repeat the reading too.
- **The manager repeated the reads of the second attempt.** The read records of
  attempt `components-002` hold the lines that the reading workers read, but a
  script made them. The published response of the attempt says this.
- **The target describes itself.** Choom is an architecture tool, and its
  example data is its own architecture. The second attempt hid the README, the
  built-in example and the test fixtures. Some test files still name the three
  example components, without their folders. The packages of the target are
  visible in each path.
- **The references are coarse.** Five declared groups and ten rule scopes
  cannot say if 28 components are correct. The rule scopes are the manager's
  reading of the hidden rules.
- **The measure counts a different level as a disagreement.** Two groupings
  that differ only in the level of a component get a low number.
- **One run of each kind, with one model.**
- **The second worker broke one rule one time.** It searched the saved read
  records for the names of `run-layout.mjs`, and the output listed the files
  that import it. The prompt forbids a list of importers. The worker reported
  this, and said that the placement of the file comes from the notes.
- **The worker sessions had more context than the prompt.** The workers were
  subagents of the manager session. Each got the `AGENTS.md` and `CLAUDE.md`
  files of the tool checkout, the titles of the memory notes of the manager and
  a list of changed files. The tool checkout is a later state of the target.
  None of these texts names a component of the target.
- **The review of the manager was a sample.** On TraceRelic the manager read
  each production source file. Here the manager checked six statements of each
  grouping.
- **The authors of the prompt ran the evaluation.** Evaluation E3 uses a new
  manager and an independent reviewer.

## Findings for the prompt and the tools

The numbers continue the numbers of the
[TraceRelic record](CR-006-evaluation-E1-tracerelic.md#findings-for-the-prompt-and-the-tools).

| No. | Finding | Proposed action |
| --- | --- | --- |
| F9 | The hide list of the first attempt left three kinds of files that repeat the declarations: `README.md`, the built-in example baseline and the test fixtures. One text search gave the worker the README. | The guide (ticket D1) gives the rule for a blind run: search the snapshot for the name of each declared component, and hide each file that repeats a declaration. |
| F10 | The read action tells a hidden path ("is hidden in this attempt") from a path that is not in the inventory. The first worker tried 14 paths and found the 7 folders with a hidden `component.yaml`. A refused read leaves no record. | The read action gives one refusal for the two cases. |
| F11 | The prompt asks for one `declarations` entry for each declaration, also when the attempt hides them. The first worker looked for them. | In an attempt that hides files, the prompt says that the declarations can be hidden, that the list is then empty, and that the worker does not look for them. |
| F12 | The read action prints only the name of the saved record. The prompt does not say that the worker opens the record, that `readRefs` takes its `id`, or from which folder the commands run. Four of the five reading workers reported this. | The read action prints the ID and the numbered lines. The prompt names the folder. |
| F13 | The prompt does not give the limits of the note fields. Three reading workers had to shorten 23 to 35 texts each after the first check. The check names the note, but not the text or its length, and it prints 20 problems for each run. | Put the limits in the prompt. The check names the field, the text and its length. |
| F14 | The definition of state is not clear for four cases: the state of a view, files on disk between two commands, fixed tables, and a cache in a returned object. The readers used the field in different ways, which makes the "different state" test of a split candidate weak. | Define state for these cases in the prompt. |
| F15 | In YAML, a text without quotes ends at ` #`. The check cannot find the lost text. | The packet example of the prompt has each text in quotes, with one sentence about the reason. |
| F16 | A read of a range that ends after the last line of the file is refused. | The read action ends the range at the last line. |
| F17 | The prompt does not say if the parts of a split candidate must have each file of the component, if the first lines of a test can show its owner, and which owner a shared test helper or a configuration file gets. The two workers decided differently: 38 and 81 files with an unknown owner. | Decide the three rules and put them in the prompt. |
| F18 | The saved read records hold the text of each production source file. A text search of the records gives a list of the files that use a name. | The search rule of the prompt also names the read records. |
| F19 | The two workers put the line between a component and a split candidate at different levels: 34 and 28 components from the same notes. The second worker also said that the grouping rule is too wide when many files use one format: by the words of the rule, each writer, checker and reader of the format is in one component. | The owner decides the level (see the open questions of the plan). The prompt says how to group the users of a shared decision. |
| F20 | The workers of one manager session share one scratch folder. Three reading workers wrote helper files with the same name over each other. No read and no note was wrong. The reference files of the manager were in that folder during the first attempt; the lists of tool calls show that no worker opened them. | The guide: each worker gets a work folder of its own, and the manager keeps the references out of each folder that a worker can use. |
| F21 | The grouping does not divide among workers. One worker held the 173 notes and the five reports: 450,000 to 530,000 tokens. A repository of two times this size needs a different method for the grouping. | The owner decides with the reading limit (see the open questions of the plan). |

Findings F4 and F6 of the TraceRelic record have more evidence here.

- **F4 (a search is a reference list in effect).** See F18.
- **F6 (no place for a question).** The workers reported facts about the target
  that no field of the packet holds. The manager checked the first three in
  the snapshot, and each is correct.
  - The inventory helper that `recover-capture.ts` writes does not read a
    folder whose name starts with a dot. The inventory of
    `snapshot-inventory.ts` reads it.
  - Three constants have the name `sourceLimit`: 64 MiB in
    `record-candidates.ts`, and 2 MiB in `code-units.ts` and in
    `record-sources.ts`.
  - The SHA-256 of a source location can have upper-case letters in
    `baseline-documentation.ts`, but not in `interface-duplication.ts`.
  - The rule for a safe path has a copy in most stage files, with small
    differences.
  - The limits of the strict YAML reader are in the viewer and again in
    `stage-6-records.ts`. The display limits are in
    `baseline-display-limits.ts` and again in `record-baseline.ts`.
  - The duplication review gives each finding an ID from one hash, and the
    publication replaces it with an ID from a different key. A reader could
    not tell if the two agree.

## Next steps

1. Correct F10 to F18 before the next evaluation run. They are changes of the
   prompt, the read action and the check. The plan has them as ticket C8.
2. Decide F19 and F21 as the owner. They change the method, not only the words
   of the prompt.
3. Run E2 with the longer hide list: two complete runs with new reading
   workers, so that the variation of the reading is also in the number.
4. Add the rules of F9 and F20 to the guide (ticket D1).
