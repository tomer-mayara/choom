# First real run: Step 1 on Choom

This runbook adds to [Start here](start-here.md), the guide of the pass workflow.
It does not repeat the commands of the passes. Follow Start here for the
environment, the passes, the reviews and the hand-off. This page says only what
is special about this run.

The owner decided on 2026-11-16 to make one real Step 1 run before Step 2 (the
[Step 1 report](../../architecture-reviews/2026-11-15-step-1-gap-surplus-report.md),
plan change 20). On 2026-12-01 the owner decided that this run uses the pass
workflow (open question 1 of
[CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md)).
The run has two purposes:

1. Show whether the manual producer completes on a real codebase.
2. Rank the open items of the report with evidence instead of guesses.

## Who does what

- **A Claude Code session on the owner's computer** is the LLM manager of Start
  here. It runs each command, gives each LLM review to fresh workers, and keeps
  `progress.md` current.
- **The owner** decides. After the run, the owner opens the baseline in the
  viewer and accepts or corrects the proposed statements.

## Before you start

- The computer needs Git, `rsync`, Node 26.13.0 and Bun 1.4.4. The versions are
  pinned in `.node-version` and `.bun-version`. The passes need no Docker engine.
- Clone the repository and check out the commit of `main` that holds this page.
  Record its SHA in the journal. Do not change `packages/producer/src` or
  `packages/baseline-model/src` in this checkout: each action refuses the run
  after a change to the producer code (GA-00e).
- Choom is both the tools and the target. Use the layout that Start here gives
  for that case:

  ```bash
  export CHOOM_TOOLS="$PWD"
  export CHOOM_TARGET="$PWD"
  export CHOOM_WORK="$CHOOM_TOOLS/work-choom/run-choom-001"
  export CHOOM_RUN_ID="run-choom-001"
  export CHOOM_SNAPSHOT_ID="snapshot-choom-001"
  export CHOOM_BASELINE_ID="baseline-choom-001"
  unset CHOOM_WORKFLOW   # Without it, the run uses the pass workflow.
  ```

  Stage 1 leaves `work-choom/` out of the snapshot.
- Start Stage 1 with a clean working tree (`git status` shows nothing), so that
  the snapshot is the recorded commit.
- Start the workers from a folder outside the checkout. Else they get the project
  instructions and the Git status of the checkout (finding F47 of CR-006).

## Run the passes

Follow [Run the passes](start-here.md#run-the-passes) to the end, up to
`save verify`. Keep `progress.md` current, as
[Keep the progress report current](start-here.md#keep-the-progress-report-current)
says.

Choom declares its components in `component.yaml` files, and its documents
describe them. The workers can read these files as evidence, so the run is not
blind. For a blind run, follow
[A run with hidden declarations](start-here.md#a-run-with-hidden-declarations).

## Keep a run journal

Use `$CHOOM_WORK/run-takeaways.md` as the journal. Fill these sections while the
run goes on, not at the end. Each entry names the pass, the action and the
attempt, and links the saved file that shows it.

1. **Refusals and problems.** The exact message, and what you did next.
2. **Prompts and evidence (P7).** A prompt that a worker got that differs from
   the prompt that the tool saved. Cited evidence that was not in the supplied
   evidence.
3. **Other limits.** Each limit of the report's "Open after the final review"
   that the run hits, by its name in the report.
4. **Size and time.** The start and end time of each pass, the number of files
   in the snapshot, and the numbers of components, interfaces, leak groups,
   split candidates, questions and gaps in the result.

## When something goes wrong

- **A problem that does not block the run:** record it in the journal and
  continue.
- **An action that still refuses after the retries that its cookbook allows:**
  1. Record the refusal in the journal.
  2. Fix the producer on a new branch from the recorded commit, with a failing
     test first, as `AGENTS.md` says. Open a draft PR for the fix.
  3. Start a new run from Stage 1 on the fixed commit, with the next run ID
     (`run-choom-002`). Keep the earlier run folder: it is evidence.
- **After two new runs,** record the remaining problem and stop.

## Hand off

1. Make a branch `run/choom-step-1` from the recorded commit. Add each run folder
   with `git add -f work-choom/<run>` (the folder is ignored), commit and push.
   This branch never merges into `main`.
2. Tell the owner the branch name, the journal path and the run that completed,
   if one did. Give the path of its report, `runs/<run ID>/report.md`, first.
3. The owner opens `baselines/<baseline ID>/baseline.yaml` of that run in the
   viewer and attaches `runs/<run ID>/discovery.yaml` (see
   [Discovery questions and gaps](../../../README.md#discovery-questions-and-gaps)).
   For each proposed statement, **Copy decision** gives a decision entry. The
   owner saves the entries in a decision file. `baseline decide` records it, and
   `baseline next` makes the next baseline version from it (see the
   [save cookbook](save-cookbook.md) and the
   [decision record](record-format.md#decision-record)).
