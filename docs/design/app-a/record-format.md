# Record format

This page describes these records:

- the records that Stage 1 saves;
- the run manifest and the producer code record;
- the baseline format with each version, and the discovery result;
- the decision record and the next baseline version.

[pass-records.md](pass-records.md) describes the records of the passes.

Ticket R1 of
[CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md)
retired the six stages. Their other records, such as the entry analysis, the
code mapping and the review packets, are not described here. The
[run manifest](#run-manifest) says which readers still read a completed run of
the six stages.

## IDs and evidence

Read IDs from the saved records of the run. Do not copy the IDs of an earlier
run. A baseline item ID uses lowercase letters, digits and hyphens.

The baseline ID is reserved. The save pass saves the fixed baseline under that
ID, and the later passes keep each question and gap unchanged. Thus Stage 1
`finish` refuses the baseline ID as the ID of a question or gap, such as with
`The ID baseline-001 is reserved for the baseline. Use a different ID.`

An `evidenceRefs` field is a nonempty array of registered artifact IDs, saved
source-range IDs, or exact JSON Pointers into those records. Use `/` and `~`
escaping from JSON Pointer. References must resolve against the saved records. A
filename alone is not an evidence reference. A JSON Pointer points into a source
record, or into a JSON (`.json`) or YAML (`.yaml`, `.yml`) file. A list index is
`0` or a number without a leading zero, so `length` is not an index. Cite another
file, such as a `.txt` output, only whole: its ID with no pointer or with an empty
one (`#`).
`subjectRefs` identifies the files, components, statements or earlier issues
being discussed; it is not a substitute for `evidenceRefs`. Each subject names
one of these:

- a file of the snapshot inventory, such as `src/billing/invoice.ts`;
- a folder that holds at least one inventory file, written as the membership
  selector `<folder>/**`, such as `src/billing/**`. Name the whole snapshot by
  its ID, not as `**`, `.` or `/`;
- the snapshot ID;
- the ID of a question or gap of the discovery;
- a baseline item (component, interface, resource or rule), as the viewer places
  a record: the item ID, or the ID followed by a dot and more, such as
  `billing.purpose`.

Name a symbol, a missing input or another detail in the `text` or `reason`, not
as a subject. Stage 1 `finish` refuses any other subject (`SubjectChecker` in
`record-subjects.ts`). The message names the subject and the question or gap, such
as `The subject old-billing of the question q-1 names nothing.` Then it gives
the forms above. A folder written without `/**` is refused with the selector to
write, such as `The subject src/billing of the gap g-1 names a folder without
/**. Write the folder as src/billing/**.` The baseline is empty at Stage 1, so a
subject of Stage 1 names no baseline item.

At Stage 1 `finish`, the checked record is the review with the gaps that `finish`
adds from the [settings record](#settings-record) and the
[Git identity record](#git-identity-record). A subject can name a question or gap
of this record. Such an added gap has the snapshot ID as its subject. Its reason
and its tool record name the missing input. The save pass copies the questions
and gaps of Stage 1 unchanged into the
[fixed discovery result](pass-records.md#the-fixed-discovery-result).

Use saved numbered excerpts for source claims. An excerpt being available does
not mean it was read by the LLM. A source review record must use the exact saved
excerpt ID, snapshot ID, hash and range. Request another excerpt for a different
range.

## Visible LLM response

Stage 1 `finish` and the `finish` action of each LLM pass check the saved LLM
response and its call record (`llm-response.ts`). The response holds only the
visible answer: no thinking or reasoning blocks and no raw provider output. The
check refuses these forms of hidden reasoning outside the fenced code blocks:

- A line that starts with a `<thinking`, `<reasoning` or `<redacted_thinking`
  tag, or with a `<think>` tag.
- A complete block of one of these tags after other text, such as
  `The review follows. <thinking>...</thinking>`. A tag in inline code does not count.
- A raw provider JSON response, a JSON line, or a `data:` line of an event
  stream that holds a `thinking`, `redacted_thinking` or `reasoning` block, or
  a part with `thought: true`.

A call record without `hiddenReasoning: not-saved` is refused too. The
[Stage 1 cookbook](step-1-cookbook.md#4-request-the-llm-review) and the
[component model](pass-records.md#component-model) give the files of a review.

## Baseline

All versions have `formatVersion`, `id`, `parentId`, `components`,
`interfaces`, `resources`, and `rules`. The first version of a baseline has
`parentId: null`; a [next version](#next-baseline-version) names its parent.
Versions 3 through 6 permit `sourceUsage`. Versions 4 through 6 also permit `systemEntryPoints`, and
versions 5 and 6 permit [symbol selectors](#version-5-symbol-selectors). The
top-level fields are strict in every version. All four collections are arrays.

Stage 1 creates an empty version 1 seed. The save pass writes the fixed baseline
in version 6, with the ID of the seed
([the fixed baseline](pass-records.md#the-fixed-baseline)). The retired six
stages wrote proposals of versions 1 to 6. A completed run keeps its saved
version, and the shared model and the viewer read each version. The sections on
versions 2 to 5 describe these formats. Their rules for a review name the stages
that wrote them.

The save pass checks the fixed baseline, and the baseline commands check a next
version, in this order (`checkBaselineDocument` in `record-baseline.ts`):

1. The **producer profile**, which is stricter than the shared rules. The
   producer writes `formatVersion` 1 through 6. The save pass writes only the first
   version (`parentId: null`); `baseline next` writes the
   [next version](#next-baseline-version). The baseline has at least one
   component. Each component,
   also a parent that only groups other components, has a non-null `purpose`,
   a non-null `groupingReason` and at least one path in `membership.value.paths`.
   In versions 5 and 6, a component can own only symbols: it needs at least one path
   or symbol.
   A question or gap does not make a null purpose or grouping reason valid.
   Each of these cases has its own message.
2. The **shared baseline rules**: `baselineSchema` in `@choom/baseline-model`,
   which the viewer also uses. See the
   [baseline contract](../../../cookbook/interfaces/baseline.md). A refusal names
   the path, the item and the rule, for example `The baseline is invalid at
   components.0.parent.value (component cli): Component parents must not form a
   cycle.`
3. No two components name the same symbol of a file: a symbol has one direct
   owner. Every statement of a first version is `proposed`, and the baseline is
   within the [viewer limits](#reader-limits).

Versions 1 and 2 remain strict: version 1 has no interface `documentation`, and
neither permits `sourceUsage`. Version 4 retains version 2 interface
documentation and version 3 source use, with their checks and limits. Version 5
retains the version 4 fields. Version 6 adds the
[boundary review](#version-6-boundary-review).

An intent statement has exactly `value`, `status: proposed`, and `evidenceRefs`.
Unknown intent uses `value: null` and a question or gap whose `subjectRefs`
includes the item ID or a field such as `interface-id.allowedConsumers`.
The save pass does not accept intent. After the save pass, a person can accept or
correct statements in a [decision record](#decision-record), and `baseline next`
makes the [next baseline version](#next-baseline-version) from it.

| Collection | Exact item fields |
| --- | --- |
| `components` | `id`, `name`, `purpose`, `membership`, `groupingReason`; optional `parent`. |
| `interfaces` | `id`, `name`, `owner`, `publicAccess`, `allowedConsumers`, `promises`; versions 2–6 also permit `documentation`. |
| `resources` | `id`, `name`, `identity`, `owner`, `accessRules`. |
| `rules` | `id`, `name`, `subject`, `expected`, `check`. |

`id` and `name` are strings. Other fields use intent statements:

- Component `purpose` and `groupingReason` values are nonempty text. `parent`
  names another component or is null; parent cycles are invalid.
- `membership.value` has `paths` and optional `excludePaths`. Each selector is
  an exact snapshot-relative path or a subtree ending in `/**`. Other glob forms
  are unsupported. A selector cannot contain `#`, so that a symbol reference such
  as `src/a.ts#decode` is not read as a path. Version 5 names symbols in a
  separate field; see [Version 5 symbol selectors](#version-5-symbol-selectors). Select a file whose name contains
  `#` through a subtree of its folder. Selectors must assign at most one direct
  owner. Exclude a child's files from its parent; containment does not duplicate
  ownership.
- An `owner` value names a component, or is null with an explained gap.
- `publicAccess.value` lists access points as nonempty strings.
  `allowedConsumers.value` is a nonempty list of component IDs, or null when the
  complete positive policy is unknown. Observed callers do not establish it.
- `promises.value` has exactly `behavior`, `data`, `errors`, and `lifecycle`.
  Each is text, or null with a question or gap. The entire promises value may be
  null when unsupported.
- Resource `identity` and `accessRules` values are text or null.
- Rule `subject`, `expected`, and `check` values are objects or null. State the
  affected entities, intended restriction, and proposed check method in those
  objects. A proposed check is not a passed tool result.

### Version 2 interface documentation

Documentation explains an interface to a reader. It does not replace its owner,
public access, access policy, or promises. Do not rename allowed consumers as
observed users. Source inspection does not prove that an example was executed.

`documentation` has exactly `summary`, `entries`, and `sourceNotes`. All three
fields are required when documentation is present. Missing documentation means
that no structured documentation was supplied. Empty `entries` and `examples`
arrays are valid; do not add placeholder entries or examples.

Compare the proposed entries with the package or module's reviewed public
declarations. Follow re-exports to the definitions. Include supported members
and exposed error, input or result types, or explain limits on that scope.

`summary` is an intent statement whose value is nonempty text or null. Each
entry has these fields:

| Field | Value |
| --- | --- |
| `id`, `name` | A local ID and a readable name. Entry IDs are unique within this interface. |
| `accessPoint` | One exact string from this interface's `publicAccess.value`. Do not infer a path or symbol. |
| `kind` | A statement with value `function`, `command`, `type`, `data`, `message`, `workflow`, or null. |
| `description` | A statement with nonempty text or null. |
| `signature` | Optional statement, only for `kind: function`, including methods. Its value is the supported literal declaration with parameters and return type, or null. |
| `interaction` | Optional statement, only for a function, command, or workflow. Its value is an object with exactly `input`, `success`, `failures`, and `effects`. Each fact is nonempty text or null. The object itself is not null. |
| `examples` | An array of the example records below. |

Use the same statement envelope as legacy intent: `value`, `status: proposed`,
and nonempty `evidenceRefs`. `interaction` has one envelope for its four facts;
do not wrap each fact separately. Entry and example IDs use the model ID syntax.
They are local identifiers, not registered artifact or source IDs.

Copy a function or method signature from its saved declaration or registered
contract. Preserve parameter names, parameter types and the return type. Keep
supported modifiers and defaults. Omit the body and its opening brace. Do not
invent types, `void`, defaults or parameters, and do not derive types from prose.
If the complete declaration cannot be supported, record `signature.value: null`
and its exact gap subject. Keep supported interaction facts separately.
An absent signature means not recorded; null means unknown. Omit signatures for
all other entry kinds. The signature has its own status and evidence references;
its sources need not be the same as the description's sources.

Each example has exactly `id`, `name`, `basis`, and `content`. Its ID is unique
within its entry. `basis` is `illustrative` or `source-reviewed`. `content` is
one non-null statement. Its value has required nonempty `text`, optional nonempty
`input` text, and an optional `result` object. A result has exactly nonempty `text`,
nonempty `summary`, and `scope: complete` or `scope: excerpt`. Compare the displayed
result with the cited assertion, returned value or contract for that input.
Use `complete` only when the evidence establishes the whole output and the display includes
every field and row. Use `excerpt` for a supported portion. Omit `result` if
the evidence supports only the call or input. Source review describes what
the saved lines show and makes no claim that the example ran.

A source note has `evidenceRef` and a nonempty `description`. It can also have
`location`. Each note must name a reference cited by a statement in the same
interface, including its legacy fields. One note per reference is allowed.
An unlocated note can explain a registered artifact. A located note must name a
direct source-record ID, without a JSON Pointer fragment. Its location has
exactly `snapshotRef`, snapshot-relative `path`, `sha256`, and
`lines: [first, last]`. Copy these values from that saved source record. The hash
has 64 hexadecimal digits; line numbers are positive safe integers in order.
Never substitute the live checkout, a matching filename, or a newly read range.

For `basis: source-reviewed`, the example's own `content.evidenceRefs` must
include a direct `reviewedFiles` record ID from the selected entry-analysis
predecessor chain. The same interface must have a located source note for that
ID. A collected excerpt, a graph reference, a source note alone, or an unrelated
statement's citation does not establish review. The helpers of the six stages
checked this link and the saved snapshot identity. The reviewer checks whether the cited lines support
the example and any result. An `illustrative` example still needs support from a
registered contract. If neither reviewed source nor a contract supports it, omit
the example and keep the real gap.

For each new unknown fact, add its exact field subject to a question or gap in
the discovery. Use the entry ID, not an array index. For example:

```text
interface-id.documentation.summary
interface-id.documentation.entries.entry-id.kind
interface-id.documentation.entries.entry-id.description
interface-id.documentation.entries.entry-id.signature
interface-id.documentation.entries.entry-id.interaction.input
```

The interaction subject uses the fact name (`input`, `success`, `failures`, or
`effects`) and omits the statement envelope's `value`. One issue can list several
subjects. An interface-wide issue is not sufficient for these nested facts.
Legacy unknown fields keep their existing subject rules. Omitted optional data
and empty lists do not need invented gaps.

This abbreviated shape shows the statement boundaries. Replace its illustrative
IDs with this run's saved IDs and include all legacy interface fields in the
complete proposal. The source reference must resolve in the saved run:

```yaml
documentation:
  summary:
    value: Decode and validate baseline YAML.
    status: proposed
    evidenceRefs: [saved-decoder-review]
  entries:
    - id: decode
      name: Decode baseline YAML
      accessPoint: src/lib/baseline-yaml.ts#decodeBaselineYaml
      kind:
        value: function
        status: proposed
        evidenceRefs: [saved-decoder-review]
      description:
        value: Return a success or failure outcome for the supplied YAML text.
        status: proposed
        evidenceRefs: [saved-decoder-review]
      signature:
        value: "export function decodeBaselineYaml(text: string): DecodeBaselineOutcome"
        status: proposed
        evidenceRefs: [saved-decoder-review]
      interaction:
        value:
          input: Baseline YAML text.
          success: An outcome with the validated baseline and decoding duration.
          failures: An outcome with a failure code and message.
          effects: No file access.
        status: proposed
        evidenceRefs: [saved-decoder-review]
      examples:
        - id: valid-input
          name: Decode supplied text
          basis: illustrative
          content:
            value:
              text: decodeBaselineYaml(text)
            status: proposed
            evidenceRefs: [saved-decoder-review]
  sourceNotes:
    - evidenceRef: saved-decoder-review
      description: Saved decoder contract used for this explanation.
```

### Version 3 source-use assessments

Versions 3 and 4 can add one top-level `sourceUsage` object. It records reviewed source
use independently from permission. It has no statement status or execution
flag. Component assignments depend on the selected mapping, which can remain
proposed. Keep owner and permission statements unchanged unless separate intent
evidence supports a change. Never fill `allowedConsumers` from caller lists.

The object has exactly `snapshotRef`, `mappingRef`, and `assessments`.
`snapshotRef` must equal `run.snapshot.id`, even when assessments are empty.
`mappingRef` must equal the candidate `discovery.codeMappingRef`, whose mapping
uses the same snapshot. Use one common mapping; do not repeat it in use records.

Each assessment has these required fields:

| Field | Value |
| --- | --- |
| `interfaceId` | An existing interface ID, unique across assessments. |
| `scope` | Nonblank text explaining which callers and files were reviewed. |
| `evidenceRefs` | Nonempty, distinct references supporting this scope. General graph or query evidence can occur here. |
| `limitations` | An array of nonblank explanations; it can be empty. The assessment can still omit other uses. |
| `uses` | The saved use records below. An empty list means no uses found in this scope, not that the interface is unused. |
| `sourceNotes` | Notes for cited assessment or use references. Reuse the documentation note/location shape, scoped to this assessment. |

Each use has these fields, with no additional keys:

| Field | Value |
| --- | --- |
| `id` | A stable model ID, unique within this assessment. |
| `consumerId` | The caller file's direct owner in the selected mapping, or null when that owner is unresolved. A known ID names an existing component. |
| `kind` | `value` or `type`. Value use includes a reviewed call, value reference, callback/JSX binding, or resolved IPC binding. It does not prove execution. |
| `context` | `application`, `tooling`, `test`, or `unknown`, based on source review. Do not classify solely from the filename. |
| `description` | Nonblank text explaining the use, including unresolved ownership or context when present. |
| `callerRef` | A direct saved source-record ID without a fragment. It must occur in this use's `evidenceRefs`. |
| `evidenceRefs` | Nonempty, distinct direct saved source-record IDs without fragments. They support the caller and any declaration, configuration, or binding chain. |
| `accessPoint` | Optional exact item from this interface's `publicAccess.value`. |
| `entryId` | Optional documented entry ID in this interface. If both binding fields exist, its access point must equal `accessPoint`. |

A source record is distinct from its containing artifact ID. Every use reference
must name a source record in the selected entry-analysis `reviewedFiles` chain.
A collected but unread excerpt is insufficient, including supporting bindings.
Graph, query, and import-index artifacts cannot replace direct use evidence.
Saved declaration and configuration text can support a binding; source evidence
is not limited to JavaScript, TypeScript, or Rust.

Every use reference requires a matching source note with the source record's
exact snapshot, path, hash, and saved range. All supplied note locations must use
the common `snapshotRef`. A note must cite a reference from this assessment or
one of its uses; allow one note per reference. Scope-only notes may omit location.
The publisher of Stages 4 and 5 checked identity and review history. The manager
checks that the cited code supports the claim and records that review.
The viewer does not fetch source, check digests, execute examples, or verify calls.

Read concrete calls and bindings. Follow aliases, injected callbacks, JSX, and
native command registration as needed. An import match alone does not establish
which interface is used. Keep an unresolved interface finding in discovery
instead of attaching it to a guessed interface. Entry binding is optional when
the interface is supported but a precise entry is not; absence does not mean
that every method is used. Preserve repeated caller sites and self-use.
Check the inspected caller ranges against the assessment for omitted calls,
other value references and type uses. In executable TypeScript,
`level === Level.Debug` and `class FileSink extends Sink {}` use values.
An annotation that names an exported type is a type use. Check for these
sites in the provider's own source as well as other components.

If the caller's owner or context is unresolved, explain it in `description` and
add a discovery question or gap with the exact corresponding subject:

```text
interface-id.sourceUsage.uses.use-id.consumerId
interface-id.sourceUsage.uses.use-id.context
```

A permission gap does not explain an unresolved source consumer. No source-use
object means not recorded; no assessment means not assessed for that interface.
Neither absence nor a scoped empty list requires an invented gap. Record a
manual command with no established source caller in scope limitations, supported
by evidence. Do not invent a root component or external actor as its consumer.

In the six stages, Stage 5 updated the common `mappingRef` to its candidate
mapping even when all owners stayed the same. It rechecked every carried consumer
assignment and interface or entry binding. Stage 6 kept the published Stage 5
mapping and bytes; saving did not revise source use.

The following fragment illustrates one resolved callback use. Its IDs and digest
are fictional. Replace them with this run's saved identities and include the
rest of the baseline. Here both source ranges were reviewed, the mapping assigns
`src/workspace.ts` to `workspace`, and `read-text` is an entry of `file-reader`:

```yaml
sourceUsage:
  snapshotRef: snapshot-example
  mappingRef: s4-example-file@code-mapping.json
  assessments:
    - interfaceId: file-reader
      scope: Reviewed the workspace reader construction and callback invocation.
      evidenceRefs: [s4-example-caller, s4-example-binding]
      limitations: [Other callers and runtime execution were not assessed.]
      uses:
        - id: workspace-read
          consumerId: workspace
          kind: value
          context: application
          description: The workspace invokes the injected reader to obtain selected text.
          callerRef: s4-example-caller
          evidenceRefs: [s4-example-caller, s4-example-binding]
          entryId: read-text
      sourceNotes:
        - evidenceRef: s4-example-caller
          description: The saved workflow invokes the reader callback.
          location:
            snapshotRef: snapshot-example
            path: src/workspace.ts
            sha256: aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
            lines: [10, 30]
        - evidenceRef: s4-example-binding
          description: The saved composition passes the file reader to the workflow.
          location:
            snapshotRef: snapshot-example
            path: src/composition.ts
            sha256: bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
            lines: [1, 20]
```

### Reader limits

The save pass and the baseline commands use the viewer's bounded YAML profile
before they parse a baseline, and so does Stage 1 `start` for a reference
baseline. The save pass also reads the file of the fixed discovery result with it.
It permits one UTF-8 YAML document with JSON-compatible values.
Aliases, anchors, explicit tags, directives, duplicate keys, non-string keys,
and invalid flow separators are rejected. Limits are 16 MiB per baseline,
32 YAML levels, 250,000 YAML nodes and line breaks, and 1,500,000 lexer tokens.

The complete architecture permits at most 500 records, 2,000 explicit owner and
allowed-consumer links, and 16 component levels. These are viewer limits, separate from
the larger read limits of the commands for one file. A read limit of a command
does not show that the viewer can open the file.

Documentation permits at most 32 entries per interface and 8 examples per entry.
Names, descriptions, signatures, summary text, interaction facts, source-note
descriptions, and result summaries each use at most 8 KiB of UTF-8. Example text,
input and result text each use at most 16 KiB. New IDs, references, access points, snapshot
references and paths each use at most 4,096 bytes. Required or supplied text must
not be blank. Nullable facts use null rather than an empty string.

The combined documentation limit is 2 MiB. Count UTF-8 bytes of
`JSON.stringify` applied to the array of all present documentation objects, in
interface order. Include array delimiters, metadata, punctuation and repeated
values. Do not count only displayed text or deduplicate references for the limit.

Source use has a separate limit of 2,000 use records and 4,000 source notes
across all assessments. Count all uses before combining sites or filtering the
canvas. IDs, references, access points, and paths each have a 4 KiB UTF-8 limit;
descriptions, scope, and limitation text each have an 8 KiB limit. Require
nonblank text, safe snapshot-relative paths, 64-digit hexadecimal SHA-256, and
positive ordered safe-integer line ranges, as for documentation. The complete
`sourceUsage` object has a 2 MiB UTF-8 limit using compact `JSON.stringify`,
including metadata and repeated strings. Enforce these budgets independently
from documentation and legacy owner/allowed-consumer links. Do not add source
uses to the permission-link total or ignore data hidden by a view filter.

The shared baseline rules in `@choom/baseline-model` enforce the
documentation, source-use and system-entry limits, as the viewer does. The save
pass and `baseline next` also apply the YAML profile and the display limits above,
so a saved baseline passes the viewer's decoder and display limits. Reader
success does not replace a review of the source.

## Version 4 system entry points

The optional `systemEntryPoints` object has exactly `snapshotRef`,
`mappingRef`, `scope`, `evidenceRefs`, `limitations`, and `entries`.
Use the selected run snapshot and `discovery.codeMappingRef`. If `sourceUsage`
is present, both assessments use those same refs. Describe what was reviewed
in `scope`. Record coverage limits in `limitations`, which can be empty.
An absent assessment means the producer did not record a review. An empty
`entries` list means the review found no supported entries in its stated scope.

Each entry has a local `id` unique in the assessment, `kind` of `startup` or
`external`, `label`, snapshot-relative file `path`, directly mapped
`componentId`, and `evidenceRefs`. Save one startup per distinct start path
and one external entry per callable operation. Use descriptive labels such as
`CLI choom serve`, `HTTP POST /orders`, or `MCP tool search`. Earlier file
candidates and behavior entries can supply evidence. Review launch settings,
registration, or host binding. Keep unresolved candidates in discovery.
These entries record the saved review and carry no intent status.

Evidence lists for both scope and entries must be nonempty and distinct.
Each reference must resolve in the saved registry. Add optional
`source: { evidenceRef, location }` when a single reviewed range identifies
the boundary. The direct source record reference has no fragment and must
occur in the entry evidence. Its location uses the same snapshot, exact entry
path, SHA-256, and inclusive line pair as the saved source range. Evidence of
registration can refer to another file.

Optional `interfaceId` names a modeled interface. Optional `entryId` requires
`interfaceId` and names one of that interface's documentation entries. The
interface owner can differ from the start or handler owner.

Limit the assessment to 2,000 entries and 2 MiB of compact JSON. IDs, evidence
references, and source paths have a 4 KiB UTF-8 limit. Scope, labels, and
limitations have an 8 KiB UTF-8 limit. Use nonblank text and safe relative
paths. The architecture record and link budgets count their existing
collections separately.

## Version 5 symbol selectors

The shared reader in `@choom/baseline-model` also accepts `formatVersion: 5`.
Version 5 is version 4 plus an optional `symbols` list in a component's
`membership.value`: `symbols: [{ path, symbol }]`. Each `path` is one exact
snapshot-relative file path under the selector rules above; a `/**` subtree
and `#` are refused. Each `symbol` is a JavaScript identifier name, such as
`computePrice`, or `default` for a default export. A component cannot repeat a
`{ path, symbol }` pair. In version 5, `paths` can be empty when `symbols` is
not, but a membership needs at least one path or symbol. Version 5 keeps the
version 2 to 4 fields, checks, and limits, and the version 3 and 4 arrow rules.
The reader checks the syntax only. See the
[baseline contract](../../../cookbook/interfaces/baseline.md) for the full rules.

In the six stages, an older run published version 5 from Stage 5 on, and a run
with a project key published version 6. Stage 4 mapped whole files, and Stage 5
could divide them into parts in either format. `baseline next` keeps the version
of its parent. The save pass writes no symbol selector.

- A version 5 component can own only symbols: `paths` can be empty when
  `symbols` is not.
- A symbol has one direct owner: two components cannot name the same
  `{ path, symbol }`. As for paths, a parent does not repeat its child's symbols.
- In a run of the six stages, each selector divided its file. The record checks
  found the parts in the syntax tree of the saved file and compared them with the
  units of the code mapping. They refused a selector whose file did not declare
  the symbol at the top level. A reserved word was not refused for its spelling:
  `default` names an anonymous default export.

## Stage 1 role evidence and project key

Each file-purpose record in `review-001#/roles` keeps its selector and purpose
roles. Its `useReview` contains the supported site roles, each with evidence, and
an assessment of the unit. An exclusive non-production classification requires a
declaration or complete review. A partial review lists its limits. A known test
site can coexist with unknown unit scope. The [intake contract](../../../cookbook/interfaces/producer-boundary-intake.tsp)
defines these fields.

Stage 1 saves `projectKey` and `referenceBaseline` in `evidence/stage1-inputs.json`
and the published run manifest. An optional reference is the exact bytes of a validated
v6 file at `evidence/reference-baseline.yaml`, registered as `reference-baseline-001`.
Its SHA-256 is computed before decoding. The key comes from that file, an explicit
`CHOOM_PROJECT_KEY`, or a newly generated UUID. An explicit key must be nonblank and fit
in 4096 UTF-8 bytes. Stage 1 keeps its exact text and rejects conflicting keys before
creating the run folder.

For a pass run, Stage 1 also saves `workflow: passes` in `evidence/stage1-inputs.json`
and in the run manifest. A run of the six stages has no such field in either record.
Stage 1 `verify` refuses a run whose two records give different workflows. See the
[run manifest](#run-manifest).

## Version 6 boundary review

Version 6 adds the [boundary review](../../../cookbook/interfaces/baseline-boundaries.tsp)
of one snapshot. Its identity names the frozen project key, the original SHA-256
of the selected inventory, the captured source identity, the analysis roots and
the selected code mapping. It also has the component scopes, the units, the
operations, the accesses, the rules with their checks, the source notes and the
limits. Unknown ownership stays explicit.

The save pass writes the boundary review from the frozen model, the call graph
and the comparison ([the fixed baseline](pass-records.md#the-fixed-baseline)).
Its review has the status `current`, and no rules, no checks, no caller searches
and no matches. Thus nothing in the baseline calls a leak a violation.

In a run of the six stages, Stages 4 and 5 wrote the boundary review from reviewed
source. Stage 4 used whole files, and Stage 5 bound both ends of each site to the
final file, symbol or remainder. These rules give the meaning of the fields that
such a run filled.

Cite a reviewed source range with its snapshot-relative path, line range and file digest.
Use the actual written import and the resolved member. Retain an observed nonpublic helper
even when permission is unknown. Link a source-use record by its interface and use ID. Record
each observation once. Combine source and emitted observations only when evidence identifies
those exact original and generated sites. For a bound call, cite the two caller locations
and the reviewed v3 source map linked by the emitted file. Its exact generated position
must map to the original call position and both calls must resolve to the same member.

An operation member can also be the registered name of a package binary or the
literal name of a Node test. Keep the readable operation name separately.
The selected behavior entry identifies its source, owner, file entry and role.
Cite the package declaration and handler for a bin, and the bound registration
and callback for a test. Link any startup and external entries for the same command.

For a reachability check, retain one ordered chain of edges from the saved graph in one
resolution context. Include intermediate files that share an owner. Record the actual target
for each result. Identify the effective rule, authority, supported access kinds, examined
roots and units, and limits. Follow every relevant start and edge before recording absence.
A stopped unresolved edge, omitted applicable root or unsupported kind leaves a gap.
For a private member or a forbidden import path, check the mapped caller against its
saved source and resolution context before claiming absence. For a complete caller
search, account for every bound access in every examined context and declared kind,
including type references. Unresolved calls or loading sites keep the result partial.
An unsupported compiler setting, resolution condition or traversal filter requires an
unknown result.
Add `coverage.inventoryRoots` only when the complete checked inventory accounts for
every captured JavaScript or TypeScript file and its mapped units under those roots
(see [Scoped unit inventories](#scoped-unit-inventories)).
Each unit needs an owner and must appear among the units examined by that search. Use a
repository declaration in effect or an accepted policy bound to the frozen reference and its
digest. Keep an inferred restriction proposed.

## Discovery

The discovery of Stage 1 (`discovery-001`, saved as
`evidence/stage1-discovery.yaml`) has exactly `formatVersion: 1`,
`kind: architecture-discovery`, `runRef`, `questions`, and `gaps`. Stage 1
`finish` also saves it as the working draft `discovery.yaml` of the run root.

The [fixed discovery result](#fixed-discovery-result) has exactly
`formatVersion: 2`, `kind: architecture-discovery`, `runRef`, `entryAnalysisRef`,
`codeMappingRef`, `dependenciesRef`, `resourceAccessRef`, `overview`,
`inspectedPaths`, `questions`, `gaps`, `baselineRef`, and `baselineDigest`.
`overview` has `text` and nonempty `evidenceRefs`. In a pass run, the save pass
gives each field its value
([the fixed discovery result](pass-records.md#the-fixed-discovery-result)):
`inspectedPaths` is an empty list, and `entryAnalysisRef` and `resourceAccessRef`
name a record that says that the pass workflow does not assess these facts. In a
run of the six stages, the references named the records of Stages 2 to 5, and
`inspectedPaths` held the source paths that a review read. The working discovery
of Stages 4 and 5 had the same fields with `formatVersion: 1`, and without
`baselineRef` and `baselineDigest`.

Questions have `id`, `subjectRefs`, `text`, and `evidenceRefs`. Gaps have `id`,
`kind`, `subjectRefs`, `reason`, and `evidenceRefs`. Keep unsupported languages, missing
inputs, deferred areas and unknown ownership visible.
An analysis that did not run fully keeps its result record, and a gap cites that
result. Stage 1 `finish` adds the gaps of the
[settings record](#settings-record) and the [Git identity record](#git-identity-record).
The save pass adds the gaps of the facts that the pass workflow does not assess,
of the limits of the call graph, of the files without an owner and of the members
of the class `unknown`.
The lists also retain history and linked clarification notes. Their lengths
are record counts, not counts of unresolved questions or defects.
A question or gap has exactly these fields. A linked note that answers or narrows
an earlier record is a new question or gap with the same fields; it names the ID
of the earlier record, such as in its `subjectRefs`.

The questions and gaps keep the limits of the viewer, from the discovery contract
of `@choom/baseline-model` (`validateQuestionsAndGaps`). Each question or gap has
1 to 100 `subjectRefs` and at least one evidence reference. A `text` or `reason`
has at most 16 KiB of UTF-8, and an ID, a `kind` or a reference at most 4 KiB. The
IDs are unique across questions and gaps, there are at most 5,000 questions and
gaps together, and all text values of the discovery have at most 4 MiB together.
For a deferral of many files, name a folder as `<folder>/**`, or a component, in
`subjectRefs`.
The later passes keep each question and gap of Stage 1 unchanged, so Stage 1
`finish` checks these rules before it saves the review. A refusal starts with "The
questions and gaps do not match the discovery contract of the viewer." and names
the field, such as `The discovery result exceeds a limit at gaps.0.subjectRefs`.
The save pass checks the fixed result again (see
[Fixed discovery result](#fixed-discovery-result)). Each subject also names a
snapshot file, a snapshot folder written as `<folder>/**`, the snapshot ID, a
question or gap, or a baseline item, as [IDs and evidence](#ids-and-evidence)
gives. Stage 1 `finish` checks this after the limits.

### Fixed discovery result

The save pass saves the fixed discovery result as `runs/<run-id>/discovery.yaml`.
Its last two fields bind it to the fixed baseline:

| Field | Meaning |
| --- | --- |
| `baselineRef` | The ID of the fixed baseline. |
| `baselineDigest` | The SHA-256 of the bytes of the fixed baseline file, `baselines/<baselineRef>/baseline.yaml`, as 64 lowercase hexadecimal characters. It is the `sha256` of the baseline in the `run.yaml` registry. |

IDs such as `baseline-001` repeat across runs, so an ID alone can name the wrong
file. The digest binds the discovery result to the exact baseline file.
`save finish` also writes the bytes of the fixed result to the run-root
`discovery.yaml`. In a run of the six stages, Stage 6 saved the fixed result in
the same form. It changed `formatVersion` of the reviewed discovery from 1 to 2
and kept the other fields in order. Then it added the two fields.

A run that an older producer completed has a fixed discovery result of
`formatVersion: 1`, with `baselineRef` and no digest. The
[producer code record](#producer-code-record) makes such a run use its own
producer version, which reads version 1. The viewer refuses version 1. It uses
`baselineRef` and `baselineDigest` as
[CR-004](../../change-requests/CR-004-discovery-in-viewer.md#binding-to-the-open-baseline)
describes.

The save pass checks that the viewer can open the fixed discovery result, with
the discovery contract of the viewer (`validateDiscoveryResult` in
`@choom/baseline-model/discovery-result`). Each question and gap has exactly its
fields, 1 to 100 subject references and at least one evidence reference. The
IDs are unique across questions and gaps. There are at most 5,000 questions and
gaps together. A text has at most 16 KiB of UTF-8, an ID, a kind or a reference
at most 4 KiB, and all text values of the file together at most 4 MiB. `save
collect` makes this check before it saves a file, and `save verify` makes it again
on the saved file. A refusal names the candidate or the fixed file and the field.
It contains "The viewer could not open the fixed discovery result." Stage 1 checks each question
and gap with the same rules before it saves it (see [Discovery](#discovery)), so
a record of Stage 1 does not first fail here. Do not edit saved files to pass the
check.

The save pass writes the fixed discovery result as YAML without aliases. Before
it saves a file, it reads the exact bytes back with the bounded YAML profile of
the [reader limits](#reader-limits), as the viewer reads them. `save verify`
reads the saved file with the same profile. A result within the limits above can
still give a file that the profile refuses, such as a file with more than 250,000
lines. The save pass refuses such a result too.

## Settings record

Stage 1 `settings` saves the settings record as `evidence/settings.json`, and
Stage 1 `finish` registers the selected record as `settings-001`. The interface
pass and the call graph pass read its compiler configurations and its parsing
profile. The record is `formatVersion: 2`.

| Field | Meaning |
| --- | --- |
| `formatVersion`, `snapshotId` | `2` and the snapshot ID of the inventory. |
| `virtualRoot`, `limits` | `/repo`, the snapshot root that the compiler sees, and the byte limit for each configuration file. |
| `packages` | Each `package.json`, with its parsed `data` or its parse `error`. |
| `configs` | Each `tsconfig*.json`, `jsconfig*.json` and extra compiler configuration, and each project that they reference: `path`, `status` (`parsed`, `partial` or `unavailable`) and `diagnostics`, and for a file that parses, `declared`, `compilerOptions`, `fileNames` and `references`. |
| `parsingProfile` | `null` when `configs` has an entry. Otherwise the Choom parsing profile: `id`, `declared.compilerOptions`, `compilerOptions` and `assumptions`. |
| `gaps` | The gaps that the collector found. Each gap has `kind`, `subjectRefs` and `reason`, the fields of a discovery gap without its ID and evidence. Stage 1 `finish` adds each gap to the discovery gaps, as the example below shows. |
| `contentReads`, `contentReadScope` | The snapshot files that the collector read and checked against the inventory, and the limit of that check. |

A snapshot without project settings has no `tsconfig*.json` or `jsconfig*.json`
file, and no extra compiler settings are named. Its record names the profile
`choom-default-v1` and has one `no-project-settings` gap:

```json
{
  "parsingProfile": {
    "id": "choom-default-v1",
    "declared": { "compilerOptions": { "allowJs": true, "jsx": "preserve", "module": "preserve",
      "moduleResolution": "bundler", "target": "es2025" } },
    "compilerOptions": { "allowJs": true, "jsx": 1, "module": 200, "moduleResolution": 100, "target": 12 },
    "assumptions": ["The snapshot has no project settings. Choom chose these options. They are not settings of the project.", "..."]
  },
  "gaps": [
    { "kind": "no-project-settings", "subjectRefs": ["snapshot-001"], "reason": "No project settings were found. ..." }
  ]
}
```

`declared` holds the options as a `tsconfig.json` writes them. `compilerOptions`
holds the same options as the TypeScript API parses them, with the enum values of
the pinned TypeScript 6.0.2, as in a configuration entry. These options are Choom
assumptions, not settings of the project. A configuration that does not parse is
still project settings, so its record names no profile. A changed option or
assumption needs a new profile ID.

Stage 1 `finish` adds each gap of the settings record to the discovery gaps, after
the review gaps. Gap `N` (from 0) gets the ID `s1-settings-gap-` with the number
`N + 1` in three digits, and cites `settings-001#/gaps/N`:

```yaml
gaps:
  - id: s1-settings-gap-001
    kind: no-project-settings
    subjectRefs: [snapshot-001]
    reason: No project settings were found. ...
    evidenceRefs: ["settings-001#/gaps/0"]
```

`finish` refuses a review question or gap with one of these IDs, and Stage 1
`verify` checks that the saved Stage 1 discovery has these gaps. The later passes
keep them, and the save pass copies them into the fixed discovery result.

The interface pass and the call graph pass choose the compiler settings of each
source file with one rule (`compiler-settings.ts`). A file gets the first fully
parsed configuration that selects it, else the named profile, else no settings.
The source that no parsed configuration selects is one group. When the record
names the profile, that group is named after the profile, uses its options, and
has the reference `settings-001#/parsingProfile`. Otherwise it is the
configuration-free fallback with no options. A record that names an unknown
profile is refused. The [call graph](pass-records.md#call-graph) record gives the
groups.

## Git identity record

Stage 1 `capture` saves `evidence/git-identity.json` after the copy, and Stage 1
`finish` registers it as `git-identity-001`. The record is `formatVersion: 1`.
It names the Git commit, the branch and the local changes of the target folder,
or it says that Git evidence is not available. It does not record the history.

Git runs on the target folder, never on the snapshot. The design forbids
running target code, so Git runs only these commands, which read refs and
objects:

```sh
git version
git rev-parse --is-inside-work-tree --show-prefix
git rev-parse --verify 'HEAD^{commit}'
git symbolic-ref -q HEAD
git ls-tree -r -z --full-name <commit>
```

Each call is `git -C <target> --no-pager -c core.fsmonitor=false
-c core.hooksPath=/dev/null <command>`, so the fsmonitor, hook and pager
settings of the target cannot run a program. The call removes every inherited
`GIT_*` variable and sets these variables:

| Variable | Effect |
| --- | --- |
| `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null` | Git does not read the system and user Git settings. |
| `GIT_OPTIONAL_LOCKS=0`, `GIT_TERMINAL_PROMPT=0` | Git takes no optional lock and asks no question. |
| `GIT_ALLOW_PROTOCOL=` (empty) and `GIT_NO_LAZY_FETCH=1` | Git uses no transport and fetches no missing object. Without them, a partial clone that misses an object fetches it, and the fetch runs commands of the target settings, such as `remote.<name>.uploadpack`. |
| `GIT_NO_REPLACE_OBJECTS=1` | Git ignores replacement objects, so the listed tree is the tree of the recorded commit. |

The capture does not run `git status`, because it can run the clean and process
filters of the target settings when it compares file contents. Choom compares
the snapshot with the commit itself. The capture saves each Git call as it saves
its rsync calls: `evidence/git/call-001.json` with the command, the arguments,
the exit code, the signal and the error, and `call-001.stdout.txt` and
`call-001.stderr.txt`. The record of a Git call also lists these variables in
`environment`.

A record with Git evidence:

```json
{
  "formatVersion": 1,
  "snapshotRef": "snapshot-001",
  "status": "available",
  "gitVersion": "git version 2.43.0",
  "commit": "9994d1d5a5fdf4f9c444890f9333520c17b85a64",
  "objectFormat": "sha1",
  "branch": "main",
  "targetPrefix": "",
  "localChanges": {
    "changed": ["src/app.ts"],
    "notInCommit": ["notes.md"],
    "notInSnapshot": ["old.ts"],
    "outsideCaptureScope": [".github/workflows/ci.yml"],
    "submodules": []
  },
  "limits": ["Git read the target folder after the copy. If the target folder changed during the capture, this record can differ from the snapshot.", "..."],
  "gaps": []
}
```

| Field | Meaning |
| --- | --- |
| `formatVersion`, `snapshotRef` | `1` and the snapshot ID of the inventory. |
| `status` | `available`, or `not-available` when Git evidence is not available. |
| `gitVersion` | The output of `git version`, or `null` when Git did not run. |
| `commit`, `objectFormat` | The commit of `HEAD`, and `sha1` or `sha256`, from the length of the commit ID. |
| `branch` | The branch of `HEAD` without `refs/heads/`, or `null` when `HEAD` is detached. |
| `targetPrefix` | The folder of the target in the Git work tree: `""` for its top folder, or a path that ends with `/`. The paths in `localChanges` are relative to the target folder, as in the inventory. |
| `localChanges.changed` | Snapshot files whose content differs from the commit. Choom computes the Git object ID of the saved content, the hash of `blob <size>`, a NUL byte and the content with the object format, and compares it with the commit. |
| `localChanges.notInCommit` | Snapshot files that are not in the commit. |
| `localChanges.notInSnapshot` | Commit files in the target folder that are not in the snapshot and that the capture exclusions do not leave out. At capture, the target folder did not have them as regular files: they were deleted, or a folder took their place. |
| `localChanges.outsideCaptureScope` | Commit files that the capture exclusions leave out. They are not compared, and they do not count as deleted. |
| `localChanges.submodules` | The path of each submodule in the target folder. The files in a submodule are not compared. |
| `limits` | The limits of the record in plain text. |
| `reason` | Only when `not-available`: what failed, with Git's message when Git gave one. |
| `gaps` | Empty when Git evidence is available. Otherwise one `git-unavailable` gap with `kind`, `subjectRefs` (the snapshot ID) and `reason`. |

Each list in `localChanges` is sorted. To find the commit files that the capture
exclusions leave out, Choom reads `exclusions.txt` as rsync reads it, for the
rule forms that Stage 1 uses: a pattern with the wildcards `*` and `?`, a
leading `/` that anchors it to the target folder, a trailing `/` that limits it
to folders, and a `- ` prefix. Blank lines and lines that start with `#` or `;`
are comments. For another rule form, such as an include rule (`+ `), `!`, a
character class, `**` or a backslash, Choom does not guess:
`outsideCaptureScope` is empty, `notInSnapshot` can also list files that the
exclusions left out, and `limits` names the rule.

The limits also say that a Git filter, such as line-ending conversion or Git
LFS, can make a file look changed, that file modes are not compared, and that
`notInCommit` can list files that Git ignores, because Git ignore rules do not
set the capture scope.

Git evidence is not available when Git is not installed, the target folder is
not in a Git work tree, `HEAD` has no commit, or Git refuses a command or gives
an unexpected answer. Git refuses a target folder that another user owns
("dubious ownership"). A `safe.directory` setting in the user's Git settings does
not change this, because the capture does not read those settings. In each case
the capture continues, and the record has the reason and the gap:

```json
{
  "formatVersion": 1,
  "snapshotRef": "snapshot-001",
  "status": "not-available",
  "gitVersion": "git version 2.43.0",
  "reason": "`git rev-parse --is-inside-work-tree --show-prefix` failed with exit code 128: fatal: not a git repository (or any of the parent directories): .git",
  "gaps": [
    { "kind": "git-unavailable", "subjectRefs": ["snapshot-001"], "reason": "Git evidence is not available, so the commit, the branch and the local changes of the snapshot are unknown. `git rev-parse --is-inside-work-tree --show-prefix` failed with exit code 128: ..." }
  ]
}
```

Stage 1 `finish` adds this gap to the discovery gaps after the review gaps and
the settings gaps, with the ID `s1-git-identity-gap-001` and the evidence
`git-identity-001#/gaps/0`. `finish` refuses a review question or gap with this
ID, and a Git identity record that is not valid. Stage 1 `verify` checks that
the saved Stage 1 discovery has the gap. The save pass copies it into the fixed
discovery result.

## Run manifest

`run.yaml` is the run manifest. Stage 1 `finish` writes it. The `finish` action
of each pass writes it again, last, as the marker of its publication. Only the
producer reads the manifest, so it keeps `formatVersion: 1`. The `RunManifest`
model of the [TypeSpec contract](../../../cookbook/interfaces/producer-run-records.tsp)
gives its fields.

A run without the field `workflow` is a run of the six stages, which ticket R1
of CR-006 retired. Such a run keeps its fields, and no command continues it. The
viewer still opens the fixed baseline and the fixed discovery result of a
completed run of the six stages. `baseline decide`, `baseline next` and the
duplication assessment still read its run manifest and its registered records.
The table gives each field of a pass run and of a completed run of the six stages:

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `id` | The run ID that Stage 1 `start` got in `CHOOM_RUN_ID`. |
| `mode` | `A`. |
| `workflow` | `passes` in a pass run. Stage 1 `start` selects it when `CHOOM_WORKFLOW` is unset or `passes`, and `finish` writes it. `start` refuses the value `stages` ([Stage 1 cookbook](step-1-cookbook.md#1-prepare-the-run)). A run of the six stages has no field, and each pass command refuses such a run ([CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md#w-workflow-switch-and-fixed-files)). |
| `status` | `in-progress`, and `completed` after `save finish`. In a run of the six stages, Stage 6 `finish` set `completed`. |
| `projectKey`, `referenceBaseline` | The project key and the frozen reference baseline of Stage 1 `start` ([project key](#stage-1-role-evidence-and-project-key)). |
| `progress` | The state of each part of the run, by key. A part that completed has `complete`, and a part without a key has not completed. Stage 1 writes `inventory: complete` and `baselineRecovery: pending`. The `finish` action of each pass adds its key: `components`, `interfaces`, `callGraph` and `comparison`. `save finish` sets `baselineRecovery: complete`. A run of the six stages has the keys of its stages in place of the keys of the passes: `entryAnalysis` (Stage 2), `inspectionPriorities` (Stage 3, also `pending`), `componentRecovery` (Stage 4) and `remainingCode` (Stage 5). Its Stage 6 set `baselineRecovery: complete`. This is the one place for the state of each part: the summary has no field for it. |
| `snapshot` | The snapshot ID, the folder `snapshot`, the ID of the inventory, the file of the capture exclusions, and the method, the limit, the source folder and the time of the capture. |
| `coverage` | The [run summary](#run-summary). |
| `artifacts` | Each registered record of the run, by artifact ID, with its path in the run folder and the SHA-256 of its bytes. A working draft is never registered. |
| `passes` | Only in a pass run. The published passes, by pass, each with its attempt and the artifact ID of its record. The `finish` action of a pass adds its entry and its key in `progress`, such as `components: complete` ([pass records](pass-records.md#the-run-manifest-of-a-pass-run)). |
| `baselineRef`, `discoveryRef`, `completedAt` | `save finish` adds the ID of the fixed baseline, the ID of the fixed discovery result and the completion time, and it sets `status: completed` and `baselineRecovery: complete` ([pass records](pass-records.md#publish-the-fixed-files)). In a run of the six stages, Stage 6 `finish` added them, with the completion time of its receipt. |
| `findingsRef` | Only in a pass run. `save finish` adds the ID of the fixed findings record. |
| `reportRef` | Only in a pass run. `save finish` adds the ID of the report, which a tool makes from the three fixed records. |

### Run summary

`coverage` is the summary of the run. It has three texts. Stage 1 `finish`
writes the summary of Stage 1, and `save finish` writes the summary of the
complete pass run in its place
([publish the fixed files](pass-records.md#publish-the-fixed-files)). The other
passes do not change it. Thus the summary keeps no claim that a later part made
obsolete, such as an old count. The summary does not give the state of a part:
`progress` has the state of each part, and no other field repeats it. A failed
publication does not replace `run.yaml`, so the earlier summary stays. After
Stage 1 the summary can be:

```yaml
coverage:
  inventoried: 120 regular files in the selected capture scope.
  inspected: review-001#/reviewedFiles lists the source ranges that the selected
    review read. Earlier reviews keep their own ranges. Tool reads are not LLM
    inspection.
  recorded: discovery-001 records 3 questions and 12 gaps, with history and
    linked notes.
```

| Field | Text |
| --- | --- |
| `inventoried` | The number of regular files that the selected inventory lists. `save finish` keeps the text of Stage 1. |
| `inspected` | After Stage 1, `review-001`, the record with the reviewed source ranges. After `save finish`, the file notes of the component model and the read records of the passes. In a run of the six stages, the selected entry analysis, and from Stage 4 also the selected code mapping. |
| `recorded` | The record counts of the questions and gaps of the discovery. After `save finish`, also the record counts of the fixed findings record. |

The record that `recorded` names holds the questions and gaps of the discovery:

- After Stage 1: `discovery-001`.
- After `save finish`: the fixed discovery result.
- In a run of the six stages: the selected entry analysis after Stages 2 and 3,
  the discovery proposal of the attempt after Stages 4 and 5, and the fixed
  discovery result after Stage 6.

The question and gap lists keep their history. A later question or gap that
answers or narrows an earlier one is a linked note that names its ID
([discovery](#discovery)). Choom does not decide which question or gap is
answered, so the summary gives record counts and no status. No summary text calls
a count unresolved, and none names a part as pending.

`save verify` makes the summary again from the saved records and refuses a
`run.yaml` with another summary, such as with `run.yaml does not have the summary
of the complete run in coverage.recorded.` Do not edit the summary.

## Producer code record

Stage 1 `start` saves `evidence/producer.json` in the new run. Stage 1 `finish`
registers it in `run.yaml` as `s1-file@evidence%2Fproducer.json`, so a later
change to the record is a changed registered artifact.

```json
{
  "formatVersion": 1,
  "package": "@choom/producer",
  "version": "0.1.0",
  "codeDigest": "<64 lowercase hexadecimal characters>",
  "commit": "<40 or 64 lowercase hexadecimal characters, or not-available>"
}
```

| Field | Meaning |
| --- | --- |
| `formatVersion` | `1`. |
| `package` | `@choom/producer`. |
| `version` | The `version` in `packages/producer/package.json`. |
| `codeDigest` | The code digest below. |
| `commit` | The Git commit of the tool checkout when the checkout is the top folder of a Git repository; otherwise `not-available`. Local changes are not in the commit; the digest includes them. |

The code digest is the SHA-256 of a text with one line for each regular file in
`packages/producer/src` and `packages/baseline-model/src`. Each line is the
file's SHA-256, two spaces and the file's path, and then a line feed. The path is
relative to the tool checkout and uses `/`. The lines are sorted by the UTF-8 bytes
of the paths. A symbolic link or another entry that is not a regular file or
folder stops the digest, and so does a file name with a control character.
Documents, `package.json` files and installed packages are not part of the digest.

Each Stage 1 action after `start` and each pass action reads the record and
computes the digest of the tool checkout before it reads or writes the run. It
refuses the action and writes nothing when:

- The run has no record: it started before the record existed. Start a new run.
- The record is not valid. Start a new run.
- The digest is different. The message names the recorded commit and digest.
  Continue with that producer version, or start a new run.

The programs that an action starts after its check, such as the settings
collector of Stage 1 `settings` and ripgrep, do not check again. The baseline
commands, the duplication assessment and the recovery capture do not use the
record.

A file in the run folder is not trusted code. Stage 1 saves `inventory.mjs` only
as a record of the code that lists the snapshot. No action runs it. The recovery capture
runs the Stage 1 settings collector in the tool checkout, as Stage 1 `settings`
does, and saves no copy of it in the new run. Its settings command record names
the collector and its SHA-256.

## Decision record

The save pass publishes a baseline whose statements are all `proposed`, as
Stage 6 did in a run of the six stages. After the run, a person can accept or
correct statements. The person writes a decision file in
YAML, and `baseline decide` checks it and saves it in the run folder as a
decision record. The record does not change the baseline. `baseline next` makes
the [next baseline version](#next-baseline-version) from a saved record. The
[TypeSpec contract](../../../cookbook/interfaces/baseline-decisions.tsp) in
`@choom/baseline-model` defines the value of the file, so the viewer can use it
too. A copied decision-file entry from the viewer starts with a YAML comment
that names the baseline.

```yaml
# Baseline baseline-001, SHA-256 <64 lowercase hexadecimal characters>
formatVersion: 1
id: decisions-001
baselineRef: baseline-001
baselineDigest: <64 lowercase hexadecimal characters>
decider:
  name: Ada Example
  kind: human
decidedAt: 2026-11-15T10:30:00Z
entries:
  - action: accept
    itemId: cli
    field: purpose
  - action: correct
    itemId: billing
    field: purpose
    oldValue: Bill the saved orders.
    newValue: Bill each saved order once.
```

The producer reads a decision file with the [bounded YAML profile](#reader-limits)
of a baseline: one UTF-8 document of at most 16 MiB within the same YAML limits,
the core schema, unique string keys and values that JSON can hold. Comments are
allowed. Anchors, aliases, explicit tags and directives are refused, and a merge
key (`<<`) does not merge: without an alias it is an ordinary key, which the
contract refuses. `decidedAt` stays text. JSON is also YAML, so a decision file
in JSON form is read the same way. A refusal of the profile starts with
"Decision file", such as `Decision file YAML mapping keys must be unique strings.`

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `id` | The ID of the record: lowercase letters, digits and hyphens, at most 128 characters. The record is saved as `decisions/<id>.yaml`. |
| `baselineRef` | The ID of the published baseline. |
| `baselineDigest` | The SHA-256 of the published baseline file, as 64 lowercase hexadecimal characters. It is the `sha256` of the baseline in the `run.yaml` registry, which `save finish` computes from the saved bytes. The viewer computes the same digest of the file that it opens. |
| `decider` | `name` of the person who decided, and `kind: human`. |
| `decidedAt` | When the person decided: an RFC 3339 time in UTC, such as `2026-11-15T10:30:00Z`. |
| `entries` | At least one decision. `{action: accept, itemId, field}` accepts a statement with its current value. `{action: correct, itemId, field, oldValue, newValue}` replaces the value; `oldValue` is the current value. Values are data that JSON can hold. There is no reject action: a statement without a decision stays proposed. |

An entry names one statement: an item field with `value`, `status` and
`evidenceRefs`. `itemId` is the ID of a component, interface, resource or rule.
`field` is the path of the statement in the item, as in a discovery subject:

| Item | Fields |
| --- | --- |
| Component | `purpose`, `membership`, `groupingReason`, and `parent` when the component has one. |
| Interface | `owner`, `publicAccess`, `allowedConsumers`, `promises`; in versions 2 to 6 also `documentation.summary`, and for each documentation entry `documentation.entries.<entry-id>.kind`, `.description`, `.signature` and `.interaction` when present, and `.examples.<example-id>.content`. |
| Resource | `identity`, `owner`, `accessRules`. |
| Rule | `subject`, `expected`, `check`. |

The statement name is `<itemId>.<field>`, such as `billing.purpose`. A part of a
value, such as `promises.behavior`, is not a statement.

`validateDecisions` in `@choom/baseline-model` checks the file against the
baseline and its digest. It reads no file, and it refuses:

- a file that does not match the contract;
- a `baselineRef` or `baselineDigest` of another baseline;
- an entry that names no statement of the baseline, and a second entry for
  one statement;
- an entry for a statement that is not `proposed`. No document lets a decision
  change an accepted statement;
- a correction whose `oldValue` is not the current value. The values are
  compared as JSON data: the keys of an object can be in another order, the
  items of an array cannot. The refusal names the statement, the expected value
  and the given value;
- a correction whose `newValue` is the current value. Use `accept`;
- new values that make the baseline invalid under the shared baseline rules,
  together, as the next version will have them.

Set `CHOOM_DECISIONS` to the decision file, outside the run folder. Record the
decisions with:

```sh
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" baseline decide --run "$CHOOM_WORK" "$CHOOM_DECISIONS"
```

The command reads `run.yaml`, which must report `completed` with
`baselineRecovery: complete` and name the published baseline. It checks the
registered SHA-256, the bounded YAML profile and the shared rules of the
published baseline, and reads the decision file with the bounded YAML profile
above. After `validateDecisions` and the decider check below, it checks the next
version that `baseline next` makes from the saved record, with the checks of its
saved form in [Next baseline version](#next-baseline-version), and refuses with
the same messages. So it never saves a record that `baseline next` refuses, such
as a record whose ID gives the version the ID of an item. Then it saves the exact
bytes of the file once, comments included, as `decisions/<id>.yaml`. A second
save with the same ID is refused, also when the content is the same.
The save is all or nothing (`saveDecisionRecord` in `decision-record.ts`). The
command writes the bytes into a new temporary file in `decisions/`, whose name
starts with `.next-` and so cannot be a record ID, and reads them back there.
Then a hard link gives the file its final name, which never replaces a record,
and the command removes the temporary name. After any failure, such as a full
disk, it removes the temporary file and refuses with
`Cannot save the decision record decisions/<id>.yaml: <cause>`, so no part of the
record stays and you can record the decisions again. Only a hard stop of the
process, such as a power loss, can leave a `.next-` file; remove it. The
baseline, the discovery result, `run.yaml` and every other file of the run stay
unchanged, so `run.yaml` does not register the record. The command prints JSON:
the record path and its SHA-256, the baseline, the
decider, the time, each decided statement, and the call records and models that
the decider check compared. Keep the SHA-256 with the run notes. The command is
not an action of Stage 1 or of a pass: it does not check the producer code record,
because a person can decide after the run with a later producer.

A later command, such as `baseline next`, reads a saved record with
`readDecisionRecord(run, id)` in
`packages/producer/src/decision-record.ts`. It reads `decisions/<id>.yaml` of a
completed run with the same rules as `baseline decide` and returns its bytes,
its SHA-256 and its value, for `validateDecisions`.

The decider check is a process rule, not proof (decision D10). The command
compares `decider.name` with the `model` value of each LLM call record of the
run: each file that `run.yaml` registers under `evidence/` whose name ends with
`-call.yaml`. In a pass run, these are `evidence/llm-call.yaml` of Stage 1 and
the `llm-call.yaml` of the component pass, the interface pass and the
comparison. In a completed run of the six stages, they are
`evidence/llm-call.yaml` of Stage 1, and `llm/plan-call.yaml` and
`llm/analysis-call.yaml` in the attempt folders of Stages 2 to 6. It compares the
names after it removes white space at their
start and end and changes all letters to lower case, and refuses a match. It
also refuses a run that registers no call record, because the check cannot run;
every completed run has the call records of its LLM reviews. A model value
`unknown` is compared too, but it names no model. Files that `run.yaml` does not
register, such as a failed attempt, are not compared. Code cannot prove that a
person made the decisions: any writer can give a person's name. The check stops
a decision file that names a model of the run, and the named person stays
responsible for the decisions.

## Next baseline version

Decisions do not change a saved baseline. `baseline next` makes a new version
from a saved [decision record](#decision-record): the published baseline of the
run, with the decided statements accepted. The new version has no discovery
result until a new run maps it (decision D12). The discovery result of the run
and earlier reports keep the published baseline.

Give the ID of a decision record that `baseline decide` saved:

```sh
node "$CHOOM_TOOLS/packages/producer/src/cli.ts" baseline next --run "$CHOOM_WORK" --decisions decisions-001
```

The command reads the completed run and its published baseline as
`baseline decide` does, and reads `decisions/<id>.yaml` with
`readDecisionRecord`. `nextBaselineVersion` in `@choom/baseline-model` makes
the version. It reads no file. It runs the checks of `validateDecisions`
against the published baseline first, so a record that does not fit that
baseline is refused with every problem. The version:

- has the ID `<parent ID>-<decision record ID>`, such as
  `baseline-001-decisions-001`. Both IDs are lowercase IDs with hyphens, so the
  new ID is one too, and it is never the parent ID. One record always gives
  the same ID, so it makes at most one version;
- has `parentId` set to the ID of the published baseline, and the same
  `formatVersion`;
- has each decided statement `accepted`, with the decision record ID as its
  `acceptanceRef`. A correction also replaces the value. The statement keeps
  its `evidenceRefs`;
- keeps every other field, item and statement of the published baseline, with
  the items and list entries in the same order.

The command also refuses a record whose `id` is not the ID in its file name, and
a decider who is a model of the run, as `baseline decide` does. It writes the
version as YAML, reads the text back with the bounded YAML profile, and checks
it with the shared baseline rules and the producer profile of a next version:

- the parent is the baseline that the decision record is for;
- the saved decision record has the SHA-256 that the version record gives;
- each `accepted` statement names that decision record in its
  `acceptanceRef`, and the record has an entry for the statement: `accept`, or
  `correct` with the value of the statement as its `newValue`. A statement
  without an entry stays `proposed`;
- a symbol has one direct owner: two components cannot name the same symbol of
  a file;
- no item has the ID of the version, because the baseline ID is reserved;
- the version is within the [viewer limits](#reader-limits).

A first version, which the save pass writes, has no decision record: its
`parentId` is null, and every statement is `proposed`.

The command saves one new folder with two files, once, all or nothing:

| Path in the run folder | Contents |
| --- | --- |
| `baselines/<version-id>/baseline.yaml` | The next version. |
| `baselines/<version-id>/version.json` | The version record. |

It writes the two files into a new temporary folder in `baselines/`, whose name
starts with `.next-` and so cannot be a baseline ID, and reads each file back
there. Then one rename gives the folder its final name. After any failure, the
command removes the temporary folder and refuses with
`Cannot make the folder baselines/<version-id>: <cause>`, so no part of the
version stays, and a later run can make the version. Only a hard stop of the
process, such as a power loss, can leave a `.next-` folder; remove it.

```json
{
  "formatVersion": 1,
  "baseline": { "id": "baseline-001-decisions-001", "path": "baselines/baseline-001-decisions-001/baseline.yaml", "sha256": "<64 lowercase hexadecimal characters>" },
  "parent": { "id": "baseline-001", "path": "baselines/baseline-001/baseline.yaml", "sha256": "<64 lowercase hexadecimal characters>" },
  "decisions": { "id": "decisions-001", "path": "decisions/decisions-001.yaml", "sha256": "<64 lowercase hexadecimal characters>" }
}
```

The version record links the version to its parent and to its decision record.
Each link gives the ID, the path in the run folder and the SHA-256 of the saved
bytes. The parent SHA-256 is the `sha256` of the published baseline in the
`run.yaml` registry. A later check can read the three files again and compare
their SHA-256 with the version record; the producer profile of a next version
already refuses a decision record with another SHA-256. No command makes this
later check yet. The command does not change the published baseline, the
discovery result, `run.yaml` or the decision record. `run.yaml` does not
register the version, because the version record is enough to check the links.
The viewer opens the new version as any baseline file; it does not read the
version record.

A second `baseline next` with the same record is refused, because the version
folder exists: a saved version does not change. A new decision record about the
published baseline makes another version beside the first; both name the
published baseline as their parent.

The command prints JSON: the version path and SHA-256, the links of the parent
and of the decision record, the path and SHA-256 of the version record, each
decided statement, and the call records and models that the decider check
compared. As for `baseline decide`, the command is not an action of Stage 1 or of
a pass: it does not check the producer code record.


## Scoped unit inventories

A complete rule check can name `coverage.inventoryRoots`. Each path identifies a
root for which the producer reconciled the captured source inventory with the
selected mapping and examined units. The comparison uses this record when an
endpoint exists in only one file. A missing declaration or a different line
number alone cannot establish the date of an access change.
