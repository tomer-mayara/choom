# Pass 3: interfaces

Pass 3 marks the public interface of each component: the members that another
component can use. It comes after the [component pass](components-cookbook.md),
and its `finish` freezes the model before the [call graph](call-graph-cookbook.md)
starts. The tool lists the members, and LLM workers classify them. The
[guide](start-here.md) describes the complete workflow.

## Contents

- [Goal and method](#goal-and-method)
- [Inputs and result](#inputs-and-result)
- [Commands](#commands)
- [The worker](#the-worker)
- [Review before finish](#review-before-finish)
- [Problems and what to do](#problems-and-what-to-do)
- [Records](#records)

## Goal and method

For each component, an LLM marks the public interface: the members that another
component can call
([CR-006, goal](../../change-requests/CR-006-component-passes-and-leak-findings.md#goal)).
The proposed interface is the complete public list (decision O1). After this
pass, a use of any other member from outside the component is a leak against
the proposed interface. It is not a rule violation.

A member is a declaration that code outside the component can name. It is a
top-level declaration with an export route in the component, or a declaration
that it holds. A method of a class and a field of a type are examples. A private
member, a constructor and a declaration in the body of a function are not
members. A test file has no members, and neither has a file without an owner.

| Class | Meaning |
| --- | --- |
| `public` | Another component needs the member to use the behavior in the purpose of the component. |
| `internal` | The member shows how the component does its work, such as a helper, a storage format or an intermediate step. |
| `unknown` | The code and the documents do not let the worker decide. The reason gives the two readings. |

| The tool | The workers |
| --- | --- |
| `collect` saves the surface inventory: each member of each component, with its declaration lines, its signature and its export routes. It has no usage data. | Read the purpose, the grouping reason and the file notes of each component in the component model. |
| `collect` saves the prompt of the workers, at most 8 KiB. | Classify each top-level member, with a reason. A member that another member holds takes the class of that member, unless the worker classifies it. |
| `read` and `search` save each source range and each text search as a record of the attempt. | Read the declaration of each public member, and cite the read records. Write no signature: the tool takes it from the inventory. |
| `check` makes nine checks. `finish` makes the interface model and freezes the model. | Write the interface of each component with a public member: a summary, and one entry with a description for each public member. |

These rules make the result useful. The
[decisions](../../change-requests/CR-006-component-passes-and-leak-findings.md#decisions)
of CR-006 give their reasons.

- **Independence (decision O3).** The worker decides from the purpose of the
  component, its hidden decisions, its declarations and its documents. It does
  not decide from the callers of a member. It does not have that information,
  and it must not collect it.
- **Uses that a worker sees.** A worker sees some uses without a search.
  Examples are the import lines of a file that it reads, a search result, and a
  note of a file of another component. Such a use is not the reason of a class.
  The worker keeps its class and names the use in its last message.
- **The freeze (decision M3).** `interfaces finish` saves `freeze.json` with the
  SHA-256 of the component model, the surface inventory and the interface model.
  After the freeze, nobody edits the model. A correction is a proposal in the
  findings, and the number of corrections is a quality signal.
- **The call graph starts after the freeze.** Each later action compares the
  three records with the freeze record, and stops on a difference. Before the
  freeze, `call-graph start` refuses with
  `The model of the run is not frozen: run interfaces finish.`
- **One interface pass in a run.** `interfaces finish` refuses a run that has a
  published interface pass. The owner has not decided if a run must make the
  pass two times
  ([open question 12](../../change-requests/CR-006-component-passes-and-leak-findings.md#open-questions-for-the-owner)).
  On Choom, the runs of E4 and E5 gave the same class to 745 of 829 members
  (89.9%). Ticket I5 changed the prompt between the two runs. Only 12 leak
  groups from production code are in both runs. So a leak group is a fact about
  the proposal of one worker, and the report states this limit.
- **Hidden files.** The attempt hides the files that the component pass hid.
  No member of the surface inventory is in a hidden file.

## Inputs and result

| Part | Records |
| --- | --- |
| Reads | `run.yaml` with a published component pass. The component model, the scope list of the component attempt and the settings record of Stage 1, each with the SHA-256 that `run.yaml` registers. The files that the components own. |
| Saves in the attempt | `start.json`, `surface.json`, `review-prompt.md`, and each `read-NNN.json` and `search-NNN.json`. |
| Publishes with `finish` | `packet.yaml`, `llm-response.md` and `llm-call.yaml` from the review folder, `interface-model.json` and `freeze.json`. |
| Changes in `run.yaml` | One entry of `artifacts` for each file of the attempt, `interfaces: complete` in `progress`, and `passes.interfaces` with the attempt and the interface model. |

The later passes find the freeze record through `passes.interfaces`.
[Records of the pass workflow](pass-records.md) give the fields of each record.

## Commands

Set these values in each new shell. Use canonical absolute paths.
`interfaces start` refuses `CHOOM_HIDE_PATHS`, so remove it from the shell.
[Prepare the environment](start-here.md#prepare-the-environment) gives the tools.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-folder"
export CHOOM_ATTEMPT_ID="interfaces-001"
unset CHOOM_HIDE_PATHS
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" interfaces start
```

Run each later action in the same way:
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" interfaces <action>`. Each
action first checks the settings, the producer code and the workflow of the run.
A refusal prints one sentence and ends with exit code 1.

1. `start` makes the attempt folder `evidence/<attempt ID>` and saves
   `start.json`. When the component model hides files, `start.json` gets a copy
   of its field `hidden`. Without a published component pass, `start` refuses:

   ```text
   Run components finish before interfaces start: run.yaml names no published component pass.
   ```

2. `collect` saves `surface.json` and `review-prompt.md`. It refuses an
   inventory of more than 100,000 members. For the seeded repository of the
   tests, it prints:

   ```text
   Saved evidence/interfaces-001/surface.json with 24 members of 4 components and 0 skipped files.
   Saved evidence/interfaces-001/review-prompt.md with <N> bytes.
   ```

3. `read PATH [FIRST LAST]` and `search TEXT [--pattern]` save read records and
   search records in this attempt. They print the lines of the
   [component pass](components-cookbook.md#commands), with the IDs of this
   attempt, such as `interfaces-001-read-003`.
4. `check PACKET [--all]` makes the nine checks on the complete packet, and
   saves nothing. It prints the problems as `components check` does. For the
   reviewed packet of the seeded repository, it prints:

   ```text
   The packet has no problem: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries.
   ```

5. `finish FOLDER` publishes the pass from the [review folder](#the-worker) and
   freezes the model. It also checks that the surface inventory names the
   component model of `run.yaml`. It saves five files and writes `run.yaml`
   last:

   ```text
   Published the interface pass of interfaces-001: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries. The model is frozen. Run interfaces verify.
   ```

6. `verify` checks the published pass and the frozen model, and writes nothing:

   ```text
   Verified the interface pass of interfaces-001: <N> registered files, and the 3 frozen records have their SHA-256.
   ```

Then record the result in the progress report
([Keep the progress report current](start-here.md#keep-the-progress-report-current)).
The [call graph](call-graph-cookbook.md) can start now.

## The worker

[Manager and workers](start-here.md#manager-and-workers) gives the rules for
the workers and their messages. On Choom, evaluations E4 and E5 gave the 37
components to seven workers. The manager divided the components by area, so
that a worker had related components. Each worker had 86 to 142 top-level
members. At most four workers ran at one time. In a run with hidden
declarations, the rules of
[A run with hidden declarations](start-here.md#a-run-with-hidden-declarations)
also apply to these workers.

**The division of the packet.** The tool checks a complete packet only. The
manager gives each worker a part of the components. The manager joins the parts
into one packet before `interfaces check`. No option of the tool checks a part:
that limit is open (finding F39 of E4).

In E4 and E5, a script of the manager checked one part. It put the part in a
packet with a placeholder entry for the members of the other workers. That entry
had the class `unknown`. Then the script ran `interfaces check`. Two more
scripts printed one component of the component model and the members of one
component. On Choom, these records are too large to read as whole files. The
manager joined the seven parts in the order of the workers, without a change.

A message for a worker:

```text
You are worker <N> of the interface pass of the run <run ID>.
Read <run folder>/evidence/<attempt ID>/review-prompt.md, and follow it for your components only.
Your components: <component IDs>. Other workers classify the other components.
Write the classification and the interfaces of your components in <part file>.
Give each command with its settings in one shell command:
CHOOM_TOOLS=<tool checkout> CHOOM_WORK=<run folder> CHOOM_ATTEMPT_ID=<attempt ID> node "<tool checkout>/packages/producer/src/cli.ts" interfaces read PATH [FIRST LAST]
Check your part with <part check command>, and correct each problem.
<print command> prints one component of the component model, or the members of one component.
Keep your files in <work folder>. Do not open a file of another worker or of the manager.
In your last message, give the counts for each component and the hard decisions.
Say what the prompt and this message did not tell you.
List the uses that you saw without a search, compared with your classes, and your records.
```

The review folder of `finish` has the three files of the
[component pass](components-cookbook.md#the-worker), with the same rules:
`packet.yaml` with the joined packet, `llm-response.md` and `llm-call.yaml`. In
E5, `llm-response.md` had one note of the manager and then the last message of
each worker. The manager wrote `llm-call.yaml`.

**Cost on Choom.** The surface inventory of Choom has 2,136 members of 37
components, and 829 of them are top-level members. E4 took 27 minutes and 2.03
million tokens, with 178 read records. E5 took 29 minutes and 2.16 million
tokens, with 271 read records, because its workers also read 99 test files of
their own components. In E4, each worker used 238,000 to 338,000 tokens. In each
run, the check asked for one or two corrections. The complete packet passed
`interfaces check` on its first run.

## Review before finish

Review the complete packet before `finish`, because after the freeze nobody
edits the model. [Review before finish](start-here.md#review-before-finish)
gives the general rules. Steps 1 to 5 are the review of evaluations E4 and E5.

1. Join the parts without a change. Run `interfaces check` on the packet. It must print no problem.
2. Read the last message of each worker: the hard decisions, the open points and the uses that it saw.
3. Read the list of tool calls of each worker session. Each read of a snapshot file uses `interfaces read`.
4. Read the query of each search record. No search names a member or looks for its callers.
5. Read the paths of the read records. No worker read a test file of another component.
6. Read the declarations of some public and some internal members. Compare each class and its reason with the code.
7. Read the reason of each entry of the classification. Check the rules below.

The prompt gives these rules of tickets I5, I6 and D2
([Interface prompt](pass-records.md#interface-prompt)):

- A comment of the file of a member, or the note of that file, can say that
  other components use the member. Then the member is public, also when it is
  a helper.
- Without such a comment, the worker decides from the purpose. The absence of
  the comment is not a reason for internal. In E5, eight reasons used that
  absence (finding F42).
- A type of the component that a public function, value, class or member of a
  public class of the same component takes or returns is public. So is each
  type of the component that a field of such a type names, at each depth. A
  type of another component does not change class by this rule (rule B-same of
  ticket D2). Check 10 of `interfaces check` names each type that the rule
  makes public and the packet does not.
- A member that a file exports only for its tests is internal.
- A file that other components start only as a command, or that a framework
  loads by its path, such as a route handler or a page of Next.js, has no public
  member. The rule is for that file, and not for the other files of its
  component.
- A document of the repository that no component owns, such as a design
  document, is evidence for each component that it describes.
- A split candidate does not change a class.
- The two members of one export in a JavaScript file and its declaration file
  get the same class.
- When two classes are possible and no document decides, the class is
  `unknown`. The reason gives the two readings.
- A test file of the component is one of its documents. A test file of another
  component is not, and the worker does not read it.
- A use that the worker saw without a search is not the reason of a class. When
  a class agrees or disagrees with such a use, the worker keeps the class and
  says so in its last message.

In E4, the manager changed nothing in a part. Give each problem back to the
worker of that part, and then check the joined packet again.

## Problems and what to do

[Handle a refusal or a stopped action](start-here.md#handle-a-refusal-or-a-stopped-action)
gives the general rules.

| Refusal or problem | What to do |
| --- | --- |
| `Run components finish before interfaces start: run.yaml names no published component pass.` | Finish and verify the [component pass](components-cookbook.md) first. |
| `The interface pass hides the files that the component pass hid, so interfaces start refuses CHOOM_HIDE_PATHS.` | Run `unset CHOOM_HIDE_PATHS`, and then run `start` again. |
| `The member <member ID> has no classification.` | A part is missing or not complete. In E5, the first check of one part named 40 such members. |
| `The component <ID> has a public member and no interface.` | The worker writes the interface of that component. E4 had one such correction. |
| `The entry <N> of classification cites <ID>, which is not a read record of this attempt.` | Cite only read records of this attempt. In E4, one worker cited a search record. |
| `The entry <N> of classification marks <member ID> public, and its read records do not hold the lines <first> to <last> of <path>.` | Read those lines with `interfaces read`, and cite the new record. |
| `The range <first> to <last> of <path> (<N> lines) has more than 300 lines.` | Read the declaration in ranges of at most 300 lines. Two records can hold one declaration together. |
| `The entry of <member ID> in the interface of <component> has the signature "<text>". The inventory has "<text>".` | Remove the field `signature`. The tool takes the signature from the inventory. |
| `The run already has a published interface pass.` | A run has one interface pass and one freeze. |
| `finish` stopped after it saved a file and before it wrote `run.yaml`. | Run `finish` again with the same review folder. |
| `The component model components-001-file@component-model.json changed after the freeze of the model.` | Stop. Nobody edits the model after the freeze (decision M3). Restore the frozen bytes, or make a new run. |
| A worker stops with an error of the API. | Resume the same worker with one message. The attempt keeps its read records. |

## Records

| Record | Section of the record text |
| --- | --- |
| `start.json` | [Attempts](pass-records.md#attempts), [Surface inventory](pass-records.md#surface-inventory) and [Hidden paths](pass-records.md#hidden-paths) |
| `surface.json` | [Surface inventory](pass-records.md#surface-inventory) |
| `review-prompt.md` | [Interface prompt](pass-records.md#interface-prompt) |
| `read-NNN.json` | [Read records](pass-records.md#read-records) |
| `search-NNN.json` | [Search records](pass-records.md#search-records) |
| `packet.yaml` | [Interface packet](pass-records.md#interface-packet) and [The checks of the interface packet](pass-records.md#the-checks-of-the-interface-packet) |
| `llm-response.md`, `llm-call.yaml` | The review folder of the [component model](pass-records.md#component-model) |
| `interface-model.json` | [Interface model](pass-records.md#interface-model) |
| `freeze.json` | [Freeze record](pass-records.md#freeze-record) |
| `run.yaml` | [The run manifest of a pass run](pass-records.md#the-run-manifest-of-a-pass-run) |
| The checks of `verify` | [Verify the interface pass](pass-records.md#verify-the-interface-pass) |

The text of the prompt is in
[interfaces-prompt.ts](../../../packages/producer/src/interfaces-prompt.ts). The
[file guide](start-here.md#file-guide) lists the other documents.
