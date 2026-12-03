# Choom

Choom displays saved architecture baselines. Open a `baseline.yaml` in the
browser or desktop app to view its recorded model. The file can have another
YAML name. Choom recognizes its content and does not need the source repository,
evidence files, Node.js, or an analyzer to open it.

The app is read-only. It does not run repository analysis, accept proposals,
change the selected file, or export a diagram. Recorded statement values,
statuses, and references keep their meaning.

The drawing shows the saved component hierarchy. A side panel provides complete
component, interface, and resource details. The Rules list keeps recorded rule
data available without running checks. The desktop host provides file selection
and bounded file reading. See the [viewer plan](docs/design/cr-baseline-viewer-plan.md)
and
[verification record](docs/change-requests/BV-baseline-viewer-evidence.md) for
completed checks and platform limits.

The [readability plan](docs/design/cr-baseline-viewer-readability-plan.md) and
[readability checks](docs/change-requests/BR-readability-evidence.md) cover the
component overview, side panel, interface arcs, movement, and layout controls.
The [interface-arc checks](docs/change-requests/BR-interface-arcs-evidence.md)
record BR-07 acceptance and its platform limits.
The [connection-readability checks](docs/change-requests/BR-connection-readability-evidence.md)
record BR-08 acceptance for connection scope, labels, self-connections, and Fit.

The [manual analysis design](docs/design/llm-led-architecture-analysis.md) and
[producer cookbook](docs/design/app-a/start-here.md) describe a separate workflow
that creates baselines and evidence. Opening a baseline does not start that
workflow.

## Set up

Use **Bun 1.4.4**, **Node.js 26.13.0**, and **Rust 1.99.1**. Versions are pinned in `.bun-version`, `.node-version`, `.nvmrc`, `package.json`, and `rust-toolchain.toml`. Bun manages packages and unit tests; Node runs development CLIs. Rustup installs the pinned Rust toolchain when a Cargo command runs.

```sh
nvm install
nvm use
# If Bun is not already at the pinned version:
curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.4"
export PATH="$HOME/.bun/bin:$PATH"
bun install --frozen-lockfile
bun run dev
```

Open <http://127.0.0.1:1420>. For the desktop shell, first install the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/), then run:

```sh
bun run desktop
```

## Read a component baseline

Choose **Open Baseline** in the browser or desktop app. Choom accepts baseline
versions 1 through 6 in a UTF-8 file up to 16 MiB. A v6 baseline opens in
**Production**. Check the project, revision or working tree, and choose a card
to see **Provides**, **Uses** and **Evidence**. Provides lists the provider,
permitted callers, and observed outside callers. Expand a caller to inspect its
sites. A complete search can establish zero production callers. A partial
search shows **Caller coverage incomplete**.

Turn on **Show non-production** to include test components, developer tools,
examples and records whose scope is unknown. The switch also reveals original
evidence. To read a published run’s questions and gaps, choose **Discovery**,
then **Open discovery result**, and select `runs/<run-id>/discovery.yaml` from
the same run. For an older nonempty inventory, **Production scope unavailable**
means the file predates role classification. Turn on the switch to inspect
the saved inventory and its known test uses.

## Compare two saved baselines

Open the current v6 file as After. Choose **Compare with earlier baseline** and
select Before from the same project. The two SHA-256 digests identify the
files even when their local baseline IDs match. Expand a finding to see the
actual operation, rule, sites and search coverage from either side. The
selected order determines the direction for two working trees.

A **New violation** requires evidence of the crossing in After and comparable
proof of absence in Before. An existing indirect path that becomes direct
remains an **Existing violation**. **Comparison limited** identifies missing
evidence or a review that needs refresh. A policy decision can change the
result on the same snapshot. Cancel, retry or close a comparison to keep
inspecting the current file. A successful new After starts in Production.
[Comparison walkthrough](docs/design/app-a/isolation-comparison.md)

## Inspect earlier formats

The following inventory and evidence controls are available after opting in to
an older inventory.
Version 2 can add saved interface documentation. Version 3 retains those fields
and can add source-use records with a shared snapshot and code mapping.
Version 4 can also add a saved [system-entry assessment](cookbook/interfaces/baseline-system-entry-points.tsp)
for reviewed startup and external call boundaries.
Component details show the saved Startup and External entries with their paths,
evidence, and optional source lines. An interface link opens the saved operation
or interface Overview, and Back returns to the component entry.
Version 5 retains version 4 and lets a component's membership also name
symbols in a file, such as `computePrice` in `billing/invoice.ts`. Component
details list them under **Membership → Symbols**. The viewer checks their syntax.
Stage 5 of the retired six stages checked each symbol against the saved snapshot.
Version 6 can carry these selectors too. Try the
[symbol membership example](test/fixtures/baseline-viewer/symbol-membership.yaml).
Versions 1 and 2 keep their strict fields. An interface's **Original record** disclosure retains all saved
values, including documentation and statement references.
For versions 3 to 5, **Baseline details → Original source-use data** retains the
complete source-use object when supplied. Reading it does not fetch source
files or verify their hashes.
The [baseline contract](cookbook/interfaces/baseline.md) describes the model;
[input notes](cookbook/interfaces/baseline-codec.md) describe the file limits.
An old `schemaVersion: 1` diagram is not a baseline.

The view shows the baseline ID and nested component groups. Each component has
its name and the number of interfaces it directly owns. A saved system-entry
assessment adds **Startup** and **External** counts to direct owners in both
connection modes. A startup starts a program. An external call enters a running
program. The plot describes missing, empty, or limited coverage, and **Baseline
details** shows the saved scope, evidence references, and limits. An empty
baseline is valid.
**Explore example** opens a small baseline through the same viewer. A failed or
cancelled open keeps the current view; **Retry** uses the last selected file.
Only one open operation can run at a time. **Cancel** prevents a pending load
from replacing the current view.

The display accepts at most 500 records across all four collections, 2,000
explicit owner and consumer links, and 16 component levels. Larger inputs show
**Too large to display** and keep the current view. The
[complete viewer measurements](docs/change-requests/BV-baseline-viewer-evidence.md#complete-viewer-measurements)
record the tested workloads, timings, and limits.
Versions 3 to 5 also accept at most 2,000 source-use records, 4,000 source notes, and
2 MiB of compact JSON for the complete source-use object. These limits are
separate from the documentation and explicit permission-link limits. Invalid
source data leaves the current view intact.

The drawing starts at 100% zoom. If all components fit, it centers them. Otherwise,
it starts with the first root component in view. Pan to reach the rest, or use
**Fit view** to see the whole drawing at a smaller scale. Interface and resource
records stay in the panel. In versions 1 and 2, an arrow connects each recorded allowed
consumer to the component that owns the interface. It means the consumer may
use that interface; it does not claim that a call occurs. Several consumers
produce several arrows without increasing the owner's interface count.

Versions 3 to 5 draw saved source use from each consumer to the interface's
provider. They include value references in application and tooling code when
both components are known. Several sites for the same interface and endpoints
produce one arrow. Type, test, unknown-context, and unmapped references remain
in the saved data. A source arrow does not establish permission or execution.
If source-use data is absent, versions 3 to 5 show no arrows.

**Connections: Selected** is the default. The initial view has no arrows.
Select a component to show only arrows where it is the consumer or owner.
Selecting a parent does not include connections only between its children.
Choose **All** to see all known connections. **Show self-connections** is off
by default; turn it on to include eligible loops from a component to itself.
These choices change the drawing, not the saved facts or interface counts.

An arrow's label appears when its curve or label is hovered, its control has
keyboard focus, or its interface is open in the panel. Label backgrounds are
transparent. Tab to an arrow to reveal its name; Enter or Space opens its details.
Pointer and touch input can activate a curve directly without revealing a label
first. Complete names and recorded details remain available through the lists.

For versions 1 and 2, Choom draws an arc only when both its owner and allowed consumers are known.
It does not infer consumers. A note identifies interfaces with missing endpoint
facts; their full records remain in **Baseline details**. The reviewed
`full.yaml` fixture has eight unknown consumer lists, so it shows the note and
no arcs. To try the arc view, open the separate
[known-consumer example](test/fixtures/baseline-viewer/installed-known-consumers.yaml).
It includes two consumers of one interface and an interface used by its own owner.

Select a component or group header once to inspect it. With a keyboard, focus the
control and press **Enter** or **Space**. The side panel keeps the canvas usable;
it sits below the canvas in a narrow window. Inspection and resizing preserve
pan and zoom. Select an arc or its label to inspect the interface. With a
keyboard, focus its control and press **Enter** or **Space**. An owned-item list
keeps the selected component's connections and Back path. Selecting an arc or
opening an interface directly from Baseline details shows that interface's
connections in Selected mode. In All mode, unrelated arrows stay visible but
dimmed. **Fit view** remains available when the drawing is outside the view.

Drag a component header to move it. A parent carries its children. A child stays
inside its recorded parent and below the parent header; enclosing groups grow
to the right or bottom when needed. Arrow keys on a focused header move it by
10 diagram units. Drag unused group space to pan. Movement does not select a
record or change the saved baseline. A drag release does not open inspection.

The arrangement lasts while this view remains open. Inspection, pan, zoom,
resize, failed opens, and cancelled opens keep it. Each successful file open
starts a fresh arrangement, including reopening the same file. Closing and
reopening the example also starts fresh. A fresh view uses Selected with
self-connections off and no inspection. Failed and cancelled opens keep both
connection choices. No arrangement or connection preference is saved to disk.

**Fit view** changes only pan and zoom to show the current arrangement, including
components, shown arcs, arrowheads, and currently revealed labels outside the
view. Hidden arcs and labels do not enlarge the fit. **Reset layout** restores
the initial positions and group bounds at 100% zoom. It keeps the current
inspection, Back path, and connection choices.
Reset also ends a held press or drag. Both controls use the available canvas
beside or above the panel; they are absent when there are no components.

Component inspection lists directly owned interfaces. Select a list entry to
read its complete record; **Back** restores the originating list and entry.
**Resources** lists directly owned resources, and **Recorded details** exposes
all component fields. **Baseline details** includes metadata and lists of all
components, interfaces, and resources, including items with unknown owners.
**Rules** opens the recorded rule list.

Interface inspection starts with **Overview**. It names the provider and shows
the saved contract as readable text. Version 1 promises appear as **Behavior**,
**Data exchanged**, **Failures**, and **What changes and when it ends**. Versions 2
and 3 can add named entries and explicit interaction facts. Select an entry to read
its own description. A function or method can show a saved **Signature**, including
its parameters and return type. Choom shows the exact declaration and its own
recorded status. **Signature not recorded.** and **Signature is unknown.** are
different states. Other entry kinds do not show a Signature block. A type or data
entry does not acquire invented call details.
Unknown facts stay unknown. **Access rule** lists permitted components; it does
not report actual calls or runtime authorization. Use arrow keys, Home, or End
to change tabs. A direct interface selection starts a fresh Overview.

In versions 3 to 5, **Used by** groups saved application and tooling value references
by their direct consumer. The list covers the whole interface, even when an
entry is selected. Each site keeps its entry binding, kind, context, and
description. **Caller source** shows the saved caller note and location inline.
**Other source references** keeps type, test, unknown-context, and unmapped
references available without drawing them as connections. Internal use stays
listed when self-connections are hidden on the drawing.

Missing source data, an unassessed interface, and an assessed empty result have
different explanations. A saved assessment remains a partial source review.
**Sources** keeps its scope, limits, shared snapshot and mapping, all supporting
references, and original assessment. The access rule and interface statement
status remain separate; neither establishes runtime execution.

**Example** names the selected entry and lists its saved examples. Select a case
to read its sample and, when supplied, its input and result summary. **Detailed
result** shows the recorded output and marks excerpts. Missing parts stay
explicit. **Source-reviewed (recorded)** and **Illustrative example** describe the saved
basis; Choom does not run examples. **Copy example** copies only the selected
sample text. If copying fails, the text stays selectable for manual copying.

Changing entries or examples clears old copy feedback and closes the result.
A late clipboard response cannot change feedback for a newer choice or request.
Switching tabs preserves the current case, result disclosure, copy feedback, and
one reading position per tab. Tab controls remain reachable while scrolling.
When a panel is short, restoring or resetting its position also keeps the
focused control visible.

**Sources** starts with saved source descriptions and the locations supplied by
the baseline. It does not fetch or verify source files. Expand **Recorded
statements** for field paths, statuses, and acceptance references. **Evidence
references** lists each saved ID once with all the statements that cite it.
Evidence content is not included. **Original record** retains every saved
interface value; it does not preserve YAML comments or formatting. Overview and
Sources disclosures keep their open state across tab and entry changes. Back
returns to the opening list and row. A failed or cancelled baseline replacement
keeps the current inspection; a successful replacement starts a new session.

**Escape** first cancels an active drag and restores its starting positions and
bounds. An interrupted drag does the same. Otherwise, Escape closes the expanded
rule containing focus, then the panel on the next press. Closing the panel
returns focus to its opener if focus was inside the panel and the opener is
shown. In All mode, a loop hidden and shown again can receive focus as the same
connection. If the arc opener is absent, focus returns to its owner’s header. The
same fallback applies when closing removes a focused arc outside the panel;
focus on other surviving controls stays there. A new baseline closes the old
inspection path. If focus was in the replaced view, it moves to the new baseline
heading. Keyboard focus and movement reveal the component name without changing
zoom, even when a header or arc label is wider than the canvas.

Details keep all recorded fields, including statement status, evidence references,
and acceptance references. **Accepted (recorded)** describes the saved status;
it is not a verified result. References remain plain text. Component, resource,
and rule records mark them **Evidence not loaded**. Unknown values, omitted
fields, and empty objects or lists stay distinct.
Choom does not load referenced files or execute recorded checks.

## Duplication review

After opening a saved baseline, choose **Duplicates**, then **Open duplication
report** (**Open report** in narrow windows). Select the report published by the external assessment. Its baseline
ID, format version and SHA-256 must match the original baseline file bytes.
Report version 1 can bind to baseline versions 1 through 6.
Reformatting a baseline requires a new bound report. Browser file reading needs
HTTPS or loopback for SHA-256; the desktop reader hashes the bytes locally.

The list shows saved review status and coverage. Component and interface counts
include directly related findings; **Show reviewed distinctions** also shows
pairs whose differences justify keeping them separate. A comparison shows the
overlap, differences, supported facts and evidence references. Structural
similarity is not a measure of behavioral equivalence. **Inspect A/B** opens the
interface, and entry-observation actions open the exact recorded entry. **Back**
restores the previous reading position and filter.

An invalid report leaves the current view and attachment intact. **Remove
report** clears the attachment; it does not change either file. A successful
baseline open starts a new session without a report. The example needs to be
replaced by a saved baseline before a report can attach. The viewer does not run
jscpd, fetch evidence or decide whether to consolidate interfaces.

See the [report contract](cookbook/interfaces/interface-duplication.md),
[assessment commands](docs/design/app-a/duplication-assessment.md), and
[CR-002](docs/change-requests/CR-002-duplicated-interface-detection.md).

## Discovery questions and gaps

After opening a saved baseline, choose **Discovery**, then **Open discovery
result**. Select the `discovery.yaml` of the run that saved the baseline. It must
have `formatVersion: 2`, and its `baselineRef` and `baselineDigest` must match
the ID and the SHA-256 of the original baseline file bytes. The viewer refuses
version 1, which has no digest, because an ID alone can match the wrong
baseline. Make a new run with a producer that writes version 2. The built-in
example has no file digest, so it cannot have a discovery result.

The viewer reads only the selected file. It does not open the files that the
result names, load evidence or run checks. It shows each recorded question and
gap beside the items that it names. A subject reference names an item when it
equals the item's ID or starts with the ID and a dot, such as `billing.purpose`.
A component header shows the number of recorded questions and gaps about the
component or its fields; those about its interfaces are in the interface
details. The details of each component, interface, resource and rule list the
records that name it. **Unplaced** in the Discovery panel lists the records with
a subject that names no item, such as a file. Deferred gaps have their own group,
which the reader can collapse. A gap kind that the viewer does not know keeps
its recorded text.

The lists keep their history, so the viewer says **recorded questions** and
**recorded gaps**, never open or unresolved. They are items to review, **not
defects**. Without an attachment, the viewer says **No discovery result
attached**.

The limits are 16 MiB with the parser limits of a baseline, 5,000 questions and
gaps together, 100 subject references for each, 16 KiB of UTF-8 for a text,
4 KiB for an ID or a reference, and 4 MiB for all text values together. A larger
file is refused with a message; no record is dropped. Loading follows the rules
of the duplication report: one load at a time, Cancel and Retry, and a refused
file keeps the baseline and both attachments. Opening another baseline removes
the discovery result, and **Remove discovery result** removes only the
discovery result. A duplication report and a discovery result can be attached
together.

Each proposed statement in the details panel has **Copy decision**. It copies an
`accept` entry of the [decision file](docs/design/app-a/record-format.md#decision-record)
for that statement, after a YAML comment that names the baseline ID and file
digest. To correct the value, change the action to `correct` and add `oldValue`
and `newValue`. The producer records the decision; the viewer changes no file
and not the open baseline. An accepted statement and the built-in example have
no Copy decision. A next version, which names its parent in `parentId`, has no
Copy decision either: the producer records decisions only about the baseline
that a run published, which has no parent. See
[CR-004](docs/change-requests/CR-004-discovery-in-viewer.md).

## Development commands

| Command | Purpose |
| --- | --- |
| `bun run dev` | Vite development server on port 1420 |
| `bun run build` | TypeScript 7 checks and production frontend build |
| `bun run preview` | Serve the production frontend |
| `./scripts/run_all_constraints.sh` | Run all four automated constraint validations with a pass/fail summary and diagnostic logs |
| `bun run check` | TypeSpec and implementation conformance, type checks, lint, unit tests, behavioral tests, cookbook policies, dependency boundaries, unused code, and duplication |
| `bun run test` | Native Bun and Happy DOM unit tests in separate processes, then `test:integration` |
| `bun run test:integration` | Node 26 imports `@choom/baseline-model` with no build step and validates a reviewed baseline; the producer record validator runs with the shared baseline rules |
| `bun test` / `bun run test:watch` | Focused architecture-model tests in native Bun |
| `bun run check-types` | Alias for the native TypeScript compiler check |
| `bun run test:behavior` | Baseline and boundary Cucumber scenarios (no browser) |
| `bun run test:behavior:native` | Explicit browser-free Cucumber profile |
| `bun run test:behavior:browser` | Browser Cucumber scenarios against a fresh production build |
| `bun run test:behavior:packaged` | Linux acceptance against a freshly built and installed release package; native drivers required |
| `bun run test:e2e` | Browser Cucumber acceptance against one fresh production build |
| `bun run check:cookbook` | Component path integrity, contract ownership, and small OpenSLO Service shape |
| `bun run check:contracts` | TypeSpec format/compilation, generated-output consistency, TypeScript conformance, and runtime interface tests |
| `bun run check:dependencies` | Import boundary probes, cycles, unresolved imports, and the full frontend, baseline-model and producer dependency graph |
| `bun run contracts:generate` | Regenerate committed TypeScript contracts and JSON schemas from TypeSpec |
| `bun run analyze` | Source inventory using ts-morph |
| `bun run producer <command> [action] [arguments...]` | Run a manual producer helper through its command line on Node 26; see the [producer cookbook](docs/design/app-a/start-here.md) |
| `bun run habit-hooks --all` | Manual TypeScript and generic code-hygiene scan |
| `bun run desktop:check` | Check the Rust shell with its lockfile |
| `bun run desktop:lint` | Rust formatting and Clippy |
| `bun run desktop:test` | Rust test harness |
| `bun run desktop:build` | Build the platform's desktop bundles |
| `bun run ui:add <component>` | Run the pinned shadcn generator |
| `bun run codex --help` | Run the pinned Codex CLI |

Install Chromium once before browser tests:

```sh
bunx --no-install playwright install chromium
bun run test:e2e
```

Run the focused baseline checks with:

```sh
bun run test:behavior --tags @baseline-viewer
bun test ./packages/baseline-model/test/unit ./test/interface/domain/baseline.test.ts
bun run test:integration
bun test ./test/unit/lib/baseline-yaml.test.ts ./test/interface/lib/baseline-yaml.test.ts
bun test ./test/unit/architecture
bun test ./test/unit/lib/architecture-layout.test.ts
bun run test:dom
bun run test:e2e --tags @baseline-viewer
bun run test:e2e --tags @br-10
bun run check:contracts
```

The built-in example nests Architecture model and Platform adapter in Workspace,
and Workspace excludes their files, so each file has one direct owner. Run its
focused checks with:

```sh
bun test ./packages/producer/test/integration/records/starter-baseline.test.ts
bun run test:e2e --name "starter baseline"
```

The suite checks the example with the path rule of the producer, which
`pathOwners` in `code-units.ts` holds. The component pass gives each file its
owner with the same rule.

Run the focused side-panel checks with:

```sh
bun test --preload ./test/preload.ts ./test/unit/components/architecture-inspection.test.tsx
bun run test:e2e --tags @br-01
```

Run the focused component-overview checks with:

```sh
bun test ./test/unit/lib/architecture-layout.test.ts ./test/unit/lib/architecture-viewport.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/architecture-diagram.test.tsx
bun run test:e2e --tags @br-02
```

Run the focused component-movement checks with:

```sh
bun test ./test/unit/lib/component-arrangement.test.ts ./test/unit/lib/architecture-viewport.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/component-movement.test.tsx ./test/unit/components/workspace.test.tsx
bun run test:e2e --tags @br-03
```

Run the focused layout-control checks with:

```sh
bun test ./test/unit/lib/component-arrangement.test.ts ./test/unit/lib/architecture-viewport.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/component-layout-controls.test.tsx
bun run test:e2e --tags @br-04
```

Run the focused interface-arc checks with:

```sh
bun test ./test/unit/lib/interface-*.test.ts ./test/unit/lib/architecture-bounds.test.ts ./test/unit/lib/architecture-viewport.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/interface-*.test.tsx
bun run test:e2e --tags @br-07
```

Run the focused connection-readability checks with:

```sh
bun run test:e2e --tags @br-08
bun run test:e2e --tags @br-08a
bun run test:e2e --tags @br-08b
bun run test:e2e --tags @br-08c
bun run test:e2e --tags @br-08d
```

`bun run test:native` scans `test/unit`, `packages/baseline-model/test/unit` and
`packages/producer/test/unit` for native TypeScript suites.
`bun run test:dom` runs React suites with `test/preload.ts` in a separate process.
Keep DOM globals out of native tests. `bun test` defaults to `test/unit/domain`.
`bun run test:integration` runs `packages/baseline-model/test/integration`. It
starts the `node` on `PATH` and requires the major version in `.node-version`.
It also runs `packages/producer/test/integration/records`, where the producer
record validator runs with the shared baseline rules of `@choom/baseline-model`.
The same folder holds the suites of the `baseline decide` and `baseline next` commands,
and the suite that checks the direct owners of the built-in example.
Run all suites from the repository root. No check of the repository needs a
Docker engine.
Cucumber loads `test/steps`; its default/native profile excludes `@browser` and
`@packaged`. `test:e2e` runs browser acceptance against a fresh
production build.
The browser runner forwards Cucumber arguments such as `--tags` and `--format`.
Failed browser scenarios retain screenshots and traces under `test-results/`.
The app ships its Inter font (see [Dependency policy](#dependency-policy)), so a
browser run draws the same text and layout on each machine, whatever fonts the
machine has. The browser driver (`test/support/baseline-viewer/browser-driver.ts`)
waits until that font is loaded before a step can measure the page, and it fails
the scenario when the app does not draw its text in that font.

Run the duplication checks with:

```sh
node --test packages/producer/test/interface/duplication/*.test.mjs
bun run test:behavior --tags '@interface-duplication or @duplication-report-codec or @di-02-03'
bun test ./test/unit/architecture/duplication-workflow.test.ts ./test/unit/domain/interface-duplication.test.ts
bun test ./test/interface/lib/interface-duplication-yaml.test.ts ./test/interface/lib/duplication-report-limits.test.ts
bun test ./test/unit/architecture/duplication-v4.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/interface-duplication.test.tsx ./test/unit/components/duplication-comparison.test.tsx ./test/unit/components/duplication-navigation.test.tsx
bun run test:e2e --tags @interface-duplication
bun run test:behavior:packaged --tags @interface-duplication
```

Run the discovery result checks with:

```sh
bun test ./packages/baseline-model/test/unit/discovery-result.test.ts ./test/interface/domain/discovery-result.test.ts
bun test ./test/interface/lib/discovery-result-yaml.test.ts ./test/interface/lib/decision-entry.test.ts
bun test ./test/unit/lib/discovery-placement.test.ts ./test/unit/architecture/discovery-workflow.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/discovery-result.test.tsx ./test/unit/components/copy-decision.test.tsx
bun run test:e2e --tags @discovery-result
```

The unit suite of `@choom/baseline-model` checks the kind, version 1, the
binding, the repeated IDs and each limit at its bound. The interface suites
compare the generated schema of the contract with the runtime schema, check the
codec outcomes and check a copied entry with `validateDecisions` of the decision
contract. The browser scenarios open a baseline and a hand-written version 2
discovery result through the real file inputs.

Run the system-entry marker checks with:

```sh
bun test ./test/unit/lib/system-entry-points.test.ts
bun test --preload ./test/preload.ts ./test/unit/components/system-entry-markers.test.tsx
bun run test:e2e --tags @ep-05
```

Run the focused system-entry detail checks with:

```sh
bun test --preload ./test/preload.ts ./test/unit/components/system-entry-details.test.tsx ./test/unit/components/interface-overview.test.tsx
bun run test:e2e --tags @ep-06
bun run test:behavior:packaged --tags @ep-06
```

The producer helpers run the pass workflow of the
[producer guide](docs/design/app-a/start-here.md). Stage 1 (`stage-1`) captures
the snapshot, collects its settings and saves the review of the file roles. The
passes `components`, `interfaces`, `call-graph`, `comparison` and `save` follow.
They recover the components and their public interfaces, and compare a call graph
with this model. The save pass saves the fixed baseline, the fixed discovery
result, the fixed findings record and the report. Ticket R1 of
[CR-006](docs/change-requests/CR-006-component-passes-and-leak-findings.md)
retired the six stages: `stage-1 start` refuses `CHOOM_WORKFLOW=stages`, and each
pass command refuses a run of the six stages. The producer checks need no Docker
engine. The [pass records](docs/design/app-a/pass-records.md) give each record of
the passes. The [record format](docs/design/app-a/record-format.md) gives the
Stage 1 records, the run manifest and the baseline format.

The producer interface tests also run in `check:contracts`. The duplication tests execute the
pinned detector on saved fixtures and use recorded review inputs; they do not
call a model or prove the truth of a semantic judgment. Packaged checks require
the native driver setup described below.

Run the focused producer checks with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit ./packages/producer/test/integration/records ./packages/producer/test/interface
bun run producer --help
```

The `@producer` scenarios run Stage 1 and each pass through the producer command
line on small seeded repositories. They check that Stage 1 start records the
producer code, and that a later action refuses the run after that code changed.
They refuse a Stage 1 review whose saved LLM response holds a hidden reasoning
block, and accept a visible response. They check the settings record of a
snapshot without compiler settings, the Git identity of a capture, the subjects of
the Stage 1 questions and gaps, and the refusal of `CHOOM_WORKFLOW=stages`. The
scenarios of CR-006 check the component pass, the interface pass and its freeze,
the call graph, the comparison with its leak review, and the save pass with its
four fixed files. The interface suites in `packages/producer/test/interface/passes`
run each action of each pass on a seeded run, with its refusals. The Stage 1
suites run Stage 1 through its commands on small fixtures, and the real Git on
temporary repositories. A Python test double in
`packages/producer/test/support/doubles/` takes the place of `rsync` and applies
the capture exclusion rules in the forms that Stage 1 uses. The interface suites
run each helper with no action or an unknown action. They check that Stage 1
start saves its cookbook and no producer code. They refuse an action when the
producer code record of the run is missing or does not match. They also run the
recovery check and the duplication start. They need `python3` and `git` on
`PATH`. Run the focused checks of Stage 1 and of the passes with:

```sh
bun test ./packages/producer/test/interface/stage-1 ./packages/producer/test/interface/recover-capture.test.ts
bun test ./packages/producer/test/interface/passes
```

Without project settings, Stage 1 names the Choom parsing profile
`choom-default-v1` in the settings record, with its assumptions and a
`no-project-settings` gap. Stage 1 finish adds that gap to the discovery gaps,
and the interface pass and the call graph parse the source with the profile's
options. The [record format](docs/design/app-a/record-format.md#settings-record)
gives the fields. Run the focused checks of the named parsing profile with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit/parsing-profile.test.ts ./packages/producer/test/unit/stage-1-settings.test.ts ./packages/producer/test/unit/stage-1-gaps.test.ts ./packages/producer/test/unit/stage-4-graph-profile.test.ts
bun test ./packages/producer/test/interface/stage-1 ./packages/producer/test/interface/recover-capture.test.ts
```

Stage 1 capture records the Git identity of the target in
`evidence/git-identity.json`: the commit, the branch and the local changes. Git
runs only commands that read refs and objects, with the Git settings of the
target that can run a program turned off, and never `git status`. Choom compares
the snapshot with the commit itself. Without Git evidence, the capture continues,
and Stage 1 finish adds a `git-unavailable` gap to the discovery gaps. The
[record format](docs/design/app-a/record-format.md#git-identity-record) gives the
commands, the settings and the fields. Run the focused checks of the Git identity
with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit/stage-1-git.test.ts ./packages/producer/test/unit/stage-1-exclusions.test.ts ./packages/producer/test/unit/stage-1-gaps.test.ts
bun test ./packages/producer/test/interface/stage-1
```

Stage 1 finish checks each question and gap with the discovery contract of the
viewer (`validateQuestionsAndGaps`) before it saves it, because the later passes
keep each question and gap unchanged. It also checks that each subject names
something of the run (`SubjectChecker` in `record-subjects.ts`): a file of the
snapshot, a folder of the snapshot written as `<folder>/**`, the snapshot ID, or
a question or gap. The
[record format](docs/design/app-a/record-format.md#ids-and-evidence) gives the
rule. Run the focused checks with:

```sh
bun test ./packages/producer/test/unit/record-subjects.test.ts ./packages/producer/test/unit/stage-1-gaps.test.ts ./packages/baseline-model/test/unit/subject-items.test.ts
bun test ./packages/producer/test/interface/stage-1/review-checks.test.ts
```

Stage 1 finish and the `finish` action of each LLM pass refuse a saved response
with a hidden reasoning block and a call record without
`hiddenReasoning: not-saved` (`llm-response.ts`). The
[record format](docs/design/app-a/record-format.md#visible-llm-response) gives
the forms that the check refuses. Run the focused checks of the visible LLM
response with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit/llm-response.test.ts
bun test ./packages/producer/test/interface/stage-1 ./packages/producer/test/interface/passes
```

The `search` action of an LLM pass searches the text of the saved snapshot with
ripgrep from `@vscode/ripgrep` (`stage-3-text-search.ts`, which the retired
Stage 3 also used). It passes `--no-config`, `--hidden`, `--no-ignore` and the
snapshot root as the only path, never follows links or decompresses files, and
removes `RIPGREP_CONFIG_PATH`. Each search saves a record with the query, the
ripgrep version and arguments, the searched scope with the capture exclusions,
the limits, the outcome (`match`, `no-match` or `truncated`) and the matches.
The [pass records](docs/design/app-a/pass-records.md#search-records) give the
arguments and the fields. Run the focused checks of the text search with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit/ripgrep.test.ts ./packages/producer/test/unit/stage-3-text-search.test.ts ./packages/producer/test/unit/stage-1-exclusions.test.ts
bun test ./packages/producer/test/interface/passes/components-search.test.ts
```

Run the focused checks of the producer code record with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/producer/test/unit/producer-code.test.ts ./packages/producer/test/interface/producer-code.test.ts
bun test ./packages/producer/test/interface/stage-1
```

After `save finish`, `bun run producer baseline decide --run RUN_FOLDER DECISION_FILE`
records human decisions about the published baseline: a person accepts or
corrects proposed statements in a YAML decision file. The producer reads the
file with the bounded YAML profile of a baseline, and `validateDecisions` in
`@choom/baseline-model` checks it against the baseline and the SHA-256 of its
file. The producer refuses a decider who has the name of a model in the run's
LLM call records. That check is a process rule; it does not prove that a person
decided. The command also runs the checks of the next version that `baseline
next` makes from the record (`next-version-checks.ts`), so it refuses a record
that `baseline next` would refuse, with the same message. The command saves the
exact file once as `decisions/<id>.yaml`, all or nothing: it writes a temporary
file, reads it back and links it to its final name (`saveDecisionRecord`). It
changes no other file of the run. `readDecisionRecord` in `decision-record.ts`
reads a saved record with the same rules. The
[record format](docs/design/app-a/record-format.md#decision-record) gives the
fields and the checks. The command also reads a completed run of the retired six
stages. The `@producer` scenarios use such a run, which the test writes. They
record an accept and a correction from YAML files that start with a comment. They
refuse a decider that is the model of the run and a correction of a value that
the baseline does not have. The unit suites check the
decision contract rules, the statements of a baseline, the YAML decision file and
the saved record with its all-or-nothing save, the completed run reader and the decider check; the interface
suite checks the contract; the integration suite runs the command. Run them with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/baseline-model/test/unit/baseline-decisions.test.ts ./test/interface/domain/baseline-decisions.test.ts
bun test ./packages/producer/test/unit/decision-record.test.ts ./packages/producer/test/unit/completed-run.test.ts ./packages/producer/test/unit/decider-check.test.ts
bun test ./packages/producer/test/integration/records/baseline-decide.test.ts
```

`bun run producer baseline next --run RUN_FOLDER --decisions DECISION_ID` makes
the next baseline version from a saved decision record. `nextBaselineVersion` in
`@choom/baseline-model` runs the checks of `validateDecisions` and makes the
version: its ID is `<parent ID>-<decision record ID>`, its parent is the
published baseline, and each decided statement is `accepted` with the decision
record ID as its `acceptanceRef`. A correction also replaces the value. The
producer profile of a next version accepts an accepted statement only when it
names the decision record of the version, the saved record has the SHA-256 that
the version record gives, and the record decides that statement. The command
saves the version once as `baselines/<version-id>/baseline.yaml`, with the
version record `version.json`, all or nothing: it writes both files in a
temporary folder and renames the folder. It changes no other file of the run.
The [record format](docs/design/app-a/record-format.md#next-baseline-version)
gives the rules and the files. The `@producer` scenarios record decisions for a
completed run of the six stages that the test writes, make the next version, and validate
it as the viewer does. The unit suites check the version rules and the
all-or-nothing save of the folder, the producer record suite checks the statuses
of a next version, and the integration suite runs the command. Run them with:

```sh
bun run test:behavior --tags @producer
bun test ./packages/baseline-model/test/unit/baseline-decisions.test.ts
bun test ./packages/producer/test/unit/version-folder.test.ts
bun test ./packages/producer/test/integration/records/record-baseline.test.ts ./packages/producer/test/integration/records/baseline-next.test.ts
```

The decision checks, the producer record checks and the viewer's **Recorded
statements** use one list of the statements of a baseline and their paths:
`item-statements.ts` in `@choom/baseline-model`. Run the checks of the list and
of its users with:

```sh
bun test ./packages/baseline-model/test/unit/item-statements.test.ts
bun test ./packages/producer/test/integration/records/record-baseline.test.ts ./test/unit/lib/interface-provenance.test.ts
```

The normal browser opening test uses the real app, file reader, decoder, layout,
and component view. Controlled workflow tests cover failures, cancellation,
concurrent requests, and late results. Browser tests and IPC doubles do not
prove native file selection or installed-app behavior.

Follow the [installed baseline acceptance guide](docs/change-requests/BV-native-acceptance.md)
for the Linux/X11 driver, release artifact, and environment settings. It opens
a baseline through the ordinary installed app with an empty product `PATH`.
The runner does not require analyzer fixtures. macOS and Windows need their own
installed-app evidence. Keep results tied to the tested build and platform.

```sh
bun run test:rust
bun run test:behavior:packaged --tags @baseline-viewer
```

The [CR-001 records](docs/change-requests/CR-001-architecture-import.md) and
[architecture review](docs/architecture-reviews/2026-11-07-agreed-refactoring-plan.md)
describe the former repository-analysis app. Their commands and results are
historical, not current baseline-viewer evidence.

BR-10's assembled reading checks use the same published version 2 fixture in
the browser and installed app. See the [fixture provenance](test/fixtures/baseline-viewer/interface-reading-fixtures.json)
for its hash and the separate fictional reader exercise. The Linux harness needs
`xclip` to verify real clipboard writes. Run `--tags @br-10f` for these focused
journeys, or `--tags @baseline-viewer` for the complete installed baseline suite.
Automated checks and manager review do not establish human comprehension.

TypeSpec sources in [`cookbook/interfaces/`](cookbook/interfaces/main.tsp) define
Choom-owned component data and operations for internal and external callers.
After a contract edit, run `bun run contracts:generate`, review the source and
generated diff, then run `bun run check:contracts`. Generated TypeScript lives
under each source owner's `generated/` directory; structural JSON schemas live
under `cookbook/interfaces/generated/`. Commit these outputs with their sources.
Checks report missing or stale output instead of rewriting it. Existing runtime
validation and behavior tests still enforce graph invariants and operation
semantics. See the [cookbook](cookbook/README.md) for the exact scope.

## Validate the four constraints

Use the pinned Bun and Node versions from setup, then install dependencies and
Chromium once:

```sh
bun install --frozen-lockfile
bunx --no-install playwright install chromium
./scripts/run_all_constraints.sh
```

The script uses Bash and ordinary local tools; it makes no LLM calls and does
not install dependencies. It resolves the repository from its own path, so it
also works when invoked by absolute path from another directory. It runs all
checks even if one fails, prints each result and its purpose, and reports the
four constraint results together. Failure output explains which command failed;
full command logs are retained under `reports/constraints/`.

Exit codes are `0` for a passing run, `1` for failed checks, `2` for setup or
usage errors, and `130`/`143` for SIGINT/SIGTERM cancellation. Cancellation stops
the active command group and keeps partial logs. Use `--help` for a quick guide;
set `NO_COLOR=1` for plain terminal output.

| Constraint | Checks |
| --- | --- |
| Behavioral | Bun unit tests, the Node import test of the baseline model, baseline/boundary Cucumber scenarios, and browser Cucumber against one fresh production build |
| Observability | Component links, contract ownership, and the OpenSLO Service shape |
| Architectural | TypeScript dependency boundaries, cycles, and unresolved imports |
| Interface | TypeSpec compilation and generated-output consistency, TypeScript implementation conformance, and runtime interface cases; broader schema/adapter behavior also runs in Behavioral |

A passing summary means these implemented checks passed. The OpenSLO Service
has no measured production SLI or SLO, and browser IPC doubles do not prove native
dialog or capability behavior. Native compilation/configuration checks remain
in the separate desktop CI job. See the [cookbook](cookbook/README.md) for exact
commands and the [evidence and remaining work](cookbook/TODO.md) for coverage gaps.

The script replaces the overlapping constraint steps in web CI. Lint, unused-code,
and duplication checks still run separately; `bun run check` remains available
for the existing browser-free development check.

## Habit-hooks scans

This project uses the Habit Hooks configuration from `choom-ai`, pinned to
`habit-hooks[typescript]==1.5.0`. After installing the Bun dependencies, install
[uv](https://docs.astral.sh/uv/getting-started/installation/) so `uvx` is on
`PATH`. Habit Hooks requires Python 3.11 or later; the TypeScript detectors use
the project's Node.js runtime and installed development tools.
Knip recognizes `uvx` as an external prerequisite rather than an npm binary.

```sh
bun run habit-hooks --all
bun run habit-hooks --file src/App.tsx
bun run habit-hooks --branch main
```

These are manual scans. The configuration installs no automatic Git or agent
hook. It covers all repository TypeScript and TSX, including the UI components,
tests, and scripts. Dependencies, build output, Rust targets, generated Tauri
schemas, and coverage are excluded. Knip examines the project dependency graph
even when scanning a single file.

The copied policy permits 60 code lines per TypeScript function, 120 for TSX,
and 200 for tests and scripts. The test override covers `test/`. File length is limited to 500 code lines,
complexity to 25, parameters to 5, and nesting depth to 4. Duplicate blocks need
at least 10 lines and 100 tokens, with comment-only matches ignored. ESLint owns
the length limits; the separate line-count and comment-presence sensors are
disabled. The remaining hygiene and unused-code sensors stay enabled.

`bun run lint` also applies these ESLint rules alongside the existing typed
lint rules. The full scan is separate from `bun run check`, as in the reference
setup. Review its findings as well as its exit status: some sensors report
findings with exit 0. Correct findings or document why they remain, and keep
`.habit-hooks/snooze.json` empty (`[]`). Custom length-review guides live under
`.habit-hooks/generic/guides/`.

## Project structure

```text
src/
  architecture/        Baseline opening, view ownership, and app composition
  components/          React components and shadcn-compatible UI
  domain/              Duplication-report validation and the starter baseline
  lib/                 Bounded YAML input, ELK layout, and class merging
  platform/            Host detection, native file selection/read, and browser file access
packages/
  baseline-model/      @choom/baseline-model: baseline validation and generated contract types
  producer/            @choom/producer: manual producer helpers, their command line, and tests
src-tauri/             Rust desktop shell and window capabilities
cookbook/              Behavior, TypeSpec contracts, generated schemas, observability
scripts/               Contract generation/checks and separate source-analysis tools
test/                  Unit/interface suites and shared Cucumber steps
```

The root [component manifest](component.yaml) links the four constraints and the
`workspace`, `baseline-model`, `producer`, and `native-shell` children. The [workspace](src/component.yaml) owns
the app entrypoints and `architecture/`, `components/`, and `lib/`. Its children
are `architecture-model` in `domain/` and `desktop-adapter` in `platform/`.
These manifests describe this repository for development checks. The viewer
reads component records from the selected baseline.

The [baseline model](packages/baseline-model/component.yaml) is a Bun workspace.
It owns the baseline format rules: `baselineSchema` and the generated `Baseline`
types. The viewer imports it as `@choom/baseline-model`. The producer imports it
too, for the baseline shape, and adds its stricter profile
(see the [record format](docs/design/app-a/record-format.md#baseline)). Its exports are `.` (the validator), `./contracts`,
`./baseline-format`, and `./readonly-data`. It uses only TypeScript that Node
can remove, so a Node process imports it with no build step.
The `./baseline-decisions` export checks a decision file against a saved
baseline (`validateDecisions`) and makes the next version from it
(`nextBaselineVersion`). The `./item-statements` export lists the
statements of a baseline with their paths, for the decision checks, the
producer record checks and the viewer's Recorded statements.
The `./subject-items` export (`SubjectItems`) gives the item that a subject
reference of a question or gap names, for the viewer placement and the producer
record checks.
The `./discovery-result` export checks a version 2 discovery result against a
saved baseline file (`validateDiscoveryResult`), for the viewer and for the save
pass of the producer.

The [producer](packages/producer/component.yaml) is the `@choom/producer` Bun
workspace. It holds the helpers of Stage 1 and of the passes, the baseline
command, the duplication helpers, and `cli.ts`, which `bun run producer` runs on
Node 26. The [guide](docs/design/app-a/start-here.md), the cookbooks, the
[pass records](docs/design/app-a/pass-records.md), the
[record format](docs/design/app-a/record-format.md) and the duplication guide
stay in `docs/design/app-a/`. The cookbooks hold only the commands that an
operator types, the LLM prompts and the review steps.
Stage 1 (`stage-1-commands.ts`) runs the settings collector
(`stage-1-settings.ts`) and saves the Git identity of the target
(`stage-1-git.ts`, with the capture exclusion rules from `stage-1-exclusions.ts`).
Stage 1 finish adds the gaps of the settings record and the Git identity record
to the discovery gaps (`stage-1-gaps.ts` with `tool-gaps.ts`), checks the
questions and gaps (`questions-and-gaps.ts` and `record-subjects.ts`) and writes
the run summary (`run-summary.ts`). Stage 1 start saves its cookbook as a record.
`run-workflow.ts` gives the workflow of a run and refuses `CHOOM_WORKFLOW=stages`.
`run-layout.d.mts` gives TypeScript callers the types of `run-layout.mjs`.
Each pass has a command module, such as `components-commands.ts`, and modules
with the same name prefix. The `pass-*.ts` modules hold what the passes share:
the attempt, the hidden paths, the `read` and `search` actions, the packet files
and their problems, and the publication. `frozen-model.ts` holds the freeze of
the model, which `interfaces finish` saves and each later action checks. The
passes reuse modules of the retired six stages. These are the file operations and
the publication lock (`stage-6-files.ts`), the text search
(`stage-3-text-search.ts` with `ripgrep.ts`) and the path rule of `code-units.ts`.
They also reuse the compiler settings and the groups of a file
(`compiler-settings.ts` and `stage-4-graph-profile.ts`), and the snapshot
project (`snapshot-project.ts`,
`snapshot-exports.ts`, `snapshot-references.ts`, `stage-4-references.ts` and
`stage-4-source-sites.ts`).
`trusted-modules.ts` loads packages such as ts-morph, picomatch and ripgrep from
the tool checkout.
Every action of Stage 1 and of the passes runs the code in the tool checkout.
Stage 1 start saves the producer code record (`producer-code.ts`): the package
version, the Git commit when there is one, and one digest of
`packages/producer/src` and `packages/baseline-model/src`. Each later action
checks that digest first and refuses a changed producer, so the code cannot
change during a run. `llm-response.ts` holds the design rule "Do not save hidden
reasoning": Stage 1 finish and the `finish` action of each LLM pass check that
the response holds only the visible answer and that the call record has
`hiddenReasoning: not-saved`.
`stage-6-records.ts` holds the bounded YAML readers of a baseline and of a fixed
discovery result, which Stage 1, the save pass and the baseline command use.
`record-baseline.ts` checks a baseline document with `@choom/baseline-model`, as
the viewer does, and adds the producer profile; the save pass and `baseline next`
use it. Each action resolves an evidence reference with the one resolver in
`record-checks.ts`. Ticket R1 of CR-006 removed the shared record validator of
the six stages (`validateRecords`) and the modules that only it used.
The baseline command (`baseline-commands.ts`) records human decisions after the
run: `baseline-decide.ts` reads the completed run with `completed-run.ts`,
reads the YAML decision file with `decision-record.ts`, which uses the bounded
YAML profile of `stage-6-records.ts`, and checks the decider with `decider-check.ts`.
`baseline-next.ts` makes the next baseline version from a saved decision record,
and `version-folder.ts` saves its folder all or nothing. Both actions check the
saved form of the next version with `next-version-checks.ts`.

The [dependency rules](.dependency-cruiser.cjs) keep model validation and YAML
decoding separate from platform operations, UI, and layout. The baseline model
imports no app code from `src/` and no package other than `zod`. The producer
imports the baseline rules from `@choom/baseline-model`. It imports no app code,
with one listed exception: the duplication helpers
keep their use of the viewer's baseline and report YAML readers and the
duplication key. The workflow uses
injected file and layout operations. The platform owns Tauri access. React
components use the [workspace view](src/architecture/workspace-view.ts) and
prepared diagram data. App connects the workspace to the UI. ELK loads on demand
before a baseline view is committed.

`bun run check:dependencies` runs [import probes](scripts/check-dependency-boundaries.ts)
in temporary projects and checks the full frontend, baseline-model and producer dependency graph. The probes
cover permitted and rejected imports, including erased types and imports with
runtime effects. Cargo dependencies and Tauri capabilities govern the Rust
boundary. The host registers only `document_file_read` and enables the open-file
dialog. Repository analysis, snapshots, export, writable caches, and their
startup/shutdown services have been removed.

ELK produces a large deferred chunk and a Vite size warning. Opening the example
or a baseline requests that chunk.

## Dependency policy

All requested direct npm and Cargo dependencies use exact versions; commit `bun.lock` and `src-tauri/Cargo.lock` after intentional updates. The root `package.json` declares the `packages/*` workspaces, and the app depends on `@choom/baseline-model` with `workspace:*`. `bunfig.toml` keeps the hoisted linker, so all workspaces share one `node_modules` tree. The JavaScript dialog companion `@tauri-apps/plugin-dialog@2.8.4` is included alongside the Rust plugin. Cucumber 13.3.0 supplies `@cucumber/gherkin@42.0.1` transitively; it is not separately installed.

The [TypeScript side-by-side setup](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/) is deliberate:

- `@typescript/native` aliases `typescript@7.0.2` and supplies the `tsc` command.
- `typescript` aliases `@typescript/typescript6@6.0.2` and supplies the API for tools such as ESLint, plus `tsc6`.

The compatibility wrapper depends on `@typescript/old` through a `^6` range. A direct `@typescript/old` alias pins that underlying API implementation to TypeScript 6.0.2 as well; Knip exempts this pin because it is consumed by the wrapper. The typecheck script invokes the native compiler by its package path to avoid competing `tsc` executable names.

Use `bun run typecheck` to check with the native compiler. Do not replace the compatibility alias with TypeScript 7: it does not provide the legacy compiler API.

`cn` supplies the `cn` utility; no separate `clsx` or `tailwind-merge` dependency is needed. The shadcn generator may add dependencies or rewrite the utility when generating components; review those changes before accepting them. Knip checks application, test, tooling, and CSS dependencies.

`@fontsource-variable/inter` at `5.3.0` supplies the Inter font. The `@font-face`
rule in `src/styles.css` uses only its Latin file, `inter-latin-wght-normal.woff2`
(48 KB, weights 100 to 900), and the build copies it into `dist/assets/`. The
browser app and the desktop app load it from the app itself, with no network;
the Tauri rule `font-src 'self'` allows it. The rule hides an Inter that the
machine has installed, so each machine draws the same text and layout. A
character outside the Latin file, such as `↔`, uses a system font. The font is
under the SIL Open Font License 1.1. `public/licenses/inter-ofl.txt` is a copy of
the package licence, and the build ships it with the font; copy it again when
the package changes. The package has no install script, so it is not in
`trustedDependencies`.

`packages/producer/package.json` declares the packages that the producer helpers load
from the tool checkout, at the versions already in `bun.lock`: `yaml`, `picomatch`,
`typescript`, `ts-morph`, and `jscpd`. The retired six stages also loaded `knip` and
`dependency-cruiser`, so ticket R1 of CR-006 removed them from the producer package.
The root `package.json` keeps them for the checks. The producer package also
declares `@choom/baseline-model` with `workspace:*`, as the app does. The helpers
resolve them from the root `node_modules`, which the hoisted linker keeps in place.
The workspace link resolves to `packages/baseline-model` in the same checkout,
whose code the producer code digest covers.
The producer also declares `@vscode/ripgrep` at `1.18.0` for the text search of
the passes. That version takes the ripgrep program from one package for each
platform, which `bun.lock` lists with its operating system, processor and
integrity hash, so `bun install` puts the program in place with no install script
and no download from GitHub. The package is not in `trustedDependencies`: it has
no script to trust, and that list would replace Bun's default list of trusted
packages.
Knip ignores `picomatch` in that workspace. The passes load picomatch by a name in
a variable (`trusted-modules.ts`), so Knip cannot see that use.

The Codex CLI is a development tool. Authenticate it separately when needed; no
credentials, AI backend, or Codex subprocess are embedded in the app. Rust
serialization and file-identity checks support bounded native reads.

See [the cookbook](cookbook/README.md) for component artifacts, focused checks,
and validation limits. The [evidence table and remaining work](cookbook/TODO.md)
separate local checks from production prerequisites. All manifests share one
unmeasured OpenSLO Service; there is no active production SLI or SLO.
