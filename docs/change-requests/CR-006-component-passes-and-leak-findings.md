# CR-006 — Find components, public interfaces and leaks in separate passes

**Status:** Approved. On 2026-11-22 the owner chose the four decisions in
[Decisions](#decisions) and approved this plan. Ticket W1 is done. The other
tickets are open, and so are the [open questions](#open-questions-for-the-owner).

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

A run uses one workflow. `CHOOM_WORKFLOW=passes` at `stage-1 start` selects the
pass workflow. Without this value, the run uses the six stages. Ticket D1
changes the default.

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
passes 2 and 3 do not import the modules of passes 4 and 5.

## Passes and tickets

To implement a ticket, follow
[How to implement a ticket](CR-005-component-interfaces-and-isolation-diff.md#how-to-implement-a-ticket)
and the [coding principles](../engineering-guidelines/coding-principles.md). The
red results below are expectations.

Use reviewed fixture packets to test command behavior without a particular LLM
answer. All tickets share one **seeded repository** in
`packages/producer/test/fixtures/passes/`:

- Billing: `createInvoice` (public), `formatLine` (internal helper), class
  `InvoiceStore` with `save`, `rawRows` and a private `flush`, and a barrel
  `index.ts`.
- Orders: calls `createInvoice` and `formatLine`, awaits `InvoiceStore.save`,
  imports the internal type `Row` as a type, and has a test that calls `rawRows`.
- Reporting: renders PDF files and sends email, with no shared state. This is
  the split example of the design.
- Plugins: one computed call, `handlers[name]()`, and one file with no owner.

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
value, which means `stages`. It refuses another value before it makes the run
folder. Stage 1 `finish` writes `workflow: passes` in `run.yaml` for a pass run.
A run of the six stages has no field, so its bytes do not change. Each action of
a stage command after Stage 1 refuses a pass run before it reads other run
files. One guard serves both directions. The first pass command (C1) uses the
other direction.

**TDD** — Unit-test the guard in both directions, the run without the field and
an unknown value. Interface-test the selection at `stage-1 start`, the saved
manifest, and the refusal of each stage command on a pass run. Add the field to
`RunManifest` in the
[run records contract](../../cookbook/interfaces/producer-run-records.tsp). Each
pass ticket adds its own progress key. The scenario is in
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

**TDD** — Interface-test `baselineSchema` and `validateDiscoveryResult` on the
fixture bytes. Add one viewer scenario on the same bytes. Version 6 can need a
statement that the pass workflow cannot support. If it does, record the rule
that blocks it and use version 5 with the findings record. Do this ticket
before S1.

### C. Component pass

`components collect` saves the outline of each JavaScript and TypeScript file of
the inventory, the prompt, and the list of files in scope with their Stage 1
roles. The worker reads source with `components read PATH FIRST LAST` and
searches text with `components search TEXT`. Both reuse the excerpt and text
search code of the stages.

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
    Given a snapshot file that imports two modules and exports a class with two methods
    When components collect saves the outline
    Then the outline names the class, its methods, their lines and the export
    And it lists no import, no caller and no reference
```

**First red** — No record lists the declarations of each source file.
`source-sites.json` lists import syntax, which this pass must not supply.

**TDD** — Use the syntax reader of the
[snapshot project](../../packages/producer/src/snapshot-project.ts). Unit-test
functions, classes, object members, default exports and `export =`.
Interface-test the record, its limit and its skipped files.

##### C2 The prompt gives the definition and the method

```gherkin
Feature: Give the worker the method
  Scenario: The component prompt says what a component is
    Given a prepared component pass attempt
    When components collect saves review-prompt.md
    Then the prompt defines a component, gives the four method steps and lists the evidence that the pass cannot use
    And the prompt is at most 8 KiB
```

**First red** — The prompt chain has no definition of a component and no size
limit. A Stage 4 worker reads approximately 300 KB of instructions.

**TDD** — Unit-test the generated text for the required parts and the limit.

##### C3 Each production source file has an owner or a reason

```gherkin
Feature: Publish a component model
  Scenario: A file has no owner and no reason
    Given a reviewed packet that leaves src/legacy/exporter.ts without an owner and without a reason
    When components check reads the packet
    Then the check refuses and names the file
```

**First red** — Stage 4 can publish a model while files wait for Stage 5.

**TDD** — Reuse the checks of the
[code mapping](../../packages/producer/src/record-code-mapping.ts). Unit-test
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

##### C5 A component gets a split candidate mark

```gherkin
Feature: Mark a split candidate
  Scenario: Reporting renders PDF files and sends email
    Given a reviewed packet that marks Reporting with the parts "PDF rendering" and "email delivery"
    And each part names files that Reporting owns and cites a range that the worker read
    When components finish publishes the model
    Then the saved record keeps the two parts, their files and the reason
    And Reporting stays one proposed component in the baseline
```

**First red** — The component record has no place for the mark, and the prompts
forbid it.

**TDD** — Unit-test the part rules. Refuse a part outside the component, parts
that overlap, and a candidate with one part.

##### C6 A run can hide the declarations of the target

```gherkin
Feature: Check recovery without the declarations of the target
  Scenario: The pass hides component.yaml files
    Given a snapshot with three component.yaml files and a run that hides them
    When the worker requests one of those files
    Then the read action refuses
    And the discovery records the hidden paths as a limit
```

**First red** — The first excerpts of Stage 4 include the declarations of the
target. No run shows recovery without them.

**TDD** — Unit-test the path patterns. Test the refusal in read, search and
outline. Test that the limit is a discovery gap.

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

A site that the tool cannot bind stays in an unbound list with a reason. The
record counts, for each file, the bound and the unbound call sites. The call
graph is static. It does not see a call through an untyped value, a computed
member, a callback registry or a message channel. So the leak list is a lower
limit.

#### Tickets

##### G1 An edge names the calling declaration and the target

```gherkin
Feature: Make the call graph
  Scenario: A method calls a function of another file through a barrel
    Given OrderService.place in orders.ts calls createInvoice, which orders.ts imports from the Billing barrel
    When call-graph collect reads the snapshot
    Then one edge goes from OrderService.place to createInvoice in invoice.ts
    And the edge records the call site, the written import path and the kind call
```

**First red** — The saved graph has file edges. A references record gives a path
and a range without the calling declaration.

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
    Given orders.ts makes an InvoiceStore and calls its save method
    When call-graph collect reads the snapshot
    Then one edge goes to InvoiceStore.save
```

**First red** — The `references` action cannot name a method as its target.

**TDD** — Unit-test a constructor result, a declared return type and a typed
parameter. For a value with an interface type, the edge goes to the member of
the interface.

##### G3 An unbound site stays visible

```gherkin
Feature: Make the call graph
  Scenario: A computed call has no known target
    Given plugins.ts calls handlers[name]()
    When call-graph collect reads the snapshot
    Then the site is in the unbound list with the reason "computed member"
    And the coverage of plugins.ts counts one unbound call
```

**First red** — No record of the whole scope lists the call sites that have no
target.

**TDD** — Unit-test the reasons: computed member, untyped value, import that
does not resolve. Count a target outside the snapshot; do not list it. Test the
size limit and the count of omitted edges.

##### G4 The standard library types come from the trusted tool

```gherkin
Feature: Make the call graph
  Scenario: An awaited value keeps its type
    Given orders.ts awaits loadStore() and calls save on the result
    When call-graph collect reads the snapshot with the library files of the trusted TypeScript
    Then the call binds to InvoiceStore.save
    And the record names the library files and their digests as tool inputs
```

**First red** — The snapshot project requests `/node_modules/typescript/lib`,
and the snapshot does not hold it. Confirm in the ticket that `Promise` then has
no type and the call stays unbound.

**TDD** — Unit-test the binding with and without the library files. Save in the
ticket record the share of bound call sites for the TraceRelic snapshot and the
Choom snapshot.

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

##### L6 Each leak group gets an explanation

```gherkin
Feature: Explain each leak
  Scenario: The worker finds that the interface is too narrow
    Given a leak group for formatLine and a reviewed packet that selects "interface too narrow"
    When comparison finish publishes the review
    Then the findings keep the leak group, the selection and a proposal to make formatLine public
    And the frozen classification still lists formatLine as internal
```

**First red** — No record holds an explanation of a tool-made result, and no
rule stops a model edit after the comparison.

**TDD** — Refuse a leak group that has no explanation and no reason for its
absence. Test that each explanation cites a read range at the use site and at
the declaration. Test that `comparison finish` stops when a frozen record
changed.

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

##### S3 The tool makes the report from the fixed records

```gherkin
Feature: Save the fixed result
  Scenario: The report has one section for each component
    Given the fixed records of the seeded repository
    When save finish writes report.md
    Then each component has its purpose, its split mark, its public members and its leaks
    And the report states the share of call sites that the call graph bound
```

**First red** — The handoff of the six stages is prose that the manager writes.

**TDD** — Unit-test the text for a component with no leak, a leaky component
and a split candidate. Test that the same records give the same bytes.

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

### R. Retire the six stages

##### R1 Remove the commands of Stages 2 to 5

Do this only after the owner decides it (see
[Open questions](#open-questions-for-the-owner)). The producer code record binds
a run to the code that started it, so a removal does not change an old run. Keep
the shared modules that the passes reuse.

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
| Call graph | Tool, pass 4 | Edges, unbound sites, coverage of each file, tool inputs and limits. |
| Comparison record | Tool, pass 5 | Uses, leak groups, unowned and unclassified sites, the summary of each component, split evidence. |
| Leak review | LLM, pass 5 | One explanation for each leak group, and the correction proposals. |
| Findings record | Tool, pass 6 | Fixed. Split candidates, leak groups with their explanations, proposals, summaries and coverage. Bound to the baseline ID and digest. |

**Fixed files.** The fixed baseline keeps format version 6 if ticket W2 shows
that it can. Its boundary review then has:

- the identity, the component scopes and the units;
- the public members as public operations;
- the internal members of the reviewed leak groups as private operations;
- the reviewed leak sites as accesses.

The boundary review has no rules and no checks, so nothing in the baseline
calls a leak a violation.

The fixed discovery result keeps format version 2. `dependenciesRef` names the
call graph. `entryAnalysisRef` and `resourceAccessRef` name a saved record that
says "not assessed in the pass workflow", each with a gap.

The plan expects that the viewer reads these files without a change. Ticket W2
tests this.

## Delivery and checks

The [feature workflow](../engineering-guidelines/new-feature-planning.md)
requires four decisions for each component that changes. Register each new
artifact in the `component.yaml` of its owner.

| Owner | Behavior to test | Signal to inspect | Dependency rule | Interface to update |
| --- | --- | --- | --- | --- |
| [Producer](../../packages/producer/component.yaml) | The scenarios of tickets W1, C1 to C6, I1 to I4, G1 to G4, L1 to L6, S1 and S3 | Saved receipts and `run.yaml` progress. The bound share in the call graph. In the findings: the number of leak groups and the share that the review selected as model errors. | Existing `producer-imports-no-app-code`. New `producer-model-passes-use-no-graph-module`. | New `cookbook/interfaces/producer-pass-records.tsp`. Update [producer-run-records.tsp](../../cookbook/interfaces/producer-run-records.tsp). New `docs/design/app-a/pass-records.md`. |
| [Shared model](../../packages/baseline-model/component.yaml) | Validate a findings record against a baseline file (S1) | Errors that name the field | Existing rules: pure code, no platform I/O | New `cookbook/interfaces/findings.tsp`. No change to the baseline format. |
| [Workspace](../../src/component.yaml) | Open the fixed files (W2, S2) with the existing readers | The existing load states | No change | No change |

The signals above are records of a local tool. This change adds no
service-level objective; the
[OpenSLO service](../../cookbook/observability/service.yaml) stays as it is.

Proposed behavior files, all in `cookbook/behavior/producer/`:
`pass-workflow.feature` (W1, C4), `component-pass.feature` (C1 to C3, C5, C6),
`interface-pass.feature`, `call-graph.feature`, `leak-comparison.feature` and
`pass-save.feature`. The viewer scenarios of W2 and S2 go in
`cookbook/behavior/baseline-viewer/pass-result.feature`.

**Order.** W1 and the seeded repository first, then W2. Then two tracks can
run at the same time, with one worker each:

- Track A: C1 to C6, then I1 to I4.
- Track B: G1 to G4.

Then L1 to L6, then S1 to S3, then D1. Run the first evaluation (E1) after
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

Save each evaluation as a dated record in this folder, as
[CR-005 did](CR-005-implementation.md). The results decide ticket R1.

## Limits of the first version

- The call graph is static. It does not find a leak through an untyped value, a
  computed member, a callback registry, a message channel or shared state.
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
2. **Retirement.** After the evaluation, remove the commands of Stages 2 to 5
   (ticket R1), or keep both workflows?
3. **Reading limit.** Must pass 2 read each production source file of each
   repository, or can a run set a limit and record the files that nobody read?
   The plan requires the full read and permits a recorded reason for each file.
