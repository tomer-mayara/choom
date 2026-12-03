# CR-006 — Find components, public interfaces and leaks in separate passes

**Status:** Approved. On 2026-11-22 the owner chose the four decisions in
[Decisions](#decisions) and approved this plan. Tickets W1, W2, C1, C1b, C2, C3,
C4, C5, C6, C7, C8, C9, C10, I1 to I6, G1, G2, G3, G5, G6, L1 to L7, S1 to S5, D1,
D2 and R1 are done, and evaluation E3 is complete. The six passes of the workflow are thus complete: a run goes from
Stage 1 to the fixed baseline, the fixed discovery result, the fixed
findings record and the report. The current viewer shows each leak group and
each split candidate as a recorded question. Since ticket D1, the pass
workflow is the default, and [start-here.md](../design/app-a/start-here.md)
is its guide. Ticket D2 corrected the gaps that evaluation E3 found. Ticket R1
retired the six stages, so the pass workflow is the only workflow. Since
ticket S5, the question of a leak group shows on the caller component too.
Since ticket C10, the component pass makes the finest division that the notes
support.
Open questions 1, 2, 6, 10, 11, 13, 14 and 15 have answers, and question 9 has
a part of an answer. The other
[open questions](#open-questions-for-the-owner) stay open. The manager added
ticket G5 on 2026-11-24 after the measurement of ticket G3, and the owner chose
it on the same day. Evaluation E1 ran on TraceRelic and on Choom on 2026-11-24
([results](#results)). The manager added ticket C8 after the run on Choom, and
the owner chose it on the same day. Evaluation E2 ran on Choom after ticket C8,
on the same day. The manager added ticket C9 after it, and the owner chose it
on 2026-11-25. Evaluation E4, the interface pass and the first leak list on
Choom, ran on 2026-11-26 after tickets L1 to L4. The manager added ticket I5
after it, and the owner chose it on 2026-11-27. Evaluation E5, a second run
of the interface pass with the prompt of ticket I5, ran on the same day. The
manager added ticket I6 after it, and the owner chose it on the same day.
The owner chose tickets L5 and L6 on 2026-11-27. Evaluation E6, the leak
review of the second Choom run with one new worker, ran on 2026-11-28. Four
of its findings needed a decision of the owner
([open question 14](#open-questions-for-the-owner)). The manager added ticket
L7 after it, and the owner chose it on the same day with the four decisions.
The first complete pass run on Choom, `run-pass-007`, ran on 2026-11-28 with
ticket S1, without an LLM call.

**Date:** 2026-11-22

**Scope:** The manual producer workflow that starts at
[start-here.md](../design/app-a/start-here.md), its prompts and its records. One
new record in the shared model. The Step 1 and Appendix A text of the
[analysis design](../design/llm-led-architecture-analysis.md). The viewer code
does not change.

[Goal](#goal) · [Decisions](#decisions) · [The pass workflow](#the-pass-workflow) ·
[Independence](#independence) · [Passes and tickets](#passes-and-tickets) ·
[Saved data](#saved-data) · [Delivery and checks](#delivery-and-checks) ·
[Evaluation](#evaluation) · [Open questions](#open-questions-for-the-owner)

## Goal

The workflow that makes a report from scratch must do three things:

1. An LLM finds the components because it understands the code. The LLM can
   use deterministic tools. The LLM does not use a call graph or a dependency
   graph, because a real component can have a bad definition, a bad
   abstraction or bad isolation. The LLM marks each component that does more
   than one thing as a candidate for a split.
2. For each component, an LLM marks the public interface: the members that
   another component can call. The same rule about the graph applies.
3. A deterministic tool makes a call graph. A tool compares the graph with 1
   and 2 and reports the leaky components.

The review of 2026-11-22 found that the six-stage workflow does a different job:

| Goal | Six-stage workflow |
| --- | --- |
| 1. Components from understanding | Stage 4 runs the file graph first, then one worker writes components, interfaces and crossings together. The prompt chain does not define a component. |
| 1. Split marks | Forbidden in each stage. The component record has no field for a mark. |
| 2. Public interface | The list is what the LLM writes. No check compares it with the exports. No document explains `visibility`. |
| 3. Call graph | The only automatic graph has file-to-file import edges. |
| 3. Comparison | The LLM writes each crossing. Without an accepted rule, the only legal result is `unknown`. |

This change replaces Stages 2 to 5 with separate passes. The outcome:

```gherkin
Feature: Report the components of an unfamiliar repository
  Scenario: Another component calls a helper of Billing
    Given a snapshot where Billing exports createInvoice and formatLine, and Orders calls both
    And the interface pass marked createInvoice public and formatLine internal
    When the tool makes the call graph and compares it with the frozen model
    Then the report lists Billing as a leaky component
    And it names formatLine, the Orders call site and the frozen interface that excludes it
```

## Decisions

### Owner decisions, 2026-11-22

| No. | Decision |
| --- | --- |
| O1 | **Leak yardstick.** The proposed interface of the LLM is the complete public list. A use of any other member from outside the component is a *leak against the proposed interface*. This result is not a rule violation. |
| O2 | **Split marks.** The first run can mark a *split candidate* with evidence. The mark is not a redesign proposal. |
| O3 | **Independence.** The component pass and the interface pass finish before the call graph exists. The tool freezes their records by digest. |
| O4 | **Scope.** Keep Stage 1 and the evidence rules. Replace Stages 2 to 5 with four passes: components, interfaces, a tool-made call graph, and a tool-made comparison that an LLM explains. |

O1 agrees with the design. A conflict with a proposed statement is a "possible
mismatch" and not a confirmed violation
([design, Step 3](../design/llm-led-architecture-analysis.md#step-3-show-findings-on-the-baseline)).

O1 replaces one rule of
[CR-005](CR-005-component-interfaces-and-isolation-diff.md#saved-data) for this
workflow. The rule says: "An absent entry establishes privacy only if an
applicable declaration explicitly defines the complete public surface." In the
pass workflow, the interface pass is that declaration. The pass classifies each
member, so an absent member is internal.

O2 changes two sentences of the design. The first is "Leave boundary
improvements and smell findings to Step 2". The second is "Step 1 produces no
smell findings, redesign proposal, or health score." The pass workflow does
Step 1 and a first part of Steps 2 and 3.

### Manager decisions

The owner can change each of these. Each one keeps the first version small.

| No. | Decision | Reason |
| --- | --- | --- |
| M1 | The call graph uses the TypeScript type checker of the snapshot project. It does not use dependency-cruiser. | A file graph cannot name a member. The type checker is already the tool of the `references` action. The pass workflow then needs no Docker engine. |
| M2 | Findings are a new record. The baseline format does not change. | The baseline holds intent. A leak is a comparison of observed code with that intent. |
| M3 | After the freeze, nobody edits the model. A correction is a proposal in the findings. | If the LLM repairs the model after it sees the graph, the comparison proves nothing. The number of corrections is a quality signal. |
| M4 | A member with the classification `unknown` is not a leak. The report counts it. | The design keeps unsupported facts unknown. |
| M5 | A use of a public member through an implementation file is not a leak. The record keeps the written path. | The owner defined the interface as members, not files. |
| M6 | A type-only use of an internal member is a leak of kind `type`. The report counts it apart from calls and value uses. | It is a compile-time dependency on an internal detail, with a lower cost. |
| M7 | The report lists a leak from test code apart from production leaks. | Stage 1 already saves the roles. A test that reads internals is a different problem. |
| M8 | The first version has no entry candidates, no Knip run, no resource access records and no system entry points. | None is necessary for the three goals. The code of the six-stage workflow keeps them. |
| M9 | The call graph counts a call site as outside the snapshot when its callee starts with a name of a package that the snapshot does not hold, or with a name that no file declares. The record does not list such a site. | A snapshot holds no `node_modules`. Without this rule, each call of a package is an unbound call site, and the list has no use. Ticket G3 added the rule. |
| M10 | The prompt of the component pass forbids a text search for the callers or the importers of a file or a symbol. | That list is a reference list, which decision O3 keeps out of passes 2 and 3. Ticket C2 added the rule. |

## The pass workflow

```mermaid
flowchart TD
  S1[1. Inventory and settings: tools and LLM, unchanged Stage 1] --> C[2. Components: LLM]
  C --> I[3. Interfaces: tool inventory and LLM classification]
  I --> F{{Model frozen by digest}}
  F --> G[4. Call graph: tool]
  G --> L[5. Comparison: tool, then LLM explanation]
  L --> S[6. Save: fixed records and report]
```

| Pass | Who | Uses | Publishes | Command |
| --- | --- | --- | --- | --- |
| 1. Inventory and settings | Tools, LLM role review | The target | Snapshot, inventory, settings, roles. Unchanged [Stage 1](../design/app-a/step-1-cookbook.md). | `stage-1` |
| 2. Components | LLM | Outline, saved source ranges, text search, documents of the snapshot | File notes, components, code mapping, split candidates | `components` |
| 3. Interfaces | Tool, then LLM | Frozen components, surface inventory, saved source ranges | Classification of each member, interfaces with entries. Then the freeze. | `interfaces` |
| 4. Call graph | Tool | Snapshot, settings | Call graph with its coverage | `call-graph` |
| 5. Comparison | Tool, then LLM | Frozen model, call graph | Comparison record, leak review | `comparison` |
| 6. Save | Tool | All published records | Fixed baseline, discovery result, findings record, `report.md` | `save` |

Each LLM pass has the actions `start`, `collect`, `check`, `finish` and `verify`,
and its read actions, as Stages 4 and 5 have today. The manager reviews a packet
before `finish` in passes 2, 3 and 5.

A pass command works in an attempt. `CHOOM_ATTEMPT_ID` names the attempt, and
its folder is `evidence/<attempt ID>`. The
[pass records](../design/app-a/pass-records.md) describe each record that a pass
command saves.

A run uses one workflow. `CHOOM_WORKFLOW=passes` at `stage-1 start` selects the
pass workflow, and `CHOOM_WORKFLOW=stages` selects the six stages. Without this
value, the run uses the pass workflow (ticket D1).

The pass workflow keeps the evidence rules of the six stages:

- one fixed snapshot, with digests in `run.yaml`;
- the producer code record;
- saved prompts and visible responses;
- the rule that a claim cites a source range that a worker read.

## Independence

Decision O3 has four rules. The tools enforce rules 1 to 3. Rule 4 is a process
rule that the manager checks.

1. **Order.** `call-graph` and `comparison` refuse a run whose interface pass is
   not complete. Thus no graph record exists while passes 2 and 3 run.
2. **Tools without usage data.** Before the freeze, a worker gets the outline,
   saved source ranges, text search and the surface inventory. None of them
   lists an import, a caller or a reference. The worker sees the import
   statements of a file when it reads the file. That is reading, not a graph.
3. **Freeze.** `interfaces finish` saves the digests of the model: the
   components, the code mapping, the split candidates, the classification and
   the interfaces. Each later action compares these records with the digests
   and stops on a difference.
4. **No other analysis.** The prompt forbids the worker to make or request an
   import graph, a reference list or a call graph, and to run another analyzer.
   The manager reads the saved response. The manager does not accept a grouping
   reason such as "A imports B" alone. Each text search is a saved record, so
   the manager can see how the worker used the search.

A dependency rule mirrors rule 1 in the code of the producer: the modules of
passes 2 and 3 do not import the modules of passes 4 and 5, also not through
another module ([ticket C4](#c4-the-workers-make-the-model-before-the-call-graph-exists)).

## Passes and tickets

To implement a ticket, follow
[How to implement a ticket](CR-005-component-interfaces-and-isolation-diff.md#how-to-implement-a-ticket)
and the [coding principles](../engineering-guidelines/coding-principles.md). The
red results below are expectations.

Use reviewed fixture packets to test command behavior without a particular LLM
answer. All tickets share one **seeded repository**. Its files are text in
`packages/producer/test/fixtures/passes/seeded-repository.ts`, so that the
checks of this repository do not read them as its own code. A test writes the
files to a scratch folder.

| File | Contents | Expected fact |
| --- | --- | --- |
| `src/billing/invoice.ts` | `createInvoice`, `loadStore`, the types `Invoice` and `Item`, and class `InvoiceStore` with `save`. Also `formatLine`, the type `Row`, the method `rawRows` and a private method `flush`. | The first group is public. `formatLine`, `Row` and `rawRows` are internal. `flush` is not a member. |
| `src/billing/index.ts` | `export * from './invoice.js'` | The barrel gives each member a second export route. |
| `src/orders/orders.ts` | Class `OrderService` with `place` and `receipt`. `place` calls `createInvoice` and `formatLine` through the barrel. It makes an `InvoiceStore` and awaits `save`. It awaits `loadStore()` and calls `save` on the result. It calls `renderPdf`. | One production leak (`formatLine`), and uses of public members. |
| `src/orders/refunds.ts` | Imports `createInvoice` from `../billing/invoice.js`, and the type `Row` with `import type`. | A public member through an implementation file. A leak of kind `type`. |
| `src/reporting/pdf.ts`, `src/reporting/email.ts` | `renderPdf` and `sendReport`. Neither file imports the other. | Reporting is the split candidate. Orders uses only PDF rendering. |
| `src/plugins/plugins.ts` | `register` and `run`. `run` calls `handlers[name]()`. | One unbound call site. |
| `src/legacy/exporter.ts` | Calls `formatLine`. No component owns the file. | An unowned use, which is not a leak. |
| `test/orders.test.ts` | A `node:test` test of Orders that calls `InvoiceStore.rawRows`. | A test leak. |
| `package.json`, `tsconfig.json`, `README.md` | `"type": "module"`, NodeNext settings, and a short description of the shop. | Settings and one document for Stage 1 and pass 2. |

### W. Workflow switch and fixed files

#### Tickets

##### W1 A run uses one workflow

```gherkin
Feature: A run uses one workflow
  Scenario: A stage command meets a pass run
    Given a run that completed Stage 1 with the pass workflow
    When the operator runs stage-2 start on that run
    Then the command refuses and names the pass workflow
```

**First red** — The run manifest has no workflow field. `stage-2 start` accepts
each run after Stage 1.

**Rules.** `stage-1 start` reads `CHOOM_WORKFLOW`: `passes`, `stages`, or no
value, which means `stages` (until ticket D1 made `passes` the default). It
refuses another value before it makes the run
folder. Stage 1 `finish` writes `workflow: passes` in `run.yaml` for a pass run.
A run of the six stages has no field, so its bytes do not change. Each action of
a stage command after Stage 1 refuses a pass run before it reads other run
files. One guard serves both directions. The first pass command (C1) uses the
other direction.

**TDD** — Unit-test the guard in both directions, the run without the field and
an unknown value. Interface-test the selection at `stage-1 start`, the saved
manifest, and the refusal of each stage command on a pass run. Add the field to
`RunManifest` in the
[run records contract](../../cookbook/interfaces/producer-run-records.tsp). The
ticket that adds the `finish` action of a pass adds its progress key. The
scenario is in
[pass-workflow.feature](../../cookbook/behavior/producer/pass-workflow.feature).

##### W2 The fixed files open in the current viewer

```gherkin
Feature: Open a pass result
  Scenario: The current readers accept the fixed baseline and discovery
    Given a fixed baseline and a fixed discovery result of the seeded repository, written by hand in the planned form
    When the shared baseline reader and the discovery reader open them
    Then both readers accept the files
    And the component view lists formatLine under Billing with the Orders caller
```

**First red** — No fixture shows that a version 6 baseline can hold this result
without a dependency-cruiser graph and without rule checks.

**Planned form.** A builder in `packages/producer/test/fixtures/passes/` makes
the fixed files of the seeded repository, so that the digests agree with the
seeded files.

- Baseline, format version 6: the components Billing, Orders, Reporting and
  Plugins, with one interface for each. `publicAccess` holds the public members
  as `<file>#<member>`, such as `src/billing/invoice.ts#InvoiceStore.save`.
  Each public member has one documentation entry. A function or a method has
  its literal signature.
- Boundary review: the identity, one scope for each component, and the units of
  the files that the operations and accesses name. Each public member is a
  public operation. `formatLine`, `Row` and `InvoiceStore.rawRows` are private
  operations. Each use site between two units with different owners is an
  access: the three leaks, the uses of public members, and the use from the
  file with no owner. The review has no rules, no checks and no caller searches.
- Discovery result, format version 2, bound to the digest of the baseline file.
  `dependenciesRef` names the call graph. `entryAnalysisRef` and
  `resourceAccessRef` name a "not assessed" record, each with a gap. The result
  has one question on Billing about `formatLine` and one question on Reporting
  about its two parts.

**TDD** — Interface-test `baselineSchema` and `validateDiscoveryResult` on the
fixture bytes. The scenario is in
[pass-result.feature](../../cookbook/behavior/baseline-viewer/pass-result.feature).
It runs the readers of the viewer and its component view model,
`BoundaryInventory`, without a browser. Version 6 can need a statement that the
pass workflow cannot support. If it does, record the rule that blocks it and use
version 5 with the findings record. Do this ticket before S1.

**Outcome (2026-11-23).** Format version 6 holds the planned form. No rule of
the shared model, the readers or the view model forced a change, and no viewer
code changed. The pass workflow writes version 6; the version 5 fallback is not
necessary. The builder is
[fixed-files.ts](../../packages/producer/test/fixtures/passes/fixed-files.ts).
W2 also found these facts for later tickets:

- The access kinds of version 6 are import, re-export, dynamic import, require,
  call and type. The fixture records `new InvoiceStore()` as a call. S1 maps
  each kind of the call graph to one of these kinds.
- Without a caller search, each operation shows "Caller coverage incomplete".
  S1 decides if the call graph can support a complete caller search.
- The viewer shows no finding without a check. A leak shows as a private
  operation with a caller from another component, and as the recorded question.
  The viewer uses the word "private" for an internal member.
- The Sources panel of an interface reads only the notes of its documentation.
  A note cannot be in the documentation and in the boundary review. S1 decides
  where the declaration notes go.
- A literal signature can have no return type (`refund`), and it can name a
  type that its file does not export (`Handler` in `register`). I3 keeps the
  literal text.
- A gap whose subject is a file path or the snapshot goes to the Unplaced list
  of the viewer. A question whose subject is a component shows on the component.

### C. Component pass

`components collect` saves the outline of each JavaScript and TypeScript file of
the inventory, the list of files in scope with their Stage 1 roles, and the
prompt. The worker reads source with `components read PATH FIRST LAST` and
searches text with `components search TEXT`. Both reuse the excerpt and text
search code of the stages. The worker writes the result as one packet, and
`components check PACKET` checks it.

The manager can divide the reading by folder among several workers. Each worker
returns file notes. One worker then makes the components from all saved notes.

**Core text of the prompt.** Ticket C2 starts from this text.

```text
Find the components of this code base by reading it.

A component is a unit of code that owns one behavior and the implementation
decisions behind it. It can own state. It can be several files, one file or a
part of a file. It does not have to be a folder, a package or a class.

Method
1. Read each production source file, or record why you did not. Write a note
   for each file:
   - what the file does;
   - which decisions it hides, such as a data format, an algorithm, a policy
     or an external system;
   - which state it owns;
   - the domain words that it uses.
2. Group the files by the decision that they share. Put two files in one
   component when a change to one hidden decision must change both. Give each
   component a purpose (one behavior) and a grouping reason (the decision that
   it hides).
3. Give each file one owner, or an unknown owner with the reason.
4. Test each component for a second behavior. Mark a split candidate when the
   notes show two behaviors with different reasons to change, such as
   different state, different external systems or different policies. Name
   the parts and their files. Do not propose a redesign.

You can use this evidence: your file notes, the source ranges that you read,
the documents of the snapshot, the outline and the text search records.
You cannot use this evidence: an import graph, a reference list, a call graph
or the output of another analyzer. Do not request them and do not make them.
A folder name, a file name or an import alone is not a grouping reason.
A component declaration in the target is a claim. Compare it with the code and
record if you kept it.
```

#### Tickets

##### C1 The outline lists declarations and no usage

```gherkin
Feature: Read a code base without usage data
  Scenario: The outline lists what a file declares
    Given a pass run on a snapshot file that imports two modules and exports a class with two methods
    When the operator runs components collect
    Then the outline names the class, its methods, their lines and the export
    And it lists no import, no caller and no reference
```

**First red** — No record lists the declarations of each source file.
`source-sites.json` lists import syntax, which this pass must not supply.

**Rules.** `components` is the first pass command. `components start` makes the
attempt and saves `start.json`. `components collect` saves `outline.json`. The
[pass records](../design/app-a/pass-records.md) give the checks of `start` and
the fields of the outline. The attempt code is in one module, which each later
pass command uses. The scenario is in
[component-pass.feature](../../cookbook/behavior/producer/component-pass.feature).

**TDD** — Use the syntax reader of the
[snapshot project](../../packages/producer/src/snapshot-project.ts). Unit-test
functions, classes, object members, default exports and `export =`.
Interface-test the record, its limit and its skipped files.

##### C1b A read action saves what the worker read

```gherkin
Feature: Read a code base without usage data
  Scenario: A read range becomes a saved source record
    Given a pass run with a component pass attempt
    When the operator runs components read src/orders/orders.ts 1 19
    Then the attempt has a source record with the path, the digest and the lines 1 to 19
```

**First red** — A pass command has no read action. The excerpt action and the
text search action belong to the stage commands.

**Rules.** `components read PATH [FIRST LAST]` saves `read-NNN.json`, and
`components search TEXT [--pattern]` saves `search-NNN.json`. The
[pass records](../design/app-a/pass-records.md#read-records) give the fields,
the limits and the refusals. The two actions are in one module, which each later
LLM pass command uses. The feature also has a scenario for the search.

**TDD** — Reuse the excerpt code and the text search code of the stages.
Unit-test the limits of a range. Interface-test `components read` and
`components search`. Each search is a saved record.

##### C2 The prompt gives the definition and the method

```gherkin
Feature: Read a code base without usage data
  Scenario: The component prompt says what a component is
    Given a pass run with a component pass attempt
    When the operator runs components collect
    Then the attempt has a prompt that defines a component, gives the four method steps and lists the evidence that the pass cannot use
    And the prompt is at most 8 KiB
```

**First red** — The prompt chain has no definition of a component and no size
limit. A Stage 4 worker reads approximately 300 KB of instructions.

**Rules.** `components collect` saves `review-prompt.md` with `outline.json`.
The [pass records](../design/app-a/pass-records.md#component-prompt) give the
parts and the limit. The text is in one module that reads and writes no file. It
starts from the core text above, and it adds the records, the commands and the
rules of the attempt. The limit of 8 KiB applies to the whole prompt, also after
a later ticket adds a part. Ticket C3 adds the list of files with their Stage 1
roles and the form of the packet.

One rule of the prompt is new in this ticket. The worker searches for a domain
word, a setting name or a data name. The worker does not search for the callers
or the importers of a file or a symbol, because that list is a reference list.

**TDD** — Unit-test the generated text for the required parts and the limit.

**Outcome (2026-11-23).** The prompt of the seeded run has 3,768 bytes, less
than half of the limit. The text is in
[components-prompt.ts](../../packages/producer/src/components-prompt.ts), and
`collect` prints the size. The prompt uses the words "production source file",
but it does not say which files these are. Ticket C3 closes this gap with the
list of files and their Stage 1 roles.

##### C3 Each production source file has an owner or a reason

```gherkin
Feature: Read a code base without usage data
  Scenario: The scope list gives the Stage 1 roles of each file
    Given a pass run whose Stage 1 review gives the folder test the role tests
    When the operator runs components collect
    Then the scope list gives test/orders.test.ts the role tests and needs no note for it
    And the scope list needs a note for src/orders/orders.ts

  Scenario: A file has no owner and no reason
    Given a pass run with a collected component pass attempt
    And a reviewed packet that leaves src/legacy/exporter.ts without an owner and without a reason
    When the operator runs components check on the packet
    Then the check refuses and names the file src/legacy/exporter.ts
```

**First red** — Stage 4 can publish a model while files wait for Stage 5.

**Rules.** The [pass records](../design/app-a/pass-records.md#component-scope)
give the scope list, the form of the packet and its checks.

- **Scope list.** `components collect` saves `scope.json`: each JavaScript and
  TypeScript file with its Stage 1 roles. A production source file is a file
  that no role record marks as `tests` or `generated`, and that has the role
  `source` or no role other than `unknown`. The packet needs a note for it.
- **Packet.** The worker writes one YAML file: the file notes, the components
  with their path selectors, the files with an unknown owner, the split
  candidates and the declarations of the target. The worker writes no digest
  and no record of the fixed files. Ticket S1 makes the fixed baseline and the
  code mapping from the frozen packet.
- **Check.** `components check PACKET` prints each problem and saves nothing.
  Ticket C5 adds `components finish`, which publishes the packet.
- **Evidence.** A packet cites only read records of its attempt. So the second
  scenario of ticket C4 is part of this ticket.
- **Prompt.** The prompt names the scope list, shows one example of the packet
  and gives its rules. The limit of 8 KiB does not change.

The first version has these limits. A component owns files, and not parts of
files. When one file holds parts of two components, the file gets an unknown
owner, and the reason names the two components. A component has no parent.

**Outcome (2026-11-24).** `components collect` saves `scope.json`, and
`components check PACKET` prints each problem of a packet in one sentence. The
prompt of the seeded run has 5,790 bytes of the limit of 8,192. The reviewed
packet of the seeded repository is the fixture
[component-packet.ts](../../packages/producer/test/fixtures/passes/component-packet.ts):
4 components, 8 files with an owner, 1 file with an unknown owner and 9 file
notes. It uses the components of the fixed files of ticket W2.

The ticket found these facts for later tickets:

- The rule "a role record selects a file" is now one module,
  [stage-1-roles.ts](../../packages/producer/src/stage-1-roles.ts). Stage 4 and
  the scope list use it. Ticket L3 uses it for the role of a caller.
- A selector of a role record is text and not a pattern. A Stage 1 review that
  writes `src/*.ts` selects no file, so those files have no role and need a
  note.
- The check refuses a read reference that is not a read record of the attempt.
  Ticket C4 keeps its first scenario (the gate) and the dependency rule.
- Ticket C5 adds the rules of the parts of a split candidate, and
  `components finish`.

**TDD** — Reuse the checks of the
code mapping (`record-code-mapping.ts`, which ticket R1 removed). Unit-test
the file-note rule. Each production source file has a note that cites a read
range of that file. If nobody read the file, the note gives the reason. Test
that each component cites a read range in a file that it owns.

##### C4 The workers make the model before the call graph exists

```gherkin
Feature: Keep the model independent of the call graph
  Scenario: The call graph cannot start before the freeze
    Given a run whose interface pass is not complete
    When I run call-graph start
    Then the command refuses and says that the model is not frozen

  Scenario: A component packet cites a record that the pass did not make
    Given a component packet whose grouping reason cites a dependency graph file
    When components check reads the packet
    Then the check refuses and names the reference
```

**First red** — Stage 4 runs the graph before the review and tells the worker to
read `graph-results.json`.

**TDD** — Interface-test the gate of `call-graph` and `comparison`. Unit-test
the evidence kinds that the packets of passes 2 and 3 can cite. Add the
dependency rule `producer-model-passes-use-no-graph-module` and see
`bun run check:dependencies` fail on a test import.

**Rules.** Each action of `call-graph` makes the
[check of the frozen model](../design/app-a/pass-records.md#freeze-record) of
ticket I4. `call-graph start` makes it before it makes the attempt folder, so a
run without a published interface pass gets no call graph attempt. `collect`,
`finish` and `verify` make it after their checks of `start.json` and before
each other check. The [pass records](../design/app-a/pass-records.md#call-graph)
give the order and the sentence. The command `comparison` does not exist before
ticket L1. Ticket L1 gives it the same gate with the same module.

A packet of the component pass or of the interface pass can cite only a read
record of its attempt. The checks of tickets C3, C5 and I4 have this rule
already. This ticket adds the scenarios and tests of each other kind of
reference. The kinds are a search record, a record of another attempt, an
artifact ID, a path and an edge of a call graph.

The scenarios are in
[model-independence.feature](../../cookbook/behavior/producer/model-independence.feature).
The plan proposed `pass-workflow.feature` for them, but a feature file has one
feature.

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** Four scenarios in the new feature file. The call graph cannot
  start before the freeze. The call graph stops when a frozen record changes.
  A component packet cites a record that the pass did not make, and so does an
  interface packet.
- **Signals.** The sentence of the refusal. In `run.yaml`, `progress` gets
  `callGraph: complete` only in a run that has `interfaces: complete`. No new
  objective.
- **Dependency rule.** New `producer-model-passes-use-no-graph-module` in
  [.dependency-cruiser.cjs](../../.dependency-cruiser.cjs). The rule names four
  kinds of module: a module of the component pass, a module of the interface
  pass, a module that the pass commands share (`pass-*`), and the check of the
  frozen model. Such a module reaches no module of the call graph or of the
  comparison, also through another module. The probe script has four imports
  that the rule refuses and two chains through a module that is not a pass
  module.
- **Interface.** No new record. Ticket G6 adds the keys of the run manifest.

The manager made these decisions:

- **The gate is the complete check of the frozen model.** The check that the
  interface pass is published is its first part. Independence rule 3 says that
  each later action compares the frozen records with their digests, so each
  action of `call-graph` makes the complete check.
- **The start record gets no new field.** A run has one freeze: a second
  `interfaces finish` is refused. `call-graph start` refuses a run without it.
  Thus each call graph attempt of a run started after the freeze of the model
  of that run. The start record does not have to name the freeze.
- **The rule counts each import, also an import of a type.** The generated
  types of the call graph record are not a graph module. They are data types
  in `generated/`, and `generated/contracts.ts` gives them to each module.
- **The component scenario cites `graph-results.json`.** That is the name of
  the graph record that Stage 4 of the six stages tells its worker to read.

**Outcome (2026-11-26).** Each action of `call-graph` makes the check of the
frozen model. `call-graph start` refuses a run right after Stage 1, a run
after `components finish` and a run after `interfaces collect`. Each refusal
has the sentence that the model is not frozen, and the run gets no attempt
folder. A frozen record with other bytes stops each action with the sentence
of that record, also when `run.yaml` has the SHA-256 of the new bytes. The
dependency rule is in the configuration, and its probes fail without it.

The tests of the kinds of reference found no defect. The checks of the two
packets already refuse each of the six kinds, in each field that holds read
references: a note, a component, a part of a split candidate and a declaration
of the component packet, and an entry of the classification of the interface
packet.

The ticket set these rules:

- **The order of the checks.** `start` makes check 4, then the check of the
  frozen model, then check 5. Each later action reads `start.json` and the
  inventory, then makes the check of the frozen model, then each other check.
- **The rule is a reachability rule.** The probe script got a new kind of
  probe for it, a chain of two imports.
- **The tests freeze the model with the real commands.** Each test and each
  scenario of the call graph now needs a run with a frozen model. One support
  module makes the run of the seeded repository with the reviewed packets, one
  time for each test file: 29 commands after Stage 1, in about 10 seconds.
  Another target gets a small generated packet for each pass, with 7 commands.
  No test writes a made-up freeze record into a run.

The check results of this ticket are with
[ticket G6](#g6-the-run-names-its-call-graph).

##### C5 A component gets a split candidate mark

```gherkin
Feature: Read a code base without usage data
  Scenario: A part of a split candidate names a file outside the component
    Given a pass run with a collected component pass attempt
    And a reviewed packet whose part "email delivery" of reporting names src/billing/invoice.ts
    When the operator runs components check on the packet
    Then the check refuses and names the part "email delivery" and the file src/billing/invoice.ts

  Scenario: Reporting renders PDF files and sends email
    Given a pass run with a collected component pass attempt
    And a review folder whose packet marks reporting with the parts "PDF rendering" and "email delivery"
    When the operator runs components finish on the review folder
    Then the published component model keeps the two parts, their files and the reason
    And reporting stays one component of the published model
    And the run manifest names the published component model
```

**First red** — After ticket C3, the packet can hold a split candidate, but
`components check` accepts a part with files outside the component, and no
action publishes the mark.

**Rules.** The [pass records](../design/app-a/pass-records.md#component-model)
give the rules of the parts, the review folder, the component model, the fields
of `run.yaml` and the checks of `verify`.

- **Parts.** A split candidate has two or more parts. Each part names files
  that the component owns, no file is in two parts, and each part cites a read
  record of one of its files. A component has one split candidate at most.
- **Publish.** `components finish FOLDER` reads the packet, the visible
  response and the call record of the review folder. It saves them with
  `component-model.json` in the attempt, and it writes `run.yaml` last.
- **Component model.** The tool makes the record from the checked packet: the
  values of the packet and the owner of each file of the scope list. The mark
  of a split candidate does not change the components. The baseline of ticket
  S1 comes from this record.
- **Run manifest.** `finish` registers each file of the attempt, sets
  `components: complete` in `progress`, and names the attempt and the component
  model in `passes.components`. The later passes find the model there.
- **Verify.** `components verify` checks the registered digests, and that the
  saved packet gives the saved component model.

**TDD** — Unit-test the part rules. Refuse a part outside the component, parts
that overlap, and a candidate with one part.

**Outcome (2026-11-24).** `components check` has the rules of the parts.
`components finish FOLDER` publishes the component pass, and
`components verify` checks it. For the seeded repository, `finish` saves a
component model with 4 components, 9 files and one split candidate with two
parts, and `verify` finds 17 registered files. The prompt names the rules of the
parts and has 5,963 bytes.

The ticket set these rules:

- **The response.** `llm-response.md` is the complete visible response of the
  worker. It does not have to hold the packet, because the worker writes the
  packet as a file, and the packet of a large repository is too long for a
  response. Stage 1 keeps its rule that the response holds the review.
- **The publication is one module.**
  [pass-publication.ts](../../packages/producer/src/pass-publication.ts) reads
  a review folder, holds the lock, registers the files of the attempt and writes
  `run.yaml` last. The `finish` actions of the later passes use it.
- **A published attempt is closed.** `collect`, `read` and `search` refuse it.
  The operator can start another attempt, but the run has one published
  component pass.

The ticket found one gap of the plan. The call graph has no `finish` action, so
`run.yaml` does not name its record, and the comparison cannot find it. Ticket
G6 is new for this gap.

##### C7 Correct the prompt and the search record after evaluation E1

The manager added this ticket on 2026-11-24, after
[evaluation E1 on TraceRelic](CR-006-evaluation-E1-tracerelic.md#findings-for-the-prompt-and-the-tools).
It is not a new scenario: it corrects tickets C2, C3 and C6.

- **F1.** A search record of an attempt that hides files lists each hidden
  path in `tool.arguments`. The record must keep the number of hidden files and
  not their paths.
- **F2.** The prompt says what to write when the worker finds no component
  declaration: an empty list.
- **F5.** The prompt shows `excludePaths` in its example. It says what counts
  as the state of a file. It says that a test file can get an owner from its
  name and its place, without a read, and that a note is necessary only for a
  production source file.

Do this ticket before the next evaluation run.

**Outcome (2026-11-24).** A search record of an attempt that hides files now
has the arguments of the search without the exclusions of the hidden files, so
no field of the record names a hidden file. The prompt has the three
corrections of F2 and F5. For the seeded run it has 6,379 bytes, and 6,546 bytes
with 3 hidden files. `start.json` still lists the hidden paths, because the
limit must be in the evidence of the run. The worker does not need that file,
and the manager does not name it in the instructions of the worker.

##### C8 Correct the prompt, the read action and the check after evaluation E1 on Choom

The manager added this ticket on 2026-11-24, after
[evaluation E1 on Choom](CR-006-evaluation-E1-choom.md#findings-for-the-prompt-and-the-tools).
It corrects tickets C1, C1b, C2, C3 and C6.

- **F10.** The read action gives one refusal for a hidden path and for a path
  that is not in the inventory, so a worker cannot find a hidden file by its
  name.
- **F11.** In an attempt that hides files, the prompt says that the
  declarations can be hidden. The worker then writes an empty `declarations`
  list and does not look for a declaration.
- **F12.** The read action prints the ID of the record and the numbered lines.
  The prompt names the folder from which the commands run.
- **F13.** The prompt gives the limits of the note fields. A problem of the
  check names the field, the text and its length.
- **F14.** The prompt says what the state of a file is in four cases: the state
  of a view, files on disk between two commands, a fixed table, and a cache in
  a returned object.
- **F15.** The packet example of the prompt has each text in quotes, because a
  YAML text without quotes ends at ` #`.
- **F16.** The read action ends a range at the last line of the file.
- **F17.** The prompt has three more rules. The manager proposes: the parts of
  a split candidate do not have to hold each file of the component; the first
  lines of a test file can show its owner; a shared test helper and a
  configuration file get an unknown owner.
- **F18.** The search rule of the prompt also names the read records: do not
  search them for the files that use a name.

The prompt must stay below its limit of 8 KiB. Do this ticket before the next
evaluation run.

The owner chose this ticket on 2026-11-24. The four decisions:

- **Behavior.** [component-pass.feature](../../cookbook/behavior/producer/component-pass.feature)
  gets two new scenarios: "A read range ends at the last line of the file" and
  "A note has a text that is too long". Three scenarios get a changed step: the
  prompt, the read record and the hidden files.
- **Signals.** The output of `components read`, the refusal of a read, and the
  problems that `components check` prints. No new objective.
- **Dependency rule.** No change, and no new module.
- **Interface.** No field of a record changes. The text of
  [pass-records.md](../design/app-a/pass-records.md) changes for the hidden
  paths, the outline, the prompt, the read records and the checks of the
  packet.

The rules in full:

- **F10.** In an attempt that hides files, the read action gives one sentence
  for a hidden path and for a path that the inventory does not have:
  `The path <path> is not a regular file of the inventory, or this attempt hides it.`
  The action checks the path before the range. The outline does not list a
  hidden file, in `files` or in `skipped`, so that no record of the worker
  names one.
- **F12.** The read action prints the line of the saved record, then the line
  `The ID of the record is <id>. The file has <N> lines.`, then the numbered
  lines.
- **F13.** A problem of a text, or of a list of texts, also says what the value
  has: the number of characters of a text, the number of texts of a list, or
  the number of each text that breaks the rule with its number of characters.
- **F16.** A range that ends after the last line of the file ends at the last
  line. The limits of a read are for the lines that the action read.
- **F11, F14, F15, F17, F18 and the prompt parts of F12, F13 and F16.** The
  manager wrote the text of the prompt.

Checks: the scenarios with `bun run test:behavior`; the unit tests of the read
action, the packet form, the outline and the prompt; the interface tests in
`packages/producer/test/interface/passes`; then `bun run check` and the Docker
suite.

**Outcome (2026-11-24).** The read action, the outline, the check of the packet
and the prompt have the nine corrections. The feature file has 11 scenarios.
For the seeded run the prompt has 7,435 bytes, and 7,712 bytes with 3 hidden
files. With the longest IDs of its unit test and with hidden files it has 7,931
bytes. The limit is 8,192 bytes.

The ticket added these rules:

- **The outline.** The outline does not list a hidden file, in `files` or in
  `skipped`. Before the ticket, `skipped` named each hidden file. The outline
  and the scope list say in `limits` that the attempt hides files.
- **The order of the read checks.** The read action checks the path before the
  range in each attempt. An attempt that hides no file keeps the sentence
  `The path <path> is not a regular file of the inventory.`
- **The hidden step of ticket C6.** Its scenario now has the step "Then the
  read refuses with the sentence of a path that the inventory does not have".
- **What a value has.** A value of a wrong kind gets no added sentence: a list
  where the field must be a text, or a text where the field must be a list.
- **Two more sentences of the prompt.** They come from the review of the
  manager. In double quotes, YAML reads `\t` as a tab and refuses `\d`, and a
  double quote ends the text. So the prompt says how to write a backslash and
  a double quote. The sentence about the limits of a text was not correct for
  the ID of a component, so the prompt also gives that limit.

The ticket found these gaps. They are open:

- **The check of a packet can show a hidden path.** A note or a declaration of
  a hidden path gets its own sentence, and a path selector can select a hidden
  file. Thus a packet that names a path can show that a hidden file has that
  path. The [pass records](../design/app-a/pass-records.md#hidden-paths) say
  so. The prompt tells the worker not to look for a hidden file.
- **A text with a control character.** The check accepts a text that holds a
  tab or a line break. When a worker writes `\t` in double quotes and does not
  follow the new sentence of the prompt, the packet gets a tab, and no check
  finds it.
- **A long problem line.** A list without a maximum, such as `paths`, gets one
  sentence for each text that breaks the rule, all on one line.

`bun run check` passed: 2,049 unit tests, 299 DOM tests, 249 integration tests,
196 scenarios with 3,150 steps, 1,037 interface tests, and the checks of the
cookbook, the dependencies, the unused code and the duplicates. The Docker
suite passed: 1 test and 2 scenarios.

##### C9 Correct the prompt and the check after evaluation E2

The manager added this ticket on 2026-11-24, after
[evaluation E2 on Choom](CR-006-evaluation-E2-choom.md#findings-for-the-prompt-and-the-tools).
It corrects tickets C3 and C8.

- **F22.** A `hides` text has at most 200 characters, and eight of ten reading
  workers wrote longer texts first. One worker kept its first texts: 100 of
  240 were longer than 200 characters, 96% had at most 400 characters and all
  but one had at most 500. The manager proposes a limit of 500 characters for
  a `hides` text. The limit of an entry of `words` stays 200 characters.
- **F23.** The check prints 20 problems and then a number. Give the check an
  option that prints each problem.
- **F24.** The prompt says what the state of a file is in six more cases: a
  cache that lives during one call, a file that one module writes and another
  module reads, a value that a constructor sets one time, a module-level
  object that lives as long as the application, a value that a view keeps with
  `useMemo`, and an object of the caller that the file changes. A file with no
  state gets `null`, not a text.
- **F25.** The paragraph about hidden files says that a hidden file is not in
  the outline and not in the scope list.

The prompt of the two runs of E2 has 7,729 bytes, and 7,931 bytes with the
longest IDs of its unit test. The limit is 8,192 bytes. The text of F24 and
F25 must fit, or the ticket makes other text shorter.

Findings F26 and F27 of the record need a decision of the owner first (see
[Open questions](#open-questions-for-the-owner)). Finding F29 goes to the
guide (ticket D1).

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** [component-pass.feature](../../cookbook/behavior/producer/component-pass.feature)
  gets one new scenario, "The check prints each problem on request". The
  scenario "A note has a text that is too long" uses a text of 530 characters.
- **Signals.** The problems that `components check` prints. No new objective.
- **Dependency rule.** No change, and no new module.
- **Interface.** No field of a record changes. The text of
  [pass-records.md](../design/app-a/pass-records.md) changes for the limit of
  a `hides` text, the option of the check and the prompt.

The rules in full:

- **F22.** An entry of `hides` has 1 to 500 characters. The list has at most
  100 entries, as before. An entry of `words` keeps its limit of 200
  characters.
- **F23.** `components check PACKET --all` prints each problem, and no number
  of other problems. Without the option, the action prints 20 problems and the
  number, as before. `finish` and `verify` do not change.
- **F24, F25 and the prompt parts of F22 and F23.** The manager wrote the text
  of the prompt. Three sentences of the C8 text are shorter, so that the
  prompt stays below its limit.

Checks: the scenarios with `bun run test:behavior`; the unit tests of the
packet form, the packet check and the prompt; the interface tests in
`packages/producer/test/interface/passes`; then `bun run check` and the Docker
suite.

**Outcome (2026-11-25).** The check and the prompt have the four corrections.
An entry of `hides` has at most 500 characters, and
`components check PACKET --all` prints each problem. The feature file has 12
scenarios. For the seeded run the prompt has 7,597 bytes, and 7,911 bytes with
3 hidden files. With the longest IDs of its unit test and with hidden files it
has 8,130 bytes, so 62 bytes of the limit are free. The next addition to the
prompt needs a shorter text in another place, or a decision about the limit.

The ticket set these rules:

- **The option is the second argument.** `components check --all`, and the
  option in another place, get the usage sentence. A packet in a file with the
  name `--all` has the path `./--all`.
- **State.** The state of a file is the data that its code keeps and changes
  between two calls. These are not state: a constant, a fixed table, a value
  that is set one time, a value that lives during one call, a memoized value,
  a file that the code only reads, and an object that another file makes. A
  file that the code writes is its state, also when other code reads it.
- **Three shorter sentences.** The sentences of ticket C8 about the end of a
  range, about the owner of a file that needs no note and about hidden files
  are shorter. Their rules did not change.

The checks ran on the code of tickets C9 and I1 together; the outcome of
ticket I1 has the numbers.

##### C6 A run can hide the declarations of the target

```gherkin
Feature: Read a code base without usage data
  Scenario: The pass hides the component.yaml files of the target
    Given a pass run on a snapshot with three component.yaml files
    And a component pass attempt that hides the files with the pattern **/component.yaml
    When the operator runs components read on a hidden component.yaml file
    Then the read refuses and says that the path is hidden
    And the start record of the attempt lists the three hidden paths
```

**First red** — The first excerpts of Stage 4 include the declarations of the
target. No run shows recovery without them.

**Rules.** The [pass records](../design/app-a/pass-records.md#hidden-paths) give
the setting and its effects.

- **Setting.** `CHOOM_HIDE_PATHS` for `components start` is a JSON list of
  patterns. `start.json` keeps the patterns and the paths that they match. A
  pattern that matches no file is refused, so that a wrong pattern cannot make
  an evaluation worthless.
- **Effects.** `read` refuses a hidden path, and `search` does not search a
  hidden file. The outline skips a hidden source file, the scope list leaves it
  out, and the packet cannot have a note or a declaration of it.
- **Limit.** The component model keeps the hidden paths. Ticket S1 makes a
  discovery gap from them.
- **Scope.** The setting belongs to one attempt of the component pass. The
  tickets of the interface pass and of the comparison decide if their read
  actions use it. `call-graph start` refuses it.

**TDD** — Unit-test the path patterns. Test the refusal in read, search and
outline. Test that the limit is a discovery gap.

**Outcome (2026-11-24).** `components start` reads `CHOOM_HIDE_PATHS`, and
`start.json` keeps the patterns and the hidden paths. `read` refuses a hidden
path. For a search, ripgrep gets one exclusion for each hidden path, and a
second check refuses a record that has a match or a number from a hidden file.
The outline, the scope list, the prompt, the packet check and the component
model follow the rules of the
[pass records](../design/app-a/pass-records.md#hidden-paths). With 3 hidden
files, the prompt of the seeded run has 6,130 bytes.

These parts are open:

- The component model keeps the hidden paths, but no discovery gap exists yet.
  Ticket S1 makes the gap, and tests it.
- An attempt with approximately 20,000 hidden files or more can fail in a
  search, because ripgrep gets one argument for each hidden file.
- Evaluation E1 chooses the patterns for Choom and TraceRelic. The files that
  declare components are not only `component.yaml` files: a dependency rule
  file and an architecture document also name components. On Choom, the first
  hide list did not have the README, the built-in example baseline and the
  test fixtures, which repeat the declarations
  ([finding F9](CR-006-evaluation-E1-choom.md#findings-for-the-prompt-and-the-tools)).

##### C10 The component pass makes the finest division

The owner chose this ticket on 2026-12-02 with the answer to
[open question 6](#open-questions-for-the-owner). The evidence:

- Two runs of evaluation E2 on the same notes made 37 and 31 components. The
  level of a component gave 83 of the 130 pairs of files that differ.
- When each part of a split candidate counts as a group, 64 of the 65 groups
  of one run are inside one component of the other run.
- On bitcoin-metric (evaluation E3), the run missed 17 expected leaks. For 10
  of them, one wide component of a feature holds the two files.
- The rule of step 2 puts each writer, checker and reader of a format in one
  component (finding F19 of E1).

The owner decided two rules:

- **The finest division.** Two behaviors with different reasons to change get
  two components. A split candidate marks a component whose two behaviors
  cannot be divided.
- **The owner of a format and its copies.** The component of a format holds
  the files that define its rule and the files that repeat it. A file that
  only writes, checks or reads the format through that code is not in it.

```gherkin
Feature: Read a code base without usage data
  Scenario: The component prompt says what a component is
    Given a pass run with a component pass attempt
    When the operator runs components collect
    Then the attempt has a prompt that defines a component, gives the four method steps and lists the evidence that the pass cannot use
    And the method gives each behavior its own component, and a split candidate only to two behaviors that share a hidden decision
    And the method puts a format with the files that define or repeat its rule, and not with the files that only call its code
    And the prompt gives the limits of a note text and says what the state of a file is
    And the prompt is at most 8 KiB
```

**First red** — Step 4 of the method marks a split candidate for each second
behavior, and step 2 has no rule for a format.

**TDD** — Unit-test the text of steps 2 and 4, the first sentence of each
step, and the limit of 8 KiB with the longest IDs and with hidden files. Then
run the scenario.

**Rules.** The manager wrote the text. Steps 2 and 4 of the method become:

```text
2. Group the files by the decision that they share. Put two files in one
   component when a change to one hidden decision must change both. The
   component of a format holds the files that define or repeat its rule, and
   not the files that only call its code. Give each component a purpose (one
   behavior) and a grouping reason (the decision that it hides).
4. When the notes show two behaviors with different reasons to change, such
   as different state, external systems or policies, give each its own
   component. Mark a split candidate instead when the two share a hidden
   decision. Do not propose a redesign.
```

Two places get shorter, so that the prompt stays at most 8 KiB:

- The part "Evidence" loses the sentence "Cite a read record for each note of
  a file that you read, for each component and for each part of a split
  candidate." The contract of the packet requires these read records, the
  check refuses a packet without them, and the example shows them.
- The first sentence before the command lines becomes "These commands save
  the records and check the packet."

With the longest IDs of the unit test and with hidden files, the prompt has
8,172 bytes, 20 bytes below the limit. Before the ticket, it had 8,164 bytes.

The four decisions:

- **Behavior.** The scenario "The component prompt says what a component is"
  gets two steps. No new scenario.
- **Signals.** No change.
- **Dependency rule.** No change.
- **Interface.** No record changes. The text of the prompt changes, and the
  [components cookbook](../design/app-a/components-cookbook.md) gives the two
  rules.

The manager made these decisions. The owner can change each of them.

- **A split candidate is for a shared hidden decision.** Step 2 keeps the
  files of one hidden decision in one component. So two behaviors that share
  such a decision cannot be divided without a redesign: they get a split
  candidate.
- **A split candidate cannot divide one file.** The answer of the owner gave
  one file with two behaviors as an example. But a part of a split candidate
  names files (finding F26 of E2). So the rule of the packet stays: a file
  with parts of two components gets an unknown owner, and the reason names
  the two components.
- **The test of a second behavior does not change**: different reasons to
  change, such as different state, external systems or policies.
- **A copy of the rule of a format can be in another package.** It then
  joins a component across packages. Open question 8 stays open, and this
  rule gives it one more case.
- **The interface prompt does not change.** Its rule "A split candidate does
  not change a class" stays (finding F31 of E4).
- **The prompts of the interface pass and of the leak review keep their
  command text.** This ticket changes only the component pass.
- **The seeded repository keeps its split candidate Reporting.** It is a
  reviewed packet that tests the form. With the rule of this ticket, a worker
  makes two components of it: the PDF format and the mail service are not one
  hidden decision.

The manager proposes an evaluation after this ticket: a grouping worker runs
two times on the saved notes of evaluation E2, and the manager compares the
level of the two runs with the 37 and 31 components of E2.

**Outcome (2026-12-02).** Steps 2 and 4 of the prompt have the two rules of
the owner. In the review, the manager changed one phrase of step 4 to "Mark a
split candidate instead when the two share a hidden decision". The word
"instead" says that two such behaviors stay one component. The text of the
rules above has this phrase. With the longest IDs of the unit test and with
hidden files, the prompt has 8,172 bytes. No run has used the new prompt yet:
the proposed evaluation measures its effect on the level.

`bun run check` ran on the code of ticket C10. Lint, 2,292 unit tests, 299 DOM
tests, 119 integration tests, 160 scenarios with 1,616 steps, the cookbook
check, the contracts and the type check passed. Of the 1,080 interface tests,
1,079 passed. One test of the Stage 1 settings stopped at its limit of 5
seconds, while other work on the machine raised the load average from 5 to
50. Its file then passed alone: 5 tests. The checks of the dependencies, the
unused code and the duplicates (0 clones) passed too.

### I. Interface pass

`interfaces collect` saves the **surface inventory**. For each component, the
inventory lists each member that code outside the component can name. A member
is one of these:

- an exported function, class, constant or type of an owned file;
- a public method or property of an exported class or object.

The inventory gives each member one time, with its declaration range, its
literal signature and each export route. The inventory holds no usage data.

**Core text of the prompt.** The interface prompt starts from this text.

```text
For each component, decide which members other components can use.

The surface inventory lists each member that code outside the component can
name. Classify each member:
- public: another component needs it to use the behavior in the purpose of
  the component.
- internal: it shows how the component does its work, such as a helper, a
  storage format or an intermediate step.
- unknown: the code and the documents do not let you decide. Give the reason.

Decide from the purpose of the component, its hidden decisions, its
declarations and its documents. Do not decide from who calls the member. You
do not have that information in this pass, and you must not collect it.
Read the declaration of each member that you mark public. Do not write a
signature: the tool supplies it.
The public list is complete. After this pass, the report shows a use of any
other member from outside the component as a leak against this proposed
interface.
```

#### Tickets

##### I1 The inventory lists each member that outside code can name

```gherkin
Feature: List the surface of a component
  Scenario: A barrel exports a class again
    Given Billing owns invoice.ts, which exports class InvoiceStore with the methods save and rawRows and a private method flush
    And Billing owns index.ts, which exports everything of invoice.ts again
    When interfaces collect saves the surface inventory
    Then Billing has the members InvoiceStore, InvoiceStore.save and InvoiceStore.rawRows, each one time, with both export routes
    And flush is not a member
```

**First red** — The `exports` action lists one file on request. It does not
expand `export *` and does not list class members.

**TDD** — Unit-test export resolution through `export *`, renamed exports and
default exports with the type checker of the snapshot project. Unit-test class,
interface and object members and the literal signature. Interface-test a
component that has files in two folders.

**Rules.** `interfaces` is the command of pass 3. `interfaces start` makes the
attempt. It refuses a run that has no published component pass. It also
refuses `CHOOM_HIDE_PATHS`: the attempt hides the files that the component pass
hid. `interfaces collect` saves `surface.json`. The
[pass records](../design/app-a/pass-records.md#surface-inventory) give the
files that the inventory reads, the rules of a member, of an export route and
of a signature, and the fields. The scenario is in
[interface-pass.feature](../../cookbook/behavior/producer/interface-pass.feature).
The feature also has a scenario for a run without a published component pass.

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** The new feature file has two scenarios: "A barrel exports a
  class again" and "The interface pass needs the published components".
- **Signals.** The lines that `interfaces start` and `interfaces collect`
  print, and their refusals. No new objective.
- **Dependency rule.** No new rule in this ticket. The modules of the interface
  pass import no call graph module, so that the rule of ticket C4 can pass.
  The code that names a declaration moves from the call graph module to a
  module that both passes use.
- **Interface.** The new record `SurfaceInventory` in
  [producer-pass-records.tsp](../../cookbook/interfaces/producer-pass-records.tsp),
  with its description in the pass records. The command table gets
  `interfaces`. The start record does not change.

The manager made these decisions for the rules of a member:

- **One identity in two passes.** A member has the `path`, the `symbol` and the
  `member` of the target of a call graph edge. So the inventory lists each
  declaration that an edge can name: also a member of an interface, of an
  enum, of an object type and of a namespace. Ticket I2 decides how the
  classification of a declaration applies to the members that it holds.
- **Protected members are members.** A subclass in another component can name
  them. Private members are not members.
- **A test file has no members.** The interface of a component is in its other
  files.
- **A route stays in the component.** A file of another component that exports
  a member again uses the member. That is usage data, which this pass does not
  have.

**Outcome (2026-11-25).** `interfaces start` and `interfaces collect` follow
the rules. For the seeded repository, `collect` saves an inventory with 24
members of 4 components, and each member of Billing has both export routes.
One new module, [snapshot-declarations.ts](../../packages/producer/src/snapshot-declarations.ts),
gives the identity of a declaration to the call graph and to the inventory. A
test makes both records for the seeded repository and finds the member of each
edge. No module of the interface pass imports a call graph module, also not
through another module.

The ticket set these rules, which the pass records describe:

- **Object types in a union.** The members of each object type of a union or of
  an intersection are members, and one name of two object types is one member.
  The manager added this rule in the review, because a union of object types
  is the usual form of a value with several cases.
- **Types that hold no member.** An array, a type with type arguments, a
  function type and the type of a parameter property hold no member.
- **Several declarations of one member.** The member is `protected` or `static`
  only when each of its declarations is.
- **Routes.** A test file of the component is not a route. A name that
  `export * as` gives, and a CommonJS export, give no route.
- **Default exports.** An object or a class that is the value of a default
  export holds members, such as `default.load`.

**Measurement on Choom.** The manager made the inventory for the snapshot of
evaluation E2, with the components of its two runs, and compared it with the
call graph of the measurement of ticket G5. The call graph has 16,618 edges.

| Measure | Components of run A | Components of run B |
| --- | ---: | ---: |
| Components | 37 | 31 |
| Files that the inventory read | 175 | 177 |
| Members | 2,136 | 1,771 |
| Members that are top-level declarations | 829 | 740 |
| Members with more than one export route | 4 | 4 |
| Size of the record | 1.5 MB | 1.2 MB |
| Time of the builder | 0.8 s | 0.8 s |
| Edges from one component to another, without test files | 3,264 | 2,427 |
| Of these, to a member | 3,183 (97.5%) | 2,324 (95.8%) |
| To a declaration that a member holds | 43 | 65 |
| To a declaration without an export route | 38 | 38 |

Run B has fewer members, because it gave the generated contract types of the
baseline model an unknown owner. A file without an owner has no members.

The ticket found these facts for the later tickets:

- **Ticket I2, the number of members.** 1,234 of the 2,136 members are
  properties, most of them fields of a type. The classification must not need
  one statement for each field. Ticket I2 decides the rule, such as: a
  declaration that a member holds takes the class of that member, unless the
  packet says more.
- **Ticket L1, an edge to a declaration that is not a member.** 43 to 65 edges
  go to a declaration that a member holds: a member of a value that a function
  returns, or of a type in an array or in type arguments. Such an edge can
  count for the nearest member of its path. Then 98.4% to 98.8% of the edges
  have a member. The other 38 edges go to two declarations without an export
  route, which an exported type uses, such as
  `Checking = Pick<Query, 'ts' | 'checker'>`. Ticket L1 decides how these
  count.
- **Routes in a repository without barrels.** Only 4 members of Choom have two
  routes. The routes carry more information in a repository with barrel
  files, such as the seeded repository.
- **One name for two declarations in the call graph.** The call graph names a
  member of the return type of a method under the class, because a method adds
  no name to the path. Such a name can equal the name of a real member of the
  class. The inventory lists only the real member.

`bun run check` passed on the code of tickets C9 and I1: 2,090 unit tests, 299
DOM tests, 249 integration tests, 199 scenarios with 3,229 steps, 1,083
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

##### I2 The classification is complete

```gherkin
Feature: Publish a complete interface
  Scenario: The classification leaves a member out
    Given a surface inventory with five members of Billing and a classification of four
    When interfaces check reads the packet
    Then the check refuses and names the member that has no classification
```

**First red** — `publicAccess` is a free list. No check compares it with the
exports.

**TDD** — Unit-test a missing member, a repeated member and a member that the
inventory does not have. Test that each public member is in one interface
entry, and that `publicAccess` equals the public members.

**Rules.** `interfaces collect` also saves `review-prompt.md`, the prompt of the
worker. The worker reads source with `interfaces read` and searches text with
`interfaces search`, as in the component pass. The worker writes one packet:
the classification of the members, and the interface of each component.
`interfaces check PACKET [--all]` checks the packet. The
[pass records](../design/app-a/pass-records.md#interface-packet) give the
fields of the packet and the six checks. The manager wrote the text of the
prompt. The scenarios are in
[interface-pass.feature](../../cookbook/behavior/producer/interface-pass.feature).

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** Four new scenarios: the prompt, a complete classification, a
  member without a classification, and a public member without an entry.
- **Signals.** The lines that `interfaces collect`, `read`, `search` and
  `check` print, and the problems of the check. No new objective.
- **Dependency rule.** No new rule. The modules of the interface pass import no
  call graph module.
- **Interface.** The new contract `InterfacePacket` in
  [producer-pass-records.tsp](../../cookbook/interfaces/producer-pass-records.tsp).
  The pass records describe the prompt, the packet and the checks.

The manager made these decisions for the packet:

- **A class for each top-level member.** The inventory of Choom has 2,136
  members, and 1,234 of them are properties. So only a top-level member needs
  an entry of the classification. A member that another member holds has the
  class of that member, unless it has an entry of its own.
- **One entry for several members.** An entry of the classification gives one
  class and one reason to a list of members.
- **One interface for each component.** The goal names the public interface of
  a component, and the fixed files of ticket W2 have one interface for each
  component. The packet has no `publicAccess` list. The public members are the
  members in an entry with the class `public`, and the interface has one entry
  for each of them. The tool makes `publicAccess` from the entries when it
  saves the model (ticket I4), so the two lists cannot differ.
- **The read actions come with this ticket.** The prompt tells the worker to
  read the declaration of each public member. Ticket I4 adds the read
  references of the packet and the rule of the read range.

**Outcome (2026-11-25).** `interfaces collect` saves the prompt. The worker can
read and search in the attempt of the interface pass, and `interfaces check`
makes the six checks. The reviewed packet of the seeded repository has 17
members in its classification and 14 entries in 4 interfaces. The check gives
a class to each of the 24 members: 19 are public and 5 are internal. For the
facts of its unit test the prompt has 5,993 bytes, and 6,316 bytes with 3
hidden files.

The ticket set these rules:

- **Shared packet code.** Three new modules hold the code that the checks of
  the two packets share: the list of problems, the rules of a field, and the
  read of a packet file. No expected result of the component pass changed.
- **A second generated file.** With the contract of the packet, the generated
  contract file of the producer was longer than the 500 lines that the lint
  rules permit. The generator now writes the records of the pass workflow to
  `generated/pass-records.ts`, and `generated/contracts.ts` exports them
  again. The generated files of the baseline model have the same division.
- **A member in two entries.** It is a problem of check 2. For checks 5 and 6
  it is public when one of its entries has the class `public`.
- **Two problems for one error.** The scenario of a member without a
  classification prints two problems: the member has no classification, and
  the interface has an entry for a member that no entry marks public.

The manager made packets for the inventory of Choom with a script. With the
829 top-level members in the classification, the check gave a class to each of
the 2,136 members in approximately 30 ms.

The ticket leaves two points for ticket I4. `interfaces check` does not
compare the component model that `surface.json` names with `run.yaml`. The
check finds the member that holds a member by the dots of its path, so a
member name that contains a dot can give a wrong class.

##### I3 A signature comes from the inventory

```gherkin
Feature: Publish a complete interface
  Scenario: A public entry changes the signature
    Given the inventory records "save(invoice: Invoice): Promise<void>"
    And the packet documents save with a different return type
    When interfaces check reads the packet
    Then the check refuses and shows both texts
```

**First red** — Only the prompt compares the signature text with the source.

**TDD** — Unit-test equal text, changed text and a signature on a member that
is not a function.

**Rules.** An entry of an interface can have the optional field `signature`.
The worker does not have to write it, because the tool takes the signature
from the inventory. A `signature` in the packet must equal a signature of the
member in the inventory, with each run of white space as one space. Check 7 of
the [interface packet](../design/app-a/pass-records.md#the-checks-of-the-interface-packet)
has the two sentences. The prompt does not change: it tells the worker to write
no signature.

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** One new scenario in
  [interface-pass.feature](../../cookbook/behavior/producer/interface-pass.feature):
  "A public entry changes the signature".
- **Signals.** The problems that `interfaces check` prints. No new objective.
- **Dependency rule.** No change, and no new module.
- **Interface.** The optional field `signature` of `InterfacePacketEntry`, and
  the text of the pass records.

**Outcome (2026-11-25).** Check 7 compares a `signature` of an entry with the
signatures of its member in the inventory. The reviewed packet of the seeded
repository passes with the correct signature in each of its 10 entries of a
function or a method, and a changed return type of `InvoiceStore.save` is a
problem that shows both texts.

The ticket set these rules:

- **Check 7 reads each interface of a component of the inventory**, also a
  second interface of one component, which checks 5 and 6 leave out.
- **Equal signatures count one time.** A member with two declarations that
  have the same signature text has one signature in the sentence.
- **The prompt has no rule for the field.** The worker of the ticket added one
  sentence to the prompt, as the first rules said. The manager removed it in
  the review: the prompt already tells the worker to write no signature, and
  a second sentence about how to write one can contradict it.
- **A damaged inventory.** `interfaces check` refuses a `surface.json` whose
  member has declarations of a wrong form.

`bun run check` passed on the code of tickets I2 and I3: 2,244 unit tests, 299
DOM tests, 249 integration tests, 204 scenarios with 3,359 steps, 1,120
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

##### I4 The worker reads each public member

```gherkin
Feature: Publish a complete interface
  Scenario: A member is public without a read range
    Given a packet that marks createInvoice public and cites no read range that holds its declaration
    When interfaces check reads the packet
    Then the check refuses and names the member
```

**First red** — After I2, a complete classification can still mark a member
public that nobody read.

**TDD** — Unit-test the range rule for a function, a method and a divided file.
Test that `interfaces finish` saves the freeze digests and that a changed frozen
record stops the next action.

**Rules.** An entry of the classification with the class `public` cites read
records of the attempt that hold each line of each declaration of its members.
`interfaces finish FOLDER` publishes the interface pass: it saves the packet,
the response, the call record, `interface-model.json` and `freeze.json`, and
writes `run.yaml` last. `interfaces verify` checks the published pass. The
[pass records](../design/app-a/pass-records.md#interface-model) give the
checks of `finish` and `verify`, the fields of the interface model and of the
freeze record, and the check of the frozen model that each later action makes.
The manager wrote the new text of the prompt. The scenarios are in
[interface-pass.feature](../../cookbook/behavior/producer/interface-pass.feature).

The owner chose this ticket on 2026-11-25. The four decisions:

- **Behavior.** Three new scenarios: a public member without a read range, the
  publication with the freeze, and a record of the model that changes after
  the freeze.
- **Signals.** The lines that `interfaces finish` and `interfaces verify`
  print, the new problems of the check, and the sentence of a changed frozen
  record. No new objective.
- **Dependency rule.** No new rule. The check of the frozen model is in one
  module that each later pass can use, and that imports no call graph module.
- **Interface.** The optional field `readRefs` of an entry of the
  classification. The new records `InterfaceModel` and `ModelFreeze`. The keys
  `interfaces` in `progress` and in `passes` of the run manifest. The generated
  contracts of the producer now have a third file for the records of the call
  graph.

The manager made these decisions:

- **The read range is on the entry of the classification.** The read records of
  an entry hold the declarations of each of its members. Two read records can
  hold one declaration together, because a declaration can be longer than the
  300 lines of one read. A member that is public only from the member that
  holds it needs no range of its own: the declaration of that member holds it.
- **Three frozen records.** The component model has the components, the code
  mapping and the split candidates. The interface model has the classification
  and the interfaces. The surface inventory has the members that the
  classification names. The freeze record has the SHA-256 of each.
- **The interface model has the form of the fixed files of ticket W2.** The
  tool makes the ID and the name of an interface, `publicAccess`, and the ID,
  the name, the kind and the signature of an entry. The model also gives each
  member of the inventory its class, so the comparison does not find the class
  of a member again.

**Outcome (2026-11-25).** `interfaces check` has two new checks. Check 8: each
read reference of an entry of the classification names a read record of the
attempt. Check 9: the read records of a public entry hold each line of each
declaration of its members. `interfaces finish` publishes the interface pass
and freezes the model, and `interfaces verify` checks the published pass. On
the seeded repository, the reviewed packet passes after a read of the
declaration of each of its 14 public members, and `finish` prints this line:

```text
Published the interface pass of interfaces-001: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries. The model is frozen. Run interfaces verify.
```

The prompt has 6,325 bytes, and 6,648 bytes for an attempt with hidden files.
The limit is 8,192 bytes.

The ticket set these rules:

- **The problems of check 8 come before the problems of check 9.** A read
  reference that is not a read record holds no line, so one wrong reference
  can give a problem of each check.
- **A `readRefs` that breaks the form gets only the problem of the form.** A
  public entry with an empty list gets no second problem from check 9.
- **The ID of an entry.** A capital letter after a lowercase letter or a digit
  starts a word: `InvoiceStore.save` gives `invoice-store-save`, and
  `HTTPServer` gives `httpserver`. A name without a letter or a digit gives
  `entry`.
- **The kind of a member with more than one declaration.** The kind is
  `function` when one of its declarations has a signature. Else it is `type`
  when one of them is a class, an interface, a type, an enum or a namespace.
  Else it is `data`.
- **The check of the frozen model is one module.**
  [frozen-model.ts](../../packages/producer/src/frozen-model.ts) imports no
  module of the interface pass and no call graph module, so each later pass
  can use it.
- **Both LLM passes read the review folder in the same way.** The code that
  reads the review folder moved from the component pass to the publication
  module.
- **The generated contracts of the producer have three files.** The records
  of the call graph got their own file, so that each generated file stays
  below the limit of 500 code lines. The first form had a cycle between two of
  the files, and the dependency check refused it. The manager corrected the
  generator: the contract file gives the call graph records again, and that
  file gives the pass records again.

One limit stays. A member path has a dot between its names. A member whose own
name has a dot, such as a property with a quoted name, can get the class of a
wrong holder.

The check results of this ticket are with
[ticket G6](#g6-the-run-names-its-call-graph).

##### I5 Correct the prompt and the search action after evaluation E4

The manager added this ticket on 2026-11-26, after
[evaluation E4](CR-006-evaluation-E4-choom.md), and the owner chose it on
2026-11-27.

```gherkin
Feature: List the surface of a component and publish a complete interface
  Scenario: The interface prompt says how to classify a member
    Given a pass run with a published component pass
    When the operator runs interfaces collect
    Then the attempt has a prompt that defines the classes public, internal and unknown and forbids a decision from the callers
    And the prompt gives the rules of a shared helper, of a type of a public member, of an export for a test and of a command
    And the prompt says what the worker does with a use that it sees without a search
    And the interface prompt is at most 8 KiB

Feature: Find the components of a snapshot
  Scenario: A text search becomes a saved record
    Given a pass run with a component pass attempt
    When the operator runs components search formatLine
    Then the attempt has a search record with the query, the matches and their files
    And the command prints the ID of the record and each match of the record
```

**First red** — In E4, 13 general helpers gave 59 of the 65 leak groups,
because the prompt names a helper as an example of an internal member. The
prompt has no rule for five kinds of member that the workers reported. The
search action prints no match, so five workers opened the saved record with a
script.

**TDD** — Test each new rule by the text of the prompt, and test the size of
the largest prompt. Unit-test the lines of the search action: no match, one
match, a long line, and a record that does not hold each matching line.

**Rules.** The prompt of the interface pass gets seven rules after its four
steps, and its evidence part gets two rules: a test file of the component is
a document, and a use that the worker sees without a search is not the reason
of a class. The [pass records](../design/app-a/pass-records.md#interface-prompt)
give the rules. The manager wrote the new text. The `search` action of each
pass command prints the ID of the record and each match of the record
([search records](../design/app-a/pass-records.md#search-records)).

The four decisions:

- **Behavior.** Two scenarios get new steps: the interface prompt, and the
  text search of the component pass.
- **Signals.** The lines that the search action prints. `interfaces collect`
  already prints the size of the prompt. No new objective.
- **Dependency rule.** No change.
- **Interface.** No record changes. The text of the prompt and the output of
  one action change.

The owner decided two open questions with this ticket, as the manager
recommended:

- **Question 9, for the interface pass.** A member is public when a comment
  of its file or the note of its file says that other components use it, also
  when it is a helper. The owner of a helper file in the component pass stays
  an open question.
- **Question 10.** A worker can read a test file of its own component as a
  document, and no test file of another component. A worker does not give a
  use that it sees without a search as the reason of a class.

The manager made these decisions:

- **Three rules are the choices of the workers of E4.** A type that the
  declaration of a public member names is public. A member that a file
  exports only for its tests is internal. A component that other components
  start only as a command has no public member. The workers decided each case
  in the same way without a rule, and the usage data supports the third rule:
  eight of the nine components without an interface have no leak group from
  production code.
- **A split candidate does not change a class.** The interface pass works on
  the components of the frozen component model. Open question 6 decides the
  level of a component in the component pass.
- **Two possible classes give `unknown`.** No worker of E4 used the class
  `unknown` for one of 829 members, and each worker named hard decisions. The
  design keeps a fact without support unknown.
- **The search action prints at most 240 characters of a line.** The record
  has the line up to its own limit of 4,096 code units.
- **The component prompt does not change.** It is near its size limit. The
  rule for the owner of a test file (finding F37) is a separate proposal.
- **The second interface run measures the corrections** (open question 11).

**Outcome (2026-11-27).** The prompt of the interface pass has the new text,
and the text of the tool is equal to the text of the manager. It has 7,445
bytes, and 7,768 bytes for an attempt with hidden files. The text of ticket
I4 had 6,325 and 6,648 bytes. The largest case of the size test has 7,973
bytes, which is 219 bytes below the limit. The `search` action of each pass
command prints the ID of the record and each match of the record. The manager
wrote the example of `components search formatLine` in the pass records by
hand, and it is equal to the output of the tool.

The ticket set these rules:

- **A character of the limit of 240 is a code point**, as in the check of a
  packet. The action does not divide a pair of UTF-16 code units.
- **The numbers of the search lines have no thousands separator**, as the
  other lines of the read and the search action.
- **Only the number of matching lines decides the singular** of the second
  line.
- **The action prints the text of a match as the record has it.** The text
  has no line feed. A carriage return can stay in a printed line, for a file
  that ends its lines with a carriage return only.

The ticket does not show the effect of the new rules on a real run. The
second interface run measures it.

`bun run check` passed on the code of ticket I5: 2,464 unit tests, 299 DOM
tests, 249 integration tests, 219 scenarios with 4,025 steps, 1,292 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

##### I6 Correct three rules of the prompt after evaluation E5

The manager added this ticket on 2026-11-27, after
[evaluation E5](CR-006-evaluation-E5-choom.md), and the owner chose it on the
same day.

```gherkin
Feature: List the surface of a component and publish a complete interface
  Scenario: The interface prompt says how to classify a member
    Given a pass run with a published component pass
    When the operator runs interfaces collect
    Then the attempt has a prompt that defines the classes public, internal and unknown and forbids a decision from the callers
    And the prompt gives the rules of a shared helper, of a type of a public member, of an export for a test and of a command
    And the prompt says that a missing comment about other components is not a reason for the class internal
    And the prompt says what the worker does with a use that it sees without a search
    And the interface prompt is at most 8 KiB
```

**First red** — In E5, 43 members moved from public to internal without a
rule, and eight of their twelve reasons say that no comment names a user in
another component. The type rule made 23 members public that no other
component uses. The prompt names only a use that agrees with a class.

**TDD** — Test each changed rule by the text of the prompt, and test the size
of the largest prompt.

**Rules.** Three rules of the prompt change, and two get shorter text. The
[pass records](../design/app-a/pass-records.md#interface-prompt) give the
rules. The manager wrote the new text.

The four decisions:

- **Behavior.** The scenario of the prompt gets one step: a missing comment
  about other components is not a reason for the class internal.
- **Signals.** No change. `interfaces collect` prints the size of the prompt.
- **Dependency rule.** No change.
- **Interface.** No record changes. The text of the prompt changes.

The manager made these decisions:

- **The rule of a shared helper works in one direction** (finding F42). A
  comment about other components makes a member public. Without such a
  comment, the worker decides from the purpose.
- **The type rule does not apply in turn** (finding F43). A type that a
  public member names in its signature or its fields is public. A type that
  is public only by this rule does not make other types public. A worker can
  still mark such a type public for another reason. The rule reads the
  signature of a function, and not its body.
- **The rule of a command is a rule of a file** (finding F48). Two workers
  asked how the rule applies to a component with command files and library
  files. A file that other components start only as a command has no public
  member.
- **A use that disagrees with a class** (finding F46). The worker keeps the
  class and says so in its last message, as two workers of E5 did.
- **Two rules have shorter text**, so that the prompt stays below its limit:
  the rule of a split candidate, and the rule of a JavaScript file with a
  declaration file. Their meaning does not change.
- **No new evaluation in this ticket.** The effect on a real run is not
  measured. The next run of the interface pass shows it.

**Outcome (2026-11-27).** The prompt of the interface pass has the new text,
and the text of the tool is equal to the text of the manager. It has 7,599
bytes, and 7,922 bytes for an attempt with hidden files, which is 154 bytes
more than the text of ticket I5. The largest case of the size test has 8,127
bytes, 65 bytes below the limit of 8,192. The next change of this prompt must
remove text, or the limit must change.

The scenario of the prompt checks the new sentence at its place: the rule of
a shared helper ends with it. The unit tests check each changed rule, and
that the type rule no longer names the declaration of a member, which has
the body of a function.

`bun run check` passed on the code of ticket I6: 2,468 unit tests, 299 DOM
tests, 249 integration tests, 219 scenarios with 4,026 steps, 1,292 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

### G. Call graph

`call-graph collect` reads each JavaScript and TypeScript file of the inventory
with the type checker. It makes one program for each compiler group of the
[settings record](../../packages/producer/src/compiler-settings.ts). No LLM
takes part. An edge has:

- the caller: file, enclosing declaration such as `OrderService.place`, and the
  site range;
- the target: file, symbol and member such as `InvoiceStore.save`;
- the kind (`call`, `new`, `value`, `type`, `jsx`), the written import path and
  the compiler group.

A call site that the tool cannot bind stays in an unbound list with a reason.
The record counts, for each file, the call sites that are bound, the call sites
whose target is outside the snapshot, and the unbound call sites. It also lists
the module names that do not resolve and the files that the call graph did not
read. The call graph is static. It does not see a call through an untyped value,
a computed member, a callback registry or a message channel. So the leak list is
a lower limit.

#### Tickets

##### G1 An edge names the calling declaration and the target

```gherkin
Feature: Make the call graph
  Scenario: A method calls a function of another file through a barrel
    Given a pass run where OrderService.place in orders.ts calls createInvoice through the Billing barrel
    When the operator runs call-graph collect
    Then one edge goes from OrderService.place to createInvoice in invoice.ts
    And the edge records the call site, the written import path and the kind call
```

**First red** — The saved graph has file edges. A references record gives a path
and a range without the calling declaration.

**Rules.** `call-graph start` makes the attempt, and `call-graph collect` saves
`call-graph.json`. The [pass records](../design/app-a/pass-records.md#call-graph)
give the fields. G1 makes an edge for each use of a top-level declaration of
another file of the snapshot. G2 adds the members, G3 the unbound sites and the
coverage, and G4 the library types. Ticket C4 adds the gate of the independence
rules. Until C4, `call-graph start` needs only a pass run that completed
Stage 1. The scenario is in
[call-graph.feature](../../cookbook/behavior/producer/call-graph.feature).

**TDD** — Unit-test named, default, namespace and renamed imports, export
chains, `new`, JSX and type references. For the caller, reuse `sourceContext` of
[resource-access-calls.ts](../../packages/producer/src/resource-access-calls.ts).
For the target, reuse the alias rules of
[snapshot-references.ts](../../packages/producer/src/snapshot-references.ts).
Interface-test the record over two compiler groups.

##### G2 A call on an instance binds to its method

```gherkin
Feature: Make the call graph
  Scenario: A call on an instance goes to the method
    Given a pass run where OrderService.place makes an InvoiceStore and calls save on it
    When the operator runs call-graph collect
    Then the call store.save has an edge to the member save of InvoiceStore
    And the call on the awaited result of loadStore has an edge to the same member
```

**First red** — G1 makes an edge only to a top-level declaration. The type
checker already binds the name in `store.save()` to the method, but the builder
drops the member.

**Rules.** `to.member` names the member, such as `save` for `InvoiceStore.save`.
For a member of a value, such as `store.save()`, `writtenPath` is null, because
no import gives the member. For a member of an imported name, such as
`InvoiceStore.open()`, `writtenPath` is the module name of that import. The
[pass records](../design/app-a/pass-records.md#call-graph) give the forms of a
member use and the member uses that have no edge.

**TDD** — Unit-test a constructor result, a declared return type and a typed
parameter. For a value with an interface type, the edge goes to the member of
the interface. Test an awaited value: `orders.ts` awaits `loadStore()` and calls
`save` on the result, and the call binds to `InvoiceStore.save`.

##### G3 An unbound site stays visible

```gherkin
Feature: Make the call graph
  Scenario: A computed call has no known target
    Given a pass run where the function run in plugins.ts calls a handler through handlers[name]
    When the operator runs call-graph collect
    Then the unbound list has the call site handlers[name] with the reason computed-member
    And the coverage of plugins.ts counts one call site and one unbound call site
```

**First red** — No record of the whole scope lists the call sites that have no
target.

**Rules.** The [pass records](../design/app-a/pass-records.md#call-sites-and-coverage)
give the forms of a call site, the classes, the reasons and the fields.

- **Coverage.** Each call site of a file is in one class. `bound`: the type
  checker binds the callee to a declaration of the snapshot. `outside`: the
  target is outside the snapshot. `unbound`: the type checker cannot bind the
  callee, and the target can be in the snapshot.
- **Reasons.** An unbound call site has one reason: `computed-member`,
  `computed-callee`, `untyped-value`, `unresolved-type`, `unknown-member` or
  `unresolved-import`. The record lists the first 2,000 sites of each reason
  and counts all of them.
- **Modules.** The record lists each module name that does not resolve to a
  file, with its kind. A name of a package of the snapshot that does not
  resolve is not an external package.
- **Limits of size.** The record holds the first 100,000 edges and counts the
  others.
- **Files.** The record lists each file that the call graph did not read.
  `collect` does not stop for a file that is not UTF-8 text.

**TDD** — Unit-test the reasons: computed member, untyped value, import that
does not resolve. Count a target outside the snapshot; do not list it. Test the
size limit and the count of omitted edges. A file that is not source but that
the compiler reads, such as a `package.json` that is not UTF-8 text, stops
`collect` today. Make it a limit of the record. Save in the ticket record the
share of bound call sites for the TraceRelic snapshot and the Choom snapshot.

G2 found these facts for G3. A computed call, such as `handlers[name]()`, has no
name site, so G3 finds a computed element access as its own form of site. Each
name at a site is one edge, so `InvoiceStore.open()` has two edges: G3 counts the
call sites from the call expressions, not from the edges. The sites that the
type checker binds but that have no edge are not unbound: a declaration of the
same file, a declaration of a library or a package, and a member that no
top-level declaration holds.

**Outcome (2026-11-24).** `call-graph collect` saves the coverage, the unbound
call sites, the module names that do not resolve and the files that it did not
read, and it prints the numbers of call sites and of unbound call sites. The
measurement ran the builder on the saved snapshots of two six-stage runs:
TraceRelic `run-003` and Choom `run-007`.

| Snapshot | Files | Edges | Call sites | Bound | Outside | Unbound |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TraceRelic `snapshot-003` | 64 | 1,134 | 1,803 | 658 (36.5%) | 996 (55.2%) | 149 (8.3%) |
| Choom `snapshot-007` | 527 | 12,966 | 46,756 | 15,667 (33.5%) | 20,789 (44.5%) | 10,300 (22.0%) |

The call graph knows the target of a call site that is bound or outside: 91.7%
of the call sites of TraceRelic and 78.0% of the call sites of Choom.

| Reason of an unbound call site | TraceRelic | Choom |
| --- | ---: | ---: |
| `unresolved-type` | 97 | 9,491 |
| `untyped-value` | 40 | 420 |
| `computed-callee` | 0 | 270 |
| `unresolved-import` | 0 | 96 |
| `unknown-member` | 11 | 22 |
| `computed-member` | 1 | 1 |

The measurement found these facts:

- Most unbound call sites have the reason `unresolved-type`. A snapshot holds
  no `node_modules`, so a value whose type comes from a package has no type. An
  example is `expect(value).toBe(1)` in a test. In the files of Choom outside
  the test folders, 1,534 of 12,469 call sites are unbound (12.3%).
- A package of the snapshot does not resolve by its name. In Choom, 178 imports
  of `@choom/baseline-model` do not resolve, and the 96 call sites with the
  reason `unresolved-import` are calls of that package. In TraceRelic, 3
  imports of `@tracerelic/shared` do not resolve. The call graph has no edge
  across such a package border. Ticket G5 is new for this limit.
- The record of Choom has 9.5 MB, and the builder makes it in 3 seconds. The
  limit of 100,000 edges is approximately 8 times the edges of Choom.
- The record holds 2,000 of the 9,491 `unresolved-type` sites of Choom, and
  each site of the other reasons.

Tickets L4 and S3 take their numbers from `coverage` and `unboundCounts`. The
report of S3 states the share of call sites with a known target, and the number
of unbound call sites for each reason.

##### G4 The standard library types come from the trusted tool

**Closed by G1 (2026-11-23).** The expected first red was wrong. ts-morph serves
its own copy of the TypeScript library files to the snapshot project, so
`Promise` has its type and an awaited value keeps its type. The `tool` of the
call graph already has the SHA-256 of the ts-morph module that holds the library
files, and `limits` says which library the type checker loads. No change is
necessary. Ticket G2 tests the awaited value, and ticket G3 measures the share
of bound call sites.

##### G5 A package of the snapshot resolves by its name

The manager added this ticket on 2026-11-24, after the measurement of ticket G3.
The owner chose it on the same day.

```gherkin
Feature: Make the call graph
  Scenario: A file imports a workspace package by the name of the package
    Given a pass run on a workspace where the package app imports priceOf from the package model by its name
    When the operator runs call-graph collect
    Then one edge goes from the caller in app to priceOf in the source file of model
    And the name of the package model is not in the list of module names that do not resolve
```

**First red** — Ticket G3 measured it. A snapshot holds no `node_modules`, so
the type checker does not find a package of the snapshot by its name. In the
Choom snapshot, 178 imports of `@choom/baseline-model` do not resolve. Thus the
call graph has no edge from the producer or the application to the shared
model, and the comparison of pass 5 cannot find a leak across that border.

**Rules.** The type checker of the call graph finds a workspace member by its
name, as through a link in `node_modules`. A workspace member is a folder with a
named `package.json` that matches a workspace pattern of a `package.json` or of
a `pnpm-workspace.yaml` of the snapshot. TypeScript then reads the `exports`,
`types` and `main` fields of the `package.json` of the member. The
[pass records](../design/app-a/pass-records.md#packages-of-the-snapshot) give
the rules, and the record lists the links in `packages`.

Only a workspace member gets a link. A link for each named `package.json` of the
snapshot would be wrong for a test fixture that has the name of an external
package. An entry point can name build output that the snapshot does not hold.
Then the name does not resolve, and it stays in `unresolvedModules`. Two members
of one workspace with the same name get no link.

**TDD** — Unit-test a package whose `exports` name source files, a subpath such
as `model/contracts`, a name with a scope, an entry point that the snapshot
does not hold, and two packages with one name. Measure the Choom snapshot
again. Save the number of edges, the number of call sites with the reason
`unresolved-type`, and the modules of the kind `snapshot-package`. The surface
inventory of ticket I1 uses the same type checker: decide in I1 if it needs the
same rule.

**Outcome (2026-11-24).** The type checker gets a second path for each file of
a workspace member, below a link folder such as `node_modules/@shop/model`, and
the real path of that path is the snapshot path. TypeScript's own module
resolution then reads the `package.json` of the member. The record lists the
links in `packages`. The measurement ran on the same two snapshots as for G3:

| Snapshot | Links | Edges before | Edges after | Imports of a snapshot package that do not resolve | Unbound call sites |
| --- | --- | ---: | ---: | --- | --- |
| TraceRelic `snapshot-003` | 3 packages | 1,134 | 1,137 | 3, then 0 | 149 (8.3%), no change |
| Choom `snapshot-007` | 2 packages | 12,966 | 16,618 | 178, then 0 | 10,300 (22.0%), then 9,929 (21.2%) |

In Choom, no call site has the reason `unresolved-import` after the change (96
before), and the reason `unresolved-type` has 9,290 call sites (9,491 before).
Most of these values get their types from external packages such as `zod`, which
the snapshot does not hold.

The measurement found one fact for tickets I1 and L1. Of the 3,652 new edges of
Choom, 3,224 have the kind `value`, and 2,139 of them go to a member of
`packages/baseline-model/src/generated/contracts.ts`. Such an edge is a read of
a property of a data type, such as `baseline.components`. Ticket I1 decides if
a property of an exported interface is a member that the worker classifies, or
if a use of the property is a use of the interface.

The ticket added these rules for a package that gets no link: two members in
different folders with the same name and the same version, a name that is not
`name` or `@scope/name`, and a link folder that the snapshot holds. The
[pass records](../design/app-a/pass-records.md#packages-of-the-snapshot) give
each rule.

##### G6 The run names its call graph

The manager added this ticket on 2026-11-24, after ticket C5.

```gherkin
Feature: Make the call graph
  Scenario: The comparison can find the call graph of the run
    Given a pass run with a collected call graph attempt
    When the operator runs call-graph finish
    Then the run manifest names the call graph of that attempt
    And each file of the attempt is registered with its SHA-256
```

**First red** — `call-graph` has the actions `start` and `collect` only. No
field of `run.yaml` names the call graph, so `comparison start` cannot find the
record or check its bytes.

**TDD** — Reuse the publication module of ticket C5. `call-graph finish` takes
no review folder, because no LLM takes part. Add the key `callGraph` to
`progress` and to `passes` of the run manifest. Add `call-graph verify`. Do this
ticket with C4: the gate of C4 and this action change the same command.

**Rules.** `call-graph finish` registers the files of the attempt in `run.yaml`
and sets `callGraph: complete` in `progress` and the entry `callGraph` in
`passes`. `call-graph verify` checks the published call graph and writes
nothing. The [pass records](../design/app-a/pass-records.md#publish-the-call-graph)
give the checks and the two lines that the actions print. The scenario is in
[call-graph.feature](../../cookbook/behavior/producer/call-graph.feature), with
one more step for `verify`.

The owner chose this ticket on 2026-11-25, with ticket C4. The four decisions:

- **Behavior.** One new scenario: "The comparison can find the call graph of
  the run".
- **Signals.** The lines that `finish` and `verify` print, and
  `callGraph: complete` in `progress` of `run.yaml`. No new objective.
- **Dependency rule.** No new rule. The call graph command uses the
  publication module and the check of the frozen model. The rule of ticket C4
  permits this direction, and the probe script has it as a permitted import.
- **Interface.** The keys `callGraph` in `RunProgress` and in `RunPasses` of
  [producer-run-records.tsp](../../cookbook/interfaces/producer-run-records.tsp).

The manager made these decisions:

- **`verify` does not make the call graph again.** A second run of the type
  checker is as long as `collect`. `verify` shows that the saved record did
  not change after `finish`.
- **`finish` checks the record only as far as it reads it.** The record has
  the format version, the attempt and the snapshot of the attempt, the list of
  edges and the number of omitted edges. The comparison reads the bytes that
  have the registered SHA-256.

**Outcome (2026-11-26).** `call-graph finish` publishes the call graph, and
`call-graph verify` checks it. `finish` changes three fields of `run.yaml` and
saves no file. On the seeded repository, the two actions print these lines:

```text
Published the call graph of call-graph-001: 16 edges. Run call-graph verify.
Verified the call graph of call-graph-001: 2 registered files, and the 3 frozen records have their SHA-256.
```

The ticket set these rules:

- **The number of omitted edges is a count.** `finish` refuses a record whose
  `omittedEdges` is not a whole number of zero or more.
- **`collect` refuses a published attempt** with the sentence of a published
  attempt, as `interfaces collect` does.
- **A run has one published call graph.** `start` and `collect` do not refuse
  a second attempt, but `finish` refuses to publish it.
- **`verify` makes the check of the frozen model first**, as each action of
  the command does. `interfaces verify` makes it after its two checks of the
  registration.
- **`finish` gives the bytes that it checked to the publication.** The
  publication refuses a record that changed after the check.

`bun run check` passed on the code of tickets I4, C4 and G6: 2,387 unit tests,
299 DOM tests, 249 integration tests, 212 scenarios with 3,696 steps, 1,234
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

### L. Comparison

`comparison collect` is a tool. For each edge of the call graph, the tool finds
two facts in the frozen model: the owner of each end, and the classification of
the target member.

| Case | Result |
| --- | --- |
| Both ends have the same owner | Not a crossing. Used only for split evidence. |
| The target member is public | A use of the proposed interface. |
| The target member is internal | **A leak against the proposed interface.** |
| The target member is `unknown`, or is not in the inventory | An unclassified use. Not a leak. |
| One end has an unknown owner | In the unowned list. Not a leak. |

The tool groups the leaks by target component, target member and caller
component. A **leaky component** is a component with one or more leak groups
whose caller has a production role. The summary of each component counts:

- the leaks that come in and the leaks that go out;
- the uses of its public members;
- the public members with no use in the scope.

The worker then explains each leak group. The explanation prompt starts from
this text.

```text
The comparison record lists each leak group. A leak group is a member that the
frozen model does not list as public, and a component that uses that member
from outside.
For each group, read the use sites and the declaration. Then select one:
- leak: the caller depends on an implementation detail. Name the detail and
  what the caller needs from it.
- interface too narrow: the member belongs in the public list. Propose it.
- wrong owner: the caller or the member belongs to the other component.
  Propose the move.
- unclear: say which evidence is missing.
Do not change the frozen model. A proposal is a separate record.
```

#### Tickets

##### L1 An outside call to an internal member is a leak

```gherkin
Feature: Compare the call graph with the frozen model
  Scenario: Orders calls an internal member of Billing
    Given the frozen model lists createInvoice as public and formatLine as internal
    And the call graph has a production call from Orders to formatLine
    When comparison collect compares them
    Then one leak group names Billing, formatLine, Orders and the call site
    And Billing is in the list of leaky components
```

**First red** — No tool compares the uses between components with the public
list. A first run can only record `unknown`.

**TDD** — Unit-test each case of the table above. Test the group key and the
summary of each component.

**Rules.** `comparison start` makes the attempt on a run with a frozen model
and a published call graph. `comparison collect` saves `comparison.json`: the
class of each edge of the call graph, the leak groups, the use groups, the
leaky components and the summary of each component. The
[pass records](../design/app-a/pass-records.md#comparison) give the checks,
the rules and the fields. The scenarios are in
[leak-comparison.feature](../../cookbook/behavior/producer/leak-comparison.feature).
Ticket L3 adds the role of the caller, ticket L4 the lists of the unowned and
the unclassified uses, ticket L5 the split evidence, and ticket L6 the
explanation and the publication.

The owner chose this ticket on 2026-11-26. The four decisions:

- **Behavior.** Three scenarios in the new feature file: the scenario of this
  ticket, the summary of a component, and the comparison that needs the call
  graph of the run.
- **Signals.** The line that `comparison collect` prints, with the number of
  edges in each class, the number of leak groups and the number of leaky
  components. The same numbers are in the record. No new objective.
- **Dependency rule.** No new rule. A module of the comparison is a graph
  module of the rule of ticket C4, so no model pass can reach it. The
  comparison reads the frozen model with the module of the check of the frozen
  model.
- **Interface.** The new record `Comparison` with six more models in
  [producer-pass-records.tsp](../../cookbook/interfaces/producer-pass-records.tsp),
  and the section of the pass records. The generated types are in the file of
  the call graph records.

The manager made these decisions:

- **A group names the member of the classification.** A use of a field of the
  internal type `Row` is in the leak group of `Row`, and not in a group of the
  field. One group is thus one decision of the worker of the interface pass,
  and ticket L6 explains one group at a time. A member that has its own entry,
  such as an internal method of a public class, has its own group.
- **A target that the inventory does not have takes the class of the nearest
  member that holds it.** Without such a member, the use is unclassified. On
  Choom, 43 of 3,264 edges between components go to a declaration that only a
  holder has in the inventory, and 38 go to a declaration without a member.
- **An end without an owner comes first.** An edge whose caller file or target
  file has no owner is an unowned use, also when the other end has no owner.
- **The record holds each use site of a public member.** Decision M5 keeps the
  written path, and the save pass shows the uses as accesses. The call graph
  record holds 100,000 edges at most, so the lists have a limit.
- **A public member has a use when a site goes to it or to a member that it
  holds.** A use in the component and a use from a file without an owner do
  not count.
- **The record names its four inputs with their SHA-256**: the freeze record,
  the component model, the interface model and the call graph.
- **The attempt hides the files that the component pass hid**, as the attempt
  of the interface pass does. The tool reads no file of the snapshot, but the
  worker of ticket L6 does.
- **No caller role in this ticket.** Each leak group makes its target
  component leaky. Ticket L3 changes that for a caller with the role tests.
- **No `finish` in this ticket.** Ticket L6 publishes the comparison together
  with the leak review.

**Outcome (2026-11-26).** `comparison start` and `comparison collect` work on
a run with a frozen model and a published call graph. On the seeded
repository, `collect` prints this line:

```text
Saved evidence/comparison-001/comparison.json with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members in 5 use groups, 2 uses in one component, 0 unclassified uses and 1 unowned use. 1 of 4 components is leaky.
```

The three leak groups name `Row`, `formatLine` and `InvoiceStore.rawRows` of
Billing, each with Orders as the caller, and Billing is the leaky component.
The manager wrote the expected record by hand before the code existed, and
the record of the tool is equal to it.

**Measurement on Choom.** No interface pass ran on Choom. For this
measurement the manager made an interface model in which each top-level
member of the saved surface inventory has the same class. The inputs are the
saved call graph of 16,618 edges and the two component models of evaluation
E2. The builder needs 5 to 7 milliseconds.

| Result | Run A (37 components) | Run B (31 components) |
| --- | --- | --- |
| Uses in one component | 5,843 | 6,535 |
| Unowned uses | 6,226 | 6,917 |
| Edges between components | 4,549 (27.4%) | 3,166 (19.1%) |
| Of these, from a file with the role `tests` | 1,285 (28.2%) | 739 (23.3%) |
| Of these, without a named member | 124 | 322 |
| Top-level members with a use from another component | 338 of 829 (40.8%) | 249 of 740 (33.6%) |
| Use groups when each member is public | 711 | 488 |
| Size of the record when each member is public | 1.66 MB | 1.07 MB |

The measurement gives four findings for the next tickets:

- **Most unowned uses are test code.** An unowned use has an end in a file
  with the role `tests` in 5,908 of 6,226 cases in run A (94.9%), and in 5,654
  of 6,917 cases in run B (81.7%). Most of them go to a test helper that
  serves several components and has no owner. In run B, one generated contract
  file without an owner takes 2,683 more uses. A list of each unowned use
  (ticket L4) has more than 6,000 sites on Choom, so that list needs groups or
  a limit.
- **A quarter of the edges between components come from test files.** Ticket
  L3 lists them apart.
- **A target in a test file has no member.** The surface inventory does not
  read a file with the role `tests`. A use of a test helper of another
  component is thus an unclassified use: 85 edges in run A and 283 in run B.
  The other 39 edges without a named member in each run go to a declaration
  without an export route.
- **The usage data can check the public list.** If a worker marked each
  top-level member public, 59% to 66% of the public members would have no use
  from another component.

The ticket set these rules:

- **The words of the line.** The line says `is leaky` for one leaky component
  and `are leaky` for each other number. For one omitted edge, the second
  line ends with `did not read it.`
- **`collect` checks the form of each record that it reads.** The interface
  model has only the fields of the contract. The entry of each member exists
  and has the class of the member, and it names the member when the member
  does not inherit its class. The component of a member owns the file of the
  member.
- **`collect` compares the attempt of the call graph record** with the attempt
  that `passes.callGraph` names. It does not compare the name of the record.
- **The sentence of a missing component pass names the command.** A
  `run.yaml` without `components: complete` passes the check of the frozen
  model, so `comparison` can get this sentence. The reader of the component
  model now writes the command of the attempt into it.
- **An edge has no named member when each member that is or holds its target
  inherits its class.** A model that the tool made cannot have this.

The check results of this ticket are with
[ticket L2](#l2-a-use-of-a-public-member-is-not-a-leak).

##### L2 A use of a public member is not a leak

```gherkin
Feature: Compare the call graph with the frozen model
  Scenario: Orders imports a public member from an implementation file
    Given createInvoice is public, and Orders imports it from billing/invoice.ts and not from the barrel
    When comparison collect compares them
    Then the use is not a leak
    And the record keeps the written path
```

**First red** — After L1, no test pins decision M5.

**TDD** — Unit-test the barrel route and the direct route to one member.

**Rules.** A use of a public member is in a use group, also when the import
names an implementation file of the component. Each site of a group has the
written path of its edge. The barrel route and the direct route to one member
are sites of one use group. A site of a member of a value, such as `save` in
`store.save()`, has no written path. The scenario is in
[leak-comparison.feature](../../cookbook/behavior/producer/leak-comparison.feature).

The owner chose this ticket on 2026-11-26, with ticket L1. The four decisions:

- **Behavior.** One scenario: "Orders imports a public member from an
  implementation file".
- **Signals.** The number of uses of public members in the line of
  `comparison collect`. No new objective.
- **Dependency rule.** No change.
- **Interface.** The field `writtenPath` of a site of the comparison record.

The manager made this decision:

- **The record does not say which file an import names.** An edge of the call
  graph has the written path and the file of the declaration, and not the file
  that the written path names. The reader compares the written path with the
  export routes of the member in the surface inventory.

**Outcome (2026-11-26).** The use groups of ticket L1 hold a use through an
implementation file. On the seeded repository, the use group of
`createInvoice` has two sites: the site of `orders.ts` with the written path
`../billing/index.js`, and the site of `refunds.ts` with
`../billing/invoice.js`. No leak group names `createInvoice`. The ticket
needed no code after ticket L1. It added the scenario, and unit tests of the
two routes and of a site without a written path.

On Choom, in run A with each member public, 2,189 of the 4,425 use sites have
a written path. The other 2,236 are uses of a member of a value, which no
import gives.

`bun run check` passed on the code of tickets L1 and L2: 2,420 unit tests, 299
DOM tests, 249 integration tests, 216 scenarios with 3,937 steps, 1,283
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

##### L3 The record lists a test leak apart

```gherkin
Feature: Compare the call graph with the frozen model
  Scenario: A test reads an internal member
    Given a test file of Orders calls InvoiceStore.rawRows, which is internal to Billing
    When comparison collect compares them
    Then the leak group has the caller role test
    And Billing has no production leak from this call
```

**First red** — Stage 1 saves the roles, but no tool-made record uses them.

**TDD** — Unit-test production, test and unknown caller roles from the Stage 1
role review. Test a type-only use as kind `type`.

**Rules.** The comparison reads the scope list of the component pass and gives
each file one role: `test`, `production` or `other`. The role of the caller
file is a part of the key of a group. Only a leak group from production code
makes a component leaky. Each count of groups also has the number of sites
with the kind `type`. The [pass records](../design/app-a/pass-records.md#the-role-of-a-file)
give the rules and the fields. The scenarios are in
[leak-comparison.feature](../../cookbook/behavior/producer/leak-comparison.feature).

The owner chose this ticket on 2026-11-26. The four decisions:

- **Behavior.** Two new scenarios: a test reads an internal member, and a use
  in a type is a leak of the kind type. The scenario of the summary now names
  the role of the caller.
- **Signals.** The second line of `comparison collect`: the leaks for each
  caller role, the leaks of the kind type, and the leaky components. The
  record has the same numbers for each component. No new objective.
- **Dependency rule.** No change.
- **Interface.** The new field `callerRole` of a group, the counts for each
  caller role with `typeSites`, the fields `leaks` and `uses` of the record,
  and a fifth input, the scope list.

The manager made these decisions:

- **The third role is `other`, and not `unknown`.** The scope list calls a
  file without a Stage 1 role a production source file, so such a file has the
  role `production`. The role `other` has each other file: a generated file, a
  configuration file, and a file that the scope list does not have. On Choom,
  8 of the 4,549 edges between components in run A have a caller with the role
  `other`.
- **The roles come from the scope list of the component pass.** It has the
  rule that decides which file needs a note, so the two passes use one
  definition of production code. The record names the scope list as an input,
  with its SHA-256.
- **A group has one caller role.** A leak from a test file and a leak from
  production code to the same member are two groups, so ticket L6 explains
  them apart.
- **A leak of the kind type is a leak.** It can make a component leaky. A
  group can have sites of more than one kind, so the record counts the sites
  with the kind `type`, and it does not divide the group.
- **A public member has a use only from production code.** A member that only
  a test of another component uses is in `unusedPublicMembers`. The use group
  from the test shows the use.
- **The seeded run of the comparison tests has the Stage 1 role `tests`** for
  the folder `test`. Without that role record, the test file of Orders is
  production code.

**Outcome (2026-11-26).** The comparison gives each file a role from the scope
list, and a group has one caller role. On the seeded repository, `collect`
prints these lines:

```text
Saved evidence/comparison-001/comparison.json with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members in 6 use groups, 2 uses in one component, 0 unclassified uses and 1 unowned use.
Leaks by caller role: production 4, test 1, other 0. Leaks of the kind type: 1. Leaky components: 1 of 4.
Not compared: 1 of 30 call sites that the call graph did not bind, and 0 edges that the call graph record omits.
```

The leak group of `InvoiceStore.rawRows` has the caller role `test`. Billing is
leaky from its two leak groups from production code. The leak group of `Row`
has three sites, and one of them has the kind `type`. The record of the tool
is equal to the record that the manager wrote by hand.

**Measurement on Choom.** The inputs are those of ticket L1, with the scope
list of each run. In this measurement each top-level member is internal, so
the numbers are an upper limit for the leak list of each run.

| Result | Run A (37 components) | Run B (31 components) |
| --- | --- | --- |
| Leak groups from production code | 602 with 3,218 sites | 419 with 2,387 sites |
| Leak groups from test code | 213 with 1,199 sites | 103 with 455 sites |
| Leak groups from other code | 6 with 8 sites | 2 with 2 sites |
| Sites of the kind `type` in the production groups | 865 (26.9%) | 829 (34.7%) |
| Production groups with one site | 239 | 186 |
| Production groups with only sites of the kind `type` | 83 | 58 |
| Top-level members with a use from production code of another component | 313 of 829 (37.8%) | 229 of 740 (30.9%) |

The measurement gives three findings:

- **A quarter of the leak groups come from test code.** They are now apart,
  and they do not make a component leaky.
- **The explanation work of ticket L6 has a limit.** A worker explains each
  leak group. Choom has at most 419 to 602 leak groups from production code,
  when each member is internal. Half of them have one or two sites.
- **A use in a type is frequent.** 27% to 35% of the sites of the production
  groups are uses in a type, so the count of decision M6 changes the picture
  of a component.

The ticket set these rules:

- **The order of text is the order of the UTF-16 code units**, as the other
  pass records sort paths.
- **The second line adds the sites with the kind `type` of all caller
  roles.**
- **A file of the component model that the scope list does not have gets the
  role `other`.** A run that the tool made cannot have this.
- **The scenarios of the comparison make their own run** with the role
  `tests`. The other scenarios keep the run without that role record.

The check results of this ticket are with
[ticket L4](#l4-the-limits-of-the-leak-list-are-in-the-record).

##### L4 The limits of the leak list are in the record

```gherkin
Feature: Compare the call graph with the frozen model
  Scenario: The caller file has no owner
    Given a call to formatLine from a file with an unknown owner
    When comparison collect compares them
    Then the site is in the unowned list and is not a leak
    And the summary says that the leak list includes only bound sites with known owners
```

**First red** — After L1, an edge with an unknown end has no place.

**TDD** — Unit-test the unowned and the unclassified lists. Copy the unbound
count of the call graph into the summary.

**Rules.** The record lists each edge that is not a use in one component. An
unclassified use is a site of an unclassified group, with the reason. An
unowned use is a site of `unownedSites`, and each file without an owner has a
summary in `unownedFiles`. The record and the summary of each component have
the number of call sites that the call graph did not bind. The
[pass records](../design/app-a/pass-records.md#unclassified-and-unowned-uses)
give the fields. The scenario is in
[leak-comparison.feature](../../cookbook/behavior/producer/leak-comparison.feature).

The owner chose this ticket on 2026-11-26, with ticket L3. The four decisions:

- **Behavior.** One new scenario: the caller file has no owner. It has one
  more step for the call sites that the call graph did not bind.
- **Signals.** The third line of `comparison collect`: the call sites that the
  call graph did not bind, and the edges that the call graph record omits. The
  first line already has the number of unclassified uses and of unowned uses.
  No new objective.
- **Dependency rule.** No change.
- **Interface.** The new lists `unclassifiedGroups`, `unownedSites` and
  `unownedFiles`, and the counts `callSites` of the record and of each
  component.

The manager made these decisions:

- **Each unowned use is a site, and each file without an owner has a
  summary.** On Choom, 82% to 95% of the unowned uses have an end in test
  code, and a list of 6,000 sites tells a reader little. The summary of a file
  gives its reason, its role, the uses that go out and those of them that go
  to an internal member, and the uses that come in with their components. So
  a reader sees a production file without an owner that uses an internal
  member, and a shared helper that many components use.
- **The lists are complete.** The call graph record has 100,000 edges at most.
  On Choom the record has about 10,800 sites.
- **An unowned site has the class of its target.** With the class `internal`,
  the use is a leak when the caller file gets another owner.
- **An unclassified group has a reason.** The reason `test-file` is apart from
  `no-member`: a test helper has no member because the surface inventory does
  not read test files. That is another case than a declaration without an
  export route.
- **The unbound call sites are counted for each component.** The count shows
  where the leak list is weakest. On Choom the call graph did not bind 9,929
  of 46,756 call sites.
- **`collect` always prints three lines.** The third line replaces the line
  that ticket L1 printed only for omitted edges.

**Outcome (2026-11-26).** The record lists each edge that is not a use in one
component. On the seeded repository, the call of `formatLine` in
`src/legacy/exporter.ts` is the one unowned site. It has the class `internal`,
and the file has an entry in `unownedFiles` with one use that goes out to an
internal member. The record counts 30 call sites. The call graph did not bind
one of them, the computed call in `plugins.ts`, so the summary of Plugins has
one unbound call site.

**Measurement on Choom.** The inputs are those of ticket L3.

| Result | Run A (37 components) | Run B (31 components) |
| --- | --- | --- |
| Unowned sites | 6,226 | 6,917 |
| Files without an owner at an end of an unowned use | 91: 73 test, 3 production, 15 other | 67: 51 test, 16 other |
| Unowned sites with production code at both ends | 151 | 0 |
| Unclassified uses of a test helper (`test-file`) | 85 in 32 groups | 283 in 65 groups |
| Unclassified uses of a declaration without a member (`no-member`) | 39 in 5 groups | 39 in 5 groups |
| Call sites that the call graph did not bind | 9,929 of 46,756 (21.2%) | 9,929 of 46,756 (21.2%) |
| Sites of the four lists | 10,775 | 10,083 |
| Size of the saved record | 7.2 MB | 6.7 MB |

The builder needs 14 to 46 milliseconds. The measurement gives four findings:

- **The summary of the files shows the cases that matter.** In run A, two
  production files without an owner use members of components:
  `packages/producer/src/attempt-files.ts` and `src/lib/component-name.ts`. In
  run B, one generated contract file without an owner has 2,683 uses from 15
  components. These are cases of
  [open question 9](#open-questions-for-the-owner). A list of 6,000 sites does
  not show them.
- **The unbound call sites are not even.** The viewer components have the
  largest share: 36% to 38% of the call sites of the interface details, and
  28% to 29% of the diagram canvas. A snapshot holds no `node_modules`, so the
  type checker does not have the types of React. The leak list is weakest for
  these components.
- **Many call sites are outside each component.** In run A, 7,869 of the
  46,756 call sites are in files without an owner.
- **Three declarations have no member.** `ProducerCommand`, `Query` and
  `DuplicationAttachment` have no export route. Another component uses their
  fields through the type of an exported value.

The ticket set these rules:

- **The reason `test-file` comes before `no-member`.** An edge without a named
  member gets `test-file` when its target file has the role `test`, and
  `no-member` in each other case.
- **The key of an unclassified group has no reason.** The member and the role
  of the target file decide the reason.
- **The form of `coverage`.** `collect` refuses a call graph record whose
  `callSites` of a file is not the sum of its three classes.
- **The words of the third line.** The line has the singular for one call
  site and for one edge.

`bun run check` passed on the code of tickets L3 and L4: 2,446 unit tests, 299
DOM tests, 249 integration tests, 219 scenarios with 4,022 steps, 1,288
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

##### L5 The call graph gives evidence for a split candidate

```gherkin
Feature: Compare the call graph with the frozen model
  Scenario: The parts of a split candidate do not call each other
    Given Reporting is a split candidate with the parts PDF rendering and email delivery
    And no edge connects the two parts, and Orders uses only PDF rendering
    When comparison collect compares them
    Then the split evidence shows no edge between the parts
    And it lists Orders as the only outside user of PDF rendering
```

**First red** — The split mark of pass 2 comes from reading only. No tool data
supports it or weakens it.

**TDD** — Unit-test the edges between parts in both directions and the outside
users of each part. This ticket is optional for the first release.

**Rules.** `comparison collect` adds the split evidence to `comparison.json`:
for each split candidate of the component model, the edges between its parts
and the users of each part. The
[pass records](../design/app-a/pass-records.md#split-evidence) give the
fields. The scenario is in
[leak-comparison.feature](../../cookbook/behavior/producer/leak-comparison.feature).

The owner chose this ticket on 2026-11-27. The four decisions:

- **Behavior.** One new scenario: the parts of a split candidate do not call
  each other.
- **Signals.** A fourth line of `comparison collect`: the number of split
  candidates, and the number of them without an edge between their parts. No
  new objective.
- **Dependency rule.** No change. The comparison is a graph module, and it
  reads the split candidates from the frozen component model.
- **Interface.** The new field `splitEvidence` of the comparison record, with
  four new models.

The manager made these decisions:

- **The evidence is numbers of edges.** A reader finds the edges of a file in
  the call graph record. The record does not copy them.
- **The users of a part are the components with production code that uses
  it.** A use from a test file or from another file that is not production
  code is in one number, and a use from a file without an owner in another.
- **The rest counts.** A split candidate does not have to give each file of
  its component to a part. The edges between a part and the files of the rest
  show a helper that the parts share.
- **Each kind of edge counts**, also a use in a type. The parts of a
  component can share a type and no code.
- **The tool does not decide.** The record gives no result such as
  "supported". A reader, or the worker of ticket L6, reads the numbers.

**Outcome (2026-11-27).** `comparison collect` adds the split evidence. On the
seeded repository, the record has one entry, for Reporting. The part PDF
rendering has one user, Orders, with one edge. The part email delivery has no
user, and no edge goes from one part to the other. `collect` prints a fourth
line:

```text
Split candidates: 1. Candidates without an edge between their parts: 1.
```

The record of the tool is equal to the record that the manager wrote by hand.

**Measurement on Choom.** The inputs are the saved records of the second
interface run (evaluation E5): 37 components, with 17 split candidates. Each
other field of the record that the tool makes is equal to the saved comparison
record of that run.

| Result | Number |
| --- | --- |
| Split candidates | 17 |
| Candidates without an edge between their parts | 4 |
| Candidates with a part that uses no other part | 12 |
| Candidates whose parts each use another part | 5 |
| Time of the comparison with the split evidence | 77 to 84 ms |

The measurement gives three findings:

- **Two candidates have parts that do not need each other.** The parts of
  `rule-candidates`, the behavior entries and the resource access, have no
  edge between them. Each part uses the rest of the component, with 152 and
  110 edges, and the same two components use both parts. The parts of
  `host-document-access`, the desktop host and the browser host, also have no
  edge between them, and one component uses both. The numbers agree with the
  split mark. They also show what a split must keep: the rest, which both
  parts use.
- **A zero is not always evidence.** In `stage-2-entry-analysis` and
  `stage-4-attempt`, a part has no edge at all, because its files are
  commands that another process starts. The call graph has no edge for the
  start of a process. The limits of the record now say so.
- **Most candidates have one direction.** In 12 of the 17 candidates, a part
  uses no other part. Such a candidate looks like two layers: one part is a
  user of the other.

The ticket set these rules:

- **`splitEvidence` is in the order of the list `splitCandidates`** of the
  component model.
- **`toParts` has each other part**, also with 0 edges. `users` has only the
  components with one or more edges.
- **A caller file of the same component counts by its place**, a part or the
  rest, whatever its role. So a test file of the component that is in the
  rest counts in `fromRest`.
- **An edge to a file of the rest counts only in `toRest`** of the part of
  its caller file. An edge to the rest from a file that is in no part counts
  in no field.
- **A split candidate without the form of the contract stops `collect`** with
  the sentence of a record that is not a component model.
- **The files of a part are in the order of the UTF-16 code units** of their
  paths.

The check results of this ticket are with
[ticket L6](#l6-each-leak-group-gets-an-explanation).

##### L6 Each leak group gets an explanation

```gherkin
Feature: Explain each leak
  Scenario: The worker finds that the interface is too narrow
    Given a leak group for formatLine and a reviewed packet that selects "interface too narrow"
    When comparison finish publishes the review
    Then the leak review keeps the leak group, the selection and a proposal to make formatLine public
    And the frozen classification still lists formatLine as internal
```

**First red** — No record holds an explanation of a tool-made result, and no
rule stops a model edit after the comparison.

**TDD** — Refuse a leak group that has no explanation and no reason for its
absence. Test that each explanation cites a read range at the use site and at
the declaration. Test that `comparison finish` stops when a frozen record
changed.

**Rules.** `comparison collect` also saves the review list `leak-groups.json`
and the prompt `review-prompt.md`. The worker reads source with
`comparison read` and `comparison search`, writes a packet, and checks it with
`comparison check`. `comparison finish` publishes the comparison of the run
with the leak review `leak-review.json`, and `comparison verify` checks the
publication. The [pass records](../design/app-a/pass-records.md#leak-review)
give the rules. The scenarios are in
[leak-review.feature](../../cookbook/behavior/producer/leak-review.feature).
The scenario of this ticket says "the leak review" where the first text said
"the findings": the findings of the run come with the save pass.

The four decisions:

- **Behavior.** Six scenarios: the interface is too narrow, a caller file
  belongs to the other component, a leak group has no explanation, an
  explanation does not cite the declaration, an explanation cites no use
  site, and `finish` after a frozen record changed.
- **Signals.** Two more lines of `comparison collect`: the review list with
  the number of leak groups for each caller role, and the prompt. One line of
  `check`, of `finish` and of `verify`. `run.yaml` gets `comparison: complete`.
  The leak review counts the leak groups of each selection for each caller
  role. The share of `interface-too-narrow` and `wrong-owner` among the groups
  from production code is the share of model errors of the delivery table. No
  new objective.
- **Dependency rule.** No change. The modules of the leak review are
  comparison modules, so the modules of the model passes cannot reach them.
- **Interface.** Three new records with their parts: `ComparisonReviewList`,
  `ComparisonReviewPacket` and `ComparisonReview`. Two new keys `comparison`,
  in `RunProgress` and in `RunPasses`.

The manager made these decisions:

- **The review list is a record.** It gives the worker the lines of each
  declaration, the reason of the class and the line of each use site. The
  check reads the same list, so the worker and the check use the same lines.
- **The check of reading has two parts.** The read records of an explanation
  hold each line of each declaration of the member, and the line of one or
  more use sites. One site is what a tool can ask for each group. The prompt
  tells the worker to read as many sites as it needs.
- **A group can have a reason and no explanation.** The prompt tells the
  worker to explain each group from production code. The check does not make
  this rule, so a manager can limit the work on a large repository. The leak
  review counts the groups without an explanation for each caller role.
- **`wrong-owner` gives its direction.** `owner: caller` says that the caller
  files belong to the component of the member. `owner: member` says that the
  file of the member belongs to the caller component.
- **The groups of one member agree.** A member that belongs in the public
  list for one caller belongs there for each caller. So `leak` and
  `interface-too-narrow` for one member are a problem of the packet.
- **The tool makes the proposals.** The worker writes a selection, and no
  proposal. The tool makes one `make-public` proposal for each member, and
  one `change-owner` proposal for each pair of components with its direction.
- **A proposal changes no record.** Each action makes the check of the frozen
  model, and `finish` writes no record of the model. A proposal is a
  statement for a later run.
- **`finish` and `verify` make the comparison again.** The comparison takes
  less than 100 ms on Choom. So a change of the call graph or of the scope
  list also stops the publication, and not only a change of the model.
- **`passes.comparison` names the leak review.** The leak review names the
  comparison record and the review list.
- **A use alone is not a reason for `interface-too-narrow`.** Each leak group
  has a user, so a worker can approve each leak. The prompt gives the rule of
  the interface pass: a member is public when it hides how the component does
  its work. An evaluation must compare the selections with the review of the
  manager in evaluations E4 and E5.
- **The unused public members stay a proposal** (finding F36). This ticket
  explains the leak groups only.

**Outcome (2026-11-27).** The comparison command has seven actions: `start`,
`collect`, `read`, `search`, `check`, `finish` and `verify`. On the seeded
repository, `collect` prints two more lines:

```text
Saved evidence/comparison-001/leak-groups.json with 3 leak groups: 2 from production code, 1 from test code and 0 from other code.
Saved evidence/comparison-001/review-prompt.md with 7058 bytes.
```

With the reviewed packet of the tests, `check`, `finish` and `verify` print
these lines. The attempt of the manager also has one search record:

```text
The packet has no problem: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained.
Published the comparison of comparison-001: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained, and 1 proposal. Run comparison verify.
Verified the comparison of comparison-001: 12 registered files, and the 3 frozen records have their SHA-256.
```

The leak review has one proposal: make `formatLine` public. The interface
model still gives `formatLine` the class `internal`, with the bytes of the
freeze. With the packet of the wrong owner, the leak review has two
proposals: move `src/orders/refunds.ts` from Orders to Billing, and make
`formatLine` public. The component model still gives the file to Orders. The
review list, the leak review and the proposals of the tool are equal to the
records that the manager wrote by hand, and the prompt of the tool is equal
to the text of the manager.

**Measurement on Choom.** The inputs are the saved records of the second
interface run (evaluation E5). No worker ran: the numbers show the work of a
leak review, and not its quality.

| Result | Number |
| --- | --- |
| Leak groups in the review list | 49 |
| Groups from production code | 29, for 21 members, with 105 sites in 13 caller files |
| Groups from test code | 20, for 16 members, with 86 sites in 18 caller files |
| Lines of declarations that the check asks for | 201 for the 21 members of the production groups, and 607 for all 34 members |
| Size of the review list | 83,666 bytes |
| Size of the prompt, with 172 hidden files | 7,374 bytes |
| Time of the comparison record and the review list | 65 ms |

The measurement gives three findings:

- **The minimum reading is small.** For the groups from production code, the
  check asks for 201 lines of declarations and 29 use sites. One worker can
  review the leak groups of Choom.
- **One component has half of the production groups.** 15 of the 29 groups
  name a member of `stage-3-entry-review`. A manager who divides the groups
  between workers divides them by the component of the member.
- **No run shows the quality of the selections.**
  [Open question 13](#open-questions-for-the-owner) asks for an evaluation.
  Evaluation E6 made it on 2026-11-28 ([results](#results)).

The ticket set these rules:

- **Each action after `start` makes the two checks of the comparison** after
  its checks of `start.json` and of the inventory, as `collect` does.
- **An entry has an owner when it has the field `owner`**, also with a value
  that breaks the form. An entry whose `selection` breaks the form takes no
  part in check 4.
- **Checks 6 and 7 do not read an entry whose `readRefs` break the form**, as
  check 9 of the interface packet does.
- **`check` reads the saved review list with a check of its form.** It also
  refuses a `read-NNN.json` that is not a read record of the attempt.
- **`finish` and `verify` check the packet against the review list that they
  make again.** Its bytes must be the bytes of the saved list.
- **The review list refuses a surface inventory that it cannot use**: one
  without the member, or with a member that has no declaration or a
  declaration without a kind.
- **The files of a `change-owner` proposal are in the order of the paths**,
  each one time.
- **The names of the selections do not change with the number** in the lines
  of `check` and `finish`. Only "leak group" and "proposal" have a plural.
- **The two packet checks share the function that reads the line ranges.** It
  moved from the check of the interface packet to the read records module,
  so no module of the model passes imports a comparison module.

One limit stays open. `finish` and `verify` do not make `review-prompt.md`
again, as in the two other passes with a worker. A prompt file that changes
between `collect` and `finish` thus gets its new SHA-256 in `run.yaml`. The
manager proposes one later change for the three passes: `verify` makes the
prompt again and compares the bytes.

`bun run check` passed on the code of tickets L5 and L6: 2,596 unit tests, 299
DOM tests, 249 integration tests, 226 scenarios with 4,361 steps, 1,385
interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios.

##### L7 Correct the prompt, the packet and the record after evaluation E6

The manager added this ticket on 2026-11-28, after
[evaluation E6](CR-006-evaluation-E6-choom.md). The owner chose it on the
same day, with the four decisions of
[open question 14](#open-questions-for-the-owner).

```gherkin
Feature: Explain each leak
  Scenario: The worker names a public member for the caller
    Given a reviewed packet whose explanation of the leak group of Row names the public member Item
    When comparison finish publishes the review
    Then the leak review has a proposal to use Item in place of Row
    And the frozen classification still lists Row as internal

  Scenario: The member that an explanation names for the caller is not public
    Given a packet whose explanation of the leak group of Row names formatLine as the public member
    When comparison check reads the packet
    Then the check refuses and says that formatLine has the class internal
```

**First red** — In E6 the worker did not ask if a caller file belongs to the
other component, and it did not select "wrong owner". 11 leak explanations
name a public member that the caller can use, and the record keeps that only
as text. The worker explained each group from test code, because no text
gave a preference. A packet cannot cite a search record.

**TDD** — Test each new sentence of the check, the new kind of proposal, and
the two new fields in the leak review. Test the new text of the prompt and
the size of its largest case.

**Rules.** The prompt of the leak review changes in six places. An
explanation can have two new fields, `publicMember` and `searchRefs`, with
two new checks. The leak review has the two fields for each group, and a
third kind of proposal, `use-public`. The
[pass records](../design/app-a/pass-records.md#leak-review) give the rules.
The manager wrote the new text of the prompt.

The four decisions:

- **Behavior.** Two new scenarios: the worker names a public member for the
  caller, and that member is not public.
- **Signals.** No new line. The line of `comparison finish` counts the
  proposals of the three kinds.
- **Dependency rule.** No change.
- **Interface.** Three models change: the explanation of the packet, the
  group of the leak review, and the proposal.

The owner made these decisions:

- **A step for the owner of the files** (finding F51). The method asks the
  worker to read the notes of the caller files and of the file of the member,
  and to ask if each file is in the correct component.
- **A field for the public member, with a check and a proposal** (finding
  F52). A leak explanation can name the public member that gives the caller
  the same thing.
- **A group from test code goes in `notExplained`** (finding F53), unless its
  member also has a group from production code, or the manager asks.
- **An explanation can cite a search record** (finding F55).

The manager made these decisions:

- **The check compares the public member with the interface model**: the ID
  is a member, and its class is `public`. The check does not ask for a read
  record of that member. The limits of the leak review say that the tool does
  not show that the member gives the caller the same thing.
- **The public member can be in each component**, also in a third component.
  In E6 the worker named public members of the component of the internal
  member and of other components.
- **A `use-public` proposal is for the code of the callers.** The tool makes
  one for each pair of an internal member and a public member. The two other
  kinds are proposals for the model.
- **"Wrong owner" is for whole files** (finding F51). The worker of E6 asked
  what to select when a part of a caller file does the work of the other
  component.
- **The explanation of a member that belongs in the public list names each
  internal type in its signature** (finding F54). No tool check.
- **The rule for a group from test code is a rule of the prompt.** The check
  does not make it, so a manager can ask for an explanation of each group.
- **The packet rules say two more things** (finding F58): `notExplained` can
  be empty, and `readRefs` can hold more read records than the check asks
  for.
- **The limits of the leak review say that a selection is a judgment**
  (finding F50).
- **Shorter text in four places**, so that the prompt stays below its limit.
  The rule of agreement names the two selections, and the same rule is not a
  packet rule a second time. The limit of 1,000 groups of an entry is not in
  the prompt: the check gives its sentence. Three sentences are shorter.
- **No new evaluation in this ticket.** The effect of the new text on a real
  run is not measured. The manager checks the saved packet of E6 with the new
  check.

**Outcome (2026-11-28).** The prompt of the leak review has the new text, and
the text of the tool is equal to the text of the manager. It has 7,539 bytes
on the seeded repository, and 7,841 bytes for an attempt with hidden files.
That is 481 bytes more than the text of ticket L6. The largest case of the
size test has 8,087 bytes, 105 bytes below the limit of 8,192.

With the reviewed packet of the tests, the leak review has two proposals. The
explanation of the group of `Row` names the public member `Item`, and the
explanation of the group of `formatLine` cites one search record:

```text
Published the comparison of comparison-001: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained, and 2 proposals. Run comparison verify.
```

The first proposal has the kind `use-public`: the callers can use `Item` in
place of `Row`. The second is the proposal to make `formatLine` public. A
packet that names `formatLine` as a public member gets this sentence:

```text
The entry 1 of explanations names the public member src/billing/invoice.ts#formatLine, which has the class internal.
```

The leak review and the proposals of the tool are equal to the records that
the manager wrote by hand.

**The saved packet of E6.** The manager ran the new check and the new record
builder on the saved records of the run of E6. No worker ran.

| Result | Value |
| --- | --- |
| Problems of the saved packet with the new check | None |
| Groups, proposals and counts of the new record | Equal to the saved leak review, without the new fields |
| Groups from test code whose member also has a group from production code | 3 of 20 |
| Groups that a worker explains with the new rule for test code | 32 of 49 |
| Size of the new prompt for this run | 7,855 bytes. The prompt of ticket L6 had 7,374. |

A packet of ticket L6 is thus a correct packet of ticket L7. The new rule for
a group from test code removes approximately a third of the explanations of
this run.

The ticket set these rules:

- **A search record of the attempt** has the fields of the contract, the ID
  of its file name, and the attempt ID and the snapshot ID of the attempt.
  Each of its matches is in a file of the inventory that the attempt does not
  hide, as in a read record.
- **`comparison check` reads the interface model with the component model**,
  as `collect` does, and not the call graph. So it can refuse a run whose
  component pass is not published.
- **Checks 9 and 10 also read an entry whose group is not a leak group.**
  Only checks 6, 7 and 8 need the group.
- **Check 10 does not read an entry whose `searchRefs` breaks the form**, as
  check 5 does with `readRefs`.
- **The `searchRefs` of a group are the list of the packet**, with its order,
  as `readRefs` are.
- **The example packet of the prompt names a member of the seeded
  repository** as its public member, as the example of the interface prompt
  names such members.

`bun run check` passed on the code of ticket L7: 2,636 unit tests, 299 DOM
tests, 249 integration tests, 228 scenarios with 4,418 steps, 1,396 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

### S. Save

#### Tickets

##### S1 The run completes with fixed records

```gherkin
Feature: Save the fixed result
  Scenario: The run completes with a findings record
    Given a run with a published leak review
    When save finish and save verify run
    Then the run has a fixed baseline, a fixed discovery result and a fixed findings record
    And the findings record names the baseline by its ID and the SHA-256 of its file
```

**First red** — Stage 6 accepts only the Stage 5 packet and has no findings
record.

**TDD** — Unit-test the findings validator in the shared model against a
baseline file, as `validateDiscoveryResult` does. Reuse the file operations and
the publication lock of Stage 6. Interface-test `save verify` on a changed file.

**Rules.** `save` has four actions: `start`, `collect`, `finish` and `verify`.
`collect` makes the candidates of the three fixed files from the published
records of the run, and checks them with the validators of the shared model.
`finish` writes each fixed file one time and completes the run. The
[pass records](../design/app-a/pass-records.md#save) give the rules, and the
[findings contract](../../cookbook/interfaces/findings.tsp) gives the new
record of the shared model. The scenarios are in
[save.feature](../../cookbook/behavior/producer/save.feature).

Before the ticket, one worker read the Stage 6 code, the shared model and the
files of ticket W2, and the manager measured the Choom run of evaluation E6
against the limits of the shared model:

| Fact | Choom run | Limit of the shared model |
| --- | --- | --- |
| Entries of the largest interface | 115, and 39 for the second | 32 documentation entries for each interface |
| Use sites between components | 191 leak sites and 4,233 uses of public members | 2,000 accesses |
| Use groups of public members | 771 | |
| Uses of an internal member from a file without an owner | 16 sites, 13 pairs of a file and a member | |
| Uses from or to a file without an owner | 6,226 | |
| Public entries and leaked internal members | 427 and 34 | 4,000 source notes, and 2 MiB for the boundary review |

So the fixed baseline cannot hold the whole result of Choom. It holds a
selection, and the findings record and the comparison record hold the rest.

The four decisions:

- **Behavior.** Five scenarios: the run completes with a findings record; the
  baseline shows a leak as a private member with its caller; the discovery
  result keeps the records of Stage 1; the save pass needs the comparison; a
  fixed file changes after the publication.
- **Signals.** Four lines of `save collect`, and one line of `finish` and of
  `verify`. `run.yaml` gets `status: completed`, `baselineRecovery: complete`,
  the entry `save` of `passes`, the IDs of the three fixed files and a summary
  for a pass run. `save.json` gives the kept and the total number of use sites,
  which shows when a limit cut the baseline. No new objective.
- **Dependency rule.** No change. The modules of the save pass can import the
  modules of each pass. The findings validator is in the shared model, which
  imports only its own files and `zod`.
- **Interface.** One new record of the shared model, the findings record, as
  the scope of this change request names. Three new records of the save
  attempt. Two new fields of the run manifest: `passes.save` and
  `findingsRef`.

The manager made these decisions. The owner can change each of them.

- **Four actions.** `collect` saves candidates, so the manager can read them
  before a fixed file exists. A fixed file is written one time.
- **The validators of the shared model, and not the record checks of
  Stage 6.** The Stage 6 checks need the Knip records, a dependency graph and
  the source sites of the six stages. A pass run has none of them.
- **The paths of the six stages.** The fixed baseline is
  `baselines/<baseline ID>/baseline.yaml`, and the fixed discovery result is
  `runs/<run ID>/discovery.yaml`. The findings record is beside it. So
  `baseline decide` and `baseline next` find the baseline of a pass run.
- **`finish` can run again.** It has no step that removes a file. Each step
  writes the same bytes again or keeps the file, and `run.yaml` is last, as in
  the other passes. It holds the publication lock of the passes.
- **`baselineRecovery: complete` marks the fixed files**, as in the six
  stages. The save pass has an entry in `passes` and no key of its own in
  `progress`.
- **The evidence of a statement is a read record.** A statement of a component
  or of an interface cites the artifact IDs of the read records of its worker.
  The boundary review needs source notes with a location. The tool makes them:
  a declaration note from the surface inventory, a use note from the call
  graph, and a scope note from a read record.
- **A declaration note of a documented member is in the documentation**
  (W2, fact 4), so the Sources panel of the viewer shows it.
- **No caller search** (W2, fact 2). The call graph does not bind each call
  site, so a search cannot be complete. The viewer shows "Caller coverage
  incomplete", which is correct.
- **The kinds** (W2, fact 1). `new` and `jsx` of the call graph are `call` in
  the baseline, and `value` is `import`. The findings record keeps the kinds
  of the call graph.
- **The role `other` is `unknown` in the baseline**, with a reason.
- **The selection of accesses.** Each leak site; one access for each use
  group of a public member; one for each pair of a file without an owner and
  an internal member that it uses. The limits of the shared model stop the
  list. On Choom this gives approximately 970 accesses of 4,424 use sites
  between components.
- **The documentation limit.** An interface with more than 32 entries has 32
  in its documentation: first the entries with a use from production code.
  `publicAccess` and the operations have each entry.
- **The identity names the snapshot.** `sourceKind` is `snapshot` in each
  run. The Git identity record of Stage 1 has the commit, when it found one.
- **The records of Stage 1 stay.** The fixed discovery result has each
  question and each gap of the Stage 1 discovery result, and then the gaps of
  the save pass: two for the facts that the pass workflow does not assess, one
  for the limit of the call graph, one for each group of files without an
  owner, and one for each component with a member of the class `unknown`.
- **No reference baseline.** `save start` refuses a run with one. The first
  version has no matches and no accepted statements.
- **No reader in the viewer.** The findings record is a YAML file beside the
  discovery result. Ticket S2 shows the findings as recorded questions.
- **Three steps of work.** First the findings record with its validator in
  the shared model. Then `save start` and `save collect`. Then `save finish`
  and `save verify`.

**Outcome (2026-11-28).** The pass workflow has its last pass. On the seeded
repository, `save collect`, `finish` and `verify` print these lines:

```text
Saved evidence/save-001/baseline.candidate.yaml: 4 components, 4 interfaces with 14 entries, 17 operations and 11 accesses.
Saved evidence/save-001/discovery.candidate.yaml: 1 question and 6 gaps.
Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 1 split candidate and 2 proposals.
Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.
Published the fixed files of save-001: baselines/baseline-check/baseline.yaml, runs/run-check/discovery.yaml and runs/run-check/findings.yaml. The run run-check is complete. Run save verify.
Verified the complete run run-check: 7 registered files of save-001, the 3 fixed files have their SHA-256, and the 3 frozen records have their SHA-256.
```

The numbers of the tool are equal to the numbers that the manager derived by
hand from the records: 14 public and 3 private operations, 8 units, and 11
accesses, with one merged site. The baseline lists `formatLine` as a private
operation of Billing with a call from Orders. The discovery result has the
question and the two gaps of Stage 1, and four new gaps. The reader of a
complete run, which `baseline decide` and `baseline next` use, accepts the
run.

**A complete run on Choom.** The manager made the run of evaluation E6 again
from the saved records, without an LLM call, and then ran the save pass:
`run-pass-007`. It is the first run of the pass workflow from Stage 1 to the
fixed files.

| Result | Value |
| --- | --- |
| Components, interfaces and public entries | 37, 28 and 427 |
| Entries in the documentation | 337. Two interfaces have more than 32 entries: 115 and 39. |
| Operations | 427 public and 38 private |
| Units | 217 |
| Accesses | 962: 179 of the 191 leak sites, one for each of the 771 use groups, and 12 of the 16 uses of an internal member from a file without an owner |
| Merged sites | 12 |
| Source notes of the review | 1,127 |
| Size of the boundary review | 1,071,698 bytes of the 2,097,152 that the shared model permits |
| Fixed baseline | 1,793,488 bytes |
| Fixed discovery result | 23,040 bytes: 3 questions and 24 gaps, 18 of them from the save pass |
| Fixed findings record | 173,446 bytes: 49 leak groups, 17 split candidates and 3 proposals |
| Inputs of the save pass | 48 records: the eleven records and 37 read records |
| Time of the builders and the checks of `collect` | Less than 1 second |

The run gives four findings:

- **The readers of the viewer accept the fixed files of Choom.** The baseline
  reader, the display limits and the discovery reader accept them. In the
  Production scope, the component view shows 21 private members with a caller
  from another component, in 8 components. These are the 21 members and the
  8 leaky components of the leak groups from production code.
- **The fixed baseline holds a part of the uses.** It has 962 accesses for
  4,424 use sites between components. The findings record has each leak
  group with its first 100 sites, and the comparison record has each site.
- **The review uses half of its size limit.** A repository with two times
  the public members and the use groups of Choom reaches the limit of 2 MiB.
  Then the list of accesses stops before its end.
- **The documentation limit cuts two interfaces.** 90 public entries of the
  shared model and of the rule candidates have no documentation entry. They
  are in `publicAccess` and in the operations.

The ticket set these rules:

- **A problem of a reference of the findings record is a problem of the
  document.** Only a list, a text or the total size above its limit is a
  limit problem.
- **The evidence of a documentation summary is the evidence of its
  interface.**
- **The first source note on a path** is a note of the documentation, in the
  order of the interfaces, and then a note of the review.
- **A component that owns no file has the role `unknown`.** A component whose
  files are all test code has the roles `test` and `unknown` and the basis
  `unknown`, with a reason: the shared model refuses a scope of test code
  only without a declaration or a complete review. No run has such a
  component yet.
- **A use note names the target of the edge**, such as `Row.key`, and the
  access names the member of the leak group, `Row`.
- **An entry of `unknownOwners` with more than 100 path selectors gives one
  gap** with its first 100 selectors.
- **The gap of the class `unknown` counts each member with that class**, also
  a member that has it from the member that holds it.
- **The read records of the scope notes are inputs.** `save.json` lists them
  after the eleven records. A read record of two components is one input.
- **`finish` checks each folder on the path of a fixed file.** A folder that
  is a file or a link stops the action, so `finish` cannot write outside the
  run.
- **`finish` makes its checks again while it holds the lock.**
- **A saved `finish.json` must be the record that `finish` writes** for its
  own time. `verify` reads its time first, and checks the record after the
  records that the tool makes again.
- **The summary makes `inventoried` again from the inventory**, with the rule
  of Stage 1, so `verify` can check each text.

Four limits stay open:

- **A part of a fixed file.** When `finish` stops in the middle of the write
  of one fixed file, a part of the file stays. The next `finish` refuses it,
  and the operator removes the file. Ticket S3 changes `finish` again and can
  write each fixed file through a new file. (Ticket S3 closed this limit on
  2026-11-28.)
- **The selector rule is a copy.** The save pass checks a membership selector
  with a copy of a rule of the shared model, which does not export it. The
  schema of the shared model checks the baseline after it.
- **The identity has no commit.** `sourceKind` is `snapshot` in each run.
- **No reader of the viewer opens the findings record.**

`bun run check` passed on the code of ticket S1: 2,800 unit tests, 299 DOM
tests, 249 integration tests, 233 scenarios with 4,710 steps, 1,568 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

##### S2 The current viewer shows a leak and a split candidate

```gherkin
Feature: Save the fixed result
  Scenario: The discovery result carries the findings as recorded questions
    Given the fixed baseline and discovery result of the seeded repository
    When I open the baseline and attach the discovery result
    Then Billing shows a recorded question about formatLine and the Orders call
    And Reporting shows a recorded question about its two parts
```

**First red** — A findings record has no reader in the viewer.

**TDD** — Unit-test the question that `save` makes for each split candidate and
each leak group. The subject of the question is the component. The text comes
from the findings. Run the scenario through the existing discovery attachment.

**Rules.** `save collect` makes one recorded question for each leak group and
one for each split candidate. They come after the questions of Stage 1 in the
fixed discovery result. The
[pass records](../design/app-a/pass-records.md#the-fixed-discovery-result)
give the subject, the evidence and the text of each question. The scenario is
in [save.feature](../../cookbook/behavior/producer/save.feature). No code of
the viewer changes.

The four decisions:

- **Behavior.** One new scenario: the discovery result carries the findings
  as recorded questions.
- **Signals.** No new line. The line of `save collect` for the discovery
  result and the summary of the run count the questions, and `save.json` has
  the number of questions that the save pass made.
- **Dependency rule.** No change.
- **Interface.** No record changes. A question has the form of the discovery
  result contract.

The manager made these decisions. The owner can change each of them.

- **The subject is the component that owns the member**, as the ticket says.
  The caller component is not a subject, so its page in the viewer does not
  show the question. Ticket S5 changed this decision on 2026-12-02: the caller
  component is the second subject.
- **Each leak group gets a question**, also a group from test code.
- **The text has the facts, the result of the review and one question.** It
  names the caller, the member, the role of the caller code and the first
  site. Then it gives the selection and the explanation of the worker, without
  a change. The last sentence is a question for the owner of the code, and it
  depends on the selection.
- **The evidence is two record entries**: the entry of the fixed findings
  record, and the entry of the comparison record or of the component model.
  The viewer shows an evidence reference as text.
- **The scenario uses the readers and the placement of the viewer without a
  browser**, as the scenario of ticket W2 does.
- **Sentence 4 of a split candidate names at most 20 users of one part**, and
  then the number of the other users. The manager added this limit on
  2026-11-28, after the first complete run with the questions. The largest
  part of the Choom run has 16 users, so no text of that run changes. Without
  the limit, a split candidate with three parts and 250 users of each part has
  a text of more than 16 KiB. Then `collect` stops.

**Outcome (2026-11-28).** The fixed discovery result of a pass run has the
findings as recorded questions. On the seeded repository, `save collect`
prints this line for the discovery result:

```text
Saved evidence/save-001/discovery.candidate.yaml: 5 questions and 6 gaps.
```

These are the question of Stage 1, three questions for the leak groups and
one for the split candidate. The four new texts are equal to the texts that
the manager wrote from the records before the code. The scenario opens the
fixed files with the readers and the placement of the viewer. Billing shows
the question about `formatLine` and the call from Orders, and Reporting shows
the question about its two parts.

**A complete run on Choom.** The manager made the run again from the saved
records, without an LLM call, with the code of this ticket: `run-pass-008`.
The manager made it two times, before and after the limit of 20 names. The
fixed baseline, the fixed discovery result and the fixed findings record have
the same bytes each time.

| Result | Value |
| --- | --- |
| Questions | 69: the 3 of Stage 1, 49 for the leak groups and 17 for the split candidates |
| Gaps | 24, as in `run-pass-007` |
| Fixed discovery result | 109,222 bytes. It had 23,040 bytes before the ticket. |
| Text of one new question | 543 to 1,553 characters |
| Text values of the result | 93,402 bytes, which is 2.2% of the 4 MiB that the shared model permits |
| Components with a new question | 23 of 37: 15 with a question of a leak group and 17 with a question of a split candidate. 9 have both. |
| Most questions on one component | 17, on Stage 3 entry review |
| Most users of one part of a split candidate | 16, so each question names each user |
| Fixed baseline and fixed findings record | 1,793,488 and 173,446 bytes, as in `run-pass-007` |

The run gives three findings:

- **The viewer shows the new questions.** The manager opened the two fixed
  files in the viewer, in a browser, and selected three components. The
  Discovery panel shows `69 recorded questions and 24 recorded gaps`. Stage 3
  entry review shows 17 recorded questions, Rule-based candidates shows 4,
  and Shared baseline model shows 1 question and 1 gap. Each question has its
  text, its ID, its subject and its two evidence references. The placement
  code of the viewer puts each of the 66 new questions on one component. The
  3 questions of Stage 1 name files, so they stay in the list `Unplaced`.
- **A reader must look for a question.** For a baseline with a boundary
  review, the viewer shows the Discovery control only when `Show
  non-production` is on. The questions of a component are in the closed
  section `Evidence` of its details. The card of a component and the
  Discovery panel do not show which components have a question. The leak is
  easier to find than its question: the details of the component list the
  private member with its callers, from ticket S1.
- **The caller component does not show the question of a leak.** For 45 of
  the 49 leak groups, the leak review selected "leak", and the question is
  for the caller. An example is `Must Snapshot text search stop this use?`
  for `IndexedFile`. This question shows on Stage 3 entry review, which owns
  the member, and not on Snapshot text search.
  [Open question 15](#open-questions-for-the-owner) asks the owner.

The ticket set these rules:

- **The number of sites in the text counts each site of the group** in the
  comparison record. The fixed findings record can have only the first 100
  sites.
- **A group with one site has one sentence for its use.** A group with more
  sites has two: the number of the sites, and then the first site.
- **The number of edges between the parts counts both directions.** It is
  the sum of the edges from each part to each other part.
- **The place of an evidence reference starts at 0.** A leak group has the
  same place in the comparison record and in the fixed findings record.
- **Sentence 4 of a split candidate names at most 20 users of one part.**

Three limits stay open:

- **No list of the questions in the viewer.** A reader opens each component
  to find its questions. The report of ticket S3 has the leaks and the split
  mark of each component in one file.
- **One subject for a leak group.** See the third finding. Ticket S5 closed
  this limit.
- **The limits of the shared model stop `collect`.** A discovery result has
  at most 5,000 questions and gaps, 4 MiB of text values and 16 KiB for one
  text. Approximately 3,600 questions of the size of the Choom questions
  fill the text budget. The Choom run has 69.

`bun run check` passed on the code of ticket S2: 2,823 unit tests, 299 DOM
tests, 249 integration tests, 234 scenarios with 4,740 steps, 1,570 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

##### S3 The tool makes the report from the fixed records

```gherkin
Feature: Save the fixed result
  Scenario: The report has one section for each component
    Given a run with a published leak review
    When save finish writes report.md
    Then each component has its purpose, its split mark, its public members and its leaks
    And the report states the share of call sites that the call graph bound
```

**First red** — The handoff of the six stages is prose that the manager writes.

**TDD** — Unit-test the text for a component with no leak, a leaky component
and a split candidate. Test that the same records give the same bytes.

**Rules.** `save collect` makes the report as a fourth candidate,
`report.candidate.md`, from the three other candidates. `save finish` writes
it as the fourth fixed file, `runs/<run ID>/report.md`, and `run.yaml` names
it in `reportRef`. `save verify` makes the report again from the bytes of the
three fixed files. The
[pass records](../design/app-a/pass-records.md#the-report) give each text of
the report. `finish` also writes each fixed file through a new file, so no
part of a fixed file stays after a stopped `finish`. This closes an open
limit of ticket S1. The scenario is in
[save.feature](../../cookbook/behavior/producer/save.feature). It starts from
the published leak review, because `finish` makes the fixed records and the
report in one action.

The four decisions:

- **Behavior.** One new scenario: the report has one section for each
  component.
- **Signals.** `save collect` prints one more line, for the candidate of the
  report. The lines of `finish` and of `verify` count four fixed files.
- **Dependency rule.** No change. The builder of the report is a module of
  the producer. It reads the three records through the types of the shared
  model.
- **Interface.** `save.json` and `finish.json` have four entries, with the
  new kind `report`. `run.yaml` has the new field `reportRef`. The report is
  a text for a person, so it has no contract: the pass records give its
  rules.

The manager made these decisions. The owner can change each of them.

- **The report is a view of the three fixed records.** It reads no other
  record, and it has no time. Thus the same records give the same bytes, and
  `verify` can make the report again from the fixed files.
- **The report is a fixed file with a candidate**, as the three others. The
  manager can read the candidate before `finish`.
- **A summary first, then one section for each component**, in the order of
  the baseline. A table gives one row for each component. A section has the
  purpose, the files, the split mark, the public members, the leak groups for
  the members of the component, and the leak groups where the component is
  the caller.
- **The texts of the workers are in the report as the records have them.** A
  backslash goes before each character that Markdown reads as a mark.
- **A leak from test code is apart from a leak from production code**
  (decision M7). The tables count each role, and a section lists the groups
  of each role under its own label. The report counts the use sites in a type
  (M6) and the members with the class `unknown` (M4).
- **The caller component shows its leak groups too**, as a short list. The
  recorded questions of ticket S2 are on the component of the member only
  (open question 15).
- **The report has the proposals and the limits of the findings record.** It
  gives the numbers of the questions and of the gaps, and it names the fixed
  discovery result for their texts.
- **A long list has at most 20 items**, and then the number of the others, as
  in the questions of ticket S2.

The checks are the scenario, the unit tests of the texts, and the interface
tests of `collect`, `finish` and `verify`. The manager also wrote a second
program that makes the report from the rules, apart from the code of the
tool. The two programs must give the same bytes for the seeded repository and
for the Choom run.

**Outcome (2026-11-28).** The save pass makes the report. On the seeded
repository, `save collect`, `finish` and `verify` print these lines:

```text
Saved evidence/save-001/baseline.candidate.yaml: 4 components, 4 interfaces with 14 entries, 17 operations and 11 accesses.
Saved evidence/save-001/discovery.candidate.yaml: 5 questions and 6 gaps.
Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 1 split candidate and 2 proposals.
Saved evidence/save-001/report.candidate.md: the report of 4 components, in 178 lines.
Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.
Published the fixed files of save-001: baselines/baseline-check/baseline.yaml, runs/run-check/discovery.yaml, runs/run-check/findings.yaml and runs/run-check/report.md. The run run-check is complete. Run save verify.
Verified the complete run run-check: 8 registered files of save-001, the 4 fixed files have their SHA-256, and the 3 frozen records have their SHA-256.
```

The report of the seeded repository has the bytes of
[fixed-report.md](../../packages/producer/test/fixtures/passes/fixed-report.md),
which the manager made before the code of the tool. It is the outcome that
this change request names at its start. The report lists Billing as the leaky
component. It names `formatLine`, the call in `src/orders/orders.ts` at line
8, and the interface `billing-api`, which does not list the member.

**Two programs.** The manager wrote a second program that makes the report,
in another language, from the rules only. The worker did not read it. The two
programs give the same bytes for seven sets of records:

| Records | Result |
| --- | --- |
| The seeded run | The same 178 lines |
| The Choom run | The same 168,725 bytes |
| Five sets that the manager changed, to show the rules that no run shows | The same bytes each time. The sets have texts with each of the 13 characters, the two owners of a wrong owner, proposals that change an owner, a run without a leak group, lists of more than 20 items, and numbers of one item. |

The first comparison was after the first step of the worker, before the
report was a part of the save pass. It found no difference.

**A complete run on Choom.** The manager made the run again with the code of
this ticket: `run-pass-009`. The fixed discovery result and the fixed
findings record have the sizes of `run-pass-008`.

| Result | Value |
| --- | --- |
| Report | 168,725 bytes and 1,351 lines: 37 sections |
| Tables | 19: the results of the review, the components, and one for each of the 17 split candidates |
| Leak groups with their items | 49 |
| Code spans | 1,341 |
| Links | 3, and each leads to its fixed file |
| Files of the save attempt | 8, and 4 fixed files |

The run gives four findings:

- **The first 80 lines show the run.** The summary, the coverage and the
  table of the components come first. The table shows, for example, that
  Stage 3 entry review has 15 leak groups from production code, and that
  Snapshot text search is the caller of 10 leak groups.
- **The coverage shows what the comparison did not see.** The call graph
  bound 36,827 of 46,756 call sites (78.8%). 6,226 of the 16,618 edges are
  from or to a file without an owner, and 89 of the 515 files have no owner.
  A use from or to such a file is not a leak.
- **A Markdown parser reads the report as the rules intend.** Each of the 49
  leak groups has its items, no text of a record makes a mark, and each table
  row has the cells of its header. The first text of the rule gave each item
  three spaces. The worker saw that Markdown then reads the items of group 10
  and of each later group as a list of their own. The check of the manager
  finds this defect in the earlier text: 6 groups of Stage 3 entry review.
- **The texts of the workers need the backslash rule.** The texts of the
  Choom records have `<` 18 times, such as in
  `ReadonlyMap<string, IndexedFile>`.
  Without the backslash, a Markdown viewer hides the text between `<` and
  `>`.

The ticket set these rules:

- **The items of a leak group have the indent of its number**: three spaces
  for the numbers 1 to 9, and four spaces from 10.
- **A component with excluded paths shows them**, in one more item after its
  files. One component of Choom has such a path.
- **A number of one item has the noun for one**: `1 public member`.
- **The reasons for the class internal come one time for each component**,
  before the groups. On Choom, the reasons then have 7,632 characters. With
  the reason in each group, they have 22,441 characters.
- **A changed report gets the sentence of an earlier check.** `verify`
  compares the SHA-256 of `run.yaml` and the bytes of the candidate before it
  makes the report again. Thus only a unit test shows the sentence of the
  report in check 5.
- **`finish` removes a new file that a stopped `finish` left**, and then
  writes the fixed file again. A fixed file that has its bytes stays, with no
  write.
- **The number of lines in the line of `collect`** is the number of line
  feeds of the text.

Three limits stay open:

- **The report has the numbers of the questions and of the gaps, and not
  their texts.** The fixed discovery result has them, and the viewer shows
  them.
- **The report is long.** It has each explanation of the leak review. A
  reader who wants the facts of one component only reads its section.
- **No guide names the report yet.** Ticket D1 writes the guide of the pass
  workflow. It must tell the manager to give the path of the report to the
  user.

`bun run check` passed on the code of ticket S3: 2,901 unit tests, 299 DOM
tests, 249 integration tests, 235 scenarios with 4,770 steps, 1,591 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

##### S4 The report gives the unbound call sites by reason

The owner chose this ticket on 2026-11-29, after the review of ticket D1 found
three gaps of the report of ticket S3:

1. Ticket G3 says that the report gives the number of unbound call sites for
   each reason. The findings record has no such numbers, so the report does
   not give them.
2. The report names the unclassified edges `Uses of a member with the class
   unknown`. An unclassified edge can also have no named member, as 124 of the
   125 on Choom.
3. The report says that the call graph "bound" a call site when the site is not
   unbound. In the call graph record, `bound` is only a site with a declaration
   of the snapshot. The report counts the sites with a target outside the
   snapshot too: on Choom, 21,130 of 36,827.

```gherkin
Feature: Save the fixed result
  Scenario: The report has one section for each component
    Given a run with a published leak review
    When save finish writes report.md
    Then each component has its purpose, its split mark, its public members and its leaks
    And the report states the share of call sites with a known target and the unbound call sites for each reason
```

**First red** — The findings record has no unbound call sites for each reason,
and the report says that the call graph bound each site that is not unbound.

**Rules.** The fixed findings record gets `coverage.unboundReasons`: the six
reasons of the call graph record, each one time and in their order, with the
number of unbound call sites of each reason from its `unboundCounts`. The
validator checks that their numbers together are `coverage.callSites.unbound`.
The report then has these texts:

- `Call sites: 46756. With a known target: 36827 (78.8%).` A site has a known
  target when it is not unbound: a declaration of the snapshot or a target
  outside it. The table of the components and the section of each component
  use the same words.
- ``Unbound call sites: 9929. By reason: `computed-member` 1, ...``, with
  each reason that has one or more sites.
- `Unclassified uses: 125.` The paragraph after the list says what an
  unclassified use is.

The [pass records](../design/app-a/pass-records.md#the-report) give the texts,
and [fixed-report.md](../../packages/producer/test/fixtures/passes/fixed-report.md)
is the new report of the seeded repository: one more line.

The four decisions:

- **Behavior.** The last step of the scenario of ticket S3 changes. No new
  scenario.
- **Signals.** No new line. The line of `save collect` for the report counts
  one more line.
- **Dependency rule.** No change.
- **Interface.** The findings record has the new field
  `coverage.unboundReasons` and one more rule of the validator.

The manager made these decisions. The owner can change each of them.

- **The format version of the findings record stays 1.** No reader opens the
  record, and no run outside the work of this plan has one. The records of
  the earlier runs of the manager do not have the field, and the code check of
  each pass already refuses those runs.
- **The share stays the share with a known target**, as ticket G3 planned. A
  site with a target outside the snapshot cannot be a leak, so the comparison
  sees each site with a known target. The report does not give the number of
  sites outside the snapshot, because the findings record does not have it.
- **The reasons are for the whole run only.** The call graph record counts
  the reasons for the whole run, not for each file. A component keeps its
  total and its unbound call sites.

**Outcome (2026-11-29).** The fixed findings record has the unbound call sites
of each reason, and the report gives them. On the seeded repository, the
coverage of the report starts with these lines:

```text
- Call sites: 30. With a known target: 29 (96.7%).
- Unbound call sites: 1. By reason: `computed-member` 1.
```

The report of the seeded repository has the bytes of the new
[fixed-report.md](../../packages/producer/test/fixtures/passes/fixed-report.md):
179 lines. The second program of the manager, which makes the report from the
rules only, gives the same bytes for the seeded run and for each of the five
changed sets of records. Two of these sets show the new rules: one has three
reasons, and one has no unbound call site.

**A complete run on Choom.** The manager made the run again with the code of
this ticket: `run-pass-010`. Its report has 168,996 bytes and 1,352 lines, and
the second program gives the same bytes. The coverage of the report has these
lines:

```text
- Call sites: 46756. With a known target: 36827 (78.8%).
- Unbound call sites: 9929. By reason: `computed-member` 1, `computed-callee` 270, `untyped-value` 347, `unresolved-type` 9290 and `unknown-member` 21.
```

The six reasons of the findings record have the numbers of `unboundCounts` of
the call graph record, and together they are the 9,929 unbound call sites.
The edges of the coverage now have `Unclassified uses: 125`. The outcome of
ticket S3 says that the call graph bound 36,827 call sites. Correct: 36,827
call sites have a known target, and 15,697 of them have a declaration of the
snapshot.

The ticket set these rules:

- **The reasons in the report are a list of the report**: `a, b and c`. Only
  a reason with one or more sites is in the list.
- **A findings record with seven reasons breaks a limit** of the contract, and
  a record with five reasons breaks a rule. These are the two codes that the
  validator gives for other lists.
- **The save pass checks the form of `unboundCounts`.** A call graph without
  the six reasons in their order gets the sentence of a record that is not a
  call graph. The comparison does not read the field, so its rules do not
  change.

The guide, the call graph cookbook and the save cookbook use the new words.

`bun run check` passed on the code of ticket S4: 2,915 unit tests, 299 DOM
tests, 249 integration tests, 236 scenarios with 4,799 steps, 1,603 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

##### S5 The caller component shows the question of its leak

The owner chose this ticket on 2026-12-02 with the answer to
[open question 15](#open-questions-for-the-owner). Ticket S2 put the question
of a leak group only on the component that owns the member. For 45 of the 49
leak groups of Choom, the leak review selected "leak", and the question is for
the caller: `Must <caller name> stop this use?` The page of the caller
component did not show it.

```gherkin
Feature: Save the fixed result
  Scenario: The discovery result carries the findings as recorded questions
    Given the fixed baseline and discovery result of the seeded repository
    When I open the baseline and attach the discovery result
    Then Billing shows a recorded question about formatLine and the Orders call
    And Orders shows the three recorded questions about its uses of Billing
    And Reporting shows a recorded question about its two parts
```

**First red** — Orders shows no recorded question, because the question of a
leak group has one subject: the component that owns the member.

**TDD** — Unit-test the subjects of the question of a leak group from
production code, of a group from test code and of a split candidate. Then run
the scenario through the discovery attachment, as in ticket S2.

**Rules.** The question of a leak group has two subjects, in this order: the
component that owns the member, then the caller component. The two are always
different, because a leak is a use from another component. The question of a
split candidate keeps one subject, its component. The ID, the place, the text
and the evidence of each question do not change. The viewer puts a question on
each component that a subject names, so no code of the viewer changes. The
[pass records](../design/app-a/pass-records.md#the-fixed-discovery-result)
give the two subjects.

The four decisions:

- **Behavior.** The scenario of ticket S2 gets one new step for the caller
  component. No new scenario.
- **Signals.** No change. The number of questions does not change.
- **Dependency rule.** No change.
- **Interface.** No record changes. The discovery result contract permits 1 to
  100 subjects for a question.

The manager made these decisions. The owner can change each of them.

- **The component that owns the member is the first subject.** A reader that
  takes only the first subject gets the subject of ticket S2.
- **Each leak group gets the two subjects**, also a group from test code. Its
  caller component is the component that owns the test files.
- **The text does not change.** It names the caller and the owner of the
  member.
- **The fixed findings record and the report do not change.** Their leak
  groups name the two components.
- **The hand-written fixed files of ticket W2 do not change.** They show the
  form that the viewer reads, and not the texts of the save pass. The scenario
  of this ticket shows the placement on two components.

**Outcome (2026-12-02).** The question of a leak group has two subjects: the
component that owns the member, and then the caller component. On the seeded
repository, Orders shows the three questions about its uses of Billing, in the
order of the findings record. Billing shows the same three questions. The
question of the split candidate shows only on Reporting.

**The Choom run.** The manager gave the saved records of `run-pass-010`
(ticket S4) to the save builders of this ticket, without an LLM call. Then the
readers and the placement of the viewer opened the new files.

| Result | Value |
| --- | --- |
| Fixed baseline, fixed findings record and report | The same bytes as in `run-pass-010` |
| Fixed discovery result | 110,478 bytes. It had 109,222 bytes before the ticket. |
| Questions | 69, with the same IDs, texts and evidence. The 49 questions of the leak groups have two subjects. |
| Places of the questions of the save pass in the viewer | 115: two for each of the 49 leak groups, and one for each of the 17 split candidates. It was 66 before the ticket. |
| Components with a question of the save pass | 26 of 37. It was 23 before the ticket. |
| Caller components | 16. Snapshot text search is the caller of 10 groups, and it now shows 11 questions. |
| Components with their first question | 3: Export listing, Source graph and Discovery views |

The limit of ticket S2 stays: the viewer has no list of the questions, so a
reader opens a component to find its questions.

`bun run check` ran on the code of ticket S5 while other work on the machine
gave a load average of 50 to 130. Lint, 2,290 unit tests, 299 DOM tests, 119
integration tests, 160 scenarios with 1,614 steps, the cookbook check, the
contracts and the type check passed. Of the interface tests, 1,042 passed and
3 failed. In each failed test, one command of the producer took more than its
limit of 120 seconds. Then the three test files passed alone: 93 tests. The
checks of the dependencies, the unused code and the duplicates (0 clones)
passed too.

### D. Guide and design text

##### D1 The guide describes the pass workflow

Not a code ticket. Write the new guide and one short cookbook for each pass in
`docs/design/app-a/`. Put the goal and the method first. Put a field table and
one example for each new record in `pass-records.md`. Limits: the guide at most
250 lines, each cookbook at most 300 lines. Keep the old guide as
`start-here-six-stages.md` until ticket R1. Change the two design sentences that
[Decisions](#decisions) names, and the Appendix A recovery process. Make
`passes` the default workflow.

Add these steps to the manager review before `components finish`:

- Select three components. Read two files of each. Compare the files with the
  purpose and the grouping reason.
- Read one file of each unknown owner.
- Read the parts of each split candidate.

Add these rules for a run that hides the declarations (evaluation E1 on Choom,
findings F9 and F20):

- Before the run, search the snapshot for the name of each declared component.
  Hide each file that repeats a declaration, such as a README, example data
  and a test fixture.
- Give each worker a work folder of its own. Keep the reference groupings out
  of each folder that a worker can use.
- After the run, read the list of tool calls of each worker session.

Add these rules for the messages of the manager (evaluation E2, finding F29):

- Give each command of a message with its settings, so that it works in a new
  shell.
- When two runs must not see each other, put each run and its review folder in
  a parent folder of its own.
- When a worker stops with an error of the API, resume the same worker. Its
  notes and its read records are saved.

**Rules.** The ticket has five parts:

1. **The guide.** `start-here.md` becomes the guide of the pass workflow, at
   most 250 lines. The goal and the method come first. The guide has the rules
   of the manager from the evaluations: the review steps before
   `components finish` above, the rules for a run with hidden declarations
   (findings F7, F9, F20 and F47), the rules for the messages of the manager
   (finding F29) and the division of the interface pass (finding F39). It
   tells the manager to give the path of the report to the user. The old guide
   is now `start-here-six-stages.md`, until ticket R1. Each link to a section
   of the six stages goes to the old guide.
2. **Five cookbooks**, at most 300 lines each, one for each pass after
   Stage 1: `components-cookbook.md`, `interfaces-cookbook.md`,
   `call-graph-cookbook.md`, `comparison-cookbook.md` and
   `save-cookbook.md`. Stage 1 keeps `step-1-cookbook.md`. Each cookbook has
   the same parts: the goal of the pass, its inputs and its result, the
   commands in their order, the review of the manager before `finish`, the
   problems and what to do, and the records, with links to `pass-records.md`.
   A cookbook has no field table of its own.
3. **The record text.** `pass-records.md` has a field table and one example
   for each new record. The examples come from the seeded run of the tests.
4. **The design.** The two sentences of decision O2 change. Appendix A
   describes the pass workflow as its recovery process, and the six stages
   until ticket R1.
5. **The default.** A run without `CHOOM_WORKFLOW` uses the pass workflow.
   `CHOOM_WORKFLOW=stages` selects the six stages. The old guide and the
   runbook of the [first real run](../design/app-a/first-real-run.md) set it.

The four decisions:

- **Behavior.** One new scenario in
  [pass-workflow.feature](../../cookbook/behavior/producer/pass-workflow.feature):
  a run without a workflow setting uses the pass workflow.
- **Signals.** Three refusals and one line change:
  - `stage-1 start` with another value: `Unknown workflow in CHOOM_WORKFLOW:
    "<value>". Set it to passes or stages, or leave it unset for passes.`
  - A command of the six stages on a pass run: `This run uses the pass
    workflow. stage-2 is a command of the six-stage workflow. A run of the six
    stages needs CHOOM_WORKFLOW=stages at stage-1 start.`
  - A pass command before Stage 1 writes `run.yaml`: `This run has no
    run.yaml. components is a command of the pass workflow. Complete Stage 1
    first.`
  - The line of `stage-1 finish` for a pass run: `Stage 1 saved. Run verify,
    then continue to the component pass.` A run of the six stages keeps
    `continue to Stage 2`.
- **Dependency rule.** No change.
- **Interface.** No record changes. A pass run has `workflow: passes`, and a
  run of the six stages has no field, as before.

The manager made these decisions. The owner can change each of them.

- **The cookbooks have the names of the commands**, so that the operator finds
  the cookbook of a command.
- **No pass saves a cookbook in the run.** The worker of a pass reads the
  prompt that the tool saves in the attempt. A cookbook is for the manager.
- **Hidden paths and Stage 1 (finding F7).** `CHOOM_HIDE_PATHS` stays a
  setting of the component attempt. In a run with hidden declarations, the
  manager gives the Stage 1 worker the hidden paths, and the worker does not
  ask for an excerpt of such a file. Before `components start`, the manager
  searches the Stage 1 evidence for the hidden paths. An excerpt of a hidden
  file ends the blind run: make a new run.
- **The division of the interface pass (finding F39).** The tool checks a
  complete packet only. The manager gives each worker a part of the
  components and joins the parts into one packet before `interfaces check`.
  An option that checks a part stays an open limit.
- **One interface pass.** The guide describes one interface pass in a run.
  Open question 12 stays open, and the report states the limit.
- **The links of Stage 1.** The links of `step-1-cookbook.md` to a section of
  the review of the manager go to the old guide, because those sections apply
  to Stage 1 of both workflows. Ticket R1 moves those sections before it
  removes the old guide.

The checks are the new scenario, the unit and interface tests of the default,
and `bun run check`. The manager also checks that each relative link and each
anchor of the changed documents leads to a file and a heading, that the guide
and the cookbooks keep their line limits, and that each command, action,
setting, file name and sentence that they give is in the tool or in the
record text.

**Outcome (2026-11-29).** The pass workflow is the default, and its documents
are complete:

| Document | Lines | Content |
| --- | --- | --- |
| [start-here.md](../design/app-a/start-here.md) | 250 | The guide of the manager: the goal and the method, the folder of a run, the rules for the messages and the workers, the environment, the order of the passes, the review before `finish`, a run with hidden declarations, the progress report, the refusals, and the hand-off with the report first |
| [components-cookbook.md](../design/app-a/components-cookbook.md) | 294 | Pass 2, with the three new review steps |
| [interfaces-cookbook.md](../design/app-a/interfaces-cookbook.md) | 292 | Pass 3, with the freeze and the division of the work |
| [call-graph-cookbook.md](../design/app-a/call-graph-cookbook.md) | 194 | Pass 4, with the review of the coverage |
| [comparison-cookbook.md](../design/app-a/comparison-cookbook.md) | 294 | Pass 5, with the leak review |
| [save-cookbook.md](../design/app-a/save-cookbook.md) | 242 | Pass 6, with the hand-off and the human decisions |
| [pass-records.md](../design/app-a/pass-records.md) | 4,028 | 20 new examples, and field tables for `llm-call.yaml`, `not-assessed.json`, `save.json` and `finish.json` |
| start-here-six-stages.md | 700 | The old guide, with `CHOOM_WORKFLOW=stages` |

Each of the 20 new examples has the values of a record of the complete
seeded run. A script compared each block with its file. The design document
has the two new sentences of decision O2 and the two new fixed files of a pass
run. Its Appendix A has the pass workflow as the first recovery process. The
documents of the six stages now link to the old guide.

`stage-1 start` without `CHOOM_WORKFLOW` saves `workflow: passes`. The three
refusals and the line of `stage-1 finish` have the texts of the signals above.
The tests of the six stages set `CHOOM_WORKFLOW=stages` in the shared support
of a Stage 1 run. The tests of the default remove the setting.

**Two reviews.** Each cookbook worker checked its links and its sentences.
Then a new reviewer checked the six new documents against the tool, the
record text, the plan, the evaluation records and the two complete runs. Each
of the 48 tool sentences of the documents is in the code with that form. Each
number of the Choom run and of the evaluations is correct. The reviewer found
11 problems, and the manager corrected each of them:

- **One advice was wrong (high).** For a changed producer code, the call graph
  cookbook said to continue with the code of the recorded commit. The digest
  includes the local changes, and the two real runs had local changes. The
  advice is now the code with the recorded code digest.
- **Who writes the review folder.** The guide said that the worker writes
  its three files. In each real run, the manager joined the parts in
  `packet.yaml` and wrote `llm-response.md` and `llm-call.yaml` after the
  workers ended. The guide now says this, with the rule of finding F39.
- **The progress report.** A `progress.md` before `stage-1 start` makes the
  run folder, and then `stage-1 start` refuses the run. The guide now says to
  make it after `stage-1 start`.
- **Eight small corrections.** The guide and the cookbooks have one rule for a
  changed frozen record. A run folder in the checkout is a direct child of
  `$CHOOM_TOOLS/work-choom/`. A read example, the sentence of a `finish`
  without `collect` and the advice for a refused read are correct now. The
  last step of the Stage 1 cookbook goes back to the guide of the workflow.

The workers and the reviewer found these facts in the code and the records:

- **The decider check reads the call records of a pass run.** The record
  format named only the call records of the six stages. It now names them
  both. The interface documentation of a version 6 baseline can get a
  decision, as in versions 2 to 5.
- **Three gaps of the report of ticket S3.** Ticket G3 says that the report
  gives the number of unbound call sites for each reason. The findings record
  has no such numbers, so the report does not give them. The report names the
  unclassified edges `Uses of a member with the class unknown`. But an
  unclassified edge can also have no named member, as 124 of the 125 on Choom.
  The report also says that the call graph "bound" 36,827 call sites (78.8%).
  These are the sites with a known target, as ticket G3 planned. 21,130 of
  them have a target outside the snapshot. In the call graph record, `bound`
  is only the 15,697 sites with a declaration of the snapshot.

Three limits stay open:

- **The guide is not tested by a run.** Evaluation E3 tests it: a new manager
  runs all passes on a repository that the authors of the prompts did not use.
- **The old guide keeps sections that Stage 1 uses.** Ticket R1 moves them
  before it removes the old guide.
- **No option checks a part of a packet** (finding F39). It applies to the
  notes of the reading workers of pass 2 too.

`bun run check` passed on the code and the documents of ticket D1: 2,901 unit
tests, 299 DOM tests, 249 integration tests, 236 scenarios with 4,799 steps,
1,591 interface tests, and the checks of the cookbook, the contracts, the
dependencies, the unused code and the duplicates. The Docker suite passed: 1
test and 2 scenarios. After the check, the last step of the Stage 1 cookbook
changed. The two test files that compare the saved copy of that cookbook
passed again (6 tests), and so did the check of the cookbook. A script found
no broken link and no broken anchor in the 822 links of the changed documents.

##### D2 Correct the guide and the prompts after evaluation E3

The run manager of [evaluation E3](CR-006-evaluation-E3-bitcoin-metric.md)
recorded 18 places where the guide, the cookbooks or the prompts were not
sufficient. The record adds the findings F62, F64, F65 and F66. This ticket
corrects them.

```gherkin
Feature: Correct the guide and the prompts after evaluation E3
  Scenario: Stage 1 refuses a role selector that selects no file
    Given a Stage 1 review that gives the role tests to the selector lib/**
    When the operator runs stage-1 finish
    Then the command refuses and names the selector and the form of a selector

  Scenario: The interface check names an internal type of a public member
    Given an interface packet that marks createInvoice public and its return type Invoice internal
    When the operator runs interfaces check
    Then the check names Invoice and the rule of a type of a public member
```

**First red** — `stage-1 finish` accepts a role selector that selects no
file, and `interfaces check` accepts a public member whose own types are
internal.

**Rules.** The ticket has three steps:

1. **A measurement of the type rule** (finding F62, gap 15), before any change
   of the interface prompt. Ticket I6 limited the rule to one step, because
   in E5 the rule made 23 members public that no other component uses
   (finding F43). In E3 the limit made the row types of public payloads
   internal, and these types give 4 of the 7 leak groups from production
   code. The manager applies three rules to the records of E3 and E5:
   - **A, one step:** the present rule.
   - **B, the data of a public member:** a type that a public member returns
     or takes is public. Each type that the fields of such a type name is
     public too, at each depth. The types in the signatures of the methods of
     such a type do not count.
   - **C, two steps.**
   For each rule, the manager counts the members that change class, the
   members of them that another component uses, and the leak groups that go
   away. The owner then selects the rule.
2. **The documents**, with no change of the tool:
   - The guide gets the message of the Stage 1 worker in the pass workflow
     (gap 1) and the measure of the tokens (finding F64, gap 6).
   - The message of a worker gets two rules: no file in the scratchpad of the
     manager session, and no tool of the app session (finding F65, gaps 7
     and 8).
   - The guide says that the manager writes "not tested" for the steps in the
     viewer when it did not load the fixed files (gap 17).
   - The Stage 1 cookbook gets the form of a role selector (gap 2) and the
     rule of `mixed` that `stage-1 finish` checks (gap 3).
   - The Stage 1 cookbook gets a step that looks for test code in the source
     folders (gap 9), and the content of `llm-response.md` in the pass
     workflow (gap 4). It says that Stage 1 has no `check` action (gap 5).
   - The save cookbook says how `baseline next` makes a version: from the
     published baseline and one decision record. Thus a second decision record
     repeats the decisions of the first (finding F66, gap 18).
3. **The prompts and two checks of the tool**, red first:
   - `stage-1 finish` refuses a role selector that selects no file of the
     inventory (gap 2).
   - `interfaces check` names each type of a public member that the packet
     does not mark public, by the rule that the owner selected (gap 11). The
     interface cookbook gets this check in its review.
   - The interface prompt gets the type rule of the owner, and a rule for the
     files that a framework loads by their paths (gap 10). It also gets a rule
     for the documents of the repository that no component owns (gap 14).
   - The component prompt gets a rule for a search for the name of a table or
     a column (gap 12). It also gets a rule for the state of rows that a file
     writes through another file (gap 13).
   - The leak review prompt gets a rule for a test file that checks two
     components (gap 16).
   Each prompt stays at most 8 KiB. After tickets I6 and L7, the largest
   interface prompt of the tests had 65 bytes free, and the largest leak
   review prompt 105 bytes. Thus each new rule needs shorter text at another
   place.

The four decisions:

- **Behavior.** The two new scenarios above. The scenarios of the three
  prompts get the new rules.
- **Signals.** One new refusal of `stage-1 finish`, and one new problem of
  `interfaces check`.
- **Dependency rule.** No change.
- **Interface.** No record changes. The problem of `interfaces check` uses
  the present form of a problem.

The manager recommends these rules. The owner can change each of them.

- **The type rule:** rule B, if the measurement shows two results. It must
  remove the false leak groups of E3, and make few members public in E5 that
  no other component uses. Else the present rule A, and the leak review keeps
  the correction of such groups. After the measurement, the manager
  recommends rule B-same (see below).
- **A file that a framework loads by its path** has no public member, as a
  file that other components start only as a command. Examples are a route
  handler and a page or a layout of Next.js.
- **A search for the name of a table or a column** is permitted. The worker
  cites it for the file that defines the table. The other files of its result
  are not a reason to group files.
- **The rows of a table are the state of the component that defines the
  table.** A file that writes rows through the helper of another file has no
  state of its own for them.
- **A test file that checks two components** gets `wrong-owner` only when each
  use of the file goes to the other component. Else its group gets `leak` or
  `interface-too-narrow`.
- **Test code in a source folder** has the role tests in Stage 1, such as a
  file that imports a test runner.

**The measurement (2026-11-30).** A worker applied the rules to the records of
E3 and E5 with the TypeScript type checker, and checked its edge classes
against the two comparison records. The measurement also has two variants that
the first numbers asked for:

- **B-same:** rule B inside one component. A type of a component changes
  class only through a public member of the same component.
- **A-full:** rule A from each public member and each public type, one step,
  inside one component.

| Rule | E3: members that change class | E3: of them, no user in another component | E3: false groups from production code that go away | E5: members that change class | E5: groups that go away, each a leak for the review of E6 |
| --- | --- | --- | --- | --- | --- |
| A, one step | 0 | 0 | none | 2 | 4 from production code and 1 from test code |
| B | 15 | 12 | 3: leak-9, leak-10 and leak-11 | 5 | 9 and 1 |
| C, two steps | 15 | 12 | 2 | 5 | 9 and 1 |
| B-same | 15 | 12 | 3: leak-9, leak-10 and leak-11 | 0 | none |
| A-full | 16 | 13 | 2 | 0 | none |

The results:

- **A rule that crosses components hides real leaks.** In E5 each change of
  A, B and C makes a type of one component public, because a public member of
  another component names it, such as `IndexedFile` through `ripgrepResult`.
  The leak review of E6 selected `leak` for each group that goes away. Thus
  the present rule permits this error too.
- **Inside one component, E3 loses nothing.** Each change of B in E3 is inside
  its component, so B-same removes the same 3 false groups.
- **No rule removes leak-7 of E3** (`RiskDataPoint`), because the run gives its
  report class and its payload the class `unknown`.
- **The cost.** B-same makes 12 members of E3 public that no other component
  uses, such as `LiquidityMeta` and `Regime`. In E5 it changes no class.

The manager now recommends **B-same** in place of rule B. The files are in
`~/git/work-choom/d2-measure/`. On 2026-12-01 the owner chose rule B-same, and
the manager's other recommendations stand.

The record text has the rules of step 3:
[the interface prompt](../design/app-a/pass-records.md#interface-prompt) and
check 10 of
[the interface packet](../design/app-a/pass-records.md#the-checks-of-the-interface-packet),
the rules of [the component prompt](../design/app-a/pass-records.md#component-prompt),
and the rule of a wrong owner of
[the leak review prompt](../design/app-a/pass-records.md#leak-review-prompt). The
Stage 1 cookbook has the refusal of a selector. The scenarios are in
`interface-pass.feature` and `component-boundaries.feature`.

**Outcome (2026-12-01).** The guide, the cookbooks, the three prompts and two
checks of the tool have the corrections of E3.

- **The documents.** The guide gives the review of Stage 1 to a fresh worker,
  says what the reported tokens measure, and adds two rules to the message of
  a worker. It writes "not tested" for viewer steps that the manager did not
  make. The Stage 1 cookbook has the form of a selector, the rule of `mixed`,
  test code in a source folder, and the content of `llm-response.md`. The
  save cookbook says that decision records do not chain. The cookbooks of
  passes 2, 3 and 5 have the new rules of their prompts.
- **The refusal of a selector.** `stage-1 finish` refuses a role selector that
  selects no file: `The selector lib/** of the role record 2 selects no file of
  the inventory. A selector is the exact path of a file or of a folder, such as
  lib/ or lib. It is text, not a pattern.` The check found two wrong selectors
  in the support of the tests. One selected `app.ts`, which the seeded
  repository does not have, and one was the pattern `src/**/*.ts`.
- **Check 10, the type rule B-same.** On the packet of E3, check 10 names the
  same 15 types as the measurement, and on the packet of E5 it names none. A
  sentence names the start member, the type at the root of the chain and the
  nearest type with the field. An example from E3:

  ```text
  The type lib/report/global-liquidity-meta.ts#Regime has the class internal. The type rule makes it public: lib/report/global-liquidity-report.ts#GlobalLiquidityReport.getGlobalNetLiquidity names lib/report/global-liquidity-report.ts#GlobalLiquidityPayload in its signature, and a field of lib/report/global-liquidity-meta.ts#LiquidityMeta names it.
  ```

  The check needs the type checker, so `interfaces check`, `finish` and
  `verify` now read the settings record and the files of the snapshot. No
  record changes.
- **The prompts.** Each prompt has its new rules, and each stays below
  8 KiB. Shorter text made the room: repeated sentences, reasons and examples,
  and no rule.

  | Prompt | Bytes before | Bytes after | Bytes free after |
  | --- | --- | --- | --- |
  | Interface | 8,127 | 8,178 | 14 |
  | Component | 8,130 | 8,164 | 28 |
  | Leak review | 8,087 | 8,150 | 42 |

The ticket set these rules of check 10, which the record text gives:

- **The start members** are the public functions, values, classes and
  namespaces, and the members of a public class, value or namespace that are
  not `private` or `protected`.
- **A member names a type** in a parameter, the return value, its declared
  type, or a constraint or a default of a type parameter. A class names only
  its type parameters. The check reads the written types only, and it does not
  follow `extends` or `implements`.
- **A field** is a property, an index signature or an accessor that is not
  `private`, `protected` or `static`. The definition of a type alias is data
  too.

Four limits stay open:

- **The interface prompt has 14 bytes free.** Its next rule needs shorter
  text at another place.
- **The prompt does not name each case of check 10**, such as a member of a
  namespace. Check 10 names each type that such a case makes public, so the
  worker corrects it.
- **No scenario checks the rule of a search for a table** or the rule of a test
  file of two components. Unit tests check them.
- **A false leak group stays when a run gives a report class the class
  `unknown`**, as `RiskDataPoint` in E3. No type rule starts from an unknown
  member.

`bun run check` passed on the code of ticket D2: 2,964 unit tests, 299 DOM
tests, 249 integration tests, 238 scenarios with 4,860 steps, 1,607 interface
tests, and the checks of the cookbook, the contracts, the dependencies, the
unused code and the duplicates. The Docker suite passed: 1 test and 2
scenarios.

### R. Retire the six stages

##### R1 Remove the commands of Stages 2 to 5

Do this only after the owner decides it (see
[Open questions](#open-questions-for-the-owner)). The producer code record binds
a run to the code that started it, so a removal does not change an old run. Keep
the shared modules that the passes reuse.

On 2026-12-01 the owner decided to retire the six stages now (open question 2).
The save pass replaces Stage 6, so the ticket removes Stage 6 too.

```gherkin
Feature: A run uses one workflow
  Scenario: The six stages are retired
    Given a target repository
    When the operator runs stage-1 start with CHOOM_WORKFLOW=stages
    Then the command refuses and names the pass workflow
```

**First red** — `CHOOM_WORKFLOW=stages` starts a run of the six stages.

**The measurement.** An import graph of `packages/producer/src`, with the
helpers that a command starts as a process, gives the code that only the six
stages use: 39 files and 8,304 of the 29,550 lines. Two more files serve only
the Knip image: `check-knip-image.mjs` and `stage-2-plugin-patterns.ts`. The six
stages also have 44 files of interface tests with approximately 240 tests, the
Docker suite (`stage-4-toolchain.test.ts` and `knip-plugins.feature`), scenarios
in approximately 16 feature files, and 4,855 lines of step cookbooks and guide.
54 files are shared with Stage 1, the passes, the save pass and the baseline
commands, and they stay.

**Rules.** The ticket removes:

- the commands `stage-2`, `stage-2-consolidate`, `stage-3`, `stage-3-finish`,
  `stage-4`, `stage-4-inspect`, `stage-4-5-publish`, `stage-5` and `stage-6`,
  the code that only they use, and the Knip and graph images;
- their tests: the interface tests of Stages 2 to 6, the unit tests of the
  removed modules, the Docker suite, and the scenarios of the six stages;
- the step cookbooks 2 to 6 and `start-here-six-stages.md`. First the sections
  of the old guide that Stage 1 uses move to the Stage 1 cookbook (decision of
  D1);
- the parts of `record-format.md` and of the contracts that only the records of
  Stages 2 to 6 use;
- the description of Stages 2 to 6 in Appendix A of the design.

It keeps:

- Stage 1 and `recover-capture`, the pass commands, `baseline decide` and
  `baseline next`, and the duplication assessment;
- the readers of a completed run. A completed run of the six stages stays
  readable for decisions and for the duplication assessment, and the viewer
  opens its fixed files. The run manifest keeps the fields of such a run;
- the field `workflow` of the records.

`stage-1 start` refuses `CHOOM_WORKFLOW=stages` before it makes the run folder:
`The six stages are retired (ticket R1 of CR-006). Leave CHOOM_WORKFLOW unset
for the pass workflow.` The value `passes` stays valid.

The four decisions:

- **Behavior.** The scenario above replaces "A stage command meets a pass
  run". The scenarios of the six stages go.
- **Signals.** One new refusal. The command line no longer lists the removed
  commands.
- **Dependency rule.** The rules and the probes of the removed modules go.
- **Interface.** The contract models that only the removed code uses go. The
  run manifest and the records that a completed run of the six stages has
  stay.

The manager made these decisions. The owner can change each of them.

- **No migration of an old run.** Its fixed files stay valid, and no command
  continues an incomplete run of the six stages.
- **The first real run uses the pass workflow** (open question 1). The draft
  tickets of the Step 1 report that change Stages 2 and 3 close.
- **The facts that only the six stages assess stay "not assessed"** in a pass
  run: entry candidates with Knip, resource access, system entry points and
  the code units of symbol selectors. A later change request can add passes for
  them.
- **The repository needs no Docker engine for its checks** after the ticket.
  The guide, the README and the check environment say so.
- **Three steps, one worker at a time**: the code and its tests, then the
  contracts, then the documents. `bun run check` runs after each step.

**Outcome (2026-12-01).** The producer has one workflow. The command line lists
`stage-1`, the five pass commands, `baseline`, `duplication` and
`recover-capture`. `stage-1 start` refuses `CHOOM_WORKFLOW=stages` with the
sentence of the rules, before it makes the run folder. A pass command refuses a
run of the six stages, as before.

Three workers did the steps, one at a time. The first removed the commands of
Stages 2 to 6 with their code, their tests, the Docker suite, their scenarios
and the contract models that only they used. Thus the code and the contracts
were one step. The second removed the documents of the six stages. A
measurement after the first step found code that the kept files still held only
for the six stages, so a third worker removed it. The largest parts were the
shared record validator `validateRecords`, the Stage 4 references query, the
rule lists of Stage 4 and the publication functions of Stage 6. Without the
generated files, `packages/producer/src` went from approximately 29,550 to
15,558 lines.

| Removed | Files | Lines |
| --- | --- | --- |
| Producer source | 65 | 12,067 |
| Producer tests: 48 interface, 30 unit, 13 support, 5 fixture and 4 integration files | 100 | 13,505 |
| Scenarios and their steps | 14 and 22 | 394 and 2,540 |
| Rule lists of Stage 4 (`packages/producer/rules`) | 2 | 528 |
| TypeSpec files of the rule lists | 2 | 217 |
| Old guide and step cookbooks 2 to 6 | 6 | 4,855 |

The line counts are those of the last commit, except the old guide, which was
not in a commit under its new name. The kept files lost lines too, such as
`stage-6-records.ts` (555 to 139 lines) and `stage-4-references.ts` (277 to 91
lines).

- **The check of unused code.** knip made each file of the producer source an
  entry, so it could not find an unused export there. The entries are now the
  command helpers, the helpers that Stage 1 starts, the generated files and the
  tests. With the new entries and before the removal, knip reported 48 unused
  exports and 46 unused exported types. After the removal it reports none.
- **The documents.** The Stage 1 cookbook got the three sections of the old
  guide that Stage 1 uses: choose source ranges, review before finish and record
  a correction. `record-format.md` describes only the records that a kept
  command or the viewer reads (2,133 to 1,294 lines). `first-real-run.md` is a
  runbook for the pass workflow. The README describes the pass workflow and says
  that no check needs a Docker engine. In the history files, 13 links to removed
  files are now plain text, and so are 15 links that were broken before R1. A
  link check of the 75 Markdown files finds no broken link, except in a report
  fixture whose links name the files of a run.
- **The refusals.** Three refusals of the baseline command named only a run
  that Stage 6 completed. They now name a pass run after `save finish` too.
- **The contracts.** The models of the rule lists went: `BehaviorEntryCallRule`,
  `ResourceAccessRule` and their 13 scalars. The schema bundle lost their 15
  definitions. The run manifest and `RequiredGaps` stay, because a completed run
  of the six stages has them.
- **The dependencies.** The producer package no longer declares `knip` and
  `dependency-cruiser`. The root package keeps them for the checks.
- **The tests of the kept readers.** They still write a completed run of the
  six stages and read it. Only tests used `fixedDiscovery` and
  `parseSnapshotText`, so these functions moved from the source into the test
  support. Ten new cases in `record-baseline.test.ts` keep the coverage of
  `checkBaselineDocument` that only the tests of the removed validator gave.

`bun run check` passed in 14 minutes 35 seconds after the third step, with no
Docker engine:

| Tests | Code of D2 | After R1 |
| --- | --- | --- |
| Unit | 2,964 | 2,290 |
| DOM | 299 | 299 |
| Integration | 249 | 119 |
| Scenarios and steps | 238 and 4,860 | 160 and 1,613 |
| Interface | 1,607 | 1,080 |
| Docker suite | 1 test and 2 scenarios | Removed |

The checks of the cookbook, the contracts, the dependencies, the unused code and
the duplicates pass too. `bun run check` also passed after the first step. The
documents step ran the checks of its files: the link check, the cookbook check,
lint and the two tests of the saved copy of the Stage 1 cookbook.

These parts stay, as limits of the ticket:

- The kept modules keep their old names, such as `stage-4-references.ts` and
  `stage-6-files.ts`. A rename is not part of R1.
- Some kept functions still make results that only the six stages read: the
  project gaps and the outside reads of `snapshot-project.ts`, the parser
  options and the path aliases of `compilerContexts`, the resource call sites
  of `fileSites`, and the check of accepted statements against a frozen
  reference (`checkProposedIntent`). They run in kept paths, so their removal
  changes behavior and needs a ticket of its own.
- knip cannot find an export that only tests use. A check with production
  entries only found such exports, and each belongs to kept behavior.

## Saved data

| Record | Made by | Contents |
| --- | --- | --- |
| Outline | Tool, pass 2 | Declarations, exports and members of each source file, with lines. No imports. |
| File notes | LLM, pass 2 | For each production source file: behavior, hidden decisions, owned state, read ranges, or the reason why nobody read it. |
| Components, code mapping | LLM, pass 2 | The existing baseline `components` and the existing code mapping. Each file has one owner or an unknown owner with a reason. |
| Split candidates | LLM, pass 2 | Component, two or more parts with their files or symbols, the reason and the read ranges. |
| Surface inventory | Tool, pass 3 | Each member that outside code can name, with its range, signature and export routes. |
| Classification | LLM, pass 3 | `public`, `internal` or `unknown` for each member of the inventory, with the reason. |
| Interfaces | LLM, pass 3 | The existing baseline `interfaces` with entries. `publicAccess` equals the public members. |
| Freeze record | Tool, pass 3 | The digests of the model: components, code mapping, split candidates, classification and interfaces. |
| Call graph | Tool, pass 4 | Edges, coverage of each file, unbound call sites, module names that do not resolve, files that the tool did not read, tool inputs and limits. |
| Comparison record | Tool, pass 5 | Uses, leak groups, unowned and unclassified sites, the summary of each component, split evidence. |
| Leak review | LLM, pass 5 | One explanation for each leak group, and the correction proposals. |
| Findings record | Tool, pass 6 | Fixed. Split candidates, leak groups with their explanations, proposals, summaries and coverage. Bound to the baseline ID and digest. |

**Fixed files.** The fixed baseline keeps format version 6. Ticket W2 showed
that it can. Its boundary review has:

- the identity, the component scopes and the units;
- the public members as public operations;
- the internal members of the leak groups as private operations;
- the use sites between components as accesses: the leaks, and the uses of
  public members up to the limits of the viewer.

The boundary review has no rules and no checks, so nothing in the baseline
calls a leak a violation.

The fixed discovery result keeps format version 2. `dependenciesRef` names the
call graph. `entryAnalysisRef` and `resourceAccessRef` name a saved record that
says "not assessed in the pass workflow", each with a gap.

Ticket W2 showed that the viewer reads these files without a change.

## Delivery and checks

The [feature workflow](../engineering-guidelines/new-feature-planning.md)
requires four decisions for each component that changes. Register each new
artifact in the `component.yaml` of its owner.

| Owner | Behavior to test | Signal to inspect | Dependency rule | Interface to update |
| --- | --- | --- | --- | --- |
| [Producer](../../packages/producer/component.yaml) | The scenarios of tickets W1, C1 to C6, I1 to I4, G1 to G3, G5, G6, L1 to L7, S1 and S3 | The records of each attempt and `run.yaml` progress. The bound share in the call graph. In the findings: the number of leak groups and the share that the review selected as model errors. | Existing `producer-imports-no-app-code`. New `producer-model-passes-use-no-graph-module`. | New `cookbook/interfaces/producer-pass-records.tsp`. Update [producer-run-records.tsp](../../cookbook/interfaces/producer-run-records.tsp). New `docs/design/app-a/pass-records.md`. |
| [Shared model](../../packages/baseline-model/component.yaml) | Validate a findings record against a baseline file (S1) | Errors that name the field | Existing rules: pure code, no platform I/O | New `cookbook/interfaces/findings.tsp`. No change to the baseline format. |
| [Workspace](../../src/component.yaml) | Open the fixed files (W2, S2) with the existing readers | The existing load states | No change | No change |

The signals above are records of a local tool. This change adds no
service-level objective; the
[OpenSLO service](../../cookbook/observability/service.yaml) stays as it is.

Proposed behavior files, all in `cookbook/behavior/producer/`:
`pass-workflow.feature` (W1), `model-independence.feature` (C4),
`component-pass.feature` (C1 to C3, C5, C6), `interface-pass.feature`,
`call-graph.feature`, `leak-comparison.feature` and `pass-save.feature`. The viewer scenarios of W2 and S2 go in
`cookbook/behavior/baseline-viewer/pass-result.feature`.

**Order.** W1 and the seeded repository first, then W2. Then two tracks can
run at the same time, with one worker each:

- Track A: C1 to C3, C5 and C6, then C7 and C8, then I1 to I4, then C4. The
  gate of C4 needs the freeze that ticket I4 adds, so C4 comes after I4. C7 and
  C8 came before evaluation E2, and C9 after it.
- Track B: G1 to G3, then G5. G6 comes with C4.

Then L1 to L6, then S1 to S3, then D1, then evaluation E3 and ticket D2. Run the first evaluation (E1) after
track A reaches C6, before the work on the comparison.

**Checks.** Run the scenario of the ticket with `bun run test:behavior` and its
focused tests. On the combined change run `bun run check`, which includes
`check:contracts`, `check:dependencies` and `check:cookbook`. The pass workflow
needs no Docker engine, so no ticket adds a scenario with the `@docker` tag.

## Evaluation

The largest risk is the quality of passes 2 and 3. No run shows yet that an LLM
finds the components of a repository that does not declare them. Measure this
before the work on passes 4 and 5 is complete.

- **E1 Blind recovery.** Run pass 2 on Choom and on TraceRelic with the
  declarations hidden (ticket C6). Compare the result with the declared
  components: for each pair of files, do both groupings put the two files
  together or apart? Record the share of pairs that agree and list each
  disagreement for the owner. A disagreement is not always an error of the
  LLM: Choom declares fewer components than its dependency rules imply.
- **E2 Variation.** Run pass 2 two times with new workers on one snapshot.
  Record the same measure between the two runs.
- **E3 Full run.** After D1, a new manager runs all passes on a repository that
  the prompt authors did not use. Before the run, an independent reviewer
  writes the expected leaks and one expected split. The
  [quality plan](../design/app-a/analysis-quality-plan.md#next-full-run-evaluation)
  describes this method. Compare the two. Record the correct findings, the
  false findings and the missed findings.
  On 2026-11-29 the owner chose the target, the local repository
  `bitcoin-metric` at commit `22b1dd1`, and a fresh reviewer agent. The
  [plan of E3](CR-006-evaluation-E3-bitcoin-metric.md) gives the roles, the
  folders, the steps, the form of the expectations, the measures and the stop
  rules. The run manager is a new session that gets only the guide. E3 ran
  on 2026-11-29 and 2026-11-30: see [Results](#results).
- **E4 Interface pass.** The owner added this evaluation on 2026-11-26, after
  tickets L1 to L4 and before E3. Evaluations E1 and E2 tested only pass 2, so
  no real classification of members exists. Run pass 3 on Choom with new
  workers, on the component model of run A of E2, with the declarations
  hidden. Then run the call graph and the comparison. The manager set these
  measures before the run:
  1. The cost: the tokens, the time, the read records and the number of
     corrections that the check asked for.
  2. The share of each class, for the run and for each component.
  3. The public members that have a use from production code of another
     component. The workers did not have the usage data.
  4. The leak groups from production code, and a review of a sample of them
     with the four selections of ticket L6: leak, interface too narrow, wrong
     owner or unclear.
  5. For one component whose package declares its entry points, the public
     list compared with those entry points.
  6. The tool calls of each worker session: no import graph, no reference
     list and no search for callers.
- **E5 Second interface run.** The owner added this evaluation on 2026-11-27
  ([open question 11](#open-questions-for-the-owner)), after ticket I5. Run
  pass 3 a second time on the snapshot, the component model and the hidden
  files of E4, with seven new workers and the same division of the
  components. The prompt is the prompt of ticket I5. The manager set these
  measures before the run:
  1. The members with the same class in both runs.
  2. The class of the 19 leaked members of E4 in the second run, and the
     leak groups: in both runs, only in the first, only in the second.
  3. The members with the class `unknown`, with their reasons.
  4. The cost, the corrections that the check asked for, and the tool calls
     of each worker session, as in E4.

  The two runs differ in the prompt. A difference between them thus has two
  possible causes: a rule of ticket I5, or the variation between two workers.
  The record gives the reason of the second run for each member with another
  class, so that a reader can see which cause applies.
- **E6 Leak review.** The owner chose this evaluation on 2026-11-27
  ([open question 13](#open-questions-for-the-owner)), after ticket L6 and
  before the save tickets. Make the second Choom run (E5) again without an
  LLM call, up to the comparison: the same snapshot, component model,
  interface model and hidden files. Then one new worker makes the leak review
  of its 49 leak groups with the prompt of ticket L6. The manager writes its
  own selection for each of the 29 groups from production code before it
  reads the packet of the worker. The manager set these measures before the
  run:
  1. The cost: the tokens, the time, the read records, the searches and the
     corrections that the check asked for.
  2. The number of groups of each selection for each caller role, and the
     proposals.
  3. The groups from production code with the same selection of the worker
     and of the manager. For each other group, the two reasons.
  4. The explanations. Does an explanation with the selection `leak` name the
     detail and what the caller needs? Does an explanation with
     `interface-too-narrow` name the behavior in the purpose?
  5. The reading: for each group from production code, the number of its
     sites whose line is in a read record of the attempt.
  6. The tool calls of the worker session: no read of the live checkout, and
     no run of the code of the target.

  One worker and one review of the manager are a small sample. A difference
  between them is not always an error of the worker. The record gives the two
  reasons, so that the owner can decide.

Save each evaluation as a dated record in this folder, as
[CR-005 did](CR-005-implementation.md). The results decide ticket R1.

### Results

**E1 on TraceRelic (2026-11-24).** The
[record](CR-006-evaluation-E1-tracerelic.md) has the setup, the numbers and the
findings. One worker ran the component pass with 13 declaration files hidden.

| Reference | Pairs of production source files that agree | Pairs of all source files that agree |
| --- | ---: | ---: |
| The two declared components of the target | 58 of 91 (63.7%) | 1,500 of 1,711 (87.7%) |
| The nine components of the six-stage run `run-003` | 101 of 105 (96.2%) | 1,756 of 1,770 (99.2%) |

The pass divides the declared collector into the four parts that the hidden
declaration names, and it never joins files that the declaration keeps apart.
TraceRelic has 16 production source files and tidy folders, so the result does
not show how the pass works on a large repository with bad isolation.

The record has eight findings. Ticket C7 is new for the three findings that are
small corrections. Two findings need a decision of the owner (see
[Open questions](#open-questions-for-the-owner)).

**E1 on Choom (2026-11-24).** The [record](CR-006-evaluation-E1-choom.md) has
the setup, the numbers and the findings. Five workers read the 172 production
source files of a saved snapshot of Choom, and one worker made the components
from their notes, with 163 files hidden. The numbers are for the pairs of
production source files.

| Reference | Pairs that agree | Pairs together only in the pass |
| --- | ---: | ---: |
| The five declared components that hold these files | 9,452 of 14,706 (64.3%) | 0 |
| The ten path groups of the hidden dependency rules | 10,387 of 14,706 (70.6%) | 98 |

The pass found 28 components. It never joins files that the declaration keeps
apart, and four path groups of the dependency rules are each exactly one
component. It is much finer than the declaration, so the share of pairs that
agree is low. No reference says if each of the 28 components is correct.

The first attempt of this run was not blind: the hide list of the manager did
not have `README.md`, and the worker who made the components read its
description of the declared components. A second attempt hid that file, and a
new worker made the components again from the same notes. The two workers made
34 and 28 components. 31 of the 34 components of the first worker are inside
one component of the second worker. The main difference is the level: where one
worker makes two components, the other makes one component with a split
candidate.

The reading and one grouping cost approximately 2.1 million tokens and 55
minutes. The record has thirteen new findings, F9 to F21. Ticket C8 is new for
nine of them. Two findings go to the guide (ticket D1), and two need a decision
of the owner (see [Open questions](#open-questions-for-the-owner)).

**E2 on Choom (2026-11-24).** The [record](CR-006-evaluation-E2-choom.md) has
the setup, the numbers and the findings. Two complete runs read the snapshot of
E1 after ticket C8, each with five new reading workers and one new worker who
made the components. Each run hid 172 files. The numbers are for the pairs of
production source files.

| Measure | Value |
| --- | --- |
| Components | 37 in run A, 31 in run B |
| Pairs that agree between the two runs | 14,066 of 14,196 (99.1%) |
| Share of the pairs that are together in a run, and together in both | 481 of 611 (78.7%) |
| Components with the same files in both runs | 20, with 102 of the 169 files |
| Pairs together only in the pass, against the declared components | 0 in run A, 31 in run B |
| File notes that agree on the kind of state | 167 of 172 |

The variation between two runs is small, and it is mostly a difference of
level. In four groups of files, one run made one component where the other made
three or four. Two files have a different owner. One difference is new: run B
made one component of the decision file across three packages, and thus joined
31 pairs that the declared components keep apart. Run A is a finer form of the
blind grouping of E1: it joins no pair that E1 keeps apart.

The corrections of ticket C8 worked. No worker looked for a hidden file, no
worker made a text search, and each packet passed the check on its first run.
One run cost approximately 2.1 million tokens and 63 to 70 minutes.

The record has eight new findings, F22 to F29. Ticket C9 is new for four small
corrections. Three findings need a decision of the owner (see
[Open questions](#open-questions-for-the-owner)), and one goes to the guide.

**E4 on Choom (2026-11-26).** The [record](CR-006-evaluation-E4-choom.md) has
the setup, the numbers, the review of each leaked member and the findings.
Seven new workers classified the 829 top-level members of the 37 components
of run A of E2, without usage data and with the 172 files of E2 hidden. Stage
1 and the component pass were made again from their saved records, without an
LLM call. Then the tool froze the model, made the call graph and compared the
two. This is the first leak list of a real repository.

| Measure | Value |
| --- | --- |
| Cost of the interface pass | 2.03 million tokens, 27 minutes, 178 read records |
| Class of the top-level members | 443 public (53.4%), 386 internal (46.6%), 0 unknown |
| Corrections that the check asked for | One for each of two workers. The complete packet passed on the first run. |
| Members with a use from production code of another component | 313 |
| Of these, public | 294 (93.9%) |
| Leak groups from production code | 65, for 19 members, in 8 leaky components of 37 |
| Leak groups from test code | 17, for 13 members |
| Review of the 19 members by the manager | 7 leaks (10 groups), 11 with an interface that is too narrow (54 groups), 1 with a wrong owner (1 group) |
| Public members without a use from production code of another component | 149 of 443 (33.6%). 66 of them have uses only in their own component. |
| Public list and declared entry points of the baseline model package | 137 of 138 members agree. The worker read the declaration, so the measure is not independent. |
| Tool calls of the workers | No read outside the read action, no search for a member, no usage data |

The classification agrees with the usage data for most members, and the leak
list is small enough for one review. Each leak group is a real use: the
manager found no group that the tool made by error. One leak is a boundary
exception that the dependency rules of Choom declare. The rules were hidden,
so the method found it from the code.

13 of the 19 leaked members are general helpers that live in the file of one
component, in three files. They give 59 of the 65 leak groups. The prompt
names a helper as an example of an internal member, and the workers followed
it. This is the case of open question 9, now with usage data.

The evaluation is one run. It does not measure the variation between two runs
of the interface pass, and one reviewer made the selections.

The record has eleven new findings, F30 to F40. Ticket I5 is new for the
prompt of the interface pass and the search action (findings F30 to F35 and
F38). The manager also proposes one addition to ticket L6 (finding F36), an
option of `interfaces check` for a part of the packet (finding F39), and one
rule for the prompt of the component pass (finding F37). Three findings need
a decision of the owner (see [Open questions](#open-questions-for-the-owner)).

**E5 on Choom (2026-11-27).** The [record](CR-006-evaluation-E5-choom.md) has
the setup, the numbers and the findings. Seven new workers classified the
same 829 members a second time, with the prompt of ticket I5. The snapshot,
the component model, the hidden files and the division of the components are
those of E4.

| Measure | First run (E4) | Second run (E5) |
| --- | --- | --- |
| Cost | 2.03 million tokens, 27 minutes | 2.16 million tokens, 29 minutes |
| Public, internal and unknown members | 443, 386, 0 | 427, 395, 7 |
| Members with the same class in both runs | | 745 of 829 (89.9%) |
| The same, for the 313 members with a use from production code of another component | | 290 (92.7%) |
| Leak groups from production code | 65, for 19 members | 29, for 21 members |
| Leak groups in both runs | | 12, for 9 members |
| Leak groups only in this run | 53 | 17 |
| Leaky components | 8 of 37 | 8 of 37, 6 of them in both runs |
| Test files that the workers read | 8 | 99, each of the worker's own components |

The rule of ticket I5 for a shared helper did what the manager predicted: the
53 leak groups of the ten helpers with a document of the sharing are gone.
Each other leak group of the first run is in the second run again. These 12
groups are the leaks of the review of E4, with one wrong owner and one
interface that is too narrow.

84 members have another class. The reason of the second run names a rule of
ticket I5 for 41 of them. The other 43 moved from public to internal without
such a rule, and 12 of these have a use from outside, which gives the 17 new
leak groups. Eight of their twelve reasons say that no comment names a user
in another component: two workers used the absence of such a comment as a
reason for internal. The type rule made 23 members public, and none of them
has a use from outside.

The two runs differ in the prompt and in the workers, so the record names a
rule as a cause only when the reason names it. No worker read the tool
checkout, opened the snapshot or searched for a member.

The record has eight new findings, F41 to F48. Ticket I6 is new for three
rules of the prompt (findings F42, F43, F46 and F48). The manager also
proposes one rule for the guide (finding F47). One finding needs a decision of
the owner (open question 12).

**E6 on Choom (2026-11-28).** The [record](CR-006-evaluation-E6-choom.md) has
the setup, the numbers and the findings. The run is the run of E5, made again
without an LLM call up to the comparison. One new worker then made the leak
review of its 49 leak groups with the prompt of ticket L6. The manager wrote
its own selection for the 29 groups from production code before the worker
started.

| Measure | Result |
| --- | --- |
| Cost | 505,063 tokens, 21 minutes, 53 read records and 6 search records |
| Corrections that the check asked for | None |
| Groups from production code | 26 leaks and 3 interfaces that are too narrow |
| Groups from test code | 19 leaks and 1 interface that is too narrow |
| Wrong owner, unclear, and groups without an explanation | 0 |
| Proposals of the tool | 3, each to make one member public |
| The same selection as the manager | 18 of 29 groups |
| The second selection that the manager accepted before the run | 8 groups |
| Another selection | 3 groups |
| Groups for which the manager accepted two selections | 22 of 29 |
| Use sites of the production groups in a read record | 105 of 105 |
| Reads outside the limits of the worker | None |

The risk that the manager named for ticket L6 did not occur: the worker did
not approve the leaks. It selected "leak" for 45 of the 49 groups. Each
explanation names the use sites, the detail and what the caller needs, and 11
of the 26 leak explanations of the production groups name a public member
that gives the caller the same thing. The manager checked these members in
the interface model.

The two reviews agree on the facts of each group, and they often differ on
the name of the result. The worker did not select "wrong owner": the one
group that the manager calls a wrong owner got "leak". After the run, the
manager takes the selection of the worker for 5 of the 11 groups without the
same selection, holds both selections for 5, and keeps its own for 1.

**E3 on bitcoin-metric (2026-11-29 and 2026-11-30).** The
[record](CR-006-evaluation-E3-bitcoin-metric.md) has the plan, the results and
the findings F59 to F66. A new manager made a complete pass run on a
repository that the authors of the prompts did not use, with the guide and the
cookbooks of ticket D1 only. An independent reviewer wrote the expected leaks
before the run.

| Measure | Result |
| --- | --- |
| The run | Complete in 2 hours and 11 minutes, with no help: 22 components, 11 leak groups (7 from production code), 9 split candidates |
| Gaps of the guide and of the prompts | 18 |
| Expected leaks that the run found | 3 of 20 (2 of the 3 with high confidence) |
| Causes of the 17 missed leaks | Another model: one owner for the two files (10), or the class `public` (7). None is a miss of the call graph. |
| False findings | 4 of the 7 groups from production code: payload types of public reports, which the leak review selected as "interface too narrow" |
| Agreement of the leak review with the reviewer | 6 of 7 groups |
| Tokens that the workers reported | 3.9 million |

The guide works: the run is complete, and the evidence rules held. The
findings of the run differ from the expectations because the two models differ:
the run cuts by feature and data feed, and the reviewer cuts by layer. One rule
of the interface prompt makes the row types of a public payload internal and
gives most of the false findings (finding F62). The 18 gaps go to one new
ticket.

The record has ten new findings, F49 to F58. Three are for the prompt
(findings F53, F54 and F58). Four need a decision of the owner (findings F51,
F52, F53 and F55, in open question 14). One is a limit for the report
(finding F50).

## Limits of the first version

- The call graph is static. It does not find a leak through an untyped value, a
  computed member, a callback registry, a message channel or shared state.
- A snapshot holds no `node_modules`. The call graph does not see a use through
  a value whose type comes from an external package. It finds a workspace
  member by its name (ticket G5), but not a package of the snapshot that is not
  a workspace member.
- A full read of each production source file is expensive for a large
  repository. The file notes make the reading divisible among workers, but the
  cost grows with the size.
- The split mark of pass 2 is a judgment from reading. Ticket L5 adds tool
  data, but no check decides that a split is useful.
- JavaScript and TypeScript only, as today.
- The viewer shows a finding as a recorded question on the component. A view
  that reads the findings record is later work in a separate change request.

## Open questions for the owner

1. **First real run.** On 2026-11-16 the owner decided to make one real Step 1
   run on Choom before Step 2 ([runbook](../design/app-a/first-real-run.md)).
   Should that run use the six stages now, or wait for the pass workflow? Some
   draft tickets of the
   [Step 1 report](../architecture-reviews/2026-11-15-step-1-gap-surplus-report.md)
   change Stages 2 and 3: GB-07a to GB-07f, GB-08a to GB-08c, GB-09a, GB-09b and
   GB-10. This plan recommends that work on them stops until the owner answers.
   With the decision of ticket R1 (2026-12-01), the first real run uses the pass
   workflow, and those draft tickets close.
2. **Retirement.** After the evaluation, remove the commands of Stages 2 to 5
   (ticket R1), or keep both workflows? Decided on 2026-12-01: retire the six
   stages now, with Stage 6 (ticket R1).
3. **Reading limit.** Must pass 2 read each production source file of each
   repository, or can a run set a limit and record the files that nobody read?
   The plan requires the full read and permits a recorded reason for each file.
4. **Documents for the worker (E1, finding F3).** The worker of pass 2 has no
   list of the files that are not JavaScript or TypeScript, such as the README
   and the feature files. In E1 it found them with text searches. Add a list of
   these files with their Stage 1 roles to the scope list? On Choom, a document
   that describes the structure changed the grouping of the record checks
   (see the [record](CR-006-evaluation-E1-choom.md#the-two-groupings-compared)).
5. **Questions in the packet (E1, finding F6).** The worker of E1 found facts
   about the target that no field of the packet holds, such as a port that has
   no implementation in production code. Add an optional list of questions to
   the packet, from which the save pass makes discovery questions?
6. **The level of a component (E1 on Choom, finding F19, and E4, finding F31).** Two workers made 34
   and 28 components from the same notes. Where one worker made two
   components, the other made one component with a split candidate. Which
   level must the prompt ask for: the finest division that the notes support,
   or the smaller number of components with split candidates? The comparison
   pass can also read a part of a split candidate as a boundary. The same
   decision says how to group the files that use one shared format: only the
   owner of the format and its copies, or each writer, checker and reader.
   Evaluation E2 has more evidence: two complete runs made 37 and 31
   components. In four groups of files, one run made one component where the
   other made three or four. Evaluation E4 adds the interface side: a worker
   made the nine members of a part of a split candidate internal, because the
   part is inside its component. If the component is divided, they are the
   public members of that part.
   Evaluation E3 adds a case on another repository: the run cut by feature and
   data feed, and the independent reviewer cut by layer. Six expected leaks of
   the reviewer are uses inside one component of the run
   ([finding F61](CR-006-evaluation-E3-bitcoin-metric.md#findings)).
   Decided on 2026-12-02 with ticket C10: the finest division that the notes
   support, so two behaviors with different reasons to change get two
   components. A split candidate marks only two behaviors that cannot be
   divided. The component of a format holds the files that define or repeat
   its rule, and not the files that only call its code.
7. **The grouping of a large repository (E1 on Choom, finding F21).** The
   reading divides among workers, but one worker makes the components from all
   notes. On Choom that worker used 450,000 to 530,000 tokens for 173 notes.
   In E2 the two workers used 487,000 and 508,000 tokens for 172 notes.
   For a larger repository, make the components in two steps (first for each
   package, then together), or set a size limit for a run? Decide this with
   question 3.
8. **A component across packages (E2, finding F27).** One run of E2 made one
   component of the decision file with files of the baseline model, the viewer
   and the producer. Its reason is correct in the code: the three packages
   know the format of the decision file. The other run kept each package
   apart. The prompt permits both: a component does not have to be a package.
   Can a component cross a package of the target? A comparison with the
   declared components counts such a component as a join.
9. **A production source file with many users (E2, findings F26 and F28).** 37
   files import `readonly-data.ts`. Without usage data, one run gave it an
   unknown owner, and the other put it in one component from one note. Which
   rule must the prompt give for a helper file that several components use: an
   unknown owner, a component of its own, or no rule, because the comparison
   pass can place the file with the call graph? The same decision is
   necessary for a decision that several components copy. Evaluation E4 has
   the usage data (finding F30): three helper files in the component of one
   stage give 59 of the 65 leak groups. The workers marked their members
   internal, as the prompt says for a helper. The comment of one file says
   that each stage uses its checks. Which result must the workflow give for
   such a file: public members of its component, a component of its own, or
   leaks that the explanation step reports? On 2026-11-27 the owner decided
   the part of the interface pass with ticket I5: a member is public when a
   comment of its file or the note of its file says that other components use
   it. The owner of such a file in the component pass is still open.
10. **Documents that show uses (E4, findings F33 and F34).** A worker of the
    interface pass sees usage data that it does not look for: the import
    lines of its own files, the lines of a search for a domain word, and the
    notes of other components. One worker read the tests of its component,
    and a test shows the uses of a member. Can a worker read the tests of its
    own component, and what must it do with a use that it sees by accident?
    Decided on 2026-11-27 with ticket I5: a worker can read the tests of its
    own component, and it does not give a use that it sees without a search
    as the reason of a class.
11. **A second interface run (E4).** One run does not measure the variation.
    The share of public members is 18% to 85% for a worker. Run the pass a
    second time on the same component model, for approximately 2 million
    tokens, before or after the prompt corrections? The owner chose the run
    after the corrections, on 2026-11-27: evaluation E5.
12. **One interface run or two (E5, finding F45).** Two runs agree on the
    class of 89.9% of the members, and on 12 leak groups. 53 groups are only
    in the first run and 17 only in the second. A leak group is thus a fact
    about the proposal of one worker. Must a run make the interface pass two
    times and report the leak groups of both passes apart from the groups of
    one pass, for two times the cost of the pass? Or is one pass sufficient,
    with the limit in the report and the explanation step of ticket L6?
13. **An evaluation of the leak review (ticket L6).** Each leak group has a
    user, so a worker of the leak review can select "interface too narrow"
    for each group. No run shows yet which selections a worker makes. The
    second Choom run (E5) has 49 leak groups: 29 from production code, for 21
    members with 201 lines of declarations, and 20 from test code. The
    manager reviewed 12 of the 29 groups by hand in E4. Run the leak review
    on that run with one new worker, and compare its selections with a review
    of the manager, before the save tickets or after them? The owner chose
    the evaluation before the save tickets, on 2026-11-27: evaluation E6.
14. **Four decisions after the leak review (E6).** The worker made "leak" of
    26 of the 29 groups from production code, with good explanations. Four
    findings need a decision:
    - **A wrong owner (finding F51).** The worker did not ask if a caller
      file belongs to the other component. Add a step to the method that asks
      for the owner of the caller file, or accept that a wrong owner shows as
      a leak?
    - **The public member for the caller (finding F52).** 11 leak
      explanations name a public member that gives the caller the same thing.
      Add an optional field for that member, with a check and a proposal for
      the caller, or keep the text only?
    - **Test groups (finding F53).** The worker explained each of the 20
      groups from test code, which is 41% of the explanations. Must a worker
      explain a group from test code, or put it in `notExplained`, when the
      manager gives no instruction?
    - **Search records (finding F55).** A packet cannot cite a search record.
      Add an optional list of search references to an explanation?

    The owner decided the four on 2026-11-28, with ticket L7: a step for the
    owner of the files, a field for the public member with a check and a
    proposal, `notExplained` for a group from test code whose member has no
    group from production code, and a list of search references.
15. **The question of a leak on the caller component (ticket S2).** The
    question of a leak group shows on the component that owns the member.
    For 45 of the 49 leak groups of Choom, the leak review selected "leak".
    The question is then for the caller: `Must <caller name> stop this use?`
    The caller component does not show it. Make the caller component a
    second subject of the question, or keep one subject? The manager
    recommends two subjects. The viewer then shows the question on both
    components, and no other rule changes. Decided on 2026-12-02: two
    subjects, first the component that owns the member and then the caller
    component (ticket S5).
