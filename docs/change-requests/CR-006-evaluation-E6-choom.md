# CR-006 evaluation E6 — the leak review on Choom

**Date:** 2026-11-28

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E6. The owner chose this evaluation on 2026-11-27, after ticket L6. The
[record of E4](CR-006-evaluation-E4-choom.md) has the target and the method,
and the [record of E5](CR-006-evaluation-E5-choom.md) has the run whose leak
groups this evaluation uses.

**Result.** One new worker made the leak review of the 49 leak groups of the
second Choom run, with the prompt of ticket L6. The manager wrote its own
selection for each of the 29 groups from production code before the worker
started.

- The review used 505,063 tokens and 21 minutes. `comparison check` found no
  problem on its first run, and `comparison finish` published the review.
- The worker selected "leak" for 45 of the 49 groups: 26 of the 29 groups
  from production code and 19 of the 20 groups from test code. It selected
  "interface too narrow" for 4 groups of 3 members. It did not select "wrong
  owner" or "unclear", and it left no group without an explanation.
- The risk that the plan named did not occur. Each leak group has a user, but
  the worker did not approve the leaks. The result leans to the other side.
- The worker and the manager made the same selection for 18 of the 29 groups.
  For 8 more groups, the worker made the second selection that the manager
  also accepted before the run. For 3 groups the two differ.
- Before the run, the manager accepted two selections for 22 of the 29
  groups. The line between a leak and an interface that is too narrow is not
  sharp.
- Each explanation names the use sites with their lines, the detail and what
  the caller needs. 11 of the 26 leak explanations also name a public member
  that gives the caller the same thing. The manager checked these names in
  the interface model, and each is public.
- The worker read each of the 105 use sites of the groups from production
  code. The check asks for one site of each group.
- The worker read no file outside its limits.

The leak review works on a real run, and its explanations are useful to a
reader. The selection itself is a judgment: two careful reviews agree on the
facts and often differ on the name of the result.

[Setup](#setup) · [The review](#the-leak-review) ·
[Selections](#the-selections) · [Two reviews](#the-two-reviews-compared) ·
[Explanations](#the-explanations) · [Worker](#what-the-worker-did) ·
[Limits](#limits-of-this-evaluation) ·
[Findings](#findings-for-the-prompt-and-the-tools) · [Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Run | `run-pass-006` in `~/git/work-choom-e6/run`, with the producer code after ticket L6. |
| Stage 1, component pass and interface pass | Made again from the saved records, without an LLM call. The component model is the model of run A of E2 (37 components). The interface model is the model of E5. Each read record, the two models and the surface inventory are equal to the saved records. |
| Call graph and comparison | Made by the tool. Each field of the comparison record that E5 had is equal to the record of E5: 49 leak groups, 29 from production code for 21 members and 20 from test code for 16 members. |
| Hidden files | The 172 files of E2, E4 and E5. |
| Prompt | The text of ticket L6: 7,374 bytes. |
| Worker | One new worker of the model Opus 5.5 with the effort `max`. |
| Manager message | The settings, the limits of E5 for this pass, and four scripts that print a part of the review list, of the component model, of the interface model and of the comparison record. The worker did not open the call graph. |
| Manager review | One selection for each of the 29 groups from production code, with a reason, and a second accepted selection for 22 of them. The manager saved the file before the worker started (SHA-256 `9528f637…`). 12 of the 29 groups have the selection of the review of E4. |
| Folder | The run, its review folders and the worker folder are in `~/git/work-choom-e6`. |
| Manager files | `~/git/work-choom/e6-evaluation/manager`. |

The manager set the six measures of the
[plan](CR-006-component-passes-and-leak-findings.md#evaluation) before the run.

## The leak review

| Measure | Value |
| --- | --- |
| Tokens of the worker | 505,063 |
| Time from the start to the report | 21 minutes |
| Tool calls | 65 |
| Read records | 53, with 4,655 lines of 42 files |
| Search records | 6 |
| Script calls of the worker | 10 |
| Explanations | 49, with 523 to 1,214 characters each (median 774) |
| Read references of an explanation | 2 to 5 |
| Result of `comparison check` | No problem, on the first run |
| Published files of the attempt | 67 |

The interface pass of E5 used 2.16 million tokens for 829 top-level members.
The leak review used a quarter of that for 49 groups, which is approximately
10,000 tokens for each group.

`comparison finish` printed this line, and `comparison verify` found no
difference:

```text
Published the comparison of comparison-001: 49 leak groups with 45 leak, 4 interface too narrow, 0 wrong owner, 0 unclear and 0 not explained, and 3 proposals. Run comparison verify.
```

## The selections

| Caller role | Groups | Leak | Interface too narrow | Wrong owner | Unclear | Not explained |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Production | 29 | 26 | 3 | 0 | 0 | 0 |
| Test | 20 | 19 | 1 | 0 | 0 | 0 |

The tool made three proposals, each to make one member public:

| Member | Component | Groups | Reason of the worker |
| --- | --- | --- | --- |
| `captureExclusionRules` of `stage-1-exclusions.ts` | `snapshot-capture` | One from production code and one from test code | The function gives the rule lines of the capture and hides the comment rule of `exclusions.txt`. A note of the caller component names this use, and the reason of the class did not see that note. |
| `searchOutcome` of `stage-3-text-search.ts` | `snapshot-text-search` | One | The function hides the outcome rule of a search. The Stage 3 helper prints the outcome that the record has. |
| `referenceProgram` of `snapshot-references.ts` | `symbol-references` | One | The function gives the compiler program of the snapshot project and hides the module format rule. The rule records take the other parts of the same query from the public list. |

The share of the groups from production code that the review selected as a
model error is thus 3 of 29 (10%).

## The two reviews compared

The table has the 21 members of the 29 groups from production code. "Second"
means that the worker made the second selection that the manager accepted
before the run.

| Member | Groups | Worker | Manager | Result |
| --- | ---: | --- | --- | --- |
| `captureExclusionRules` | 1 | Too narrow | Too narrow | Same |
| `SnapshotFileSystem` | 1 | Leak | Leak | Same |
| `IndexedFile` | 2 | Leak | Too narrow, or leak | Second |
| `RegisteredArtifact` | 2 | Leak | Too narrow, or leak | Second |
| `StageFacts` | 2 | Leak | Leak, or too narrow | Same |
| `StageState` | 2 | Leak | Leak, or too narrow | Same |
| `safePath` of `stage-3-inputs.ts` | 3 | Leak | Leak, or too narrow | Same |
| `directory` | 2 | Leak | Leak, or too narrow | Same |
| `read` | 1 | Leak | Leak, or too narrow | Same |
| `checkIndexedSource` | 1 | Leak | Too narrow, or leak | Second |
| `searchOutcome` | 1 | Too narrow | Too narrow | Same |
| `SourceRange` | 1 | Leak | Leak, or too narrow | Same |
| `Checking` | 2 | Leak | Too narrow, or leak | Second |
| `declared` | 1 | Leak | Too narrow | Different |
| `symbolAt` | 1 | Leak | Too narrow | Different |
| `referenceProgram` | 1 | Too narrow | Too narrow, or leak | Same |
| `behaviorEntryRulesFile` | 1 | Leak | Leak, or too narrow | Same |
| `readRuleList` | 1 | Leak | Too narrow, or leak | Second |
| `resourceAccessRulesFile` | 1 | Leak | Leak, or too narrow | Same |
| `SyntaxTools` | 1 | Leak | Wrong owner, the caller | Different |
| `readYamlData` | 1 | Leak | Leak | Same |

| Result | Groups | Members |
| --- | ---: | ---: |
| The same selection | 18 | 13 |
| The second selection that the manager accepted | 8 | 5 |
| Different | 3 | 3 |

Of the 7 groups for which the manager accepted one selection only, 4 have the
same selection. Of the 12 groups that the manager reviewed in E4, 11 have the
same selection.

**The three groups that differ.**

- **`declared`** (the rule candidates call it). The manager: the function
  follows a symbol to its declared symbol and hides the alias policy of the
  reference search, and the caller wants that policy. The worker: the
  function is one step of the policy. The other step, the destructuring of a
  module object, is in the reference search, and the caller repeats it in its
  own function. So the member does not hide the policy, and the caller
  depends on how the reference search divides it. The manager did not see
  that the caller repeats the second step.
- **`symbolAt`** (the code units call it). The manager: the function gives
  the symbol that a name refers to, and the caller stays correct when its
  special cases change. The worker: the function is a step of the reference
  search, and a new special case for the reference kinds changes how the code
  units place a dependency.
- **`SyntaxTools`** (a type of Stage 5 that `stage-5-parts.ts` of the code
  units names). The manager, as in E4: the caller file makes the record of a
  Stage 5 action, so the file belongs to Stage 5. The worker: the parts
  record needs ts-morph and two version texts, and it takes the input type of
  an intermediate step of Stage 5. The worker did not weigh a wrong owner for
  this group.

**After the run.** The manager read the 11 explanations of the groups without
the same selection. This reading is not a blind measure.

- For 5 groups, the manager now takes the selection of the worker. The
  explanations of `IndexedFile` and `readRuleList` name a public member that
  gives the caller the same thing. The explanations of `Checking` show that
  the callers use the type for their own functions, and not for the
  reference search.
- For 5 groups, the manager holds both selections as correct:
  `RegisteredArtifact`, `checkIndexedSource`, `declared` and `symbolAt`.
- For 1 group, `SyntaxTools`, the manager keeps "wrong owner". The leak that
  the worker describes is a result of the place of the caller file.

## The explanations

The prompt asks a `leak` explanation for the detail and for what the caller
needs, and an `interface-too-narrow` explanation for the behavior in the
purpose. The manager read the 49 explanations.

- **Each of the 45 leak explanations names the two things.** It also names
  the use sites with their functions and their lines, and the hidden decision
  that the file note or the reason of the class gives.
- **Each of the 4 too-narrow explanations names the behavior** in the purpose
  of the component, and what the member hides. One of them says what the
  reason of the class did not see: a note of the caller component names the
  use.
- **11 of the 26 leak explanations of the production groups name a public
  member** that gives the caller what it needs, such as the public `safePath`
  of `source-graph`, the public `readRules` with the public list object, and
  the public `readBoundedYaml` of `record-validation`. 3 more say that the
  caller has its own copy of the helper, or can keep one. The manager checked
  the class of each named member in the interface model and four statements
  about lines in the snapshot. Each is correct.
- **The explanations of the groups of one member agree.** Many explanations
  of a later group name the group that they agree with.
- **The explanations of the 20 test groups have the same form.** 19 are
  leaks: a test of one component makes or reads an internal part of another
  component. One follows the too-narrow selection of the production group of
  the same member.

## What the worker did

| Tool use | Number |
| --- | --- |
| `comparison read` | 53 |
| `comparison search` | 6 |
| `comparison check` | 1 |
| Scripts of the manager: groups, components, interfaces and uses | 3, 3, 3 and 1 |
| File reads: the prompt, and two files of its work folder with the output of the scripts | 12 |
| Lists of its own folders | 4 |
| File written: the packet | 1 |

The worker read no file of the snapshot in another way than with the read
command. It opened no file of the tool checkout, of another run or of the
manager. It did not use the network and started no agent.

**The reading.** Each of the 105 use sites of the 29 groups from production
code is in a read record that its explanation cites. The worker read whole
caller files in most cases: 4,655 lines for 49 groups.

**The searches.** Two searches look for the users of one member, and two for
the importers of a file. One pattern looks for the users of three names, and
one pattern for the copies of a helper. The prompt permits a search for users
in the leak review.

**What the worker asked.** The report of the worker names six things that the
prompt and the message did not say:

1. If `notExplained` can be an empty list. The check accepts it.
2. If `readRefs` can hold more read records than the check asks for. The
   check accepts them.
3. How to cite a search record. `readRefs` takes only read records, so the
   worker named the search records in the text.
4. If a test group gets an explanation or goes in `notExplained`. The worker
   explained each of them.
5. How to use "wrong owner" when only a part of a caller file does the work
   of the other component. The field `owner` is for whole files.
6. If members that depend on each other must agree, such as `declared` and
   its parameter type `Checking`. The rule is for the groups of one member.

## Limits of this evaluation

- **One worker, one run and one repository.** The target is Choom, which is
  the code base of the tool. The numbers do not show the variation between
  two workers.
- **The reference is the review of the manager.** The manager wrote the
  prompt, knew 12 of the groups from E4, and is a model of the same kind as
  the worker. An agreement can come from habits that the two share.
- **The manager accepted two selections for 22 groups.** So the measure "the
  same or the second selection" is easy to pass. The measure "the same
  selection" is the strict one: 18 of 29.
- **The review list shows the reason of the class.** The worker saw the
  reason of the interface worker before it decided. The run cannot show if
  that reason moved the worker to "leak".
- **The worker had scripts.** They print a part of a large record. The tool
  has no such action, so a worker of another manager reads the records in
  another way.
- **The context of the worker.** A worker session of this harness gets the
  project instructions and the git status of the tool checkout in its
  context (finding F47 of E5).
- **No selection was tested against a code change.** No person or tool
  checked that a leak can be removed, or that a proposal is good for the
  target.

## Findings for the prompt and the tools

The numbers continue from finding F48 of E5.

| No. | Finding | Proposal |
| --- | --- | --- |
| F49 | The worker did not approve the leaks. It selected "leak" for 26 of the 29 groups from production code. The rule that a use alone is not a reason has its effect. | No change. |
| F50 | The four selections do not divide the groups sharply. The manager accepted two selections for 22 of the 29 groups, and the two reviews made the same selection for 18. They agree on the facts of each group. | Say in the limits of the leak review and of the report that a selection is a judgment with a reason. Report the share of model errors with that limit. |
| F51 | The worker did not select "wrong owner". It weighed it only for four test groups, and it did not ask if the caller file of a production group belongs to the other component. The one group that the manager calls a wrong owner got "leak". | The owner decides: add a step to the method that asks for the owner of the caller file, or accept that a wrong owner shows as a leak. |
| F52 | 11 of the 26 leak explanations name a public member that gives the caller the same thing, and 3 more name a copy of the helper. The record keeps this only as text. | The owner decides: an optional field of a `leak` explanation with the ID of that public member, which the check compares with the interface model, and a proposal for the caller. |
| F53 | The worker explained each of the 20 test groups, because no text gave a preference. They are 41% of the explanations. | Say in the prompt what a worker does with a group from test code when the manager gives no instruction. The owner decides the default. |
| F54 | The agreement rule is for the groups of one member. Members that depend on each other got different selections: `referenceProgram` is too narrow, and `declared`, `symbolAt` and `Checking` of the same file are leaks. A proposal names one member, and the type of its result can be internal, such as `TextSearchOutcome` for `searchOutcome`. | Add one sentence to the prompt: for a member that belongs in the public list, name each internal type of its signature in the explanation. No tool check. |
| F55 | A packet can cite a read record and not a search record. The worker named four of its six search records in the text of its explanations. | The owner decides: an optional list `searchRefs` of an explanation, which the check compares with the search records of the attempt. |
| F56 | The worker read each use site of the production groups. The check asks for one site, and the prompt asks for as many as the worker needs. | No change. |
| F57 | The review list gives the reason of the class to the worker. The run does not show if the reason moves the selection. | No change now. A run with a list without the reason can measure it. |
| F58 | The prompt does not say that `notExplained` can be empty, or that `readRefs` can hold more read records than the check asks for. | Add the two facts to the packet rules of the prompt. The prompt is 586 bytes below its limit in the largest test case. |

## Next steps

1. The owner decides findings F51, F52, F53 and F55.
2. One small prompt ticket for findings F53, F54 and F58, and for finding F51
   when the owner chooses the method step.
3. Tickets S1 to S3. The save pass can use the leak review of this run as its
   first real input: 49 groups, 3 proposals and the counts for each caller
   role.

**After this record (2026-11-28).** The owner decided the four findings on
the same day, and
[ticket L7](CR-006-component-passes-and-leak-findings.md#l7-correct-the-prompt-the-packet-and-the-record-after-evaluation-e6)
made the changes of steps 1 and 2: a step of the method for the owner of the
files, a field for the public member with a check and a proposal, the rule
for a group from test code, a list of search references, and three sentences
of the prompt. The saved packet of this run has no problem with the new
check. No run with a worker used the new prompt yet.
