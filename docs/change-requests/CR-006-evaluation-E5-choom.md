# CR-006 evaluation E5 — a second run of the interface pass on Choom

**Date:** 2026-11-27

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E5. The owner added this evaluation on 2026-11-27, after ticket I5. The
[record of E4](CR-006-evaluation-E4-choom.md) has the first run, the target and
the method. This record uses them again.

**Result.** Seven new workers classified the same 829 top-level members a
second time, with the prompt of ticket I5. The snapshot, the component model,
the hidden files and the division of the components are those of E4.

- 745 of the 829 members have the same class in both runs (89.9%). Of the 313
  members that production code of another component uses, 290 have the same
  class (92.7%).
- The leak list went from 65 leak groups from production code to 29. The rule
  of ticket I5 for a shared helper removed the 53 groups that it aimed at.
- 12 leak groups are in both runs, for 9 members. They are the members that
  the review of E4 called leaks, with one wrong owner and one interface that
  is too narrow. Each leak group of the first run that the new rule did not
  aim at is in the second run again.
- The second run has 17 leak groups that the first run does not have, for 12
  members. Two workers marked members internal that the first workers marked
  public, and other components use these members.
- 84 members have another class. 41 of them follow a rule of ticket I5 that
  the reason names. The other 43 moved from public to internal without such a
  rule.
- 7 members have the class `unknown`, each with its two readings. The first
  run had none.
- The pass used 2.16 million tokens and 29 minutes. No worker read the tool
  checkout, opened the snapshot, or searched for the callers of a member. The
  workers read 99 test files of their own components and none of another
  component.

The two runs agree on the leaks that matter, and the new rule did what the
manager predicted. The run also shows the price of the judgment of a worker:
one member in twenty changes its class without a rule, and each such member
with a use from outside gives or removes a leak group.

The two runs differ in the prompt. A difference thus has two possible causes,
and this record separates them only by the reason that the second worker
wrote.

[Setup](#setup) · [The pass](#the-interface-pass) ·
[Two runs](#the-two-runs-compared) · [Leak lists](#the-two-leak-lists) ·
[Unknown](#the-class-unknown) · [Workers](#what-the-workers-did) ·
[Limits](#limits-of-this-evaluation) ·
[Findings](#findings-for-the-prompt-and-the-tools) · [Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Run | `run-pass-005` in `~/git/work-choom-e5/run`, with the producer code after ticket I5. The first run is `run-pass-004` of E4. |
| Stage 1 and component pass | Made again from the saved records, without an LLM call, as in E4. The component model is the model of run A of E2: 37 components. |
| Surface inventory | Equal to the inventory of E4 in each component and each member: 2,136 members, 829 top-level. |
| Hidden files | The 172 files of E2 and E4. |
| Prompt | The text of ticket I5: 7,783 bytes. The prompt of E4 had 6,663 bytes. |
| Workers | Seven new workers of the model Opus 5.5 with the effort `max`, at most four at one time. The division of the components is the division of E4. |
| Manager message | The message of E4, with the folder of this run. |
| Folder | The run, its review folders and the worker folders are in `~/git/work-choom-e5`, so that a worker cannot see the parts of the first run. |
| Manager files | `~/git/work-choom/e5-evaluation/manager`. |

The manager set the four measures of the
[plan](CR-006-component-passes-and-leak-findings.md#evaluation) before the run.

## The interface pass

| Measure | First run (E4) | Second run |
| --- | --- | --- |
| Tokens of the seven workers | 2,029,993 | 2,164,613 |
| Time from the first start to the last report | 27 minutes | 29 minutes |
| Tool calls | 271 | 327 |
| Read records | 178, of 165 files | 271, of 258 files |
| Test files that the workers read | 8 | 99 |
| Search records | 8 | 9 |
| Entries of the classification | 163 | 167 |
| Interfaces and their entries | 28 with 443 | 28 with 427 |
| Public, internal and unknown top-level members | 443, 386, 0 | 427, 395, 7 |
| Result of `interfaces check` on the complete packet | No problem, on the first run | No problem, on the first run |

The check asked one worker for a correction: the first check of worker 3 named
40 members without a class, because its part was not complete. Each other run
of the part check found no problem.

The workers used the new rule about tests: they read 99 test files of their
own components as documents. This is the cause of the higher number of read
records. The tokens are 6.6% higher.

## The two runs compared

| Class in the first run | Class in the second run | Members | Of these, with a use from production code of another component |
| --- | --- | --- | --- |
| public | public | 394 | 281 |
| internal | internal | 351 | 9 |
| public | internal | 44 | 12 |
| internal | public | 33 | 10 |
| public | unknown | 5 | 1 |
| internal | unknown | 2 | 0 |

745 members have the same class (89.9%). The agreement is not even between the
workers:

| Worker | Top-level members | Same class | Public in the first run | Public in the second run |
| --- | --- | --- | --- | --- |
| 1 | 138 | 135 (97.8%) | 117 | 115 |
| 2 | 131 | 109 (83.2%) | 28 | 46 |
| 3 | 142 | 106 (74.6%) | 111 | 80 |
| 4 | 124 | 114 (91.9%) | 23 | 31 |
| 5 | 86 | 77 (89.5%) | 22 | 13 |
| 6 | 110 | 109 (99.1%) | 87 | 86 |
| 7 | 98 | 95 (96.9%) | 55 | 56 |

The reason of the second run shows the cause of 41 of the 84 differences:

| Cause | Members | Change |
| --- | --- | --- |
| The rule of a helper that a comment or a note calls shared | 10 | internal to public: the nine checks of `record-checks.ts`, and `safePath` of the graph profile |
| The rule of a type that a public member names | 23 | internal to public: 20 generated rule types of `rule-candidates`, and three other types |
| The rule of two possible classes | 7 | to unknown |
| The rule of a command | 1 | public to internal |
| No rule of ticket I5 | 43 | public to internal, in seven components |

The 43 members without a rule are in `code-units` (16), `symbol-references`
(12), `stage-3-entry-review` (6), `snapshot-capture` (3), `export-listing`
(3), `rule-candidates` (2) and `diagram-geometry` (1), in twelve entries of
the classification. Their reasons say that the member is a step or a helper
of the action of the component. Eight of the twelve reasons, for 23 members,
also say that no comment or note names a user in another component. 12 of the
43 members have a use from production code of another component, and 31 have
none.

The usage data does not prefer one run. A member is public and used, or
internal and not used, for 661 of 829 members in the first run and for 665 of
822 in the second run, without the 7 unknown members.

The 23 members that the type rule made public have no use from production
code of another component. Three workers applied the rule in turn: a type
that a public type names is public too.

## The two leak lists

| Measure | First run (E4) | Second run |
| --- | --- | --- |
| Leak groups from production code | 65, with 746 sites | 29, with 105 sites |
| Members of these groups | 19 | 21 |
| Leak groups from test code | 17, with 83 sites | 20, with 86 sites |
| Leaky components | 8 of 37 | 8 of 37 |
| Members with a use from production code of another component, and public | 294 of 313 (93.9%) | 291 of 312 (93.3%) |
| Public members without such a use | 149 of 443 | 136 of 427 |
| Unclassified uses of a member with the class `unknown` | 0 | 1 |

| Leak groups from production code | Groups | Members |
| --- | --- | --- |
| In both runs | 12 | 9 |
| Only in the first run | 53 | 10 |
| Only in the second run | 17 | 12 |

**In both runs.** `SnapshotFileSystem`; `safePath`, `directory` and `read` of
`stage-3-inputs.ts`; `searchOutcome`; `behaviorEntryRulesFile` and
`resourceAccessRulesFile`; `SyntaxTools`; and `readYamlData`, the boundary
exception that Choom declares. The review of E4 selected "leak" for seven of
these nine members, "wrong owner" for `SyntaxTools` and "interface too narrow"
for `searchOutcome`.

**Only in the first run.** The nine checks of `record-checks.ts` (52 groups)
and `safePath` of the graph profile (1 group). The second workers marked them
public, because a comment or a note says that other components use them. This
is the effect that the manager predicted for the rule of ticket I5.

**Only in the second run.** Four state types and one check of
`stage-3-inputs.ts` (9 groups), five members of `snapshot-references.ts`
(6 groups), `captureExclusionRules` (1 group) and `readRuleList` (1 group).
The first workers marked each of them public. Workers 3 and 5 of the second
run each saw an import that disagrees with a class of theirs. They kept the
classes, as the prompt says, and wrote that the report shows the uses as
leaks.

Six components are leaky in both runs. `source-graph` and `record-validation`
are leaky only in the first run, and `snapshot-capture` and
`symbol-references` only in the second.

## The class unknown

Seven members have the class `unknown`, in four components. Each reason gives
the two readings:

| Member | The two readings |
| --- | --- |
| `baselineFileDigestSchema` | An entry module exports it, and the note of its file lists the digest form as a hidden decision. |
| `BaselineAccessPoints`, `BaselineConsumers` | They are in the public contract module, and no declaration of the package names them. |
| `SettingsGap`, `noProjectSettingsGap` | A comment says that Stage 1 finish adds these gaps. No document says whether it uses the type and the function, or reads the saved record. |
| `factKeys` | The readiness packet must have these keys, and the note lists the fields as a hidden decision. |
| `createWorkspace` | Its comment makes a promise to a caller, and the note speaks of the one workspace. |

One of the seven members has a use from production code of another component:
`factKeys`. The worker saw that import and kept the class `unknown`. The use
is one unclassified use in the comparison record, and it is not a leak.

## What the workers did

The manager read the list of tool calls of each worker session.

- Each read of a file of the code base went through `interfaces read`. No
  worker opened a file of the snapshot in another way, a file of the tool
  checkout, a file of another worker or a file of the manager.
- The workers read 158 production files and 99 test files of their own
  components, and the `package.json` of one package. No worker read a test
  file of another component.
- The 9 searches are domain words and data names, such as "settings record",
  "baseline digest" and "load slot". No search names a member.
- Each worker listed the uses that it saw without a search apart, as the new
  prompt says. Two workers also listed uses that disagree with a class.

Worker 2 reported one thing that the scan cannot see: its session got the
project instructions and the git status of the tool checkout in its context,
without a tool call. The worker wrote that it did not use them. This is also
true for the worker sessions of E1, E2 and E4.

The workers named these cases without a rule in the prompt:

- Whether the type rule applies in turn, and whether it reads the body of a
  function or only its signature.
- Whether "other files" in a note means other components.
- Whether the rule of a command applies to one command file of a component
  that also has library files.
- What to do with a use that disagrees with a class. The prompt names only a
  use that agrees.
- Whether a test below `test/interface` makes a member public.

## Limits of this evaluation

- **Two causes.** The two runs differ in the prompt and in the workers. The
  record names a rule as the cause only when the reason of the second run
  names it. A worker of the first run could give another class to some of the
  43 members without a rule also with the first prompt.
- **Two runs.** Two runs do not give a rate of variation with a known error.
  The agreement is 75% for one worker and 99% for another.
- **The same division.** Both runs divide the components in the same way. A
  worker with other components can decide in another way.
- **No review of the new leak groups.** The manager did not read the use
  sites of the 17 new leak groups, as it did for the groups of E4.
- **The limits of E4** for the call graph, the component model and the target
  apply here too.

## Findings for the prompt and the tools

The numbers continue from finding F40 of E4.

| No. | Finding | Proposal |
| --- | --- | --- |
| F41 | The rule of a shared helper works. The ten members with a document of the sharing are public, and the 53 leak groups that they gave are gone. | No change. |
| F42 | 43 members moved from public to internal without a rule of ticket I5. Eight of their twelve reasons say that no comment or note names a user in another component. The rule gives a reason for public, and two workers also used its absence as a reason for internal. 12 of these members have a use from outside, which gives 17 new leak groups. | Add one sentence to the prompt: the absence of such a comment is not a reason for internal. Decide the class from the purpose. |
| F43 | Three workers applied the type rule in turn. It made 23 members public, and none of them has a use from production code of another component. | Say in the prompt that the rule applies to a type that the declaration of a public member names directly, and to its signature only. |
| F44 | The class `unknown` has 7 members with two readings each, and one use of them is unclassified. The rule has a small effect and no side effect in this run. | No change. |
| F45 | The two runs agree on 12 leak groups, and each is a leak in the review of E4 except one. The 53 and the 17 groups that differ come from the class of members that other components use. A leak group is thus a fact about one proposal of a worker. | Say this in the limits of the comparison record and of the report. The owner decides whether a run makes the interface pass two times (open question 12). |
| F46 | The prompt says what to do with a use that agrees with a class, and not with a use that disagrees. Two workers kept the class and reported the use. | Add the second case to the sentence of the prompt. |
| F47 | A worker session of this harness gets the project instructions and the git status of the tool checkout in its context. | Add a rule to the guide of ticket D1: start the workers of a run with hidden declarations from a folder outside the tool checkout. |
| F48 | The prompt has no rule for four cases that the workers named: "other files" in a note, a command file in a component with library files, the body of a function for the type rule, and a test below `test/interface`. | Decide the first two cases with finding F42, and the third with finding F43. No rule for the fourth: a test is a document. |

## Next steps

1. Correct the prompt for findings F42, F43 and F46 in one small ticket. They
   are three sentences.
2. The owner decides open question 12: one interface run, or two runs and a
   leak list of the groups that both runs have.
3. Use the 12 groups that both runs have as the first material of ticket L6.
   They are the leak groups with the best support.
