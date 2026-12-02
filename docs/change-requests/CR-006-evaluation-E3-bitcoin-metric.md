# CR-006 evaluation E3: a full run on bitcoin-metric

**Status:** Complete on 2026-11-30. The owner chose the target and the
reviewer on 2026-11-29, and the run ran on the same evening. The
[results](#results) and the [findings](#findings) follow the plan.

This is evaluation E3 of
[CR-006](CR-006-component-passes-and-leak-findings.md#evaluation). After ticket
D1, a new manager runs all passes on a repository that the authors of the
prompts did not use. Before the run, an independent reviewer writes the
expected leaks and one expected split. The comparison then counts the correct
findings, the false findings and the missed findings.

## Goal

E3 tests two things:

1. **The guide.** A new manager makes a complete pass run with only
   [start-here.md](../design/app-a/start-here.md) and the five pass cookbooks.
   Each place where the manager departs from the guide, or needs a fact that the
   guide does not give, is a finding about the guide.
2. **The findings.** The leak groups and the split candidates of the run are
   compared with the expectations of a reviewer who did not see the run.

## Target

| Fact | Value |
| --- | --- |
| Repository | `bitcoin-metric`, the local repository of the owner |
| Revision | Commit `22b1dd1` of 2026-09-24. The working tree has 2 changes that are not committed. |
| Snapshot source | A local clone of that commit. Thus the snapshot has the committed files only: no `.env.local`, no `node_modules`, no build output, no worktrees under `.claude/` and no change that is not committed. |
| Files | 309 committed files, 231 of them JavaScript or TypeScript: 81 in `test/`, 63 in `lib/`, 34 in `components/`, 26 in `app/`, 10 in `scripts/`, 10 in `mcp/`, 6 configuration files at the top, and the plugin file `.obsidian/plugins/obsidian-kanban/main.js` |
| Kind | A Next.js application (`app/`, `next.config.ts`) with an MCP server (`mcp/`) |
| Documents | `README.md`, `AGENTS.md` and the folder `docs/`, with `docs/ARCHITECTURE.md` |
| Submodules | `tools/code-review-agents` and `tools/ai-tracks`. A local clone does not get their files, so their folders stay empty. The run records this as a limit. |

E3 is not a blind run. The workers can read the documents of the target, such
as `docs/ARCHITECTURE.md`, as evidence. The default exclusions of Stage 1
leave out the hidden folders, such as the committed `.obsidian/`. Thus the
snapshot has 230 JavaScript and TypeScript files, and Choom had 527 in
evaluations E2 to E6. E3 also shows the cost of a smaller repository.

## Roles

| Role | Who | What it sees |
| --- | --- | --- |
| E3 manager | The session that manages CR-006 | Each file. It prepares the evaluation, does not steer the run, compares the results and writes this record. |
| Reviewer | A fresh agent, Opus 5.5 with the highest effort | The clone of the target, and nothing of the run before the run ends |
| Run manager | A new Claude Code session, started in `~/git/work-choom-e3/`, outside the tool checkout (finding F47) | The guide and the cookbooks in the tool checkout, the clone and its own folders. It does not get the path of the reviewer folder. |
| Workers | The workers that the run manager starts, with Opus 5.5 at the highest effort, as in E2 to E6 | What the run manager gives them |

## Folders

| Folder | Content |
| --- | --- |
| `~/git/work-choom-e3/target/` | The clone of the target: `CHOOM_TARGET` |
| `~/git/work-choom-e3/run/` | The run folder: `CHOOM_WORK`. `stage-1 start` makes it. |
| `~/git/work-choom-e3/` | The folder of the run manager: its review folders, `progress.md` copies, and a work folder for each worker |
| `~/git/work-choom/e3-evaluation/` | The files of the E3 manager: `reviewer/expected.md`, the comparison scripts and the scan of the worker sessions. It is not in the parent folder of the run. |

The tool checkout is the worktree of CR-006. Each pass action checks the
producer code of the run. Thus nobody changes `packages/producer/src` or
`packages/baseline-model/src` there from Stage 1 `start` to the end of the run.

## Procedure

1. **Prepare.** The E3 manager makes the clone, records its commit and its
   number of files, and checks that it has no symbolic link.
2. **Expectations.** The reviewer reads the code and the documents of the clone
   and writes `expected.md` in the form below. It can use any search and read
   any file of the clone. Before the run starts, the E3 manager records the
   SHA-256 of `expected.md` in this record.
3. **The run.** The run manager gets only this assignment:

   ```text
   Manage the pass workflow from docs/design/app-a/start-here.md in the trusted
   checkout <tool checkout>. The target is <target>, and the run folder is
   <run folder>. Use the IDs run-e3-001, snapshot-e3-001 and baseline-e3-001.
   Give each worker Opus 5.5 at the highest effort. Do not change the tool
   checkout. Stop and report when a pass fails two times, or when the run uses
   more than 6 million tokens. Report to the owner when the run is complete or
   when you are blocked.
   ```

   It makes the run and the hand-off as the guide says. The owner starts this
   session in `~/git/work-choom-e3/`, or tells the E3 manager to start it
   there. A session that starts outside the tool checkout does not get the
   project instructions of the checkout.
4. **The judgment of the reviewer.** After `save verify`, the reviewer gets
   each leak group from production code of the comparison record: its member,
   its owner, its caller and its sites. It does not get the leak review. For
   each group it selects one of four results, with a reason:
   - a leak;
   - not a leak, because the member is a part of the interface;
   - not a leak, because the files belong together;
   - unclear.
5. **The comparison.** The E3 manager compares the expectations and the
   judgments with the findings record, with the measures below. It also reads
   the list of tool calls of the run manager and of each worker session. It
   records each read of a file outside the assignment.
6. **The record.** The E3 manager writes the results and the findings in this
   record. A correction of the guide or of a cookbook goes to a new ticket.

## The form of the expectations

`expected.md` has these parts:

- **The components** that the reviewer sees: a name, the paths and the
  purpose of each. They give the context of the comparison.
- **Five expected leaks or more**, each a use from production code. Each has
  the member (`<path>#<symbol>`), the component that owns it, the caller
  component, one use site (a path and a line), and why the member is internal.
- **One expected split candidate**: the component, its parts with their paths,
  and the reason.
- **A confidence** for each leak and for the split: high, medium or low.

## Measures

| Measure | How |
| --- | --- |
| The guide | Each place where the run manager departs from the guide, asks the owner, or misses a step. Each refusal, and what the run manager did. |
| Expected leaks that the run found | A leak group from production code has the member of the expected leak, or a member that holds it, and a caller file of the expected caller component. |
| Missed leaks and their cause | The run gives the two files one owner, the run gives the member the class `public` or `unknown`, or the call graph did not bind the site. |
| False findings | The leak groups from production code that the reviewer judges not a leak. |
| The split | Found as a split candidate with parts like the expected parts, found as separate components, or missed. |
| Agreement with the leak review | The judgment of the reviewer and the selection of the worker for each group, as in evaluation E6. |
| Coverage | The share of call sites with a known target, the unbound call sites by reason, and the files without an owner. |
| Cost | The tokens and the minutes of each pass, of the reviewer and of the comparison. |

## Cost and stop rules

These were the costs on Choom:

| Pass | Tokens | Minutes | Evaluation |
| --- | --- | --- | --- |
| Components | Approximately 2.1 million | 63 to 70 | E2 |
| Interfaces | 2.0 to 2.2 million | 27 to 29 | E4 and E5 |
| Leak review | 0.5 million | 21 | E6 |

The target has less than half of those files. Thus the LLM passes of E3 can need
approximately 2 to 3 million tokens. The run manager, the reviewer and the
comparison add to that.

The run manager stops and reports to the owner when a pass fails two times, or
when the run uses more than 6 million tokens. The E3 manager does not correct
the run while it is in progress.

## Limits

- One run and one reviewer. A finding is compared with one judgment, and the
  reviewer is an LLM, not the owner.
- The leaks of the run are leaks against the interfaces that the workers
  proposed. An expected leak is a leak against the model of the reviewer. A
  difference of the two models gives a missed or a false finding that is not
  an error of the call graph.
- The files of the two submodules are not in the snapshot.
- This record names files and findings of the target. The owner accepted this
  on 2026-11-29.

## Preparation

On 2026-11-29 the E3 manager made the clone in `~/git/work-choom-e3/target/`
with `git clone --no-local` and checked out commit `22b1dd1`. The clone has no
change that is not committed. It has 307 regular files outside `.git`, 231 of
them JavaScript or TypeScript, and no symbolic link. The two folders of the
submodules are empty. The reviewer started on the same day.

The reviewer wrote `expected.md` before the run started: 17 components, 20
expected leaks (3 with high, 12 with medium and 5 with low confidence), one
expected split candidate (the daily ingest worker in `lib/worker/`, with high
confidence) and 49 public members of three components. It used 513,705
tokens and 22 minutes. The SHA-256 of `expected.md` is
`44cb475b0ca396c334314e72640f88334016d22190f664cdf67a9569550bd5b0`.

The run manager session started on 2026-11-29 at 19:49 MST, in
`~/git/work-choom-e3/`, with the assignment of step 3.

## Results

The run manager made the complete run with the guide and the cookbooks
only. The E3 manager did not answer a question of the run or change a file of
it. `save verify` passed at 22:00, 2 hours and 11 minutes after the start of
the session.

| Measure | Result |
| --- | --- |
| The run | 22 components, 20 interfaces with 117 public members, 9 split candidates, 14 of 230 files without an owner, 11 leak groups (7 from production code) and 7 proposals |
| The guide | 18 gaps that the run manager recorded during the run. The [findings](#findings) and the table of the gaps follow. |
| Expected leaks that the run found | 3 of 20: 2 of the 3 with high confidence, 1 of the 12 with medium and 0 of the 5 with low confidence |
| Missed leaks and their cause | 17: the run gives the two files one owner (10), or it gives the member the class `public` (7). No expected leak is missing because of the call graph. |
| False findings | 4 of the 7 groups from production code. The reviewer judges them a part of the interface: payload types that public report methods return. |
| The split | Found as separate components. The run puts each part of the expected split, the daily ingest worker in `lib/worker/`, in the component of its feature or data feed. |
| Agreement with the leak review | 6 of 7 groups. The leak review selected "interface too narrow" for the 4 payload types, and proposed to make them public. The one difference is `riskZoneLabel`: "leak" for the reviewer, "interface too narrow" for the worker. |
| Coverage | 9,421 of 11,594 call sites (81.3%) with a known target. 2,147 of the 2,173 unbound call sites have the reason `unresolved-type`. |
| Tool calls | No worker read the reviewer folder, another document of the checkout, or the clone without a pass command. The run manager ran 7 shell commands on the clone before the capture, to review its scope. |

The workers reported 3,902,068 tokens. The reviewer reported 513,705 tokens
for its expectations, and a last context of 536,449 tokens after its judgment.
The cookbooks count the number that a worker reports, as in evaluations E2 to
E6.

| Pass | Workers | Tokens that the workers reported | Minutes of the longest worker |
| --- | --- | --- | --- |
| Stage 1 review | 1 | 437,337 | 31.8 |
| Components | 4 reading, 1 grouping | 1,457,498 | 16.1 for reading, then 24.6 |
| Interfaces | 4 | 1,635,200 | 21.1 |
| Leak review | 1 | 372,033 | 17.3 |

After the run, the owner told the run manager to accept the proposals. The run
manager then recorded two decision records with the owner as decider, and
`baseline next` made two new versions. These steps are not a part of the plan
of E3. The fixed files of the run did not change.

## Findings

The findings continue the numbers of the earlier records of CR-006.

| No. | Finding | Proposal |
| --- | --- | --- |
| F59 | The guide is sufficient for a complete run. A new manager made it in 2 hours and 11 minutes, with no help. It recorded 18 gaps of the guide and of the prompts. | [Ticket D2](CR-006-component-passes-and-leak-findings.md#d2-correct-the-guide-and-the-prompts-after-evaluation-e3) corrects the gaps in the table below. |
| F60 | The leaks differ by the model, not by the call graph. Each of the 17 missed leaks has a cause in the component pass or in the interface pass. | None. A leak is a statement about one proposed model (decision O1). |
| F61 | The run cuts by feature and data feed, and the reviewer cuts by layer. Thus the run puts the gauge refresh step of the worker in the gauge component, and 6 expected leaks of that step are uses inside one component. The expected split of the reviewer says the same: each part of the worker belongs to another feature. | Open question 6 of the plan, the level of a component, has a new case. |
| F62 | The type rule of the interface prompt makes the row types of a public payload internal. 4 of the 7 groups from production code are such types, and 4 of the 7 proposals make one of them public (gap 15). | Change the interface prompt: a type that a public member returns is public, with its row types. |
| F63 | The leak review corrects the false findings: it selected "interface too narrow" for each of the 4 payload types. | None. |
| F64 | The number that a worker reports is the size of its last context, not its use of the API. For the Stage 1 worker, it reported 425,055 tokens, and its API calls used 14.7 million tokens with the cache reads (gap 6). The token numbers of E2 to E6 are the same measure. | State the measure in the guide. |
| F65 | Workers of Claude Code share the scratchpad of the manager session, and they can call the tools of the app session (gaps 7 and 8). Thus the rule "a work folder of its own" (finding F20) is a rule of the message only. | Add the two rules to the message of a worker. |
| F66 | `baseline next` makes each version from the published baseline and one decision record. A second decision record must repeat the decisions of the first one (gap 18). | Say it in the save cookbook. |

These are the 18 gaps that the run manager recorded, in
`~/git/work-choom-e3/manager/guide-gaps.md`:

| Gaps | Part | Short content |
| --- | --- | --- |
| 1, 4, 5 | Stage 1 in the pass workflow | No worker message for the Stage 1 review, no rule for its response file, and no `check` action |
| 2, 3, 9 | Stage 1 prompt | The form of a role selector, the rule of `mixed`, and test code in source folders |
| 6, 7, 8 | Workers and their measure | The token measure, the shared scratchpad, and the tools of the app session |
| 10, 14, 15 | Interface prompt | Framework entry files, design documents without an owner, and the type rule of payload types |
| 11 | Interface review | No step or script checks the type rule over each public declaration |
| 12, 13 | Component prompt | Where a search for a table name becomes a list of references, and the state of database writes |
| 16 | Leak review prompt | A test file that checks two components |
| 17, 18 | Hand-off and decisions | The steps in the viewer are not tested, and decision records do not chain |

## Limits of the results

- The reviewer is one LLM, and its model cuts by layer. A second reviewer with
  a cut by feature can expect other leaks.
- The comparison counts an expected leak as found only with the same member
  and a caller file of the expected caller. A leak of the same design decision
  through another member is not counted.
- The viewer steps of the hand-off are not tested (gap 17).

