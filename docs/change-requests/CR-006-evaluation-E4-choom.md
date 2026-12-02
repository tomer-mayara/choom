# CR-006 evaluation E4 — the interface pass and the first leak list on Choom

**Date:** 2026-11-26

**Plan:** [CR-006, Evaluation](CR-006-component-passes-and-leak-findings.md#evaluation),
item E4. The owner added this evaluation on 2026-11-26, after tickets L1 to L4.
The [record of E2](CR-006-evaluation-E2-choom.md) has the target, the hidden
files and the component model of run A, which this run uses again.

**Result.** Seven new workers classified the 829 top-level members of the 37
components of Choom. They did not have usage data. Then the tool froze the
model, made the call graph and compared the two.

- The workers marked 443 members public (53.4%) and 386 internal (46.6%). No
  member has the class `unknown`. Each part passed the check of the tool.
- 313 members have a use from production code of another component. The
  workers marked 294 of them public (93.9%). The other 19 members give the leak
  list: 65 leak groups from production code, in 8 leaky components of 37.
- The manager reviewed each of the 19 members. 7 members are leaks (10 groups),
  11 members show an interface that is too narrow (54 groups), and 1 member
  shows a wrong owner (1 group).
- 13 of the 19 members are general helpers that live in the file of one
  component and that other components use. They give 59 of the 65 leak groups.
- One leak is a boundary exception that Choom declares in its dependency rules.
  The rules were hidden from the workers, so the method found it from the code.
- 149 of the 443 public members (33.6%) have no use from production code of
  another component. 66 of them have uses only in their own component.
- The pass used 2.03 million tokens and 27 minutes. No worker read the tool
  checkout, opened the snapshot, or searched for the callers of a member.

The classification agrees with the usage data for most members, and the leak
list is small enough for one review. The largest group of leaks is one question
that the prompt does not answer: the class of a helper that other components
share. This is one run, so it does not measure the variation between two runs.

[Setup](#setup) · [The interface pass](#the-interface-pass) ·
[Usage data](#comparison-with-the-usage-data) ·
[Leaked members](#the-leaked-members) · [Test leaks](#the-leaks-from-test-code) ·
[Entry points](#the-declared-entry-points-of-one-package) ·
[Workers](#what-the-workers-did) · [Limits](#limits-of-this-evaluation) ·
[Findings](#findings-for-the-prompt-and-the-tools) · [Next steps](#next-steps)

## Setup

| Item | Value |
| --- | --- |
| Target | The saved snapshot of Choom of run 007: 745 files, 515 JavaScript and TypeScript files. |
| Run | `run-pass-004` in `~/git/work-choom-e4/run`, with the producer code after tickets L3 and L4. |
| Stage 1 | Made again from the Stage 1 material of `run-pass-001`, without an LLM call. The capture and the 22 excerpts have the same bytes. |
| Component pass | The component pass of run A of E2 (`run-pass-002`), made again without an LLM call: the 307 saved read commands in the saved order, and the saved packet, response and call record. Each new read record equals its saved record, the saved packet passes the check of this tool version, and the component model has the same components, owners, notes and split candidates. |
| Component model | 37 components, 426 files with an owner, 89 files without an owner, 17 split candidates. |
| Hidden files | The 172 files of the 17 patterns of E2: the component declarations, the dependency rules, the documents, the cookbook, the README and the files that repeat a declaration. The interface attempt and the comparison attempt hide the same files. |
| Surface inventory | 2,136 members of 37 components. 829 are top-level members. Their declarations have 6,751 lines. |
| Workers | Seven workers of the model Opus 5.5 with the effort `max`, at most four at one time. Each worker got the prompt file of the tool without a change, and a message of the manager with the settings, its components and its limits. |
| Manager files | `~/git/work-choom/e4-evaluation/manager`: the scripts, the messages, the worker list, the tokens and the scan of each worker session. |

The manager divided the components by area, so that a worker has related
components:

| Worker | Components | Top-level members |
| --- | --- | --- |
| 1 | `shared-baseline-model` | 138 |
| 2 | `rule-candidates` and four small producer components | 131 |
| 3 | Six snapshot tool components | 142 |
| 4 | `record-validation`, `stage-6-publication`, `baseline-decision-commands`, `duplication-assessment` | 124 |
| 5 | Seven producer stage components | 86 |
| 6 | Five viewer document components | 110 |
| 7 | Nine viewer UI components | 98 |

`interfaces check` needs a complete packet. For a part, the manager made a
script that puts the part in a packet, adds a placeholder entry with the class
`unknown` for the members of the other workers, and runs `interfaces check`.
Two more scripts print one component of the component model and the members of
one component, because both records are too large to read as whole files. The
manager joined the seven parts in the order of the workers, without a change.

The manager set the six measures of the
[plan](CR-006-component-passes-and-leak-findings.md#evaluation) before the run.

## The interface pass

| Measure | Value |
| --- | --- |
| Tokens of the seven workers | 2,029,993 (238,000 to 338,000 for each worker) |
| Time | 27 minutes from the first start to the last report. The workers needed 85 minutes together (9 to 15 minutes each). |
| Tool calls | 271 |
| Read records | 178, of 165 files |
| Search records | 8 |
| Entries of the classification | 163 |
| Interfaces | 28, with 443 entries |
| Result of `interfaces check` on the complete packet | No problem, on the first run |
| Result of `interfaces finish` | 1,307 public, 829 internal and 0 unknown members, and 28 interfaces with 443 entries |

Four workers ran the part check one time, and it found no problem. Worker 5
ran it three times while it wrote its part, each time without a problem. The
check asked two workers for one correction each: worker 3 for a component
with a public member and no interface, and worker 4 for a search record in
`readRefs`.

The component pass of E2 used approximately 2.1 million tokens and 63 to 70
minutes for each run. The interface pass costs the same number of tokens and
less time. A worker reads only the declarations of the members that it marks
public, so the pass has 178 read records where the component pass has 307.

The share of public members is very different between the workers:

| Worker | Top-level members | Public | Share |
| --- | --- | --- | --- |
| 1 | 138 | 117 | 84.8% |
| 2 | 131 | 28 | 21.4% |
| 3 | 142 | 111 | 78.2% |
| 4 | 124 | 23 | 18.5% |
| 5 | 86 | 22 | 25.6% |
| 6 | 110 | 87 | 79.1% |
| 7 | 98 | 55 | 56.1% |

A part of this difference is in the components. A contract package has mostly
public members, and a component that other components start as a command has
none. Nine components have no interface. One run cannot show how much of the
difference comes from the worker.

## Comparison with the usage data

`comparison collect` printed these lines:

```text
Saved evidence/comparison-001/comparison.json with 16618 edges: 829 leaks in 82 leak groups, 3596 uses of public members in 739 use groups, 5843 uses in one component, 124 unclassified uses and 6226 unowned uses.
Leaks by caller role: production 746, test 83, other 0. Leaks of the kind type: 5. Leaky components: 8 of 37.
Not compared: 9929 of 46756 call sites that the call graph did not bind, and 0 edges that the call graph record omits.
```

The call graph needed 4.2 seconds and the comparison 0.4 seconds.

| Measure | Value |
| --- | --- |
| Members that an entry names, with a use from production code of another component | 313 |
| Of these, public | 294 (93.9%) |
| Of these, internal: the leaked members | 19 (6.1%) |
| Leak groups from production code | 65, with 746 sites |
| Leak groups from test code | 17, with 83 sites |
| Leaky components | 8 of 37 |
| Public members | 443 |
| Of these, with a use from production code of another component | 294 (66.4%) |
| Of these, without such a use | 149 (33.6%) |

The 149 public members without a use from production code of another
component are of four kinds:

| Kind | Members |
| --- | --- |
| No edge of the call graph goes to the member. 67 of them are types and interfaces, mostly of the generated contract files. | 71 |
| Only its own component uses the member. | 66 |
| A test of another component uses the member. | 10 |
| Only a file without an owner uses the member. | 2 |

A use through an inferred type has no edge, so the first kind is not evidence
against a public type. The second kind is evidence: the public list of a
worker is wider than the present use for 66 members.

The table has each component. The last column counts the leak groups from
production code whose member the component owns.

| Component | Worker | Top-level members | Public | Internal | Public without a production use | Production leak groups that come in |
| --- | --- | --- | --- | --- | --- | --- |
| `shared-baseline-model` | 1 | 138 | 117 | 21 | 44 | 0 |
| `producer-command-line` | 5 | 4 | 0 | 4 | 0 | 0 |
| `producer-code-receipt` | 5 | 6 | 5 | 1 | 2 | 0 |
| `run-folder-layout` | 5 | 6 | 6 | 0 | 3 | 0 |
| `hidden-reasoning-checks` | 2 | 2 | 2 | 0 | 0 | 0 |
| `snapshot-capture` | 5 | 19 | 4 | 15 | 2 | 0 |
| `snapshot-typescript-project` | 3 | 33 | 26 | 7 | 4 | 1 |
| `stage-2-entry-analysis` | 5 | 8 | 0 | 8 | 0 | 0 |
| `stage-3-entry-review` | 5 | 23 | 7 | 16 | 1 | 6 |
| `snapshot-text-search` | 3 | 24 | 18 | 6 | 5 | 1 |
| `export-listing` | 3 | 10 | 9 | 1 | 4 | 0 |
| `stage-4-attempt` | 2 | 2 | 0 | 2 | 0 | 0 |
| `source-graph` | 3 | 27 | 12 | 15 | 2 | 1 |
| `source-sites` | 2 | 5 | 5 | 0 | 1 | 0 |
| `symbol-references` | 3 | 21 | 20 | 1 | 11 | 0 |
| `rule-candidates` | 2 | 122 | 21 | 101 | 8 | 2 |
| `stage-4-5-publication` | 2 | 0 | 0 | 0 | 0 | 0 |
| `stage-5-remaining-code` | 5 | 20 | 0 | 20 | 0 | 1 |
| `code-units` | 3 | 27 | 26 | 1 | 20 | 0 |
| `stage-6-publication` | 4 | 26 | 0 | 26 | 0 | 0 |
| `record-validation` | 4 | 44 | 23 | 21 | 0 | 52 |
| `baseline-decision-commands` | 4 | 25 | 0 | 25 | 0 | 0 |
| `duplication-assessment` | 4 | 29 | 0 | 29 | 0 | 0 |
| `application-shell` | 6 | 3 | 0 | 3 | 0 | 0 |
| `document-load-workflow` | 6 | 22 | 13 | 9 | 4 | 0 |
| `host-document-access` | 6 | 23 | 22 | 1 | 12 | 0 |
| `document-decoding` | 6 | 31 | 22 | 9 | 13 | 1 |
| `duplication-report-contract` | 6 | 31 | 30 | 1 | 9 | 0 |
| `diagram-geometry` | 7 | 24 | 22 | 2 | 2 | 0 |
| `architecture-canvas` | 7 | 16 | 3 | 13 | 0 | 0 |
| `architecture-inspector` | 7 | 6 | 4 | 2 | 0 | 0 |
| `interface-details` | 7 | 20 | 5 | 15 | 0 | 0 |
| `duplication-views` | 7 | 7 | 4 | 3 | 0 | 0 |
| `discovery-views` | 7 | 15 | 8 | 7 | 1 | 0 |
| `decision-copy` | 7 | 5 | 4 | 1 | 1 | 0 |
| `system-entry-view` | 7 | 4 | 4 | 0 | 0 | 0 |
| `ui-controls` | 7 | 1 | 1 | 0 | 0 | 0 |
| Total | | 829 | 443 | 386 | 149 | 65 |

The usage data supports the decision of three workers that a command
component has no public member. Eight of the nine components without an
interface have no leak group from production code. The ninth,
`stage-5-remaining-code`, has one.

The record also shows what the leak list does not have. 124 uses are
unclassified: 85 go to a test helper of another component, and 39 go to a
declaration without a member. 6,226 uses have an end without an owner, in 91
files. 20 of these uses go to an internal member, and 6 of the 20 come from
one production file without an owner, `attempt-files.ts`. They become leaks
when that file gets an owner. The call graph did not bind 9,929 of 46,756
call sites.

## The leaked members

The manager read the declaration, the reason of the entry and the use sites of
each of the 19 members, and selected one of the four results of ticket L6. The
manager had the usage data. The workers did not.

| Members | Component of the member | Leak groups and sites | Callers | Selection |
| --- | --- | --- | --- | --- |
| `assert`, `hash`, `text`, `object`, `strings`, `exact`, `json`, `oneOf`, `list` of `record-checks.ts` | `record-validation` | 52 groups, 703 sites | 13 components | Interface too narrow. The comment of the file says that the validator modules, the Stage 3 finalizer and each stage use these checks. |
| `directory`, `safePath`, `read` of `stage-3-inputs.ts` | `stage-3-entry-review` | 6 groups, 23 sites | Stage 4, Stage 5, text search, export listing | Leak. The callers take general file helpers from a file of Stage 3. They need a safe read and a path check, which belong in a shared file. |
| `safePath` of `stage-4-graph-profile.ts` | `source-graph` | 1 group, 5 sites | `stage-4-attempt` | Interface too narrow. The note of the file says that the file exports the check for other files. |
| `searchOutcome` of `stage-3-text-search.ts` | `snapshot-text-search` | 1 group, 1 site | `stage-3-entry-review` | Interface too narrow. The worker made the other steps of the search public, because the caller runs them. The caller also prints the outcome. |
| `SnapshotFileSystem` of `stage-1-settings.ts` | `snapshot-typescript-project` | 1 group, 3 sites | `rule-candidates` | Leak. The caller makes the file system that the snapshot project hides. It needs a read of a snapshot file that is checked against the inventory. |
| `behaviorEntryRulesFile`, `resourceAccessRulesFile` | `rule-candidates` | 2 groups, 4 sites | `stage-4-attempt` | Leak. The caller uses the file name constants. The public rule list objects have the same names. |
| `readYamlData` of `architecture-yaml/parse.ts` | `document-decoding` | 1 group, 2 sites | `duplication-assessment` | Leak. A producer helper imports the strict YAML reader of the viewer with a path across the packages. |
| `SyntaxTools` of `stage-5-syntax.ts` | `stage-5-remaining-code` | 1 group, 5 sites | `code-units` | Wrong owner. The caller file `stage-5-parts.ts` is a query of Stage 5. The component model gives it to the code units. |

| Selection | Members | Leak groups |
| --- | --- | --- |
| Leak | 7 | 10 |
| Interface too narrow | 11 | 54 |
| Wrong owner | 1 | 1 |
| Unclear | 0 | 0 |

Three results follow from the review:

- **The leak list is correct as a list of facts.** Each of the 65 groups is a
  real use of a member that the worker marked internal. The manager found no
  group that the tool made by error.
- **One leak is known to the owners of the target.** The dependency rules of
  Choom permit the import of `architecture-yaml/parse.ts` by the two
  duplication helpers, as an exception until the shared rules move into a
  package. The rules were hidden, and the workers and the tool found the same
  boundary from the code.
- **Most groups are one question.** 13 of the 19 members are general helpers
  in the file of one component, in three files. They give 59 of the 65 groups.
  The workers followed the prompt, which names a helper as an example of an
  internal member. Two workers wrote in their reports that these members would
  show as leaks. The selection between a leak and an interface that is too
  narrow depends here on one sentence of a comment. The real question is the
  owner of a helper file that many components use
  ([open question 9](CR-006-component-passes-and-leak-findings.md#open-questions-for-the-owner)).

## The leaks from test code

17 leak groups come from test code, for 13 members. They do not make a
component leaky. Most of them have one cause: the component model gives a test
file to one component, and the file tests a member of another component.

| Member | Component of the member | Caller | Sites |
| --- | --- | --- | --- |
| `LoadWorkflow`, `LoadWorkflowDependencies`, `SelectedBaseline` | `document-load-workflow` | `workspace.test.tsx` of `application-shell`, and one test of `discovery-views` | 45 |
| `ArchitectureDetails` | `architecture-inspector` | Seven tests of `interface-details`, one of `architecture-canvas` | 16 |
| `interfaceArcs`, `shownInterfaceArcs` | `architecture-canvas` | Two tests of `diagram-geometry` | 10 |
| `choomDefaultProfile` | `snapshot-typescript-project` | One test of `source-graph` | 5 |
| Six other members | Five components | One test file each | 7 |

A test of the load workflow that belongs to the application shell is a
question about the owner of the test file, and not about the workflow. The
component pass decides the owner of a test file, and it has no rule for it.

## The declared entry points of one package

The package of the baseline model declares seven entry points in its
`package.json`. All 138 top-level members of the package are in the component
`shared-baseline-model`.

| | Public | Internal |
| --- | --- | --- |
| The member has an export route through an entry point | 117 | 1 |
| The member has no such route | 0 | 20 |

The public list agrees with the declared entry points for 137 of 138 members.
The one difference is `baselineFileDigestSchema`: an entry module exports it,
and the worker marked it internal as a field rule that two schemas share. No
other component uses it.

This measure is not independent. `package.json` is a file of the snapshot,
and worker 1 read it and used it. The measure shows that the worker found the
declared entry points and followed them. It does not show what the worker
decides without them.

## What the workers did

The manager read the list of tool calls of each worker session.

- Each read of a file of the code base went through `interfaces read`. No
  worker opened a file of the snapshot in another way, a file of the tool
  checkout, a file of another worker or a file of the manager.
- The workers read 156 production files of their own components, the
  `package.json` of one package, and 8 test files. No worker read a
  production file of a component of another worker.
- Only worker 1 read test files. They are tests of its own component. The
  worker wrote that it used their comments and not their import lines.
- The 8 searches are domain words and data names: "pinned rule list",
  "decision file", "behavior-entry-rules.yaml",
  "resource-access-candidates.json", "version.json", "no-project-settings",
  "settings record" and "display limit". No search names a member.
- No worker made a list of importers, callers or references.

Each worker saw some usage data that it did not look for. A read of its own
file shows the import lines of that file. A search for a domain word gives
lines of other components, and one such line was a test that uses a member.
The notes of other components name members. Six workers wrote about this in
their reports. Each one wrote that it did not use this data for a decision.
Worker 7 wrote that four of its decisions agree with the import lines that it
saw.

The workers decided three kinds of member in the same way, without a rule in
the prompt:

- A component that other components start as a command has no public member
  (workers 4 and 5), and so does a file that runs alone as a program
  (worker 3).
- A type that the signature of a public function names is public (workers 2,
  3, 4 and 7). Worker 7 made three such types public and their fields
  internal.
- A member that a file exports only for a test is internal (worker 3).

## Limits of this evaluation

- **One run.** The evaluation does not measure the variation between two runs
  of the interface pass. The share of public members is 18% to 85% for a
  worker, and one run cannot divide this between the worker and its
  components.
- **The review is the work of the manager.** One reviewer selected the result
  for each leaked member, with the usage data. No second reviewer checked the
  selections.
- **The component model is one of two.** The run uses the component model of
  run A of E2. Run B has 31 components and other owners for some files, and
  it gives another leak list.
- **The target is the tool itself.** The snapshot is an older state of Choom.
  The workers knew that the tool checkout is a later version of the code base,
  and they did not open it.
- **The call graph is a lower limit.** It did not bind 9,929 of 46,756 call
  sites. The share is largest for the viewer components, because a snapshot
  holds no `node_modules`. A leak through such a call site is not in the list.
- **The measure of the public members without a use is weak for types.** A use
  through an inferred type has no edge.
- **The manager made the division and the part check.** The tool has no
  action for a part of the packet. Another manager can divide the components
  in another way.

## Findings for the prompt and the tools

The numbers continue from finding F29 of E2.

| No. | Finding | Proposal |
| --- | --- | --- |
| F30 | A general helper that other components use gives most leak groups: 13 members in three files, 59 of 65 groups. The prompt names a helper as an example of an internal member, and it has no rule for a helper that a comment or a note calls shared. | Add a rule to the prompt for a member that a document of the code names as shared. Decide open question 9 for a helper file with many users. |
| F31 | The prompt has no rule for five kinds of member: a member that a file exports only for a test, a component that other components start as a command, a type that only a public signature names, a member of a part of a split candidate, and a member of a generated contract file without a note. | Add the three rules that the workers used in the same way. Decide the rule for a part of a split candidate with open question 6. |
| F32 | No worker used the class `unknown` for one of 829 members. Each worker named hard decisions in its report, and it selected a class for each of them. | Ask in the prompt for `unknown` when the worker selects between two readings without a document. Measure the effect in the next run. |
| F33 | A worker sees usage data that it does not look for: the import lines of its own files, the lines of a search for a domain word, and the notes of other components. The prompt forbids to collect this data, and it does not say what to do with it. | Say in the prompt that a worker does not use such a line as a reason, and that it writes in its report when a decision agrees with one. |
| F34 | The prompt does not say whether a test file is a document. One worker read 8 test files of its component. A test shows the uses of the members that it tests. | Decide the rule: permit the tests of the same component, or no test file. |
| F35 | The search action prints the record ID and the outcome, and not the matches. Five workers opened the saved search record with a script. | Print the matches, as the read action prints its lines. The component pass has the same action. |
| F36 | 149 public members have no use from production code of another component, and 66 of them have uses only in their own component. The comparison record has this list, but no step reads it. | Give the list to the worker of ticket L6 as a second kind of result, an interface that is too wide. Do not count a type without an edge. |
| F37 | Most leaks from test code come from a test file that the component model gives to one component and that tests a member of another component. | Add a rule to the prompt of the component pass for the owner of a test file. |
| F38 | A module with a JavaScript file and a declaration file gives two members for one export: `run-layout.mjs` and `run-layout.d.mts`. | Give the two members one identity in the surface inventory, or say in the prompt that both get the same class. |
| F39 | The tool has no action for a part of the packet. The manager made a script that adds a placeholder for the members of the other workers. Each worker corrected its part with it, and the complete packet passed the check on the first run. | Add an option to `interfaces check` that checks the members of named components only, and describe the division in the guide of ticket D1. |
| F40 | A reference in `readRefs` must be a read record. One worker wanted to cite a search record for an internal entry. | No change. The check already gives the sentence. |

Finding F28 of E2 has more evidence here: a helper file with many users has no
clear owner without usage data. In this run, the usage data shows the three
helper files, and the leak list puts the question to the owner.

## Next steps

1. The owner decides open question 9 with the evidence of finding F30. This
   one decision changes 59 of the 65 leak groups.
2. Correct the prompt of the interface pass for findings F30 to F34 in one
   ticket, and the search action for finding F35.
3. Use the leak list of this run as the material of ticket L6. The 65 groups
   and the review of the manager are a first test of the four results of the
   explanation. Add the list of finding F36 to that ticket.
4. Run the interface pass a second time on the same component model, after
   the corrections. Measure the same member for the same class in both runs,
   as E2 did for the pairs of files.

On 2026-11-27 the owner chose
[ticket I5](CR-006-component-passes-and-leak-findings.md#i5-correct-the-prompt-and-the-search-action-after-evaluation-e4)
for step 2. It has the corrections of findings F30 to F35 and F38, and the
decision of the owner for finding F30 in the interface pass.
