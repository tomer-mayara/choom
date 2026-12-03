# CR-006 evaluation E2 — variation between two runs of the component pass on Choom

**Date:** 2026-11-24

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E2. The [record of E1 on Choom](CR-006-evaluation-E1-choom.md) has the
target, the measure and the references. This record uses them again.

**Result.** Two complete runs of the component pass read the same snapshot of
Choom: 172 production source files with approximately 21,000 lines. Each run
had six new workers: five read the files and wrote the notes, and one made the
components. No worker of one run saw the other run. The declarations of the
target were hidden, and the prompt was the prompt of ticket C8.

- The two runs made 37 and 31 components. They put the same pair of files
  together, or the same pair apart, for 99.1% of the pairs.
- 20 components have the same files in both runs. Each difference is in one of
  seven groups of files. In four groups, one run made one component where the
  other made three or four. In two groups, one file has a different owner.
- The seventh group is a new kind of difference. Run B made one component of
  the decision file with files of three packages. Run A kept each package
  apart. So run B joins 31 pairs of files that the declared components keep
  apart, and run A joins none.
- The notes of the two runs agree: for 167 of the 172 files, both notes give a
  state or both give none.
- No worker looked for a hidden file, and no worker made a text search. Each
  packet passed the check on its first run.

The variation between two runs is thus small at the level of pairs, and it is
mostly a difference in the level of a component. That question is open for the
owner (finding F19 of E1). The evaluation does not show which level is
correct.

[Setup](#setup) · [Two runs](#the-two-runs) ·
[Comparison](#the-two-runs-compared) · [Notes](#the-file-notes-compared) ·
[References](#comparison-with-the-references) · [E1](#comparison-with-e1) ·
[Ticket C8](#the-corrections-of-ticket-c8) · [Cost](#what-the-workers-did) ·
[Limits](#limits-of-this-evaluation) ·
[Findings](#findings-for-the-prompt-and-the-tools) · [Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Target | The snapshot of E1: the saved snapshot of the six-stage run `analysis-run-007` of Choom, with 745 regular files and 527 JavaScript and TypeScript files. |
| Runs | Run A is `run-pass-002` and run B is `run-pass-003`. Their folders are `~/git/work-choom-e2/a/run` and `~/git/work-choom-e2/b/run` on the computer of the owner. This parent folder holds no other run, so that a worker does not see the files of E1. |
| Tool code | Commit `80b4609` with the work of tickets W2, C1 to C8, G1 to G3 and G5, which was not committed. The producer code digest of both runs starts with `db8776b4`. `bun run check` and the Docker suite passed on this code before the runs started. |
| Stage 1 | No new LLM call. A script made Stage 1 of each run from the same target, the same exclusions and the same 22 excerpt commands as `run-pass-001`. It stops when the inventory or an excerpt record differs from that run. Each run has a copy of the Stage 1 review of `run-pass-001`. Only `review-scope.json` changed: it has the ID of the new run and one more limit, which says that the review is a copy. Thus both runs have the scope list of E1. |
| Hidden files | 172 files with 17 patterns: the 8 patterns of the second attempt of E1, and 9 test files. See [Limits](#limits-of-this-evaluation). |
| Scope list | 515 files. 172 of them need a note. |
| Prompt | The text of ticket C8, with 7,729 bytes. The prompts of the two runs differ only in the run ID. |
| Workers | Runs of Claude Opus 5.5 at the highest effort setting, as subagents with shell and file tools. Twelve workers, at most four at one time. |
| Reading | Five reading workers for each run, with the file lists of E1: 45, 23, 24, 32 and 48 files. 15 files have more than 300 lines. Each worker got the saved prompt of the attempt, one message with the settings and the limits, and a work folder of its own. |
| Grouping | One more worker for each run got the notes, the reports of the reading workers and the scope list. |
| Messages | The messages of the two runs differ only in the letter of the run folder. They have no section about hidden declarations: the prompt of ticket C8 has that text. |
| Manager review | The manager ran `components check` on each notes file and each packet, and read the tool calls of each worker in its saved session. The manager compared eleven statements of the workers with the code of the snapshot. Ten are correct. One is not exact: a worker of run A wrote that seven files of the Stage 2 component name the Knip version, and eight files name it. The manager changed nothing in a notes file or a packet. |
| Comparison files | The scripts, the worker messages, the list of worker sessions and the outputs are in `~/git/work-choom/e2-evaluation/manager` on the computer of the owner. |

## The two runs

| Item | Run A | Run B |
| --- | --- | --- |
| Read records of the reading workers | 187, with 21,241 lines | 187, with 21,241 lines |
| File notes | 172, with 309 KB | 172, with 318 KB |
| Reads of the worker who made the components | 120, with 2,462 lines | 58, with 829 lines |
| Text searches | 0 | 0 |
| Components | 37 | 31 |
| Split candidates | 17 | 10 |
| Files with an owner | 426 | 449 |
| Files with an unknown owner | 89 | 66 |
| Production source files with an unknown owner | 3 | 0 |
| Declarations in the packet | 0 | 0 |
| Published | Yes. `components verify` found 315 registered files. The SHA-256 of `component-model.json` starts with `b4e75167`. | Yes. `components verify` found 253 registered files. The SHA-256 starts with `ce4cba89`. |

Each reading worker read each file of its list completely, one time: no range
has two read records. The workers who made the components read only the first
lines of test files and of test support files. They read no production source
file again and no document.

The three production source files without an owner in run A are
`readonly-data.ts`, `attempt-files.ts` and `component-name.ts`. The worker said
that the notes do not show their users. Run B gave each of them a component.

## The two runs compared

The measure is the measure of the plan. For each pair of files, do both runs
put the two files together, or do both put them apart? The numbers are for the
169 production source files that have a component in both runs.

| Measure | Value |
| --- | --- |
| Pairs that agree | 14,066 of 14,196 (99.1%) |
| Pairs together in both runs | 481 |
| Pairs together only in run A | 29 |
| Pairs together only in run B | 101 |
| Share of the pairs that are together in a run, and together in both | 481 of 611 (78.7%) |
| Components of run A inside one component of run B | 34 of 37 |
| Components of run B inside one component of run A | 24 of 30 |
| Components with the same files in both runs | 20, with 102 files |

One component of run B has only `attempt-files.ts`, which has no owner in run
A. So 30 of its 31 components are in this comparison.

For the 415 files of the scope list that have a component in both runs, the
pairs agree for 85,101 of 85,905 (99.1%). Run A gave an owner to 257 of the 343
files that need no note, and run B to 277.

### The components that are the same

These 20 components have the same production source files in both runs. The
name is the ID of run A, and the ID of run B when it is different.

| Component | Files |
| --- | ---: |
| `rule-candidates` (`entry-and-resource-candidates`) | 16 |
| `interface-details` | 12 |
| `stage-2-entry-analysis` | 10 |
| `document-decoding` | 7 |
| `snapshot-capture` (`stage-1-capture`) | 6 |
| `code-units` (`symbol-division`) | 5 |
| `duplication-assessment` | 5 |
| `host-document-access` (`document-access`) | 5 |
| `record-validation` (`run-record-validation`) | 5 |
| `architecture-inspector` (`details-panel`) | 4 |
| `duplication-report-contract` (`duplication-report-model`) | 4 |
| `snapshot-typescript-project` (`snapshot-project`) | 4 |
| `stage-5-remaining-code` | 4 |
| `discovery-views` (`discovery-reading`) | 3 |
| `duplication-views` | 3 |
| `stage-6-publication` | 3 |
| `system-entry-view` (`system-entry-display`) | 2 |
| `ui-controls` | 2 |
| `hidden-reasoning-checks` (`hidden-reasoning-check`) | 1 |
| `stage-4-5-publication` | 1 |

In run B, `interface-details` also has `component-name.ts`, which has no owner
in run A.

### The groups that differ

Each of the 130 pairs that do not agree is in one of these seven groups.

| Group of files | Run A | Run B | Pairs |
| --- | --- | --- | ---: |
| Stage 4 evidence, 10 files | Four components: `source-graph`, `stage-4-attempt`, `symbol-references`, `source-sites` | One component, `stage-4-recovery-evidence`, with a split candidate: source graph, source collection | 35 |
| Decision file, 11 files of three packages | The model file is in `shared-baseline-model`. The two viewer files are `decision-copy`. The eight producer files are `baseline-decision-commands`. | One component, `baseline-decisions`, with a split candidate: viewer decision copy, producer records and versions | 26 |
| Stage 3 evidence, 9 files | Three components: `stage-3-entry-review`, `snapshot-text-search`, `export-listing` | One component, `stage-3-inspection`, with a split candidate that has these three parts | 24 |
| Baseline model, 11 files | One component, `shared-baseline-model`, with a split candidate: baseline format, decision file, discovery result | Three components: `baseline-format`, `baseline-decisions` (see above), `discovery-result-contract` | 19 |
| Diagram, `component-arrangement.ts` | In `diagram-geometry` | In `diagram-canvas` | 14 |
| Frame, `workspace-controls.tsx` | In `application-shell` | In `load-workflow` | 7 |
| Producer start, 4 files | Three components: `producer-command-line`, `producer-code-receipt`, `run-folder-layout` | One component, `producer-launch-and-trust`, with no split candidate | 5 |

Only run A joins the pairs of the baseline model group. Only run B joins the
pairs of the Stage 4, decision file, Stage 3 and producer start groups. Each
of the two groups of one file has pairs of both kinds.

The kinds of difference:

1. **The level of a component.** In the Stage 3 group and the baseline model
   group, one run made one component with a split candidate. The parts of
   that split candidate are exactly the components of the other run. In the
   Stage 4 group the two divisions are almost equal: the two runs put
   `stage-4-commands.ts` in different parts. In the producer start group, run
   B made one component and marked no split candidate. These four groups have
   83 of the 130 pairs.
2. **A component across packages.** Run B put each file that knows the format
   of the decision file in one component. These files are the checks of the
   model, the viewer code that writes one entry, and the producer commands.
   The manager checked the two reasons of the worker in the code.
   `decision-entry.ts` writes the entry format that `baseline-decisions.ts`
   checks. A comment of `copy-decision.tsx` states a rule of the producer. Run
   A kept the three packages apart, and named the same link as a use through
   an interface. This group has 26 pairs.
3. **One file with two possible owners.** `component-arrangement.ts` keeps the
   positions that the reader moves. Run A put it with the geometry, because it
   repeats a rule of the layout. Run B put it with the canvas. In the code,
   three canvas files use it. `workspace-controls.tsx` shows the load states.
   Run A put it with the frame; run B put it with the load workflow. In the
   code, only `App.tsx` uses it. These two files have 21 pairs.

Count each part of a split candidate as a group. Then 64 of the 65 groups of
run A are inside one component of run B, and 43 of the 48 groups of run B are
inside one component of run A.

## The file notes compared

The reading workers of the two runs read the same lists. A script compared the
two notes of each file.

| Measure | Run A | Run B |
| --- | --- | --- |
| Notes with `state: null` | 118 | 121 |
| `hides` texts | 1,146 (6.7 for each file) | 1,267 (7.4 for each file) |
| Characters of `does`, for each file | 469 | 449 |
| Entries of `words`, for each file | 13.7 | 13.5 |

- **State.** For 167 of the 172 files, both notes have a text or both have
  `null`. In four of the other five files, one worker wrote a text that says
  that the file keeps no state. One file is a real difference: a value that a
  view keeps with `useMemo`.
- **Words.** 1,806 entries of `words` are in both notes of a file. For one file,
  65% of the words of the two notes are the same, as a mean.
- **Observations.** The reports of the two runs name the same shared decisions
  for the same files. Examples are the decision record, the formats of
  `run.yaml` and of the inventory, the candidate record and the strict YAML
  reader. Other examples are the attributes of the diagram for the focus, and
  the limits that several files repeat.

## Comparison with the references

The references are those of E1. The numbers are for the production source
files that have a component: 169 files and 14,196 pairs in run A, 172 files and
14,706 pairs in run B.

| Reference | Run | Agree | Together in both | Apart in both | Together only in the pass | Apart only in the pass |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Declared components (5 groups) | A | 8,887 (62.6%) | 510 | 8,377 | 0 | 5,309 |
| Declared components (5 groups) | B | 9,264 (63.0%) | 568 | 8,696 | 31 | 5,411 |
| Rule scopes (10 groups) | A | 9,909 (69.8%) | 477 | 9,432 | 33 | 4,254 |
| Rule scopes (10 groups) | B | 10,293 (70.0%) | 517 | 9,776 | 82 | 4,331 |
| Folders (8 groups) | A | 9,807 (69.1%) | 480 | 9,327 | 30 | 4,359 |
| Folders (8 groups) | B | 10,184 (69.3%) | 520 | 9,664 | 79 | 4,443 |

Run A joins no pair that the declared components keep apart, as the blind
attempt of E1. Run B joins 31 such pairs:

- 26 pairs are in `baseline-decisions`, the component across three packages.
- 5 pairs are `readonly-data.ts` of the baseline model with the five files of
  `load-workflow`. The worker placed it from one note: the snapshot type of the
  load workflow uses it. In the code, 37 files of each package import
  `readonly-data.ts`. Without usage data the worker could not see this. Run A
  gave the file an unknown owner.

Run A joins 33 pairs that the rule scopes keep apart, of the kinds that E1
found. 26 pairs are a view of `src/components` with its logic in `src/lib`. 4
pairs are the entry files of the app with the frame views. 3 pairs are
`workspace.ts` with the other files of `src/architecture`. Run B has pairs of
these kinds, and the pairs of the two components above.

## Comparison with E1

The blind attempt of E1 has 28 components. Its notes came from the reading
workers of E1, and its prompt was the prompt before ticket C8.

| Measure | Run A and E1 | Run B and E1 |
| --- | --- | --- |
| Files, pairs | 169 files, 14,196 pairs | 172 files, 14,706 pairs |
| Pairs that agree | 14,008 (98.7%) | 14,500 (98.6%) |
| Pairs together in both | 510 | 559 |
| Pairs together only in the run of E2 | 0 | 40 |
| Pairs together only in E1 | 188 | 166 |
| Share of the pairs that are together in one, and together in both | 73.1% | 73.1% |
| Components of the run of E2 inside one component of E1 | 37 of 37 | 28 of 31 |
| Components of E1 inside one component of the run of E2 | 20 of 27 | 22 of 28 |

Run A is a finer form of the grouping of E1: it joins no pair that E1 keeps
apart. The three groupings agree on the largest parts of the structure. They
put the line between two components at different levels.

The two groupings of E1 came from the same notes, and they shared 60.8% of the
pairs that one of them joins. The two runs of E2 share 78.7%, with different
notes. The first grouping of E1 had the README of the target, so the two
numbers do not measure the same variation.

## The corrections of ticket C8

The runs used the prompt, the read action and the check of
[ticket C8](CR-006-component-passes-and-leak-findings.md#c8-correct-the-prompt-the-read-action-and-the-check-after-evaluation-e1-on-choom).

| Finding of E1 | What the runs show |
| --- | --- |
| F10, F11 (hidden files) | No worker asked for a hidden path. The twelve sessions have six refused reads, all from one error with a shell variable. Both workers who made the components wrote an empty `declarations` list and said that they did not look for a declaration. |
| F12 (output of a read) | No worker reported a problem with the read command. No reading worker opened a read record to see the text that it read. The two workers who made the components printed the text of 2 and 13 read records of the reading workers, which their message permits. |
| F13 (limits of a note) | The check names the text and its length. The limit is in the prompt. Eight of the ten reading workers still wrote `hides` texts of more than 200 characters first. See finding F22. |
| F14 (state) | The notes agree on the kind of state for 167 of 172 files. The workers named six more cases that are not clear. See finding F24. |
| F15 (quotes) | Each text of more than one word is in quotes, with the exception of some entries of `words`. No text of a notes file or a packet is cut at ` #`. |
| F16 (range) | No read was refused for a range. |
| F17 (three rules) | Both workers who made the components read the first lines of test files: 120 and 58 reads. They gave an unknown owner to 89 and 66 files. In E1 the numbers were 38 and 81. |
| F18 (search of the read records) | The saved sessions show no search of the read records for the users of a name. No worker made a text search of the snapshot. |

## What the workers did

| Step | Run A | Run B |
| --- | --- | --- |
| Reading, five workers | 11.5 to 18.4 minutes each, 32 minutes in all. Approximately 1.61 million tokens (255,000 to 383,000 each). | 11.8 to 24.2 minutes each, 37 minutes in all. Approximately 1.63 million tokens (265,000 to 381,000 each). |
| Grouping, one worker | 30 minutes. Approximately 487,000 tokens. | 32 minutes. Approximately 508,000 tokens. |
| The run | 63 minutes, approximately 2.10 million tokens | 70 minutes, approximately 2.14 million tokens |

The two runs ran at the same time and took 86 minutes together. The reading
costs approximately 76 tokens for each line of source. The numbers are near the
numbers of E1: 2.1 million tokens and 55 minutes for one pass.

One reading worker of run B stopped with an error of the API (529, the server
was overloaded) after 9 notes. The manager resumed the same worker with one
message. The worker continued from its saved notes and read no file again.

## Limits of this evaluation

- **The two runs share Stage 1.** They have the same role review, so the same
  172 files need a note. The evaluation measures the variation of pass 2 only.
- **The two runs share the division of the reading.** Each run gave the same
  five lists to its reading workers. A different division can give different
  notes of the links between files.
- **The hide list changed after E1.** The manager searched the snapshot for the
  names of the declared components, as finding F9 of E1 says. Nine test files
  name the five components of the example baseline and their nesting, without
  their files. The runs hide these nine files also. Thus the scope list has
  515 files, not the 524 of E1. The production source files are the same.
- **A worker can see the path of a hidden file in other files.** Both workers
  who made the components named two hidden files that visible files import.
  They did not look for them.
- **The references are coarse**, as in E1. No reference says if 37 or 31
  components are correct.
- **The measure counts a different level as a disagreement.**
- **One model, and two runs.** Two runs give one number for the variation. A
  third run can be nearer or farther.
- **The worker sessions had more context than the prompt**, as in E1. Each
  session got the `AGENTS.md` and `CLAUDE.md` files of the tool checkout, the
  titles of the memory notes of the manager and a list of changed files. None
  of these texts names a component of the target. Ten of the twelve workers
  said that they did not use them. The other two did not name them.
- **Four reading workers listed the review folder of their run.** They saw the
  names of the notes files of the other workers of the same run. The saved
  sessions show that no worker opened a file of another worker.
- **The review of the manager was a sample**: ten statements, and the lists of
  tool calls. The manager did not read each note.
- **The authors of the prompt ran the evaluation.** Evaluation E3 uses a new
  manager and an independent reviewer.

## Findings for the prompt and the tools

The numbers continue the numbers of the
[E1 record](CR-006-evaluation-E1-choom.md#findings-for-the-prompt-and-the-tools).

| No. | Finding | Proposed action |
| --- | --- | --- |
| F22 | A `hides` text has at most 200 characters. The prompt gives the limit, but eight of the ten reading workers wrote longer texts first. Three of them gave the number: 19, 33 and 100 texts. They made the texts shorter or divided them. One worker divided a decision into two texts with the words "part 1" and "part 2". So the number of `hides` texts is not the number of decisions. One worker kept its first texts: 100 of 240 were longer than 200 characters, and 96% had at most 400 characters. | Decide a larger limit for a `hides` text, or keep the limit and say in the prompt that one text is one short statement of one decision. |
| F23 | The check prints 20 problems and then the number of the other problems. One notes file had 100 problems of one kind. Five workers wrote a script that lists each long text. | The check prints each problem of a text that is too long, or it has an option that prints all problems. |
| F24 | The definition of state of ticket C8 does not cover six cases: a cache that lives during one call, a file that one module writes and another module reads, a value that a constructor sets one time, a module-level object that lives as long as the application, a value that a view keeps with `useMemo`, and an object of the caller that the file changes. Four notes have a text that says "none" where the other run has `null`. | Add the cases to the definition, and say that a file with no state gets `null` and not a text. |
| F25 | The prompt gives the number of hidden files near the number of files that need a note. In these runs both numbers are 172 by accident. Eight workers reported a possible error. | The paragraph about hidden files says that a hidden file is not in the outline and not in the scope list. |
| F26 | The prompt has no rule for four cases that the workers who made the components reported: the owner of a production source file that several components use; a decision that several components copy; a component that is a part of a file, which the packet cannot name; and the read records of an entry of `unknownOwners`. The two workers decided the first case differently: three production source files have no owner in run A, and each has a component in run B. | Decide the rules. The first two belong to the question of the owner about the level of a component. |
| F27 | The level of a component differs again: 37 and 31 components. Run B also made a component across three packages of the target. The prompt permits it: a component does not have to be a package. The comparison with the declared components counts it as 31 joined pairs. | The owner decides, with finding F19: can a component cross a package, and which level must the prompt ask for? |
| F28 | A helper file with many users has no clear owner without usage data. 37 files import `readonly-data.ts`. Run A gave it an unknown owner; run B put it in one component from one note. | No change of pass 2. The comparison pass has the call graph and can place such a file. The prompt can say that such a file gets an unknown owner. |
| F29 | The check command in the message of the manager needs the settings in the same shell command. Two workers got "Set CHOOM_TOOLS" on the first run. | The guide (ticket D1): give each command of a message with its settings. |

Findings F9 and F20 of E1 have more evidence here. The search for the declared
names found nine more files to hide. Each worker had a work folder of its own,
and no worker wrote over a file of another worker.

Finding F6 of the TraceRelic record (no place for a question) has more
evidence. The workers reported facts about the target that no field of the
packet holds. The manager checked two of them in the snapshot, and both are
correct.

- `duplication-comparison.tsx` sets the attribute `data-record-id` to a label
  text. Each other file sets it to an ID.
- The folder of the Knip input has the name `knip-input-<attempt>` in
  `stage-2-consolidate-inputs.ts` and `knip-input-<inventory SHA-256>` in
  `stage-2-knip-run.ts`. A comment of the first file says that it moves runs
  from the old name.

## Next steps

1. The owner decides the level of a component (findings F19 and F27) and the
   rules of finding F26. This is the largest source of variation between two
   runs. The numbers of this record are the reference for a later prompt.
2. Correct F22 to F25 as small changes of the prompt and the check, before
   the next evaluation run. The plan has them as ticket C9, which the owner
   chose on 2026-11-25.
3. Continue with the interface pass (tickets I1 to I4) and the comparison
   (tickets L1 to L6). The comparison can use the parts of a split candidate as
   a boundary, so that a difference of level between two runs does not change
   its findings.
4. Add the rule of F29 to the guide (ticket D1).
