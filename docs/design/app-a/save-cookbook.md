# Pass 6: save

The save pass is pass 6, the last pass of the [pass workflow](start-here.md). A
tool makes the four fixed files of the run from the published records: the
baseline, the discovery result, the findings record and the report. Then the run
is complete, and you give the report to the user.

## Contents

- [Goal and method](#goal-and-method)
- [Inputs and result](#inputs-and-result)
- [Commands](#commands)
- [The worker](#the-worker)
- [Review before finish](#review-before-finish)
- [Problems and what to do](#problems-and-what-to-do)
- [Records](#records)

## Goal and method

The goal is a result that does not change and that a person can read. A tool
makes it, and no LLM takes part. `save collect` makes four candidates, so that
you can read them before a fixed file exists. `save finish` writes each fixed
file one time.

| Fixed file | Path in the run | Contents |
| --- | --- | --- |
| Baseline | `baselines/<baseline ID>/baseline.yaml` | The proposed model, in format version 6. A leak is a private operation with its callers. |
| Discovery result | `runs/<run ID>/discovery.yaml` | The questions and gaps of Stage 1, a recorded question for each leak group and each split candidate, and the gaps of the save pass. |
| Findings record | `runs/<run ID>/findings.yaml` | The leak groups with their explanations, the split candidates, the proposals and the coverage. |
| Report | `runs/<run ID>/report.md` | A text for a person. It is a view of the three other records. |

These rules make the result useful:

- **The findings are a new record (decision M2).** The baseline format does not
  change. The findings record names the baseline by its ID and the SHA-256 of
  its file.
- **The viewer shows each finding as a question (ticket S2).** No reader of the
  viewer opens the findings record. Thus the discovery result has a question
  for each leak group and each split candidate. The question of a leak group
  shows on the component that owns the member and on the caller component
  (ticket S5).
- **Nothing calls a leak a violation (decision O1).** The boundary review of the
  baseline has no rules and no checks. Each statement has the status
  `proposed`.
- **A proposal changes no record (decision M3).** The baseline has the model
  before the leak review.
- **The roles stay apart (decisions M4, M6 and M7).** The report lists the
  leaks from test code apart. It counts the use sites in a type and the members
  with the class `unknown`.
- **The baseline holds a part of the uses.** The shared model permits 2,000
  accesses, 4,000 source notes and 2 MiB for the boundary review. The findings
  record has the first 100 sites of each leak group. The comparison record has
  each site.
- **The same records give the same bytes.** The report has no time, so `verify`
  can make it again from the fixed files.
- **The paths of the six stages.** Thus `baseline decide` and `baseline next`
  find the baseline of a pass run.

`save start` refuses `CHOOM_HIDE_PATHS`, because the save pass reads no file of
the snapshot. It also refuses a run with a reference baseline (ticket S1).

## Inputs and result

| Part | Records |
| --- | --- |
| Reads | Eleven records, each with its SHA-256 in `run.yaml`. Three come from Stage 1: the inputs record, the discovery result and the inventory. The others are the freeze record, the three frozen records, the scope list, the call graph, the comparison record and the leak review. Also the first read record of each component, for the scope notes. |
| `collect` saves | Four candidates: `baseline.candidate.yaml`, `discovery.candidate.yaml`, `findings.candidate.yaml` and `report.candidate.md`. Two records: `not-assessed.json` and `save.json`. |
| `finish` writes | `finish.json` in the attempt, the four fixed files, the working drafts `baseline.yaml` and `discovery.yaml`, and `run.yaml` last. |
| `finish` changes in `run.yaml` | `artifacts`, `status: completed`, `baselineRecovery: complete` in `progress`, the summary in `coverage`, the entry `save` of `passes`, `baselineRef`, `discoveryRef`, `findingsRef`, `reportRef` and `completedAt`. |

The section [save](pass-records.md#save) of the pass records gives the fields.

## Commands

Set these values in the shell that runs the actions. The two folders are
canonical absolute paths, without a link.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-001"
export CHOOM_ATTEMPT_ID="save-001"
unset CHOOM_HIDE_PATHS
```

Run each action as
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" save <action>`, in this order.
The lines below are those of the seeded repository of the tests.

1. `start` makes the attempt folder and saves `start.json`.

   ```text
   Saved evidence/save-001/start.json.
   ```

2. `collect` makes the six records. It checks the first three candidates with
   the validators of the shared model, and then saves the six records.
   `not-assessed.json` names the two facts that the pass workflow does not
   assess. `save.json` names the inputs and gives the numbers.

   ```text
   Saved evidence/save-001/baseline.candidate.yaml: 4 components, 4 interfaces with 14 entries, 17 operations and 11 accesses.
   Saved evidence/save-001/discovery.candidate.yaml: 5 questions and 6 gaps.
   Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 1 split candidate and 2 proposals.
   Saved evidence/save-001/report.candidate.md: the report of 4 components, in 179 lines.
   Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.
   ```

3. Make the [review of the candidates](#review-before-finish).
4. `finish` writes the fixed files and completes the run. It writes each fixed
   file to a new file, such as `runs/run-check/.report.md.next`. Then the new
   file gets the name of the fixed file. Thus no part of a fixed file stays
   after a stopped `finish`.

   ```text
   Published the fixed files of save-001: baselines/baseline-check/baseline.yaml, runs/run-check/discovery.yaml, runs/run-check/findings.yaml and runs/run-check/report.md. The run run-check is complete. Run save verify.
   ```

   When `finish` stops before it writes `run.yaml`, run `finish` again. It
   completes the publication.
5. `verify` checks the complete run and writes nothing. It makes the report
   again from the three fixed records. `<N>` is the number of files of the
   attempt folder.

   ```text
   Verified the complete run run-check: <N> registered files of save-001, the 4 fixed files have their SHA-256, and the 3 frozen records have their SHA-256.
   ```

### Hand off

After `verify`, give the user these paths of the run folder, the report first:

- `runs/<run ID>/report.md`, the report;
- `baselines/<baseline ID>/baseline.yaml`, `runs/<run ID>/discovery.yaml` and
  `runs/<run ID>/findings.yaml`, the three fixed records.

The report is long, because it has each explanation of the leak review. Its
first part has the summary, the coverage and the table of the components. The
guide gives the limits to name and the steps in the viewer
([check completion and hand off](start-here.md#check-completion-and-hand-off)).

### Human decisions after the run

Each statement of the fixed baseline stays `proposed`. After the run, a person
can accept or correct statements. The decider is a person, with `kind: human`.
The reader of a complete run accepts a pass run (ticket S1).

1. The person writes a decision file in YAML, outside the run folder
   ([decision record](record-format.md#decision-record)). Its `baselineDigest`
   is the `sha256` of the fixed baseline in `run.yaml`.
2. `baseline decide` checks the file, and saves it one time as
   `decisions/<id>.yaml`.
3. `baseline next` makes the
   [next baseline version](record-format.md#next-baseline-version) from the
   saved record.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-001"
export CHOOM_DECISIONS="/absolute/path/to/decisions.yaml"
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" baseline decide --run "$CHOOM_WORK" "$CHOOM_DECISIONS"
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" baseline next --run "$CHOOM_WORK" --decisions decisions-001
```

The decider check refuses a decider whose name is the `model` of a registered
call record under `evidence/`. In a pass run, these are the `llm-call.yaml`
files of Stage 1 and of passes 2, 3 and 5. The new version is
`baselines/<baseline ID>-<decision record ID>/baseline.yaml`, with
`version.json`. The decided statements are `accepted`. Neither command changes
a fixed file or `run.yaml`, and the new version has no discovery result.

`baseline next` makes each version from the fixed baseline of the run and one
decision record. Versions do not build on each other. Thus a second decision
record must repeat each decision of the first one that it keeps; else the new
version does not have them (evaluation E3, finding F66).

## The worker

The save pass has no worker. The tool makes each record from the published
records of the run, and no LLM takes part. You run the actions, read the
candidates and hand off the result.

## Review before finish

`finish` writes each fixed file one time, so read the candidates first. Do not
edit a candidate: `finish` makes each record again and compares the bytes.

1. **Read the report candidate**, `report.candidate.md` in the attempt. Its
   first part has the summary, the coverage and the table of the components.
   On Choom, that part is the first 80 of 1,351 lines.
2. **Check the summary against `findings.candidate.yaml`.** The leak groups are
   the entries of `leakGroups`. Their use sites are the sum of `siteCount`, and
   their sites in a type the sum of `typeSites`.
3. **Check the results and the proposals.** The table of the results has the
   numbers of `counts`. The proposals are those of `proposals`. Compare both
   with the line of `comparison finish`.
4. **Check the coverage.** The numbers come from `coverage` of the findings
   record. Compare the call sites with the line of `call-graph collect`, the
   unbound call sites of each reason with `unboundCounts` of the call graph
   record, and the edges with the line of `comparison collect`.
5. **Check the questions and the gaps.** `discovery.candidate.yaml` has the
   questions of Stage 1, then a question for each leak group and split
   candidate. Then come the gaps. On Choom, it has 69 questions and 24 gaps.
6. **Read the numbers of the baseline** in the field `baseline` of `save.json`.
   It gives the kept and the total use sites, the documented entries and the
   size of the review. When a limit stopped the list of accesses, the
   limitations of the baseline give the numbers.
7. **Read the limits** of the findings record, the last part of the report.
   Give them to the user with the report.

On Choom, the baseline has 962 accesses for 4,424 use sites between components.
It documents 337 of the 427 public entries, because an interface has 32
documentation entries at most. The review uses 1,071,698 of its 2,097,152
bytes.

An unclassified use goes to a member with the class `unknown`, or it has no
named member. On Choom, only 1 of the 125 unclassified uses has the class
`unknown`. 85 go to a test helper, and 39 go to a declaration without a member.

## Problems and what to do

A refusal prints one sentence, and the exit code is 1. The guide gives the
general rules ([refusals](start-here.md#handle-a-refusal-or-a-stopped-action)).

| The action prints | What to do |
| --- | --- |
| `Run comparison finish before save start: run.yaml names no published comparison.` | Complete pass 5 with `comparison finish` and `comparison verify`. |
| `The save pass hides no file, so save start refuses CHOOM_HIDE_PATHS.` | Run `unset CHOOM_HIDE_PATHS`, and run `start` again. |
| `The run run-001 is complete: run.yaml names its fixed files.` | The run has its fixed files. Run `verify` with the attempt that `passes.save` names. |
| `The save pass has no support for a reference baseline, and the run run-001 names one.` | Stage 1 got `CHOOM_REFERENCE_BASELINE`. Make a new run without it. |
| `The interface ID billing-api of the interface model is also the ID of a component. A baseline needs different IDs.` | The frozen model cannot change. Make a new run with other IDs. |
| `The candidate evidence/save-001/discovery.candidate.yaml has a problem:` and the first problem | The run does not obey a limit of the shared model, such as 5,000 questions and gaps. No action of the save pass changes it. Report the limit. |
| `Run save collect before save finish: the attempt save-001 has no baseline.candidate.yaml.` | `finish` names the first record of `collect` that the attempt does not have. Run `collect`, and make the review. |
| `The file evidence/save-001/baseline.candidate.yaml is not the candidate that save collect makes from the records of the run.` | A record changed after `collect`. Do not edit a record. Start a new attempt with a new ID. |
| `The component model components-001-file@component-model.json changed after the freeze of the model.` | Stop. A run has one freeze. Restore the frozen bytes, or make a new run. |

## Records

- `start.json`: [attempts](pass-records.md#attempts) and [save](pass-records.md#save).
- The inputs: [the records that the save pass reads](pass-records.md#the-records-that-the-save-pass-reads).
- `baseline.candidate.yaml`: [the fixed baseline](pass-records.md#the-fixed-baseline).
- `discovery.candidate.yaml`: [the fixed discovery result](pass-records.md#the-fixed-discovery-result).
- `findings.candidate.yaml`: [the fixed findings record](pass-records.md#the-fixed-findings-record).
- `report.candidate.md`: [the report](pass-records.md#the-report).
- `not-assessed.json` and `save.json`: [the records of the attempt](pass-records.md#the-records-of-the-attempt).
- `finish.json`, the fixed files and `run.yaml`: [publish the fixed files](pass-records.md#publish-the-fixed-files).
- `verify`: [verify the complete run](pass-records.md#verify-the-complete-run).
- The decisions after the run: [decision record](record-format.md#decision-record)
  and [next baseline version](record-format.md#next-baseline-version).
- The plan: tickets S1 to S3 of
  [CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md#s-save).
