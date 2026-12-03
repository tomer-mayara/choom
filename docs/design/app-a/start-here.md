# Start here for the LLM manager

Use this guide as the managing LLM of the pass workflow of Appendix A, for
[Step 1 of the design](../llm-led-architecture-analysis.md#step-1-establish-the-architecture-baseline).
The workflow recovers the components of a JavaScript or TypeScript repository,
their public interfaces, and the uses that go around those interfaces. It is the
only workflow: ticket R1 of
[CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md)
retired the earlier six stages. If you got only one pass, follow the cookbook of
that pass and do not take the manager role.

## Goal and method

The run answers three questions, in this order:

1. **Which components does the code have?** Workers read the code and group the
   files by what they do. They do not use a call graph or a dependency graph,
   because the real boundaries can be bad. Two behaviors with different reasons
   to change are two components. When they share a hidden decision, they stay
   one component, and a worker marks it as a split candidate.
2. **What is the public interface of each component?** Workers give each member
   of a component the class `public`, `internal` or `unknown`. The public
   members are the complete proposed interface of the component.
3. **Where does the code go around these interfaces?** A tool makes a call graph
   and compares it with the model. A use of an internal member from another
   component is a leak. A worker explains each group of leaks.

The tool freezes the records of passes 2 and 3 before the call graph exists, and
nobody edits the model after the freeze. A finding is a statement about the
proposed model, not a rule violation or a redesign proposal.

| Pass | Who | Command | Result | Cookbook |
| --- | --- | --- | --- | --- |
| 1. Inventory and settings | Tools, one LLM review | `stage-1` | Snapshot, inventory, settings and file roles | [Stage 1](step-1-cookbook.md) |
| 2. Components | Reading workers, one grouping worker | `components` | File notes, components and split candidates | [Components](components-cookbook.md) |
| 3. Interfaces | Tool, then workers | `interfaces` | The class of each member, the interfaces and the freeze | [Interfaces](interfaces-cookbook.md) |
| 4. Call graph | Tool | `call-graph` | The call graph and its coverage | [Call graph](call-graph-cookbook.md) |
| 5. Comparison | Tool, then one worker | `comparison` | The leak groups, the leak review and the proposals | [Comparison](comparison-cookbook.md) |
| 6. Save | Tool | `save` | Four fixed files | [Save](save-cookbook.md) |

[pass-records.md](pass-records.md) gives each record, field, check and sentence.

## What you will produce

Use a new run folder outside the target repository. When the target is the tool
checkout, use a new direct child of `$CHOOM_TOOLS/work-choom/`, which Stage 1
excludes from the snapshot, or a folder outside the checkout.

```text
run-001/
  snapshot/                            The captured files. Never edit them.
  evidence/                            The Stage 1 records, and a folder for each attempt
    components-001/                    The records of one attempt, such as packet.yaml
  run.yaml                             The run manifest: progress, passes and digests
  progress.md                          Your status report for the user
  baseline.yaml, discovery.yaml        Working drafts; after save, copies of the fixed files
  baselines/baseline-001/baseline.yaml The fixed baseline: the proposed model
  runs/run-001/discovery.yaml          The fixed discovery result: questions and gaps
  runs/run-001/findings.yaml           The fixed findings record: leak groups, split candidates
  runs/run-001/report.md               The report for a person, made from the three records
```

The viewer does not open the findings record, so the discovery result has a
recorded question for each leak group and each split candidate.

## Manager and workers

You own the plan of the run, `progress.md`, the messages to the user, each review
and each decision to go on. Give each LLM review, also the review of Stage 1, to
fresh workers. A worker gets one pass of one run, and it does not delegate. The
Stage 1 worker asks for excerpts with `stage-1 excerpt` itself, as a worker of a
pass uses `read`. Write each message to a worker with these rules:

- Give each command with its settings in the same shell command, so that it
  works in a new shell (finding F29).
- Give each worker a work folder of its own for its notes and helper files
  (finding F20). Tell it not to write in the scratchpad of your session, and
  not to use the tools of the app session, such as your task list (F65).
- Name the prompt that the tool saved, and the part of the packet that the
  worker writes. The tool checks a complete packet only: you join the parts in
  `packet.yaml` of the review folder before `check` (finding F39). After the
  workers end, you write `llm-response.md` with their last visible responses
  and `llm-call.yaml` with the call record.
- When a worker stops with an error of the API, resume the same worker. Its
  notes and its read records are saved.
- When two runs must not see each other, put each run and its review folders in
  a parent folder of its own.

Record the tokens that each worker reports when it ends. That number is the size
of its last context, not its use of the API, which is much larger (F64).

## Prepare the environment

You need the trusted Choom checkout with its dependencies and its pinned Node
and Bun versions, as [repository setup](../../../README.md#set-up) describes.
The installation gives ripgrep for the searches. Stage 1 needs `rsync`, and Git
when the target is a Git repository. The passes need no Docker engine (M1).

Set these values one time, with absolute paths:

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_TARGET="/absolute/path/to/target-repository"
export CHOOM_WORK="/absolute/path/to/run-001"
export CHOOM_RUN_ID="run-001"
export CHOOM_SNAPSHOT_ID="snapshot-001"
export CHOOM_BASELINE_ID="baseline-001"
unset CHOOM_WORKFLOW   # Without it, the run uses the pass workflow.
```

Each pass command also needs `CHOOM_ATTEMPT_ID`, a new ID for each attempt, such
as `components-001`. Run each action with
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" <command> <action>`.

Keep the tool checkout unchanged: each pass action refuses the run after a change
in `packages/producer/src` or `packages/baseline-model/src`. Record the output of
`node --version`, `bun --version`, `rsync --version` and `git --version`.

## Run the passes

Run the passes in their order. Start a pass only after `verify` of the pass
before it passes. Each pass works in its attempt folder, `evidence/<attempt ID>`.

| Pass | Actions in their order |
| --- | --- |
| LLM pass: 2, 3 and 5 | `start`, `collect`, the work of the worker with `read` and `search`, `check PACKET`, `finish FOLDER`, `verify` |
| Tool pass: 4 and 6 | `start`, `collect`, `finish`, `verify` |

`collect` saves the records that the worker reads, with the prompt of the worker,
`review-prompt.md`. `finish` registers each file of the attempt in `run.yaml`,
and then the attempt is closed. `interfaces finish` also freezes the model. The
passes after the freeze check the frozen records first. Do one attempt at a
time. A new attempt needs a new attempt ID. Do not edit a record of the run, and
do not copy an old attempt. After `save finish`, the run is complete.

## Review before finish

A passed check is not a review of meaning. Before each `finish`, read the packet
and the code that it names, and record your decision in `progress.md`. Each
cookbook has the complete review. These are the main steps:

- **Components.** Read the notes and the packet. Then:
  - Select three components. Read two files of each. Compare the files with the
    purpose and the grouping reason.
  - Read one file of each unknown owner.
  - Read the parts of each split candidate. They must share a hidden decision.
- **Interfaces.** Read the declarations of some public and some internal
  members. Compare each class and its reason with the code.
- **Comparison.** Read the code of some leak groups. Compare it with the result
  and the explanation that the worker selected.
- **Save.** Read the report candidate. Compare its numbers with the findings
  record.

When the review finds an error, give the packet back to the worker with the
error. The worker corrects it, and you run `check` again.

## A run with hidden declarations

A blind run measures whether the component pass finds the components without the
declarations of the target, such as its `component.yaml` files (evaluation E1).
Set `CHOOM_HIDE_PATHS` for `components start` to a JSON list of patterns, and:

- **Before the run**, search the snapshot for the name of each declared
  component. Hide each file that repeats a declaration, such as a README, example
  data and a test fixture (finding F9).
- **Stage 1** has no setting that hides files (finding F7). Give the Stage 1
  worker the hidden paths, and tell it not to ask for an excerpt of such a file.
  Before `components start`, search the Stage 1 evidence for the hidden paths. An
  excerpt of a hidden file ends the blind run: make a new run.
- **The workers.** Keep the reference groupings out of each folder that a worker
  can use (finding F20). Start the workers from a folder outside the tool
  checkout. Else they get the project instructions and the Git status of the
  checkout (finding F47).
- **After the run**, read the list of tool calls of each worker session. A read
  of a hidden file or of a reference grouping makes the run not blind.

## Keep the progress report current

Make `$CHOOM_WORK/progress.md` after `stage-1 start` made the run folder; before
that, give the status in the chat. Write it when a pass starts, waits for a
review, needs a correction or stops. Mark a pass complete only after its `verify`
action passes.

```markdown
# Pass workflow progress

- Run `<run ID>` and snapshot `<snapshot ID>`
- Updated `<time with time zone>`
- Status `<overall status>` and current pass `<number and name>`

| Pass | Status | Attempt and workers | Reviewed result and evidence |
| --- | --- | --- | --- |
| 1. Inventory and settings | Pending | — | — |
| 2. Components | Pending | — | — |
| 3. Interfaces | Pending | — | — |
| 4. Call graph | Pending | — | — |
| 5. Comparison | Pending | — | — |
| 6. Save | Pending | — | — |
```

Under the table, write your latest review, the limits and the next action. When
you continue a run, find its state with `run.yaml` and the `verify` action of
the last pass. The report of a worker alone does not show a complete pass.

## Handle a refusal or a stopped action

A refusal prints one sentence that names the cause, and the exit code is 1.
Correct the cause, and then run the action again:

- **A problem of a packet.** `check` prints the problems; `check PACKET --all`
  prints each problem. Give them to the worker, and run `check` again on the
  corrected packet.
- **A stopped `finish`.** Run `finish` again. It completes the publication.
- **A record with other bytes.** Do not correct a record by hand. In an open
  attempt, start a new attempt. After a change of a frozen record, restore its
  frozen bytes, or make a new run.
- **A change of the producer code.** Go back to the code with the code digest of
  the run, or make a new run.

## Check completion and hand off

Run `save verify`. It checks the four fixed files, the records of the save
attempt and the summary in `run.yaml`. Then give the user:

- the path of the report, `runs/<run ID>/report.md`, first;
- the paths of the fixed baseline, the fixed discovery result and the fixed
  findings record;
- the limits of the run: the share of call sites with a known target, the
  files without an owner, one interface pass (open question 12 of the plan), and
  the other open questions;
- the steps in the viewer: click **Open Baseline** and select the fixed baseline.
  Turn on **Show non-production**. Click **Discovery**, then **Open discovery
  result**, and select the fixed discovery result. Then select a component. Its
  details list each private member with its callers, and the closed section
  **Evidence** has its recorded questions.

Report a load in the viewer only when you made it; else write that the steps are
not tested. Human decisions come after the run (see the [save cookbook](save-cookbook.md)).

## File guide

| File | Purpose |
| --- | --- |
| [pass-records.md](pass-records.md) | Each record, field, check and sentence of the passes, with an example |
| [step-1-cookbook.md](step-1-cookbook.md) | Stage 1: the capture, the settings and the review of the file roles |
| [components](components-cookbook.md), [interfaces](interfaces-cookbook.md), [call graph](call-graph-cookbook.md), [comparison](comparison-cookbook.md) and [save](save-cookbook.md) cookbooks | Passes 2 to 6: the commands, the workers and the reviews |
| [record-format.md](record-format.md) | The run manifest, the Stage 1 records and the baseline format |
| [CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md) | The plan: the decisions, the tickets, the evaluations and the open questions |
| [`packages/producer/src/`](../../../packages/producer/src/) | The helpers. `cli.ts` is the command line. |
