# Pass 5: comparison

The comparison is pass 5 of the [pass workflow](start-here.md). A tool compares
each edge of the call graph with the frozen model, and finds the leak groups.
Then one worker explains each leak group in the leak review. `finish` publishes
the comparison with the leak review.

## Contents

- [Goal and method](#goal-and-method)
- [Inputs and result](#inputs-and-result)
- [Commands](#commands)
- [The worker](#the-worker)
- [Review before finish](#review-before-finish)
- [Problems and what to do](#problems-and-what-to-do)
- [Records](#records)

## Goal and method

A leak is a use of a member with the class `internal` from a file of another
component. It is a leak against the interface that one worker proposed, and not
a rule violation (decision O1). A leak group is one internal member and one
other component that uses it, from code of one role.

**The tool.** `comparison collect` finds the owner of each end of an edge in
the component model, and the class of the named member in the interface model.
Each edge gets one of five classes
([the class of an edge](pass-records.md#the-class-of-an-edge)). They are an
unowned use, a use in one component, a use of a public member, a leak and an
unclassified use. The record has the leak groups, the use groups, the other
uses and a summary of each component. These rules apply:

- **Test code stays apart (decision M7).** A leak from test code is in its own
  group. Only a leak group from production code makes a component leaky.
- **A use in a type is a leak (decision M6).** The record counts the sites with
  the kind `type` apart.
- **The interface is members, not files (decision M5).** A use of a public
  member through an implementation file is not a leak. The site keeps its
  written path.
- **The class `unknown` is not a leak (decision M4).** Such a use is an
  unclassified use, and the record counts it.
- **The leak list is a lower limit.** It has only the uses that the call graph
  bound, between two files with an owner.
- **Split evidence.** For each split candidate, the record counts the edges
  between its parts and the users of each part. The numbers decide nothing.

**The worker.** One worker makes the leak review. For each leak group, it reads
the code and selects `leak`, `interface-too-narrow`, `wrong-owner` or `unclear`
([leak review prompt](pass-records.md#leak-review-prompt)). The model is frozen,
so the worker can search for the other users of a member.

**The model stays frozen (decision M3).** Each action makes the check of the
frozen model, and `finish` writes no record of the model. The tool makes the
proposals from the selections. A proposal is a statement for a later run or for
the owners of the code.

You run the tool actions, give the worker its message, and review the packet
before `finish`.

## Inputs and result

| Part | Records |
| --- | --- |
| Reads | The freeze record, the component model, the interface model, the call graph and the scope list of the component pass. Each has its SHA-256 in `run.yaml`. The review list also reads the surface inventory. |
| `collect` saves | `comparison.json`, the review list `leak-groups.json` and the prompt `review-prompt.md`. |
| The worker saves | `read-NNN.json` and `search-NNN.json` in the attempt, and `packet.yaml` in the review folder. |
| `finish` saves | The three files of the review folder, and `leak-review.json` with the proposals. |
| `finish` changes in `run.yaml` | `artifacts`: each file of the attempt. `progress`: `comparison: complete`. `passes`: the entry `comparison`, with the attempt and the artifact ID of `leak-review.json`. |

The attempt hides the files that the component pass hid. The sections
[comparison](pass-records.md#comparison) and
[leak review](pass-records.md#leak-review) of the pass records give the fields.

## Commands

Set these values in the shell that runs the actions. The two folders are
canonical absolute paths, without a link.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-001"
export CHOOM_ATTEMPT_ID="comparison-001"
unset CHOOM_HIDE_PATHS
```

Run each action as
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" comparison <action>`, in this
order. The lines below are those of the seeded repository of the tests.

1. `start` makes the attempt folder and saves `start.json`, with the hidden
   paths of the component model.

   ```text
   Saved evidence/comparison-001/start.json.
   ```

   When the attempt hides files, the line gives their number. On Choom, it ends
   with `The attempt hides 172 files.`
2. `collect` saves the comparison record, the review list and the prompt. The
   review list gives the declarations, the reason of the class and the use sites
   of each leak group. `collect` prints four lines for the comparison record,
   and one line for each other record. `<N>` is the size of the prompt, at most
   8 KiB.

   ```text
   Saved evidence/comparison-001/comparison.json with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members in 6 use groups, 2 uses in one component, 0 unclassified uses and 1 unowned use.
   Leaks by caller role: production 4, test 1, other 0. Leaks of the kind type: 1. Leaky components: 1 of 4.
   Not compared: 1 of 30 call sites that the call graph did not bind, and 0 edges that the call graph record omits.
   Split candidates: 1. Candidates without an edge between their parts: 1.
   Saved evidence/comparison-001/leak-groups.json with 3 leak groups: 2 from production code, 1 from test code and 0 from other code.
   Saved evidence/comparison-001/review-prompt.md with <N> bytes.
   ```

3. Give the worker its [message](#the-worker). The worker reads source with
   `read PATH [FIRST LAST]` and searches text with `search TEXT [--pattern]`.
   Each action saves a [read record](pass-records.md#read-records) or a
   [search record](pass-records.md#search-records) in the attempt.
4. `check PACKET` checks the packet and saves nothing. For a packet without a
   problem, it prints one line:

   ```text
   The packet has no problem: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained.
   ```

   Else it prints at most 20 problems, and `--all` prints each problem.
5. Make the [review](#review-before-finish).
6. `finish FOLDER` publishes the comparison with the leak review. `FOLDER` is
   the absolute path of the review folder.

   ```text
   Published the comparison of comparison-001: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained, and 2 proposals. Run comparison verify.
   ```

7. `verify` checks the publication and writes nothing. `<N>` is the number of
   files of the attempt folder.

   ```text
   Verified the comparison of comparison-001: <N> registered files, and the 3 frozen records have their SHA-256.
   ```

## The worker

Give the leak review to one fresh worker. Write its message with the rules of
the guide ([manager and workers](start-here.md#manager-and-workers)). Replace
each value in angle brackets:

```text
You are the worker of the leak review of the run <run ID>. Do not delegate.
Your task is in <run folder>/evidence/<attempt ID>/review-prompt.md. Read it first.
Keep your notes and helper files in <work folder>.
Write your packet as <review folder>/packet.yaml.

Run each command with its settings, so that it works in a new shell:

CHOOM_TOOLS="<tool checkout>" CHOOM_WORK="<run folder>" CHOOM_ATTEMPT_ID="<attempt ID>" node "<tool checkout>/packages/producer/src/cli.ts" comparison read PATH [FIRST LAST]
CHOOM_TOOLS="<tool checkout>" CHOOM_WORK="<run folder>" CHOOM_ATTEMPT_ID="<attempt ID>" node "<tool checkout>/packages/producer/src/cli.ts" comparison search TEXT [--pattern]
CHOOM_TOOLS="<tool checkout>" CHOOM_WORK="<run folder>" CHOOM_ATTEMPT_ID="<attempt ID>" node "<tool checkout>/packages/producer/src/cli.ts" comparison check <review folder>/packet.yaml

Read a file of the snapshot only with comparison read. Do not open the tool
checkout, another run or a folder of the manager. Do not run the code of the
target, and do not change a file of the run.
<Optional: also explain each leak group from test code.>
<Optional: the scripts that print a part of a large record.>

When check prints no problem, report the number of groups of each selection,
the groups that were hard to decide, and each case that the prompt did not decide.
```

**The review folder** is outside the run folder. It has three regular files of
at most 4 MiB each, with the rules of the
[component model](pass-records.md#component-model):

| File | Who writes it | Contents |
| --- | --- | --- |
| `packet.yaml` | The worker | The [leak review packet](pass-records.md#leak-review-packet). |
| `llm-response.md` | You | The complete visible response of the worker, such as its last report, without hidden reasoning. |
| `llm-call.yaml` | You | `provider`, `model` and `date` as texts, `settings` as a mapping or `unknown`, and `hiddenReasoning: not-saved`. |

In the Choom run `run-pass-009`, the manager saved the last report of the
worker in `llm-response.md`, and wrote the call record. When a worker stops
with an error of the API, resume the same worker. The attempt keeps its read
records.

**The cost (evaluation E6).** One worker of the model Opus 5.5 with the effort
`max` reviewed the 49 leak groups of Choom. It used 505,063 tokens and 21
minutes, with 53 read records and 6 search records. `comparison check` found no
problem on its first run. That is approximately 10,000 tokens for each group.

The records of a large run are large: `comparison.json` of Choom has 7.2 MB. In
E6, the manager gave the worker four scripts. They print a part of the review
list, of the component model, of the interface model and of the comparison
record. The tool has no such action.

The check reads a complete packet only. To limit the work on a large run, put
some groups in `notExplained` with a reason. The leak review counts them.

## Review before finish

A passed check is not a review of meaning. Compare the selections with the code
of some groups, as evaluation E6 did:

1. Select some groups from production code, from several components. E6
   reviewed each of its 29 groups.
2. For each group, read the declaration, the reason of its class and the use
   sites.
3. Write your selection with a reason before you read the packet. E6 saved it
   before the worker started.
4. Compare your selections with the packet. For a different selection, read the
   explanation and the code again.
5. Give the packet back for an error of fact or a missing step. For a
   difference of judgment, record both reasons in `progress.md`.

In E6, the two reviews made the same selection for 18 of 29 groups, and they
agreed on the facts of each group. A selection is a judgment with a reason.

Then check the rules of tickets L6 and L7 in the packet:

- **The selections.** A `leak` explanation names the detail and what the caller
  needs. An `interface-too-narrow` explanation names the behavior in the
  purpose, and each internal type of the signature. A use alone is not a reason
  for `interface-too-narrow`. The groups of one member agree.
- **The owner of the files.** Step 4 of the method asks if each file is in the
  correct component. Look for a caller file that does the work of the component
  of the member. `wrong-owner` is for whole files. A test file that checks two
  components gets it only when each use of the file goes to the other component
  (ticket D2). In E6, the worker did not select `wrong-owner`.
- **The public member for the caller.** Read each `publicMember`. The check shows
  only that the member is public, not that it gives the caller the same thing.
  In E6, 11 of 26 leak explanations named such a member.
- **The groups from test code.** A group from test code or other code goes in
  `notExplained`, unless its member has a production group. The check does not
  make this rule. Ask in the message for more explanations.
- **The search references.** An explanation that uses a search cites the search
  record in `searchRefs`.
- **The reading.** The check asks for the line of one use site of each group.
  Look at the read records of the groups from production code. In E6, the
  worker read each of the 105 use sites.

The tool makes three kinds of proposals at `finish`. `make-public` comes from
`interface-too-narrow`, one for each member. `change-owner` comes from
`wrong-owner`, one for each pair of components and its direction. `use-public`
comes from a `leak` with a `publicMember`, one for each pair of members. Count
the proposals of the packet, and compare them with the line of `finish`.

In a run with hidden declarations, also read the list of tool calls of the
worker session ([hidden declarations](start-here.md#a-run-with-hidden-declarations)).

**The limit.** A leak group is a statement about the model that one worker
proposed. It is not a rule violation (decision O1). Another interface pass can
propose another interface, and then the leak groups differ (open question 12).

## Problems and what to do

A refusal prints one sentence, and the exit code is 1. The guide gives the
general rules ([refusals](start-here.md#handle-a-refusal-or-a-stopped-action)).

| The action prints | What to do |
| --- | --- |
| `Run call-graph finish before comparison start: run.yaml names no published call graph.` | Complete pass 4 with `call-graph finish` and `call-graph verify`. |
| `The comparison hides the files that the component pass hid, so comparison start refuses CHOOM_HIDE_PATHS.` | Run `unset CHOOM_HIDE_PATHS`. The attempt gets the hidden paths of the component model. |
| `Run comparison collect before comparison check: the attempt comparison-001 has no comparison.json.` | Run `collect` first. |
| One sentence for each problem of the packet, such as `The leak group comparison-001-leak-2 has no explanation, and no entry of notExplained names it.` | Give the problems to the worker. It corrects the packet and runs `check` again. |
| `The review folder <folder> is in the run folder. Use a folder outside the run folder.` | Move the review folder out of the run folder. |
| `The review folder has no regular file llm-call.yaml.` | Write the call record in the review folder. |
| `Record hiddenReasoning: not-saved in llm-call.yaml.` | Add `hiddenReasoning: not-saved` to the call record. |
| `The file evidence/comparison-001/comparison.json is not the comparison record that comparison collect makes from the records of the run.` | A record changed after `collect`. Do not edit a record. Before `finish`, start a new attempt with a new ID. |
| `The attempt comparison-001 is published. Start a new attempt.` | The attempt is closed: `collect`, `read` and `search` refuse it. |
| `The run already has a published comparison.` | A run has one published comparison. Go on with pass 6. |
| `The component model components-001-file@component-model.json changed after the freeze of the model.` | Stop. A run has one freeze. Restore the frozen bytes, or make a new run. |

## Records

- `start.json`: [attempts](pass-records.md#attempts) and
  [hidden paths](pass-records.md#hidden-paths).
- `comparison.json`: [comparison](pass-records.md#comparison). Its parts are
  the [classes](pass-records.md#the-class-of-an-edge), the
  [roles](pass-records.md#the-role-of-a-file), the
  [groups](pass-records.md#groups-and-leaky-components), the
  [other uses](pass-records.md#unclassified-and-unowned-uses), the
  [split evidence](pass-records.md#split-evidence) and the
  [fields](pass-records.md#the-comparison-record).
- `leak-groups.json`: [the review list](pass-records.md#the-review-list).
- `review-prompt.md`: [leak review prompt](pass-records.md#leak-review-prompt).
- `read-NNN.json` and `search-NNN.json`: [read records](pass-records.md#read-records)
  and [search records](pass-records.md#search-records).
- `packet.yaml`: [leak review packet](pass-records.md#leak-review-packet) and
  [the checks of the leak review packet](pass-records.md#the-checks-of-the-leak-review-packet).
- `leak-review.json`, `finish` and `run.yaml`:
  [publish the comparison](pass-records.md#publish-the-comparison) and
  [the run manifest of a pass run](pass-records.md#the-run-manifest-of-a-pass-run).
- `verify`: [verify the comparison](pass-records.md#verify-the-comparison).
- The plan: tickets L1 to L7 of
  [CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md#l-comparison),
  and the record of
  [evaluation E6](../../change-requests/CR-006-evaluation-E6-choom.md).
