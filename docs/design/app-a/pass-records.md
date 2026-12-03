# Records of the pass workflow

This page describes the records that the pass commands save in a run. The plan is
[CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md). The
[TypeSpec contract](../../../cookbook/interfaces/producer-pass-records.tsp) gives
the exact fields. A ticket that adds or changes a record changes both files.

The records of Stage 1 and the run manifest are in the
[record format](record-format.md).

## Contents

- [Attempts](#attempts)
- [Hidden paths](#hidden-paths)
- [Outline](#outline)
- [Component prompt](#component-prompt)
- [Component scope](#component-scope)
- [Read records](#read-records)
- [Search records](#search-records)
- [Component packet](#component-packet)
- [Component model](#component-model)
- [Surface inventory](#surface-inventory)
- [Interface prompt](#interface-prompt)
- [Interface packet](#interface-packet)
- [Interface model](#interface-model)
- [Call graph](#call-graph)
- [Comparison](#comparison)
- [Leak review](#leak-review)
- [Save](#save)

## Attempts

Each pass command works in an attempt. Set `CHOOM_ATTEMPT_ID` to a new ID of
lowercase letters, digits and hyphens, such as `components-001`. The attempt
folder is `evidence/<attempt ID>` in the run. A pass command also needs
`CHOOM_TOOLS` and `CHOOM_WORK`, as a stage command does.

The `start` action of a pass command makes the attempt folder and saves
`start.json`:

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `command` | The pass command: `components`, `interfaces`, `call-graph`, `comparison` or `save`. |
| `attemptId` | The value of `CHOOM_ATTEMPT_ID`. |
| `runRef`, `snapshotRef` | The run ID and the snapshot ID of `run.yaml`. |
| `inventoryRef`, `inventorySha256` | The artifact ID of the inventory in `run.yaml`, and the SHA-256 of its bytes. |
| `startedAt` | The time of the start. |
| `hidden` | Only when the attempt hides files: the patterns and the [hidden paths](#hidden-paths). |

This example is `start.json` of the component attempt of the seeded repository
of the tests. The attempt hides no file, so the record has no field `hidden`:

```json
{
  "formatVersion": 1,
  "command": "components",
  "attemptId": "components-001",
  "runRef": "run-check",
  "snapshotRef": "snapshot-check",
  "inventoryRef": "inventory-001",
  "inventorySha256": "f0dee78533a791055ccfd40cdd5d99cbf1d445043b421d6b13f3f1bae896d7d4",
  "startedAt": "2026-11-29T18:15:12.822Z"
}
```

Each action first checks its settings: the attempt ID, the two folders, and that
the command runs from the tool checkout. `start` then makes these checks, in
this order, before it writes a file:

1. The producer code is the code that started the run.
2. The run uses the pass workflow. A run of the six stages is refused, and so is
   a run that has no `run.yaml`.
3. Stage 1 is complete.
4. The inventory file has the SHA-256 that `run.yaml` registers.
5. The attempt folder does not exist.

Each later action of the command makes checks 1 and 2 again. It then reads
`start.json` and refuses an attempt of another command, and an inventory whose
SHA-256 changed. A pass action reads a snapshot file only when its bytes have
the size and the SHA-256 of the inventory.

A pass action saves no receipt and no command log. Each record is a file that
the action writes one time: a JSON file, or the Markdown file of a prompt. An
action refuses an attempt that already has its record.

The `finish` action of a pass publishes the attempt: it registers each file of
the attempt folder in `run.yaml`. A published attempt is closed. An action that
saves a record refuses a published attempt.

## Hidden paths

An attempt of the component pass can hide files of the snapshot from the
worker. Use it to check if the pass finds the components without the
declarations of the target, such as its `component.yaml` files.

Set `CHOOM_HIDE_PATHS` for `components start` to a JSON list of 1 to 100
patterns, such as `["**/component.yaml"]`. picomatch matches each pattern with
the snapshot path of each regular file of the inventory, also for a dot file.
`start` refuses a value that is not such a list, and a pattern that matches no
file. `start` checks the value after check 2, and the patterns after check 4 and
before check 5. A refusal names the setting, and the pattern when a pattern is
the cause.
`start.json` then has the field `hidden`: the `patterns`, and the `paths` of the
files that the patterns match, in the order of the paths. Without the setting,
`start.json` has no such field.

The setting has these effects in the attempt:

| Action or record | Effect |
| --- | --- |
| `read` | Refuses a hidden path with the sentence of a path that the inventory does not have: `The path <path> is not a regular file of the inventory, or this attempt hides it.` So a refusal does not show that a hidden file exists, and a read record of a hidden file is not a record of the attempt. |
| `search` | ripgrep does not search a hidden file. The record has no match and no number from a hidden file. `scope.hiddenFiles` is the number of hidden files. The record does not name the hidden files. |
| `outline.json` | A hidden file is not in `files` and not in `skipped`. `limits` says that the attempt hides files. |
| `scope.json` | A hidden file is not in `files`. So the packet needs no note and no owner for it. |
| `review-prompt.md` | The part "Records and commands" gives the number of hidden files. It says that a hidden file is not in the outline or the scope list, that a read of a hidden file is refused, that a hidden file can be a component declaration, and that the worker does not look for a hidden file. |
| Component packet | A note or a declaration of a hidden path is a problem. A path selector can select a hidden file. |
| `component-model.json` | `hidden` is a copy of the field of `start.json`. `files` has no hidden file. |

The setting belongs to one attempt. `call-graph start` refuses the setting,
because the call graph needs each file.

A search gives ripgrep one argument for each hidden file. With approximately
20,000 hidden files or more, the search can fail, because the list of arguments
is too long.

No action tells the worker the name of a hidden file: not the read action, not
the outline and not a search record. The worker can still see a path in the
text of another file. `start.json` lists the hidden paths, because the limit
must be in the evidence of the run. The worker does not need that file.
The worker cannot read the content of a hidden file with the actions of the
pass.

The check of a packet has a limit here. A note or a declaration of a hidden
path gets its own sentence, and a path selector can select a hidden file. Thus
a packet that names a path can show that a hidden file has that path. The
prompt tells the worker not to look for a hidden file.

## Outline

`components collect` saves `outline.json` in its attempt. The outline lists what
each JavaScript and TypeScript file of the inventory declares. The parser reads
the syntax of each file alone, with no compiler settings.

The outline gives the worker of the component pass a map of the code base. It
contains no usage data: no import, no caller and no reference. It does not name
the module of an `export ... from` statement.

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `tool` | The parser: its name, the versions of Node, ts-morph and its TypeScript, and the SHA-256 of each tool file that the parser loaded. |
| `files` | The files that the outline read, in the order of their paths. |
| `skipped` | The files that the outline did not read, each with its `path` and `reason`. |
| `limits` | What the outline shows and does not show, in plain text. |

Each item of `files` has these fields:

| Field | Value |
| --- | --- |
| `path`, `sha256` | The snapshot path and the SHA-256 of the file in the inventory. |
| `lineCount` | The number of lines, counted as the excerpt helpers count them. |
| `declarations` | One entry for each name that a top-level statement declares, in source order. A default export or an `export =` of an expression gets one entry. |
| `reExports` | The number of `export ... from` statements. |
| `syntaxErrors` | The number of syntax errors that the parser found. |

Each declaration has these fields:

| Field | Value |
| --- | --- |
| `name` | The declared name. `null` for a default export or an `export =` of an expression that has no name. |
| `kind` | `function`, `class`, `interface`, `type`, `enum`, `variable`, `namespace` or `expression`. |
| `exportNames` | The names under which the file exports the declaration, such as `OrderService`, `default` or `export=`. Empty when the file does not export it. |
| `lines` | The first and the last line of the statement, from 1. |
| `members` | The members of a class, an interface, an enum or an object literal, in source order. Each member has `name`, `kind` (`constructor`, `method`, `property` or `accessor`), `visibility` (`public`, `protected` or `private`), `static` and `lines`. A constructor parameter that is a property is a `property` member. A member without a name, such as an index signature, is not listed. |

Only a declaration of the file gets an export name. An export list entry for an
imported name is not listed. A default export or an `export =` of a value that
is not a local name, such as an arrow function or an imported name, is one entry
of kind `expression` with no name. Overloads give one entry for each statement.

A file is in `skipped`, and not in `files`, in these cases:

- The file is not UTF-8 text.
- The file is larger than 2 MiB.
- The outline already has 50,000 declarations. The files after this limit are
  skipped in path order.

A file that the attempt hides is in neither list
([hidden paths](#hidden-paths)).

This example is the outline entry of `src/orders/orders.ts` in the seeded
repository of the tests. The file imports two modules, and the entry names none
of them. The digest is cut:

```json
{
  "path": "src/orders/orders.ts",
  "sha256": "…",
  "lineCount": 19,
  "declarations": [
    {
      "name": "OrderService",
      "kind": "class",
      "exportNames": ["OrderService"],
      "lines": [5, 19],
      "members": [
        { "name": "place", "kind": "method", "visibility": "public", "static": false, "lines": [6, 14] },
        { "name": "receipt", "kind": "method", "visibility": "public", "static": false, "lines": [16, 18] }
      ]
    }
  ],
  "reExports": 0,
  "syntaxErrors": 0
}
```

## Component prompt

`components collect` also saves `review-prompt.md` in its attempt. The file is
the prompt of the worker of the component pass. It is Markdown in UTF-8 with
line feeds, and it is at most 8 KiB. The same run, attempt, outline and scope
list give the same bytes.

The prompt has these parts, in this order:

| Part | Contents |
| --- | --- |
| Heading | The run ID, the snapshot ID and the attempt ID, and the task in one sentence. |
| What a component is | The definition of a component. |
| Method | Four steps: a note for each file, the groups, the owner of each file, and the division of two behaviors. Step 2 puts a format with the files that define or repeat its rule, and not with the files that only call its code. Step 4 gives each of two behaviors with different reasons to change its own component, or one component with a split candidate when the two share a hidden decision (ticket C10). |
| Evidence | The evidence that the pass can use. The evidence that the pass cannot use: an import graph, a reference list, a call graph and the output of another analyzer. What is not a grouping reason. A component declaration of the target is a claim. This part does not say to cite read records (ticket C10). The rules and the example of the part Packet show them, and the check refuses a packet without them. |
| Records and commands | The attempt folder, the outline with the number of its files and of the files that it did not read, the scope list with the number of its files and of the files that need a note, the read records with what the read command prints, the search records, the three command lines, and the folder of the record paths that the commands print. In an attempt that hides files, one paragraph between the search records and the command lines gives the number of [hidden files](#hidden-paths). |
| Rules | How the worker reads and searches, and what the worker does not run or use. A search for the name of a table or a column is permitted: the worker cites it for the file that defines the table, and the other files of its result are not a reason to group files (ticket D2). |
| Packet | One example of the [component packet](#component-packet), and its rules: the option of the check that prints each problem, the quotes of a text with the form of a backslash and of a double quote in them, the limits of a text and of a component ID, what the state of a file is and what it is not, the owner of a test file and of a shared file, and the parts of a split candidate. The state of a file does not have the rows that it writes through another file: those rows are the state of the component that defines the table (ticket D2). |

This example is an excerpt of `review-prompt.md` of the component attempt of
the seeded repository of the tests: its first 13 lines.

```text
# Component pass

Run: run-check
Snapshot: snapshot-check
Attempt: components-001

Find the components of this code base by reading it.

## What a component is

A component is a unit of code that owns one behavior and the implementation
decisions behind it. It can own state. It can be several files, one file or a
part of a file. It does not have to be a folder, a package or a class.
```

The prompt names the attempt folder by its path in the run, and each record by
its name in that folder. It contains no path of the computer that made the run.
Its command lines name the tool checkout as `$CHOOM_TOOLS`.

`collect` makes the outline, the scope list and the prompt before it saves a
file. It refuses an attempt that already has `outline.json`, `scope.json` or
`review-prompt.md`, and a prompt that is larger than 8 KiB. A refusal saves none
of the three files.

The text of the prompt is in
[components-prompt.ts](../../../packages/producer/src/components-prompt.ts).

## Component scope

`components collect` also saves `scope.json` in its attempt. The scope list
gives the files of the component pass and their Stage 1 roles. It tells the
worker which files are production source files.

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `reviewRef` | The artifact ID of the Stage 1 review in `run.yaml`, `review-001`. |
| `files` | Each JavaScript and TypeScript file of the inventory that the attempt does not [hide](#hidden-paths), in the order of the paths. |
| `limits` | What the scope list shows and does not show, in plain text. |

Each item of `files` has these fields:

| Field | Value |
| --- | --- |
| `path` | The snapshot path of the file. |
| `roles` | The Stage 1 roles of the file, in the order of the text, each role one time. Empty when no role record selects the file. |
| `roleRefs` | The role records of the Stage 1 review that select the file, such as `review-001#/roles/3`, in the order of the review. |
| `noteRequired` | `true` for a production source file. The component packet needs a note for the file. |

A role record of the Stage 1 review selects a file when its `selector` is the
exact path of the file, or a folder that holds the file. The selector of a
folder can end with `/`. A selector is text and not a pattern: `src/*.ts`
selects only a file whose path is `src/*.ts`. The behavior entry candidates of
Stage 4 of the six stages used the same rule for the role `tests`.

A production source file has these two properties:

- No role record gives the file the role `tests` or `generated`.
- A role record gives the file the role `source`, or the file has no role other
  than `unknown`. A file that no role record selects has no role.

The role review of Stage 1 is the work of an LLM. The scope list copies the
roles and does not check them.

This example is the entry of `test/orders.test.ts` when the Stage 1 review
gives the folder `test` the role `tests` in its second role record:

```json
{ "path": "test/orders.test.ts", "roles": ["tests"], "roleRefs": ["review-001#/roles/1"], "noteRequired": false }
```

## Read records

The `read` action of a pass command saves a source range that the worker read:
`components read PATH [FIRST LAST]`, `interfaces read PATH [FIRST LAST]` in
the interface pass, and `comparison read PATH [FIRST LAST]` in the
[leak review](#leak-review). Without a range, the action reads the whole
file. The record is `read-NNN.json` in the attempt, and `NNN` is the next free
number from `001`. A packet of the pass cites the record by its `id`.

The action prints the record, so that the worker does not open the file:

```text
Saved evidence/components-001/read-004.json with lines 1 to 19 of src/orders/orders.ts.
The ID of the record is components-001-read-004. The file has 19 lines.
1: import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';
…
```

The first line names the record and the lines that the action read. The second
line gives the `id` and `totalLines`. Then the output has the `text` of the
record.

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `id` | `<attempt ID>-read-<NNN>`, with the number of the file name. |
| `attemptId`, `snapshotRef` | The attempt ID and the snapshot ID. |
| `path`, `sha256` | The snapshot path and the SHA-256 of the file in the inventory. |
| `lines` | The first and the last line of the range, from 1. |
| `totalLines` | The number of lines of the file, counted as the outline counts them. |
| `text` | The lines of the range, each as `<number>: <text>`, joined with line feeds. |

This example is `read-007.json` of the component attempt of the seeded
repository of the tests. The worker read the whole file `src/reporting/email.ts`:

```json
{
  "formatVersion": 1,
  "id": "components-001-read-007",
  "attemptId": "components-001",
  "snapshotRef": "snapshot-check",
  "path": "src/reporting/email.ts",
  "sha256": "c0a3efacfd1f8431bb92541b76999bc26842f81c583e28b9320134f90d2643c2",
  "lines": [1, 4],
  "totalLines": 4,
  "text": "1: /** Sends a report to one address. */\n2: export async function sendReport(to: string, body: string): Promise<void> {\n3:   await fetch('https://mail.example/send', { method: 'POST', body: JSON.stringify({ to, body }) });\n4: }"
}
```

A range that ends after the last line of the file ends at the last line. Then
`lines` has the lines that the action read, and the limits below are for these
lines.

The action refuses a request, and saves no file, in these cases:

- The path is not a regular file of the inventory, or the attempt hides the
  path ([hidden paths](#hidden-paths)). In an attempt that hides files, the two
  cases get one sentence. The action makes this check before it checks the
  range, so the two cases also give the same output for a range that is wrong.
- The file is not UTF-8 text, or it is larger than 2 MiB.
- The first line is after the last line of the range, or after the last line
  of the file.
- The file has no line.
- The range has more than 300 lines, or its numbered text is larger than
  100 KiB. For a file with more than 300 lines, give a range.

A refusal for a range names the number of lines of the file. A byte order mark
is not part of the text, as in the outline, so `totalLines` equals the
`lineCount` of the outline for the same file.

## Search records

The `search` action of a pass command saves one text search of the snapshot:
`components search TEXT [--pattern]`. ripgrep searches each regular file of the
snapshot that the attempt does not [hide](#hidden-paths) for the exact text.
With `--pattern`, the text is a ripgrep regular expression. The record is
`search-NNN.json` in the attempt. The searches have their own numbers, from
`001`.

The query, the ripgrep arguments, the scope, the limits and the notes are those
of the text search of Stage 3 of the six stages (`stage-3-text-search.ts`):

- The text has 1 to 1000 characters and no line break or other control
  character.
- ripgrep is the program of the tool checkout (`@vscode/ripgrep`). It reads only
  the saved snapshot, and the search runs no target code. The action removes
  `RIPGREP_CONFIG_PATH` from the environment and passes these arguments, with
  `--fixed-strings` only for fixed text:

  ```text
  --no-config --json --hidden --no-ignore --no-follow --no-search-zip --case-sensitive
  --line-number --sort=path --max-count=20 --fixed-strings --regexp=TEXT -- SNAPSHOT_ROOT
  ```

- ripgrep reads each file in blocks and stops at the first block with a NUL
  byte. It reports only the matches before that block.
- After ripgrep, the action checks that each match is in an indexed regular
  file, that ripgrep searched as many files as the inventory lists, and that each
  indexed file has its inventory digest. A failed check refuses the search.
- The outcome is `truncated` when the record keeps fewer matches than
  `matchedLines`, or when a file reached the limit for a file.

A pass search saves no file with the raw output of ripgrep. In an attempt that hides
files, ripgrep also gets one argument that excludes each hidden path. The record
does not list these arguments, so that it does not name the hidden files:
`tool.arguments` has the arguments of the search without them. The scope has
`hiddenFiles`, and the notes have one more note. The note says that
`tool.arguments` does not list the exclusions. The numbers of indexed and
searched files then do not count a hidden file.

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `id` | `<attempt ID>-search-<NNN>`, with the number of the file name. |
| `attemptId`, `snapshotRef` | The attempt ID and the snapshot ID. |
| `query` | The `text`, and the `kind`: `fixed-string` or `pattern`. |
| `outcome` | `match`, `no-match`, or `truncated` when the record does not hold each matching line. |
| `tool` | ripgrep: its version, program and SHA-256, its arguments, the environment variable that the call removes, and its exit code. |
| `scope` | The snapshot root, the inventory, the numbers of indexed and searched files and of symbolic links, and the capture exclusion rules. Only in an attempt that hides files: `hiddenFiles`, the number of hidden files. |
| `limits` | The limits of matches for each file and for the record, of the length of a line, of the output and of the time. |
| `matchedLines` | The number of matching lines that ripgrep reported. |
| `matches` | Each kept match: its `path`, the `sha256` of the file, the `line`, the `text` of the line, and `truncated` and `validUtf8`. |
| `filesAtMatchLimit` | The files in which ripgrep stopped at the limit for a file. |
| `notes` | What the search covers and does not cover, in plain text. |

The complete pass run of the seeded repository of the tests has one search
record. `comparison search formatLine` saved it as `search-001.json` in the
attempt of the comparison. This example is an excerpt of it:

```json
{
  "formatVersion": 1,
  "id": "comparison-001-search-001",
  "attemptId": "comparison-001",
  "snapshotRef": "snapshot-check",
  "query": { "text": "formatLine", "kind": "fixed-string" },
  "outcome": "match",
  "tool": {
    "name": "ripgrep",
    "version": "ripgrep 15.0.0 (rev 3a612f88b8)",
    "program": "@vscode/ripgrep-darwin-arm64/bin/rg",
    "sha256": "6ef40346bf31fcce79d9614c7745c198542925a0c7d4911e1ffe794c53392ac1",
    "arguments": ["--no-config", "--json", "--hidden", "--no-ignore", ...],
    "removedEnvironment": ["RIPGREP_CONFIG_PATH"],
    "exitCode": 0
  },
  "scope": {
    "root": "snapshot",
    "inventoryRef": "inventory-001",
    "indexedRegularFiles": 12,
    "searchedFiles": 12,
    "symbolicLinks": 0,
    "captureExclusions": {
      "ref": "exclusions-001",
      "path": "exclusions.txt",
      "sha256": "6c1ab27de7b418e8eac61efbd485a6d158d8321da574891c084037be0793f88c",
      "rules": [".*/", ".git", "node_modules", ...]
    }
  },
  "limits": { "maxMatchesPerFile": 20, "maxMatches": 200, "maxLineCodeUnits": 4096, "maxOutputBytes": 16777216, "timeoutMs": 120000 },
  "matchedLines": 5,
  "matches": [
    {
      "path": "src/billing/invoice.ts",
      "sha256": "4243762be0a14d88b3c3553fc3e6352ff42f279e10da18131630ff54f8db6f7e",
      "line": 26,
      "text": "export function formatLine(row: Row): string {",
      "truncated": false,
      "validUtf8": true
    },
    ...
  ],
  "filesAtMatchLimit": [],
  "notes": [...]
}
```

A match is a line of text. It is not a resolved reference, an import or a use.
Each search of an attempt is a saved record, so the manager can see how the
worker used the text search.

The action prints the record path and the outcome, then the ID of the record
with the number of matches, and then one line for each match of the record, in
the order of the record: the path, the line number and the text of the line.
When the text has more than 240 characters, the action prints its first 240
characters and three dots. A character is a code point, as in the check of a
packet. The record has the text up to its own limit. The numbers have no
thousands separator. For
`components search formatLine` on the seeded repository of the tests:

```text
Saved evidence/components-001/search-001.json. The outcome is match, and ripgrep searched 12 files.
The ID of the record is components-001-search-001. The record holds 5 of 5 matching lines.
src/billing/invoice.ts:26: export function formatLine(row: Row): string {
src/legacy/exporter.ts:1: import { formatLine } from '../billing/invoice.js';
src/legacy/exporter.ts:5:   return formatLine({ key: sku, value: cents });
src/orders/orders.ts:1: import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';
src/orders/orders.ts:8:     const label = formatLine({ key: sku, value: cents });
```

A search without a match prints `The record holds 0 of 0 matching lines.` and
no other line. For one matching line, the sentence ends with `1 matching
line.`

## Component packet

The worker of the component pass writes its result as one YAML file, the
component packet. `components check PACKET` reads the file at the path `PACKET`
and checks it. The action saves nothing. `PACKET` is an absolute path, or a path
relative to the current folder. The file must be a regular file and not a
link.

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `attemptId`, `snapshotRef` | The attempt ID and the snapshot ID of the attempt. |
| `fileNotes` | The notes of the files. A file has one note at most. |
| `components` | The components. |
| `unknownOwners` | Optional. The files that have no owner, each group with its `paths` and its `reason`. |
| `splitCandidates` | Optional. The components that do more than one thing: two behaviors that share a hidden decision, so they stay one component. Two behaviors that share none are two components (ticket C10). |
| `declarations` | Optional. The component declarations that the worker found in the target. |

A note has one of two forms:

| Form | Fields |
| --- | --- |
| The worker read the file | `path`; `does`, what the file does; `hides`, a list of the decisions that the file hides; `state`, the state that the file owns, or `null`; `words`, a list of the domain words that the file uses; `readRefs`, one or more read records of that file. |
| The worker did not read the file | `path`; `notRead`, the reason. |

A component has these fields:

| Field | Value |
| --- | --- |
| `id` | Lowercase letters, digits and hyphens, at most 64 characters. Each component has its own ID. |
| `name` | The name of the component. |
| `purpose` | The one behavior of the component. |
| `groupingReason` | The decision that the files of the component hide. |
| `paths` | One or more path selectors of the files that the component owns. |
| `excludePaths` | Optional. Path selectors of files that `paths` selects and that the component does not own. |
| `readRefs` | One or more read records of files that the component owns. |

A split candidate has the `component` (the ID of a component of the packet),
the `reason`, and two or more `parts`. A part has its `name`, its `paths` and
its `readRefs`, with one or more read records. A component has one split
candidate at most.

A declaration has the `path` of the declaration file, `kept` (`true` when the
components of the packet agree with the declaration), a `note`, and `readRefs`
with one or more read records of that file.

**Path selectors.** A path selector is the exact path of a file of the
inventory, or a folder with `/**`, which selects each file below that folder. A
selector must select one or more files of the inventory. The selectors select
from all files of the inventory, also files that are not JavaScript or
TypeScript.

**Read references.** A read reference is the `id` of a
[read record](#read-records) of the attempt, such as `components-001-read-003`.
A packet can cite no other record.

**Limits.** The packet is at most 4 MiB of UTF-8 text. A text has 1 to 2,000
characters. An entry of `hides` has 1 to 500 characters, and an entry of
`words` has 1 to 200 characters. Each of these two lists has at most 100
entries. The packet has only the fields of this section.

`components finish` saves the packet as `packet.yaml` in the attempt. This
example is an excerpt of `packet.yaml` of the seeded repository of the tests:

```yaml
formatVersion: 1
attemptId: components-001
snapshotRef: snapshot-check
fileNotes:
  - path: src/billing/index.ts
    does: Exports each declaration of the invoice file.
    hides: []
    state: null
    words:
      - billing
    readRefs:
      - components-001-read-001
  - path: src/billing/invoice.ts
    does: Makes invoices and keeps the rows of each saved invoice.
    hides:
      - The format of a stored row.
    state: The rows of each saved invoice.
    words:
      - invoice
      - item
      - row
      - store
    readRefs:
      - components-001-read-002
  # ... the notes of the 7 other files
components:
  - id: billing
    name: Billing
    purpose: Makes invoices and stores them.
    groupingReason: The invoice functions and the invoice store share the invoice
      types and the format of the stored rows.
    paths:
      - src/billing/**
    readRefs:
      - components-001-read-001
      - components-001-read-002
  # ... orders, reporting and plugins
unknownOwners:
  - paths:
      - src/legacy/**
    reason: The exporter formats a stored row of Billing for an old export. The
      README names no component that exports rows.
splitCandidates:
  - component: reporting
    reason: "PDF rendering and email delivery change for different reasons: the PDF
      format and the mail service."
    parts:
      - name: PDF rendering
        paths:
          - src/reporting/pdf.ts
        readRefs:
          - components-001-read-008
      - name: email delivery
        paths:
          - src/reporting/email.ts
        readRefs:
          - components-001-read-007
```

The packet has no `declarations`.

### The checks of the packet

`components check` needs an attempt that has `outline.json` and `scope.json`.
It reads the scope list from `scope.json`, and the read records from the
`read-NNN.json` files of the attempt. It refuses an attempt whose `scope.json`
or `read-NNN.json` file is not a record of the attempt. It makes these checks:

1. The file is a YAML mapping with the fields and the limits above. Its
   `attemptId` and `snapshotRef` are those of the attempt.
2. The path of each note is a file of the inventory that the attempt does not
   hide, and no two notes have the same path. A read reference of a note names
   a read record of the file of the note.
3. Each file of the scope list with `noteRequired: true` has a note.
4. Each path selector selects one or more files of the inventory.
5. Each file of the scope list has one owner. The paths of exactly one
   component select the file, less its `excludePaths`. Or exactly one entry of
   `unknownOwners` selects the file, and no component does.
6. Each read reference of a component names a read record of a file that the
   component owns.
7. Each split candidate names a component of the packet, and a component has
   one split candidate at most. A split candidate has two or more parts, and no
   two of its parts have the same name. Each file that a path selector of a
   part selects is a file that the component owns. No file is in two parts.
   Each read reference of a part names a read record of a file of the part.
8. The path of each declaration is a file of the inventory that the attempt does
   not hide, and its read references name read records of that file.

When the file is not a YAML mapping, the action prints that one problem. For
each other problem, the action prints one sentence that names the file, the
component or the field. It prints at most 20 problems, and then the number of
the other problems. With the option `--all` after the path, as in
`components check PACKET --all`, the action prints each problem and no number.
The exit code is 1.

The problem of a field that must be a text, or a list of texts, also says what
the value has:

- A text with a wrong number of characters: `It has 2,350 characters.`
- A list with a wrong number of texts: `It has 120 texts.`
- A list with the correct number of texts: one sentence for each text that
  breaks the rule, in the order of the list. `Text 3 has 233 characters.` is
  for a text with a wrong number of characters, and `Text 3 is not a text.` is
  for another value. The number of a text is its place in the list, from 1.

A value of a wrong kind gets no such sentence: a list where the field must be
a text, or a text where the field must be a list. A number is in the en-US
form, such as `2,350`.

These are examples of problems:

```text
The file src/legacy/exporter.ts has no owner and no reason.
The file src/orders/orders.ts has two owners: billing and orders.
The file src/billing/invoice.ts needs a note.
The note of src/billing/invoice.ts cites components-001-read-009, which is not a read record of this attempt.
The component billing cites components-001-read-004, which is a read record of src/orders/orders.ts. The component does not own that file.
The split candidate of reporting has one part. A split candidate needs two or more parts.
The part email delivery of the split candidate of reporting names src/billing/invoice.ts, which the component does not own.
The file src/reporting/pdf.ts is in two parts of the split candidate of reporting: PDF rendering and email delivery.
The note of src/legacy/exporter.ts names a hidden file.
The declaration src/billing/component.yaml names a hidden file.
The field hides of the note of src/billing/invoice.ts must be a list of at most 100 texts of 1 to 500 characters. Text 2 has 530 characters.
The field does of the note of src/billing/invoice.ts must be a text of 1 to 2,000 characters. It has 2,350 characters.
```

When the packet has no problem, the action prints one line with the numbers of
components, of files with an owner, of files with an unknown owner and of file
notes. The exit code is 0.

## Component model

`components finish FOLDER` publishes the component pass. `FOLDER` is the
absolute path of the review folder, which is outside the run folder. The review
folder has these three regular files, each of at most 4 MiB:

| File | Contents |
| --- | --- |
| `packet.yaml` | The [component packet](#component-packet). |
| `llm-response.md` | The complete visible response of the worker that made the packet, such as its last report. It is not empty, it is UTF-8 text, and it holds no hidden reasoning block. It does not have to hold the packet. |
| `llm-call.yaml` | The call record: `provider`, `model` and `date` as texts, `settings` as a mapping or `unknown`, and `hiddenReasoning: not-saved`. Use `unknown` for a value that is not available. |

These rules come from the Stage 1 review: the rule of the call record, the rule
that no file is empty, and the rule that the response holds no hidden reasoning
block. One rule of the Stage 1 review does not apply. The response of the
Stage 1 review holds the review, but the response of the component pass does
not have to hold the packet. The worker writes the packet as a file, and a
packet of a large repository is too large to repeat in a response. When
several workers read the code, `llm-response.md` has the response of each
worker.

The call record `llm-call.yaml` has these fields:

| Field | Value |
| --- | --- |
| `provider`, `model`, `date` | The provider of the LLM, the model and the date of the call, each as a text. |
| `settings` | The settings of the call, as a mapping or `unknown`. |
| `hiddenReasoning` | `not-saved`. |

A value that is not available is `unknown`. This example is `llm-call.yaml` of
the component attempt of the seeded repository of the tests:

```yaml
provider: unknown
model: unknown
date: unknown
settings: unknown
hiddenReasoning: not-saved
```

The response `llm-response.md` of that attempt has one line:

```text
I read each source file of the scope list and wrote the packet as packet.yaml. components check prints no problem.
```

`finish` makes these checks before it writes a file:

1. The attempt has `outline.json`, `scope.json` and `review-prompt.md`.
2. The run has no published component pass.
3. The packet has no problem. For a packet with problems, `finish` prints the
   problems as `components check` does without an option.
4. The response and the call record follow their rules.

`finish` then saves four files in the attempt folder: the three files of the
review folder, with their bytes, and `component-model.json`. It writes
`run.yaml` last, as the marker of the publication.

`component-model.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `packetRef` | The artifact ID of the saved packet in `run.yaml`. |
| `components` | The components of the packet, in the order of the packet. |
| `files` | Each file of the scope list, in the order of the paths: its `path`, its `owner` (the ID of a component, or `null`), and its `reason` (the reason of the entry of `unknownOwners` that selects it, or `null` for a file with an owner). |
| `fileNotes` | The notes of the packet. |
| `unknownOwners`, `splitCandidates`, `declarations` | The lists of the packet. A list is empty when the packet does not have it. |
| `hidden` | Only when the attempt hides files: a copy of the field `hidden` of `start.json` ([hidden paths](#hidden-paths)). |
| `limits` | What the component model shows and does not show, in plain text. |

The component model copies the statements of the worker. Each statement is a
proposal. A split candidate is a mark on one component: the component stays one
component of the model.

This example is the split candidate of the seeded repository of the tests in
`component-model.json`. The read references are examples:

```json
{
  "component": "reporting",
  "reason": "PDF rendering and email delivery change for different reasons: the PDF format and the mail service.",
  "parts": [
    { "name": "PDF rendering", "paths": ["src/reporting/pdf.ts"], "readRefs": ["components-001-read-008"] },
    { "name": "email delivery", "paths": ["src/reporting/email.ts"], "readRefs": ["components-001-read-007"] }
  ]
}
```

The seeded packet keeps this split candidate to test the form of the record.
With the rule of ticket C10, a worker makes two components of it. The PDF format
and the mail service are not one hidden decision.

### The run manifest of a pass run

`finish` changes three fields of `run.yaml`, and no other field:

| Field | Value |
| --- | --- |
| `artifacts` | One new entry for each file of the attempt folder, in the order of the names. The artifact ID is `<attempt ID>-file@<file name>`, such as `components-001-file@component-model.json`. As in Stage 1, the file name is encoded as a URI component. |
| `progress` | The new key `components: complete`. |
| `passes` | The new entry `components`: `attemptRef`, the attempt ID, and `recordRef`, the artifact ID of the component model. |

`finish` does not change `coverage`. The save pass writes the summary of a pass
run. The [record format](record-format.md#run-manifest) describes the other
fields of the manifest.

This example is an excerpt of `run.yaml` of the seeded repository of the tests.
It is the manifest of the complete run, so it also has the fields that
[`save finish`](#publish-the-fixed-files) changes:

```yaml
formatVersion: 1
id: run-check
mode: A
workflow: passes
status: completed
projectKey: eebfde6a-e7cb-4700-9a0a-d9839faffa6a
referenceBaseline: null
progress:
  inventory: complete
  baselineRecovery: complete
  components: complete
  interfaces: complete
  callGraph: complete
  comparison: complete
snapshot:
  id: snapshot-check
  # ... the other fields of the snapshot
coverage:
  inventoried: 12 regular files in the selected capture scope.
  # ... inspected and recorded
passes:
  components:
    attemptRef: components-001
    recordRef: components-001-file@component-model.json
  interfaces:
    attemptRef: interfaces-001
    recordRef: interfaces-001-file@interface-model.json
  callGraph:
    attemptRef: call-graph-001
    recordRef: call-graph-001-file@call-graph.json
  comparison:
    attemptRef: comparison-001
    recordRef: comparison-001-file@leak-review.json
  save:
    attemptRef: save-001
    recordRef: save-001-findings
artifacts:
  # ... the records of Stage 1
  components-001-file@component-model.json:
    path: evidence/components-001/component-model.json
    sha256: 5e28c4206920e3c0c62b4485f733467b1642aa1f45a9d9662fb968968bfc5182
  # ... the other files of the attempts, and the four fixed files
baselineRef: baseline-check
discoveryRef: save-001-discovery
completedAt: 2026-11-29T18:15:23.994Z
findingsRef: save-001-findings
reportRef: save-001-report
```

While it writes, `finish` holds the publication lock of the run, the folder
`.app-a-publish.lock`, as the publisher of Stages 4 and 5 of the six stages did. It refuses a
run that has this folder. `finish` writes the new `run.yaml` to a new file and
then gives it the name `run.yaml`, so a reader sees the old manifest or the new
one.

A `finish` action can stop after it saved a file and before it wrote
`run.yaml`. Then run `finish` again with the same review folder. When the
attempt has one or more of the four files, each with the bytes that this
`finish` makes, the action saves the other files and completes the publication.
When a saved file has other bytes, the action refuses.

### Verify the component pass

`components verify` checks a published component pass and writes nothing:

1. `run.yaml` has `components: complete` in `progress`, and `passes.components`
   names this attempt and its component model.
2. Each file of the attempt folder is registered in `run.yaml`, and each
   registered file of the attempt has its SHA-256.
3. The saved packet has no problem.
4. The component model that the tool makes from the saved packet has the bytes
   of the saved `component-model.json`.

## Surface inventory

`interfaces` is the command of the interface pass (pass 3). `interfaces start`
makes the attempt, as each pass command does. It makes one more check after
check 4 and before check 5: `run.yaml` names a published component pass. Else
the action refuses with this sentence:

```text
Run components finish before interfaces start: run.yaml names no published component pass.
```

`interfaces start` refuses `CHOOM_HIDE_PATHS`. The attempt hides the files that
the component pass hid: when the component model has the field `hidden`,
`start.json` gets a copy of it.

`interfaces collect` saves `surface.json` in its attempt. This record is the
surface inventory. For each component of the published component model, it
lists each member that code outside the component can name. The inventory has
no usage data: it does not say which code imports, calls or names a member.

The action reads three records, each with the SHA-256 that `run.yaml`
registers: the component model, the scope list of the component attempt, and
the settings record of Stage 1.

**Files.** The inventory reads the JavaScript and TypeScript files that a
component owns in the component model. It does not read a file without an
owner. It does not read a file that has the Stage 1 role `tests` in the scope
list. A file that is not UTF-8 text, or that is larger than 2 MiB, is in
`skipped` with the reason.

**Members.** A member is one of these:

- a top-level declaration of a file of the component that has one or more
  export routes;
- a declaration that such a top-level declaration holds, at each depth: a
  method, a property or an accessor of a class; a member of an interface or of
  an enum; a member of an object type that is the type of a type alias or of a
  property, also when that type is a union or an intersection of object types;
  a member of an object literal or of a class expression that is the value of
  a variable, of a property or of a default export; and an exported
  declaration of a namespace. Each declaration of an ambient namespace is
  exported.

These are not members:

- a private member: a member with the TypeScript modifier `private` or with a
  `#name`, and each declaration that such a member holds;
- a constructor, because a `new` expression uses the class;
- a declaration in the body of a function or of a method, such as a member of
  a value that a function returns;
- a member whose name is computed and is not a text, such as `[KEY]`, and each
  declaration that it holds;
- a member of another type, such as an array, a type with type arguments, a
  function type or the type of a parameter property.

An edge of the call graph can go to a declaration that is not a member: a
member of a value that a function returns, a member of a type of the last
case, or a declaration without an export route that an exported type uses. The
comparison decides how such an edge counts.

The identity of a member is its `path`, its `symbol` and its `member`. They
have the values of the field `to` of an [edge of the call graph](#call-graph)
that goes to the same declaration. Thus the comparison can find the member of
each edge. One name gives one member. Overloads, a get and a set accessor,
declarations with one name that TypeScript merges, and one name in two object
types of a union are the `declarations` of one member.

**Export routes.** An export route is a file of the same component that exports
the top-level declaration, with the export name. The type checker of the
snapshot project gives the exports of each file of the component. It follows a
renamed export, an export list, a default export, `export * from` and
`export { } from`. A route goes only through files of the component. A file of
another component, or a file without an owner, that exports the declaration
again is not a route. A test file of the component is not a route, and a route
does not go through it. A name that `export * as` gives is not a route. A
CommonJS export, such as `module.exports =`, gives no route. Files with the
same compiler settings are one group with its own type checker, as in the call
graph.

**Signature.** A declaration that is a function, a method or an accessor has a
signature. Each other declaration has `null`. The signature is text of the
source, with each run of white space as one space. The tool computes no type.

| Declaration | Signature |
| --- | --- |
| A function or a method with a name | The text from its name to the end of its return type. Without a return type, the text ends at the closing parenthesis of its parameters. A word before the name, such as `export`, `async` or `static`, is not in the signature. |
| A variable or a property whose value is an arrow function or a function expression | The name of the variable or the property, then the text of the function from its type parameters, or from its parameters, to the end of its return type, or of its parameters. One parameter without parentheses gets parentheses. |
| A default export of a function without a name, and a default export or an `export =` whose value is an arrow function or a function expression | `default` or `export=`, then the same text of the function. |
| A get or a set accessor | `get` or `set`, then the text from its name, as for a method. |

The record has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `componentModelRef`, `componentModelSha256` | The artifact ID of the component model in `run.yaml`, and its SHA-256 there. |
| `tool` | The type checker: its name, the versions of Node, ts-morph and its TypeScript, and the SHA-256 of each tool file that it loaded. |
| `components` | One entry for each component of the model, in the order of the model: its `id`, the `files` that the inventory read in path order, and its `members`. |
| `skipped` | The files of a component that the inventory did not read, in path order, each with its `path` and `reason`. |
| `limits` | What the inventory shows and does not show, in plain text. |

A member has these fields:

| Field | Value |
| --- | --- |
| `id` | `<path>#<symbol>` for a top-level declaration, and `<path>#<symbol>.<member>` for a declaration that it holds. Each member of the record has its own ID. |
| `path`, `symbol`, `member` | The file, the top-level declaration, and the path of the member in it. `member` is `null` for the top-level declaration. `symbol` is `default` for a default export without a name, and `export=` for an `export =` of an expression. |
| `visibility` | `protected` when each declaration of the member has the TypeScript modifier `protected`, or is held by a declaration with it. Else `public`. |
| `static` | `true` when each declaration of the member is a static member of a class. |
| `declarations` | Each declaration of the member, in source order: its `kind`, its `lines` and its `signature`. `lines` has the first and the last line, from 1, without the comments above the declaration. A name of a variable statement has the lines of the statement. |
| `exportRoutes` | Each route of the top-level declaration, in the order of the paths and then of the names: the `path` of the file and the export `name`. A declaration that a top-level declaration holds has the routes of that declaration. |

The kinds are `function`, `class`, `interface`, `type`, `enum`, `variable`,
`namespace` and `expression` for a top-level declaration and for a declaration
of a namespace. They are `method`, `property`, `accessor` and `enum-member` for
each other member.

The members of a component are in the order of the paths of their files. In a
file, each top-level declaration is in the order of its first declaration, and
the members that it holds follow it in source order.

`collect` refuses an inventory of more than 100,000 members. It prints one
line for the inventory, and then one line for the
[prompt](#interface-prompt). For the seeded repository of the tests, the first
line is:

```text
Saved evidence/interfaces-001/surface.json with 24 members of 4 components and 0 skipped files.
```

This example is one member of the component `billing` of that repository:

```json
{
  "id": "src/billing/invoice.ts#InvoiceStore.save",
  "path": "src/billing/invoice.ts",
  "symbol": "InvoiceStore",
  "member": "save",
  "visibility": "public",
  "static": false,
  "declarations": [
    { "kind": "method", "lines": [34, 37], "signature": "save(invoice: Invoice): Promise<void>" }
  ],
  "exportRoutes": [
    { "path": "src/billing/index.ts", "name": "InvoiceStore" },
    { "path": "src/billing/invoice.ts", "name": "InvoiceStore" }
  ]
}
```

The barrel `src/billing/index.ts` has `export * from './invoice.js'`, so each
member of `src/billing/invoice.ts` has two routes. The private members `rows`
and `flush` of the class are not in the inventory.

## Interface prompt

`interfaces collect` also saves `review-prompt.md` in its attempt. The file is
the prompt of the worker of the interface pass. It is Markdown in UTF-8 with
line feeds, and it is at most 8 KiB. The same run, attempt and inventory give
the same bytes. `collect` makes the inventory and the prompt before it saves a
file, and it refuses an attempt that already has one of the two records.

The prompt has these parts, in this order:

| Part | Contents |
| --- | --- |
| Heading | The run ID, the snapshot ID and the attempt ID, and the task in one sentence. |
| What a member is | The members of the surface inventory, and the form of a member ID. |
| Method | Four steps: read the purpose and the notes of each component; classify each top-level member as public, internal or unknown; classify a member that another member holds only when its class is different; write the interface of each component with a public member. Then seven rules for cases that the steps do not decide (ticket I5). |
| Evidence | The worker decides from the purpose, the hidden decisions, the declarations and the documents, and not from the callers of a member. A test file of the component is one of its documents, and a test file of another component is not. A document of the repository that no component owns, such as a design document, is evidence for each component that it describes (ticket D2). The evidence that the pass cannot use: an import graph, a reference list, a call graph and the output of another analyzer. The worker does not give a use that it sees without a search as the reason of a class. The worker reads the declaration of each public member and writes no signature. The public list is complete. |
| Records and commands | The attempt folder, the surface inventory with the numbers of its components, its members and its top-level members, the path of the component model in the run, the read records, the search records, the three command lines, and the folder of the record paths that the commands print. In an attempt that hides files, one paragraph between the search records and the command lines gives the number of [hidden files](#hidden-paths). |
| Rules | How the worker reads and searches, and what the worker does not run or use. |
| Packet | One example of the [interface packet](#interface-packet), and its rules. |

The seven rules of the method are these:

| Case | Rule |
| --- | --- |
| A comment of the file of a member, or the note of that file, says that other components use the member | The member is public, also when it is a helper. Without such a comment, the worker decides from the purpose: the absence of the comment is not a reason for internal (ticket I6). |
| A type of the component that a public function, value or class of the same component names in its signature or its type, or that a public member of such a class or value names | The type is public, and so is each type of the component in a field of such a type or in such a type alias, at each depth. A type of another component does not change class by this rule (ticket D2, the rule B-same). Check 10 of the packet enforces it. |
| A member that a file exports only for its tests | The member is internal. |
| A file that other components start only as a command, or that a framework loads by its path, such as a route handler or a page of Next.js | The file has no public member. |
| A split candidate | It does not change a class. |
| A JavaScript file and its declaration file | The two members of one export get the same class. |
| Two classes are possible and no document decides | The class is `unknown`, and the reason gives the two readings. |

A worker sees some uses without a search: the import lines of a file that it
reads, a line of a search result, and a note of a file of another component.
The prompt tells the worker not to give such a use as the reason of a class.
When a class agrees or disagrees with a use that the worker saw, the worker
keeps the class and says so in its last message.

This example is an excerpt of `review-prompt.md` of the interface attempt of
the seeded repository of the tests: its first 14 lines.

```text
# Interface pass

Run: run-check
Snapshot: snapshot-check
Attempt: interfaces-001

For each component, decide which members other components can use.

## What a member is

The surface inventory lists each member that code outside a component can
name: a top-level declaration that a file of the component exports, and each
declaration that it holds, such as a method of a class or a field of a type.
A member has an `id`, such as `src/billing/invoice.ts#InvoiceStore.save`.
```

The prompt names the attempt folder and the component model by their paths in
the run. It contains no path of the computer that made the run. Its command
lines name the tool checkout as `$CHOOM_TOOLS`. `collect` prints the line
`Saved evidence/<attempt ID>/review-prompt.md with <N> bytes.` for the prompt.

The worker reads source with `interfaces read PATH [FIRST LAST]` and searches
text with `interfaces search TEXT [--pattern]`. The two actions save
[read records](#read-records) and [search records](#search-records) in the
attempt of the interface pass, as the actions of the component pass do.

## Interface packet

The worker of the interface pass writes its result as one YAML file, the
interface packet. `interfaces check PACKET [--all]` reads the file at the path
`PACKET` and checks it. The action saves nothing. `PACKET` is an absolute path,
or a path relative to the current folder. The file must be a regular file and
not a link. The action needs an attempt that has `surface.json`.

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `attemptId`, `snapshotRef` | The attempt ID and the snapshot ID of the attempt. |
| `classification` | The entries that give a class to the members. |
| `interfaces` | The proposed interface of each component that has a public member. |

An entry of `classification` has these fields:

| Field | Value |
| --- | --- |
| `members` | 1 to 1,000 member IDs of the [surface inventory](#surface-inventory). |
| `class` | `public`, `internal` or `unknown`, for each member of the entry. |
| `reason` | Why the members have this class. |
| `readRefs` | Read references. An entry with the class `public` needs one or more. Each other entry can have them. |

An interface has these fields:

| Field | Value |
| --- | --- |
| `component` | The ID of the component. |
| `summary` | What another component can do with the interface. |
| `entries` | One or more entries. An entry has the `member`, a member ID, and its `description`: what the member does for its user. An entry can also have a `signature`. |

**Classes.** A member is `public` when another component needs it to use the
behavior in the purpose of the component. A member is `internal` when it shows
how the component does its work. A member is `unknown` when the code and the
documents do not let the worker decide.

**The class of a member.** Each top-level member of the inventory is in one
entry of `classification`. A member that another member holds can be in an
entry. When it is in no entry, it has the class of the nearest member that
holds it and that is in an entry. Thus a field of a public type is public, and
the packet needs no statement for it.

**Public members and entries.** The public members of a component are its
members that are in an entry of `classification` with the class `public`. The
interface of the component has one entry for each of them, and no other entry.
A member that has the class `public` only from the member that holds it has no
entry of its own: the entry of that member describes it.

**Read references.** A read reference is the `id` of a
[read record](#read-records) of the attempt of the interface pass, such as
`interfaces-001-read-003`. A packet can cite no other record. An entry with the
class `public` cites read records that hold each line of each declaration of
each of its members: the worker read the declaration of each public member.
Two or more read records of one file can hold the lines of one declaration
together.

**Signature.** The worker does not write a signature: the tool takes it from
the inventory. An entry can have the optional field `signature`. Its text must
then equal a signature of a declaration of the member in the inventory. The
check compares the two texts with each run of white space as one space.

**Limits.** The packet is at most 4 MiB of UTF-8 text. A text has 1 to 2,000
characters. The packet has only the fields of this section.

This example is an excerpt of `packet.yaml` of the interface attempt of the
seeded repository of the tests. The second entry of `classification` has the
class `internal` and no read reference:

```yaml
formatVersion: 1
attemptId: interfaces-001
snapshotRef: snapshot-check
classification:
  - members:
      - src/billing/invoice.ts#createInvoice
      - src/billing/invoice.ts#loadStore
      - src/billing/invoice.ts#InvoiceStore
      - src/billing/invoice.ts#InvoiceStore.save
      - src/billing/invoice.ts#Invoice
      - src/billing/invoice.ts#Item
    class: public
    reason: Billing makes invoices and stores them. Another component needs these
      functions, the invoice store and the types of an invoice to use that
      behavior.
    readRefs:
      - interfaces-001-read-001
      - interfaces-001-read-002
      - interfaces-001-read-003
      - interfaces-001-read-004
      - interfaces-001-read-005
      - interfaces-001-read-006
  - members:
      - src/billing/invoice.ts#formatLine
      - src/billing/invoice.ts#Row
      - src/billing/invoice.ts#InvoiceStore.rawRows
    class: internal
    reason: These members show the format of a stored row, which the invoice store
      hides.
  # ... 3 more entries, for the members of orders, reporting and plugins
interfaces:
  - component: billing
    summary: Makes invoices, opens the invoice store and saves invoices in it.
    entries:
      - member: src/billing/invoice.ts#createInvoice
        description: Makes the invoice of an order from its items.
      - member: src/billing/invoice.ts#loadStore
        description: Opens the invoice store.
      # ... the entries of the 4 other public members of billing
  # ... the interfaces of orders, reporting and plugins
```

### The checks of the interface packet

`interfaces check` reads the surface inventory from `surface.json` of the
attempt. It refuses an attempt whose `surface.json` is not the inventory of the
attempt. It makes these checks:

1. The file is a YAML mapping with the fields and the limits above. Its
   `attemptId` and `snapshotRef` are those of the attempt.
2. Each member of an entry of `classification` is a member of the inventory,
   and a member is in one entry at most, one time.
3. Each top-level member of the inventory is in an entry of `classification`.
4. The `component` of each interface is a component of the inventory, and no
   two interfaces have the same component.
5. Each component with a public member has an interface. A component without
   a public member has no interface.
6. Each entry of an interface names a public member of its component. No
   member has two entries, and each public member of the component has an
   entry.
7. A `signature` of an entry equals a signature of its member in the
   inventory. An entry of a member that has no signature in the inventory has
   no `signature`. The check makes this comparison for each entry whose member
   is a member of the component.
8. Each read reference of an entry of `classification` names a read record of
   the attempt.
9. An entry of `classification` with the class `public` has one or more read
   references. For each member of such an entry, the read records that the
   entry cites hold each line of each declaration of the member.
10. Each type that the type rule makes public has the class `public` (ticket
    D2). A type is a member whose declaration is an interface, a type alias,
    an enum or a class. The rule starts from each public member of a component
    that is not a type: a function, a value, a class, a namespace, or a member
    that a public class, value or namespace holds and that is not `private` or
    `protected`. A type of the same component that such a member names in its
    signature is public: in a parameter, in the return value, in its declared
    type, or in a constraint or a default of a type parameter. A class names
    only its type parameters. Each type of the same component that a field of
    such a type names is public too, at each depth. A field is a property, an
    index signature or an accessor that is not `private`, `protected` or
    `static`, and not a method. The definition of a type alias is data too: a
    union, an intersection, an array, a type argument or an object type. The
    check does not follow `extends` or `implements`, and it reads only the
    written types, not the inferred ones. A type of another component does not
    change class by this rule. The check reads the declarations with the
    TypeScript type checker of the surface inventory, so `interfaces check`,
    `finish` and `verify` also read the settings record and the files of the
    snapshot.

The action prints the problems as [`components check`](#the-checks-of-the-packet)
does: one sentence for each problem, at most 20 problems and then the number of
the others, or each problem with the option `--all`. The exit code is 1. The
problems are in the order of the checks, and in the order of the packet in a
check. The problems of checks 3 and 10 are in the order of the inventory. These
are the sentences of checks 2 to 10:

```text
The entry 2 of classification names src/billing/invoice.ts#nothing, which is not a member of the surface inventory.
The member src/billing/invoice.ts#createInvoice is in two entries of classification: 1 and 3.
The entry 1 of classification names src/billing/invoice.ts#createInvoice two times.
The member src/billing/invoice.ts#loadStore has no classification.
The interface number 3 names the component legacy, which the surface inventory does not have.
The packet has two interfaces of billing.
The component orders has a public member and no interface.
The component plugins has no public member, and the packet has an interface of it.
The interface of billing has an entry for src/orders/orders.ts#OrderService, which is not a member of billing.
The interface of billing has an entry for src/billing/invoice.ts#formatLine, which no entry of classification marks public.
The interface of billing has two entries for src/billing/invoice.ts#createInvoice.
The interface of billing has no entry for the public member src/billing/invoice.ts#createInvoice.
The entry of src/billing/invoice.ts#InvoiceStore.save in the interface of billing has the signature "save(invoice: Invoice): Promise<number>". The inventory has "save(invoice: Invoice): Promise<void>".
The entry of src/billing/invoice.ts#Invoice in the interface of billing has a signature, and the inventory has no signature for that member.
The entry 2 of classification cites interfaces-001-read-009, which is not a read record of this attempt.
The entry 1 of classification has the class public and cites no read record.
The entry 1 of classification marks src/billing/invoice.ts#createInvoice public, and its read records do not hold the lines 21 to 23 of src/billing/invoice.ts.
The type src/billing/invoice.ts#Invoice has the class internal. The type rule makes it public: src/billing/invoice.ts#createInvoice names it in its signature.
The type src/reports/model.ts#ReportRow has the class unknown. The type rule makes it public: src/reports/report.ts#buildReport names src/reports/model.ts#ReportPage in its signature, and a field of src/reports/model.ts#ReportSection names it.
```

The sentence of check 10 names the first start member, in the order of the
inventory, that names the type in its signature. Without one, it names the
start member at the root of the nearest chain, the type that this member names,
and the nearest type whose field names the type. In the example, `ReportPage`
has a field of the type `ReportSection`, and `ReportSection` has a field of the
type `ReportRow`.

For a member with more than one signature in the inventory, such as overloads,
the first of these two sentences names each of them: `The inventory has "a"
and "b".`

A problem of the form of check 1 has the sentences of the component packet,
such as `The field reason of the entry 2 of classification must be a text of
1 to 2,000 characters. It has 2,350 characters.`

These rules decide the cases that the checks leave open:

- A member in two entries of `classification` is a problem of check 2. For
  checks 5 and 6 it is public when one of its entries has the class `public`.
- When check 4 finds a component that the inventory does not have, checks 5
  and 6 leave that interface out. When two interfaces have one component,
  checks 5 and 6 use the first. Check 7 reads each interface of a component of
  the inventory.
- Two declarations of a member with the same signature text are one signature.
- The form of check 1 has these sentences for the new fields: `members` "must
  be a list of 1 to 1,000 texts of 1 to 2,000 characters", `class` "must be
  public, internal or unknown", and `entries` "must be a list of one or more
  entries".

When the packet has no problem, the action prints one line with the number of
members of each class, where each member of the inventory counts with its own
class or with the class of the member that holds it. The exit code is 0. For
the reviewed packet of the seeded repository:

```text
The packet has no problem: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries.
```

## Interface model

`interfaces finish FOLDER` publishes the interface pass and freezes the model
of the run. `FOLDER` is the absolute path of the review folder, which is
outside the run folder. The review folder has the three files of the
[review folder of the component pass](#component-model): `packet.yaml` with the
[interface packet](#interface-packet), `llm-response.md` and `llm-call.yaml`,
with the same rules.

`finish` makes these checks before it writes a file:

1. The attempt has `surface.json` and `review-prompt.md`.
2. The run has no published interface pass.
3. The surface inventory names the component model that `run.yaml` names, with
   its SHA-256.
4. The packet has no problem. For a packet with problems, `finish` prints the
   problems as `interfaces check` does without an option.
5. The response and the call record follow their rules.

`finish` then saves five files in the attempt folder: the three files of the
review folder, with their bytes, `interface-model.json` and `freeze.json`. It
writes `run.yaml` last, as the marker of the publication, with the rules of
[the run manifest of a pass run](#the-run-manifest-of-a-pass-run): the files of
the attempt in `artifacts`, `interfaces: complete` in `progress`, and the entry
`interfaces` in `passes` with the attempt and the interface model. After
`finish`, the attempt is closed: `collect`, `read` and `search` refuse it.

`interface-model.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `packetRef`, `surfaceRef`, `componentModelRef` | The artifact IDs in `run.yaml` of the saved packet, of the surface inventory of the attempt, and of the component model of the run. |
| `classification` | The entries of the packet, in the order of the packet. |
| `members` | Each member of the surface inventory, in the order of the inventory: its `id`, its `component`, its `class`, the number of the `entry` of the classification that gives the class, and `inherited`. `inherited` is `true` when that entry names a member that holds the member, and not the member. |
| `interfaces` | The interface of each component that has a public member, in the order of the components of the inventory. |
| `limits` | What the interface model shows and does not show, in plain text. |

An interface of the model has the fields that an interface of the baseline
needs. The tool makes them from the packet, the inventory and the component
model:

| Field | Value |
| --- | --- |
| `id`, `name` | `<component ID>-api`, and the name of the component with the word `interface`, such as `Billing interface`. |
| `component`, `summary` | The ID of the component, and the summary of the packet. |
| `publicAccess` | The IDs of the public members of the component: the members of the entries, in their order. The packet has no such list, so this list and the entries cannot differ. |
| `entries` | The entries of the packet, in their order. An entry has its `id`, its `name`, the `member`, its `kind`, the `description` of the packet and its `signature`. |

The `id` of an entry comes from the name of the member: `InvoiceStore.save`
gives `invoice-store-save`. When two entries of an interface get the same ID,
the second and each later one get a number at the end, from `-2`. The `name` is
the symbol of the member, with its member path after a dot. The `kind` is
`function` for a member that has a signature in the inventory. Else it is
`type` for a class, an interface, a type, an enum or a namespace, and `data`
for each other member. The `signature` is the signature of the packet. Without
one, it is the first signature of the member in the inventory, or `null`.

This example is an excerpt of `interface-model.json` of the seeded repository
of the tests. The fields `sku` and `cents` of the public type `Item` get the
class of `Item`, so their `inherited` is `true`:

```json
{
  "formatVersion": 1,
  "attemptId": "interfaces-001",
  "snapshotRef": "snapshot-check",
  "packetRef": "interfaces-001-file@packet.yaml",
  "surfaceRef": "interfaces-001-file@surface.json",
  "componentModelRef": "components-001-file@component-model.json",
  "classification": [
    {
      "members": ["src/billing/invoice.ts#createInvoice", "src/billing/invoice.ts#loadStore", ...],
      "class": "public",
      "reason": "Billing makes invoices and stores them. Another component needs these functions, the invoice store and the types of an invoice to use that behavior.",
      "readRefs": ["interfaces-001-read-001", "interfaces-001-read-002", ...]
    },
    ...
  ],
  "members": [
    { "id": "src/billing/invoice.ts#Item", "component": "billing", "class": "public", "entry": 1, "inherited": false },
    { "id": "src/billing/invoice.ts#Item.sku", "component": "billing", "class": "public", "entry": 1, "inherited": true },
    { "id": "src/billing/invoice.ts#Item.cents", "component": "billing", "class": "public", "entry": 1, "inherited": true },
    ...
  ],
  "interfaces": [
    {
      "id": "billing-api",
      "name": "Billing interface",
      "component": "billing",
      "summary": "Makes invoices, opens the invoice store and saves invoices in it.",
      "publicAccess": ["src/billing/invoice.ts#createInvoice", "src/billing/invoice.ts#loadStore", ...],
      "entries": [
        {
          "id": "create-invoice",
          "name": "createInvoice",
          "member": "src/billing/invoice.ts#createInvoice",
          "kind": "function",
          "description": "Makes the invoice of an order from its items.",
          "signature": "createInvoice(id: string, items: Item[]): Invoice"
        },
        ...
      ]
    },
    ...
  ],
  "limits": [...]
}
```

### Freeze record

`freeze.json` names the three records of the model with their SHA-256, in this
order: the component model, the surface inventory and the interface model. The
component model holds the components, the owner of each file and the split
candidates. The interface model holds the classification and the interfaces.

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `records` | Three entries. Each has its `kind` (`component-model`, `surface-inventory` or `interface-model`), its `ref` (the artifact ID in `run.yaml`) and its `sha256`. |
| `limits` | What the freeze shows and does not show, in plain text. |

This example is `freeze.json` of the seeded repository of the tests:

```json
{
  "formatVersion": 1,
  "attemptId": "interfaces-001",
  "snapshotRef": "snapshot-check",
  "records": [
    {
      "kind": "component-model",
      "ref": "components-001-file@component-model.json",
      "sha256": "5e28c4206920e3c0c62b4485f733467b1642aa1f45a9d9662fb968968bfc5182"
    },
    {
      "kind": "surface-inventory",
      "ref": "interfaces-001-file@surface.json",
      "sha256": "b933146654e10baa0e2bf78610b8143d2094a6b772863417ee427a0577f14be5"
    },
    {
      "kind": "interface-model",
      "ref": "interfaces-001-file@interface-model.json",
      "sha256": "a7ae8119caa487dfca226cddb378740819de1523da00b9e804c6d1c3337a9807"
    }
  ],
  "limits": [
    "The freeze record names the three records of the model with their SHA-256: the component model, the surface inventory and the interface model. The component model holds the components, the owner of each file and the split candidates. The interface model holds the classification and the interfaces.",
    "After the freeze, nobody changes a record of the model. Each later action that reads the model compares each record, in run.yaml and in its bytes, with its SHA-256 in the freeze record, and stops on a difference.",
    "The freeze shows that a record did not change after interfaces finish. It does not show that a statement of the model is correct: each statement is a proposal of a worker."
  ]
}
```

After the freeze, nobody changes a record of the model. Each later action that
reads the model makes the check of the frozen model first. Each action of
[`call-graph`](#call-graph) makes it too. The call graph does not read the
model, but the check shows that the model was complete before the call graph
started:

1. `run.yaml` has `interfaces: complete` in `progress`, and `passes.interfaces`
   names an attempt and its interface model.
2. The freeze record of that attempt, `<attempt ID>-file@freeze.json`, has the
   SHA-256 that `run.yaml` registers.
3. `passes.components` and `passes.interfaces` name the component model and the
   interface model of the freeze record.
4. Each record of the freeze record has, in `run.yaml` and in its bytes, the
   SHA-256 of the freeze record.

A difference stops the action with one sentence, such as:

```text
The component model components-001-file@component-model.json changed after the freeze of the model.
```

### Verify the interface pass

`interfaces verify` checks a published interface pass and writes nothing:

1. `run.yaml` has `interfaces: complete` in `progress`, and `passes.interfaces`
   names this attempt and its interface model.
2. Each file of the attempt folder is registered in `run.yaml`, and each
   registered file of the attempt has its SHA-256.
3. The check of the frozen model finds no difference.
4. The saved packet has no problem.
5. The interface model that the tool makes from the saved packet has the bytes
   of the saved `interface-model.json`.

`finish` and `verify` each print one line. For the seeded repository of the
tests, with `<N>` for the number of files of the attempt folder:

```text
Published the interface pass of interfaces-001: 19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries. The model is frozen. Run interfaces verify.
Verified the interface pass of interfaces-001: <N> registered files, and the 3 frozen records have their SHA-256.
```

## Call graph

`call-graph` is the command of the call graph (pass 4). No LLM takes part. The
command works only on a run with a frozen model. Thus no call graph exists
while the workers of passes 2 and 3 make the model. Each action of the command
makes the [check of the frozen model](#freeze-record):

- `call-graph start` makes it after check 4 and before check 5 of the
  [start checks](#attempts).
- `collect`, `finish` and `verify` make it after their checks of `start.json`
  and of the inventory, and before each other check.

A run without a published interface pass gets this sentence, and `start` makes
no attempt folder:

```text
The model of the run is not frozen: run interfaces finish.
```

`call-graph start` refuses `CHOOM_HIDE_PATHS`, because the call graph needs
each file of the snapshot. [`call-graph finish`](#publish-the-call-graph)
registers the call graph in `run.yaml`.

`call-graph collect` saves `call-graph.json` in its attempt.
The command reads each JavaScript and TypeScript file of the inventory with the
TypeScript type checker of the snapshot project. It does not read a file that is
not UTF-8 text or that is larger than 2 MiB: the type checker does not see such a
file, so an import of it does not resolve. `skipped` lists
[each file that the call graph did not read](#files-that-the-call-graph-did-not-read).

The record has four parts: the edges, the
[call sites of each file](#call-sites-and-coverage) with the
[call sites that the type checker cannot bind](#unbound-call-sites), the
[module names that do not resolve](#modules-that-do-not-resolve), and the
[links of the workspace members](#packages-of-the-snapshot).

Files with the same compiler settings are one group, and each group has its own
type checker. The settings of a file come from the settings record of Stage 1:
the first parsed configuration that selects the file, else the named Choom
parsing profile, else no settings. The type checker loads the TypeScript library
files from the copy that ts-morph keeps; `tool` has the SHA-256 of that module.

An edge goes from a use site in one file to a declaration in another file of the
snapshot. The type checker follows each import to the declaration: a renamed
import or export, a namespace import, a default import and a chain of
`export ... from` statements. These uses have no edge:

- a use of a declaration of the same file;
- a name that is a route and not a use: in an import, an `import =`, a JavaScript
  `require` that binds a name, an `export ... from`, an export list, and an
  `export default` or `export =` of an imported name;
- a use of a declaration outside the snapshot, such as a package or a library
  type;
- a use that the type checker cannot bind, such as a name of an import that does
  not resolve;
- a type in a JSDoc comment.

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `tool` | The type checker: its name, the versions of Node, ts-morph and its TypeScript, and the SHA-256 of each tool file that it loaded. |
| `groups` | One group for each set of compiler settings, in the order of the first file of each group. A group has its `id`, such as `compiler-1`, its `compilerSettingsRef` in the settings record or `null`, and its `files` in path order. The type checker of a group makes edges only from these files. It can read other files of the snapshot to resolve imports. |
| `edges` | The edges in the order of the caller paths, and in source order in a file. The record holds the first 100,000 edges. |
| `omittedEdges` | The number of edges after the first 100,000, which the record does not hold. |
| `coverage` | The call sites of each file of a group, in three classes. |
| `unbound`, `unboundCounts` | The call sites that the type checker cannot bind, and their number for each reason. |
| `unresolvedModules` | The module names that do not resolve to a file. |
| `packages` | The links of the workspace members, which the type checker finds by their names. |
| `skipped` | The files that the call graph did not read, each with its `path` and `reason`. |
| `limits` | What the call graph shows and does not show, in plain text. |

Each edge has these fields:

| Field | Value |
| --- | --- |
| `id` | `<attempt ID>-edge-<number>`, in the order of the record, from 1. |
| `group` | The ID of the group whose type checker made the edge. |
| `kind` | `call` for a call of a function, `new` for a `new` expression, `jsx` for a JSX element, `type` for a use in a type, and `value` for each other use. |
| `from` | The use site: its `path`, the top-level declaration that holds it (`symbol`), the nearest function or method with a name that holds it (`declaration`, such as `OrderService.place`), and the `start` and `end` of the name at the site. `symbol` is `null` at the top level of the module. `declaration` is `null` when no function or method with a name holds the site, such as in a callback without a name at the top level. |
| `to` | The declaration: its `path`, its top-level `symbol`, and its `member` or `null`. |
| `writtenPath` | The module name of the import that gives the caller the name, as the source writes it. `null` when no import of the caller file gives the name. |

A position has a `line` and a `column`, each from 1. `end` is the position after
the last character of the name.

An edge can go to a member of a declaration. `to.member` then names the member,
such as `save` for `InvoiceStore.save`. A member of a nested declaration has its
path, such as `Inner.run`. A member is a method, a property or an accessor of a
class, an interface, an enum, a namespace, an object literal or an object type.
`to.symbol` is the top-level declaration that holds the declaration of the
member. A class, an interface, an enum, a namespace, a type alias, a variable
and a property between them add their names to the path. A function adds no
name: a method `run` of an object that the function `makeLocal` returns has the
symbol `makeLocal` and the member `run`.

The use site of a member is its name in one of these forms:

- a member access, such as `store.save()` or `row.key`;
- an element access with a text literal, such as `store['save']`;
- a destructuring that takes the member from a value, such as
  `const { save } = store`.

The edge goes to the declaration of the member. For a value with an interface
type, it goes to the member of the interface. For an inherited member, it goes to
the class that declares the member. The kind is `call` when the member name is
the callee, `type` for a use in a type, and `value` for each other use. A member
of a namespace or an object can also have the kind `new` or `jsx`, such as in
`new Billing.Inner()` and `<ui.Button />`.

For a member of a value, such as `store.save()`, `writtenPath` is `null`, because
no import gives the member. For a member of an imported name, such as
`InvoiceStore.open()`, `writtenPath` is the module name of that import.

These member uses have no edge:

- a member of a declaration of the same file;
- a member that a package or a library file declares;
- a property of an object literal, such as `key` in `{ key: sku }`, and a JSX
  attribute;
- a member that the type checker cannot bind, such as a computed member;
- a member whose own name is computed and is not a text, such as `[KEY]() {}`;
- a member that no top-level declaration holds, such as
  `Legacy.prototype.save = ...` in JavaScript.

The first name of a qualified name in a type, such as `Billing` in
`let k: Billing.Inner`, has the kind `value`, as the references record of
Stage 4 of the six stages gave it.

This example is the second edge of the seeded repository of the tests. The
first edge comes from `src/legacy/exporter.ts`, which is first in path order:

```json
{
  "id": "call-graph-001-edge-2",
  "group": "compiler-1",
  "kind": "call",
  "from": {
    "path": "src/orders/orders.ts",
    "symbol": "OrderService",
    "declaration": "OrderService.place",
    "start": { "line": 7, "column": 21 },
    "end": { "line": 7, "column": 34 }
  },
  "to": { "path": "src/billing/invoice.ts", "symbol": "createInvoice", "member": null },
  "writtenPath": "../billing/index.js"
}
```

This example is the edge of `store.save(invoice)` in the same method:

```json
{
  "id": "call-graph-001-edge-5",
  "group": "compiler-1",
  "kind": "call",
  "from": {
    "path": "src/orders/orders.ts",
    "symbol": "OrderService",
    "declaration": "OrderService.place",
    "start": { "line": 10, "column": 17 },
    "end": { "line": 10, "column": 21 }
  },
  "to": { "path": "src/billing/invoice.ts", "symbol": "InvoiceStore", "member": "save" },
  "writtenPath": null
}
```

### Call sites and coverage

A call site is one of these forms:

- a call, such as `createInvoice(id, items)` or `store.save(invoice)`;
- a `new` expression;
- a tagged template;
- a decorator that is not a call, such as `@sealed`;
- a JSX element whose tag names a component. A tag such as `div` names an
  element of the host and is not a call site.

`super(...)` and a dynamic `import(...)` are not call sites. For `@Component()`,
the call is the call site.

The callee is the expression that the site calls, without parentheses, type
assertions and non-null assertions. `coverage` has one entry for each file of a
group, in the order of the paths. Each call site of the file is in one class:

| Field | The call sites that it counts |
| --- | --- |
| `bound` | The type checker binds the callee to a declaration of the snapshot: of another file or of the same file. A callee that is a function or a class in place, such as `(() => 1)()`, is also bound. |
| `outside` | The target is outside the snapshot. The type checker binds the callee to a declaration of a library file, such as `map` in `rows.map()`. Or the callee starts with a name of a package that the snapshot does not hold, such as `assert.ok()` after `import assert from 'node:assert/strict'`. Or the callee starts with a name that no file declares, such as `process.exit()` when the snapshot holds no types of the runtime. |
| `unbound` | The type checker cannot bind the callee, and the target can be in the snapshot. Each such site has a reason. |

`callSites` is the sum of the three numbers.

A `bound` call site whose declaration is in another file has an edge of the
kind `call`, `new` or `jsx`, when an edge can name that declaration. The class
comes from the callee only. A call through a local name, such as a parameter
that holds a callback, is `bound` to that name. The record does not show which
function the name holds.

This example is the entry of `src/plugins/plugins.ts` in the seeded repository
of the tests. The file has one call site, `handlers[name]()`:

```json
{ "path": "src/plugins/plugins.ts", "callSites": 1, "bound": 0, "outside": 0, "unbound": 1 }
```

### Unbound call sites

`unbound` lists the call sites that the type checker cannot bind, in the order
of the caller paths, and in source order in a file. Each site has one reason:

| Reason | The callee | Example |
| --- | --- | --- |
| `computed-member` | An element access whose argument is not a text literal. | `handlers[name]()` |
| `computed-callee` | The value of an expression that is not a name or a member. | `pick(kind)()` |
| `untyped-value` | A member of a value of the type `any` or `unknown`. | `data.run()` for `data: any` |
| `unresolved-type` | A member of a value whose type the type checker cannot resolve, such as a type of a package that the snapshot does not hold. | `client.connect()` for a `client` of the package `pg` |
| `unknown-member` | A member that the type of the value does not have. | `store.missing()` |
| `unresolved-import` | The callee starts with a name of an import that the type checker cannot resolve, and the module name that decides has the kind `relative`, `alias` or `snapshot-package`. The text below the table says which module name decides. | `load()` after `import { load } from './missing.js'` |

The first name of a callee is the name at the start of its path, such as
`assert` in `assert.ok()`. The path has member accesses and element accesses
with a text literal. Parentheses, type assertions and non-null assertions in the
path do not end it. Another expression ends the path, such as a call, a `new`
expression, `await` or an element access whose argument is not a text literal.
Then the callee has no first name. A callee such as `expect(value).toBe(1)` has
no first name, because a call comes before the member. When the snapshot does
not hold the package of `expect`, that site has the reason `unresolved-type`.

A name of an import can come through files of the snapshot that export it from
another module, such as `export { cn } from 'cn'`. The call graph follows that
chain of imports and exports, one step at a time, to the first module name that
the type checker cannot resolve. The kind of that module name, for the file that
writes it, decides the class: `relative`, `alias` and `snapshot-package` give
`unresolved-import`, and `external` gives `outside`. A name of a file of the
snapshot that is not JavaScript or TypeScript also gives `outside`.

When the chain has no such step, the module name that the caller writes decides.
An example is a name that a file gets through `export * from` a module that
does not resolve: the type checker cannot tell which module gives the name.
`writtenPath` is always the module name that the caller writes.

Each site has these fields:

| Field | Value |
| --- | --- |
| `id` | `<attempt ID>-unbound-<number>`, in the order of the record, from 1. |
| `group` | The ID of the group whose type checker read the site. |
| `kind` | What the site starts: `call`, `new` or `jsx`. |
| `reason` | One reason of the table above. |
| `from` | The site, with the fields of the `from` of an edge. `start` and `end` give the name of the member that the site calls, such as `run` in `data.run()`. Without such a name, they give the callee, such as `handlers[name]`. |
| `expression` | The first 200 code units of the text of the callee. |
| `writtenPath` | The module name of the import that gives the first name of the callee, as the source writes it, or `null`. |

The record holds the first 2,000 sites of each reason. `unboundCounts` has one
entry for each reason, in the order of the table: the `reason`, the number of
`sites`, and the number of sites that the record holds (`saved`). The sum of
`sites` equals the sum of `unbound` in `coverage`.

The list has call sites only. It does not list a read of a member of an untyped
value, such as `data.total`. It does not list a type that comes from an import
that does not resolve.

This example is the one unbound call site of the seeded repository:

```json
{
  "id": "call-graph-001-unbound-1",
  "group": "compiler-1",
  "kind": "call",
  "reason": "computed-member",
  "from": {
    "path": "src/plugins/plugins.ts",
    "symbol": "run",
    "declaration": "run",
    "start": { "line": 12, "column": 3 },
    "end": { "line": 12, "column": 17 }
  },
  "expression": "handlers[name]",
  "writtenPath": null
}
```

### Modules that do not resolve

`unresolvedModules` lists each module name that a file of a group loads and
that the compiler settings of the group do not resolve to a file. A load is one
of these:

- an import, an `export ... from` or an `import =`;
- an import type;
- a dynamic import with a literal name;
- a `require` call with a literal name in a JavaScript file.

The entries are in the order of the names. Each entry has the `name` as the
source writes it, the `kind`, and the number of `imports` that write the name.
When the compiler settings of two groups give one name two kinds, the name has
one entry for each kind. These entries are in the order of the kinds.

| Kind | The module name |
| --- | --- |
| `relative` | Starts with `./`, `../` or `/`. |
| `alias` | Matches a key of the `paths` option as TypeScript matches it, or starts with `#`. A key `*` alone matches each package name, so it does not make an alias. |
| `snapshot-package` | Names a package whose `package.json` is in the snapshot. The type checker did not find the package by this name: the package has no [link](#packages-of-the-snapshot), or its entry point names a file that the snapshot does not hold. The package name is the first part of the module name, or the first two parts when the name starts with `@`. |
| `external` | Another name: a package or a module of the runtime, such as `node:test`. The snapshot does not hold it. |

A name gets the first kind of the table that applies.

A use through a module of the first three kinds can be a use of a declaration
of the snapshot, and the call graph does not see that use. A call site that
starts with a name of such an import has the reason `unresolved-import`. A call
site that starts with a name of an `external` module is `outside`. When files of
the snapshot export the name from another module, the first module name on that
chain that does not resolve decides, with its kind for the file that writes it.
When the chain has no such step, such as for a name of `export * from` a module
that does not resolve, the module name that the caller writes decides.

A relative name or an alias that names a file of the snapshot that is not
JavaScript or TypeScript, such as `./theme.css`, is not listed. That file holds
no declaration, and a call site that starts with its name is `outside`.

### Packages of the snapshot

A snapshot holds no `node_modules` folder. So the call graph gives the type
checker a link for each workspace member, as a package manager does. Then an
import by the name of the package, such as `@shop/model`, resolves to the files
of the member.

A workspace member is a folder of the snapshot that has these two properties:

- The folder holds a `package.json` whose `name` is a text.
- The folder matches a workspace pattern. The patterns are the text entries of
  the `workspaces` field of a `package.json` (a list, or the `packages` list of
  an object). The text entries of the `packages` list of a
  `pnpm-workspace.yaml` are also patterns. A pattern is relative to the folder
  of the file that declares it, and `.` is that folder. picomatch matches the
  pattern without dot files. A `./` at the start and a `/` at the end do not
  change a pattern. A pattern that starts with `!` removes the folders that it
  matches, in any order of the patterns. A pattern that picomatch cannot read,
  such as an empty pattern, matches no folder.

A `package.json` that is not JSON, and a `pnpm-workspace.yaml` that is not YAML,
declare no workspace. A `package.json` or a `pnpm-workspace.yaml` in a
`node_modules` folder is part of an installed package. It declares no workspace,
and such a `package.json` is not a member. The call graph does not read a
`pnpm-workspace.yaml` in a `node_modules` folder.

The type checker finds a member by its name from each file in the folder of
the file that declares the workspace, and from each file below that folder. It
finds the member as through a link in the `node_modules` folder of that folder.
It then reads the `exports`, `types` and `main` fields of the `package.json` of
the member, as TypeScript does for a package in `node_modules`. The module
resolution of the compiler settings of the group applies. The files of the
member keep their snapshot paths, also when the settings set `preserveSymlinks`.
The type checker holds one file for one snapshot file, and an edge names
`packages/model/src/index.ts`.

`packages` lists the links, in the order of the names, then of `workspace`. Each
entry has the `name` of the package, the `path` of the folder of the member, and
`workspace`, the path of the file that declares the workspace. The `path` of the
root folder of the snapshot is `.`. When a `package.json` and a
`pnpm-workspace.yaml` of one folder give a member the same link, `packages`
lists the link for each file.

These packages get no link:

- two members with the same name that would get a link in one `node_modules`
  folder, such as two members of one workspace;
- two members in different folders with the same name and the same `version`.
  TypeScript takes the two members for one package. Then an import of one member
  can bind to the declarations of the other member;
- a member whose name is not of the form `name` or `@scope/name`, such as
  `../model`;
- a member whose link folder the snapshot holds, such as a `node_modules` folder
  that the capture did not exclude. The type checker then finds the package in
  that folder, as before;
- a package of the snapshot that is not a workspace member, such as an example
  project.

An entry point of a member can name a file that the snapshot does not hold,
such as build output in `dist`. Then the import does not resolve, and the
module name stays in `unresolvedModules` with the kind `snapshot-package`.

Only the call graph uses these links. The commands of the six stages did not.

### Files that the call graph did not read

`skipped` lists the files that the call graph did not read, in the order of the
paths. Each entry has the `path` and the `reason`: the file is not UTF-8 text,
or it is larger than 2 MiB. The list has four kinds of files:

- a JavaScript or TypeScript file of the inventory. The file is in no group.
- a `package.json` of the inventory. The call graph reads each `package.json`
  for its package name and its workspace.
- a `pnpm-workspace.yaml` of the inventory outside the `node_modules` folders.
  The call graph reads it for its workspace.
- another file that the type checker looks for or reads, such as a JSON module.

The call graph reads no other file. It checks a file one time, at the first
request for it.

The type checker does not see a skipped file. An import of it does not resolve.
A skipped `package.json` gives no module format, no package name and no
workspace. A skipped `pnpm-workspace.yaml` gives no workspace.

### Publish the call graph

`call-graph finish` publishes the call graph of the attempt. It takes no review
folder, because no LLM takes part. After the check of the frozen model, it
makes these checks before it writes `run.yaml`:

1. The attempt has `call-graph.json`.
2. The run has no published call graph, and `run.yaml` registers no file of the
   attempt.
3. `call-graph.json` is the call graph of the attempt. It is a regular file
   with a JSON record that has `formatVersion: 1`, the attempt ID and the
   snapshot ID of the attempt, the list `edges` and the count `omittedEdges`.
   A count is a whole number of zero or more. `finish` reads no other field.

`finish` saves no file in the attempt folder. It writes `run.yaml` with the
rules of [the run manifest of a pass run](#the-run-manifest-of-a-pass-run): the
files of the attempt in `artifacts`, `callGraph: complete` in `progress`, and
the entry `callGraph` in `passes` with the attempt and the artifact ID of
`call-graph.json`. After `finish`, the attempt is closed: `collect` refuses
it. The comparison (pass 5) finds the call graph of the run in
`passes.callGraph`, and it reads the bytes that have the registered SHA-256.

A run has one published call graph. `call-graph start` and `collect` do not
refuse a new attempt in a run that has one, but `finish` refuses to publish a
second call graph.

`call-graph verify` checks a published call graph and writes nothing. After the
check of the frozen model, it makes these checks:

1. `run.yaml` has `callGraph: complete` in `progress`, and `passes.callGraph`
   names this attempt and its call graph.
2. Each file of the attempt folder is registered in `run.yaml`, and each
   registered file of the attempt has its SHA-256.
3. The saved `call-graph.json` is the call graph of the attempt, as in check 3
   of `finish`.

`verify` does not make the call graph again. It shows that the saved record
did not change after `finish`. It does not show that the tool makes the same
record from the snapshot.

`finish` and `verify` each print one line. The first line has the number of
edges that the record holds. For the seeded repository of the tests:

```text
Published the call graph of call-graph-001: 16 edges. Run call-graph verify.
Verified the call graph of call-graph-001: 2 registered files, and the 3 frozen records have their SHA-256.
```

## Comparison

`comparison` is the command of the comparison (pass 5). `comparison collect` is
a tool: no LLM takes part. It compares each edge of the call graph of the run
with the frozen model, and it saves `comparison.json` in its attempt. A worker
then explains each leak group, and `comparison finish` publishes the
comparison with the explanations. The [leak review](#leak-review) describes
these actions.

`comparison start` makes the attempt, as each pass command does. After check 4
and before check 5 of the [start checks](#attempts), it makes two more checks,
in this order:

1. The [check of the frozen model](#freeze-record) finds no difference.
2. `run.yaml` names a published call graph: `progress` has
   `callGraph: complete`, and `passes` has the entry `callGraph`.

A run without a published call graph gets this sentence, and `start` makes no
attempt folder:

```text
Run call-graph finish before comparison start: run.yaml names no published call graph.
```

`comparison start` refuses `CHOOM_HIDE_PATHS`. The attempt hides the files that
the component pass hid: when the component model has the field `hidden`,
`start.json` gets a copy of it, as in the interface pass. `comparison collect`
reads no file of the snapshot, so the hidden paths do not change
`comparison.json`.

`comparison collect` makes the two checks again, after its checks of
`start.json` and of the inventory and before each other check. Then it refuses
a published attempt, and an attempt that has one of the three records of
`collect`: `comparison.json`, and the review list and the prompt of the
[leak review](#the-review-list). For the comparison record it reads five
records, each with the SHA-256 that `run.yaml` registers: the freeze record,
the component model, the interface model, the call graph and the
[scope list](#component-scope) of the attempt of the component pass. The
comparison record does not need the surface inventory: the interface model
gives each member of the inventory its class. A record that does not have the
form that the comparison reads stops the action with one sentence:

```text
The record interfaces-001-file@interface-model.json is not an interface model of the component model components-001-file@component-model.json.
The record call-graph-001-file@call-graph.json is not a call graph of the snapshot snapshot-001.
```

The first sentence is also for an interface model that gives a member to a
component that does not own the file of the member. The comparison reads the
interface model with these rules: the record has only the fields of the
contract, the entry of each member exists and has the class of the member, and
that entry names the member when its `inherited` is `false`. No entry names a
member whose `inherited` is `true`. A call graph has the format version, the
attempt of `passes.callGraph`, the snapshot of the run, edges with the fields
of the contract, the count `omittedEdges`, and the call sites of each file in
`coverage`, whose `callSites` is the sum of the three classes. The scope list
has the sentence of the interface pass:

```text
The record components-001-file@scope.json is not the scope list of the attempt components-001.
```

`collect` reads the component model as the interface pass reads it. A
`run.yaml` whose `progress` does not have `components: complete` gets the
sentence of the interface pass with the name of this command:

```text
Run components finish before comparison collect: run.yaml names no published component pass.
```

For the [split evidence](#split-evidence), each split candidate of the
component model must also have a `component`, and two or more parts, each with
a `name` and a list of `paths`. Else `collect` refuses with this sentence:

```text
The record components-001-file@component-model.json is not a component model of the snapshot snapshot-001.
```

### The class of an edge

The component model gives each JavaScript and TypeScript file its owner: a
component, or no owner. A file that the component model does not list has no
owner. The tool puts each edge of the call graph in the first class of this
table whose rule applies:

| Class | Rule |
| --- | --- |
| Unowned use | The caller file or the target file has no owner. |
| Use in one component | The two files have the same owner. |
| Use of a public member | The class of the named member is `public`. |
| Leak | The class of the named member is `internal`. |
| Unclassified use | The class of the named member is `unknown`, or the edge has no named member. |

A leak is a leak against the proposed interface of a worker. It is not a rule
violation.

The record lists each edge that is not a use in one component: a site of a
leak group, of a use group or of an unclassified group, or an unowned site.

The target of an edge has the form of a member ID: `<path>#<symbol>`, and the
member after a dot, such as `src/billing/invoice.ts#Row.key`. The **named
member** of an edge is the member that an entry of the classification names
for this target. The tool finds it in two steps:

1. The member of the interface model with the ID of the target. Without one,
   the nearest member of the interface model that holds the target: `A.b.c` is
   held by `A.b` and by `A`. Without one, the edge has no named member.
2. That member when its `inherited` is `false`. Else the nearest member that
   holds it and whose `inherited` is `false`.

A use of the field `key` of the internal type `Row` thus has the named member
`Row`, and the class and the entry of `Row`.

### The role of a file

The scope list of the component pass gives each JavaScript and TypeScript file
its Stage 1 roles. The comparison gives a file one of three roles, the first
of this table whose rule applies:

| Role | Rule |
| --- | --- |
| `test` | The scope list gives the file the Stage 1 role `tests`. |
| `production` | The file is a production source file of the scope list: its `noteRequired` is `true`. |
| `other` | Each other file, such as a generated file or a configuration file, and a file that the scope list does not have. |

The role of the caller file is the **caller role** of an edge. A file without
a Stage 1 role is a production source file in the scope list, so its role is
`production`.

### Groups and leaky components

A **leak group** has the leaks with the same target component, the same named
member, the same caller component and the same caller role. A **use group**
has the uses of a public member with the same four values. A leak from a test
file is thus in another group than a leak from production code. Each group has
these fields:

| Field | Value |
| --- | --- |
| `id` | `<attempt ID>-leak-<number>` or `<attempt ID>-use-<number>`, in the order of the list, from 1. |
| `component` | The ID of the component that owns the named member. |
| `member`, `entry` | The ID of the named member, and the number of the entry of the classification that names it. |
| `callerComponent`, `callerRole` | The ID of the component that owns the caller files, and their role. |
| `sites` | One site for each edge of the group, in the order of the edges of the call graph. |

A site has the `edgeRef` (the ID of the edge in the call graph), the `kind` and
the `from` of the edge, the `target` (the ID of the target of the edge) and the
`writtenPath` of the edge. A use of a public member through an implementation
file is not a leak. The use group has the site with its written path, such as
`../billing/invoice.js`. A site with the kind `type` is a use in a type. It is
a leak when the named member is internal, and the counts give the number of
such sites apart.

The groups of each list are in the order of the target components in the
component model, then of the named members in the interface model, then of the
caller components in the component model, then of the caller roles
`production`, `test` and `other`.

A component is **leaky** when one or more leak groups with the caller role
`production` name one of its members. `leakyComponents` has the IDs of the
leaky components, in the order of the component model. A leak group from test
code or from other code does not make a component leaky.

This example is the leak group of `formatLine` in the seeded repository of the
tests:

```json
{
  "id": "comparison-001-leak-2",
  "component": "billing",
  "member": "src/billing/invoice.ts#formatLine",
  "entry": 2,
  "callerComponent": "orders",
  "callerRole": "production",
  "sites": [
    {
      "edgeRef": "call-graph-001-edge-3",
      "kind": "call",
      "from": {
        "path": "src/orders/orders.ts",
        "symbol": "OrderService",
        "declaration": "OrderService.place",
        "start": { "line": 8, "column": 19 },
        "end": { "line": 8, "column": 29 }
      },
      "target": "src/billing/invoice.ts#formatLine",
      "writtenPath": "../billing/index.js"
    }
  ]
}
```

### Unclassified and unowned uses

The leak list has only the uses that the call graph bound, whose two files
have an owner, and whose named member has the class `internal`. The record
shows what the leak list does not have.

An **unclassified group** has the unclassified uses with the same target
component, the same declaration, the same caller component and the same caller
role. It has the fields of a leak group, and a `reason`:

| Reason | Rule | `member`, `entry` |
| --- | --- | --- |
| `unknown-class` | The classification gives the named member the class `unknown`. | The named member and its entry. |
| `test-file` | The target file has the role `test`. The surface inventory has no member of such a file. | The top-level declaration of the target, `<path>#<symbol>`, and `null`. |
| `no-member` | No member of the interface model is or holds the target. | The top-level declaration of the target, and `null`. |

The ID of an unclassified group is `<attempt ID>-unclassified-<number>`. The
groups are in the order of the target components in the component model, then
of the member IDs as text, then of the caller components, then of the caller
roles.

`unownedSites` has one site for each unowned use, in the order of the edges of
the call graph. An unowned site has the fields of a site and these fields:

| Field | Value |
| --- | --- |
| `callerComponent`, `callerRole` | The owner of the caller file, or `null`, and the role of the file. |
| `component`, `targetRole` | The owner of the target file, or `null`, and the role of the file. |
| `class` | The class of the named member of the target, when the target file has an owner and the edge has a named member. Else `null`. With the class `internal`, the use is a leak when the caller file gets another owner. |

`unownedFiles` has one entry for each file without an owner that is an end of
an unowned use, in the order of the paths:

| Field | Value |
| --- | --- |
| `path` | The snapshot path of the file. |
| `reason` | The reason of the component model for a file without an owner. `null` for a file that the component model does not list. |
| `role` | The role of the file. |
| `usesOut`, `internalUsesOut` | The number of unowned uses whose caller file is this file, and the number of them whose `class` is `internal`. |
| `usesIn`, `callerComponents` | The number of unowned uses whose target file is this file, and the IDs of the components that own their caller files, in the order of the component model. |

An edge between two files without an owner is one unowned site, and it counts
in the entry of each of the two files.

### Split evidence

A split candidate of the component model is a mark of the worker of pass 2,
from reading only. `splitEvidence` has the edges of the call graph for each
split candidate, in the order of the list `splitCandidates` of the component
model. The numbers are evidence for the candidate or against it. They decide
nothing.

The files of a part are the files of the component model that the path
selectors of the part select. Each of them is a file of the component. A file
of the component that no part selects is in the rest.

| Field | Value |
| --- | --- |
| `component` | The ID of the component of the split candidate. |
| `parts` | The parts of the candidate, in its order. |
| `restFiles` | The number of files of the component that are in no part. |

A part has these fields:

| Field | Value |
| --- | --- |
| `name` | The name of the part in the split candidate. |
| `files` | The files of the part, in the order of the paths. |
| `internalEdges` | The edges between two files of the part. |
| `toParts` | For each other part, in the order of the parts: its name (`part`) and the number of `edges` from a file of this part to a file of that part. |
| `toRest`, `fromRest` | The edges from a file of this part to a file of the rest, and the edges in the other direction. |
| `users` | Each other component whose production files use a file of this part, with the number of `edges`, in the order of the component model. |
| `otherUses` | The edges to a file of this part from a file of another component with the role `test` or `other`. |
| `unownedUses` | The edges to a file of this part from a file without an owner. |

Each edge whose target file is in a part counts one time, in one of these
fields. An edge of each kind counts, also a use in a type. For Reporting in
the seeded repository of the tests, the part PDF rendering has one user,
Orders, with one edge. The part email delivery has no user, and no edge goes
from one part to the other.

The call graph has no edge for the start of a process. A file that other code
starts only as a command has no edge that goes to it. For a part of such
files, each number can be zero. That zero shows a limit of the call graph. It
is not evidence that the part needs no other part.

### The comparison record

`comparison.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `inputs` | The five records that the comparison read, in this order: `model-freeze`, `component-model`, `interface-model`, `call-graph` and `scope-list`. Each has its `kind`, its `ref` (the artifact ID in `run.yaml`) and the `sha256` of the bytes that the comparison read. |
| `edges` | The number of edges in each class: `sameOwner`, `publicUses`, `leaks`, `unclassified` and `unowned`. `total` is the number of edges of the call graph record, and the five classes together have `total` edges. `omitted` is the number of edges that the call graph record does not hold. The comparison did not read them. |
| `callSites` | The number of call sites in `coverage` of the call graph record (`total`), and the number of them that the type checker did not bind (`unbound`). The comparison cannot compare an unbound call site. |
| `leaks`, `uses` | The totals of the leak groups and of the use groups for each caller role: `production`, `test` and `other`. Each has the number of `groups`, the number of their `sites`, and `typeSites`, the number of those sites with the kind `type`. |
| `leakGroups`, `useGroups` | The leak groups and the use groups. |
| `unclassifiedGroups`, `unownedSites`, `unownedFiles` | The unclassified uses and the unowned uses. |
| `leakyComponents` | The IDs of the leaky components. |
| `components` | The summary of each component of the component model, in its order. |
| `splitEvidence` | The [split evidence](#split-evidence) of each split candidate. |
| `limits` | What the comparison shows and does not show, in plain text. |

The summary of a component has these fields:

| Field | Value |
| --- | --- |
| `id` | The ID of the component. |
| `leaksIn` | The leak groups whose named member the component owns, for each caller role: the number of `groups`, of their `sites`, and of the sites with the kind `type`. |
| `leaksOut` | The leak groups whose caller files the component owns, for each caller role. |
| `usesIn` | The use groups whose named member the component owns, for each caller role. |
| `publicMembers` | The number of members of the component that an entry of the classification names with the class `public`. |
| `unusedPublicMembers` | The IDs of those members that no site of a use group with the caller role `production` uses, in the order of the interface model. A site uses a member when its target is the member or a member that it holds. A use in the component, a use from a file without an owner, and a use from test code or from other code do not count. |
| `callSites` | The call sites of the files that the component owns, and those that the type checker did not bind. A leak through an unbound call site is not in the leak list. |

`collect` prints four lines for the comparison record, and then the two lines
of the [review list and the prompt](#the-review-list). For the seeded
repository of the tests, when the Stage 1 review gives the folder `test` the
role `tests`, the four lines are these:

```text
Saved evidence/comparison-001/comparison.json with 16 edges: 5 leaks in 3 leak groups, 8 uses of public members in 6 use groups, 2 uses in one component, 0 unclassified uses and 1 unowned use.
Leaks by caller role: production 4, test 1, other 0. Leaks of the kind type: 1. Leaky components: 1 of 4.
Not compared: 1 of 30 call sites that the call graph did not bind, and 0 edges that the call graph record omits.
Split candidates: 1. Candidates without an edge between their parts: 1.
```

The second line has the sites of the leak groups of each caller role, and the
sites with the kind `type` of all caller roles together. The third line has
the singular for one call site and for one edge, such as `0 of 1 call site`.
The fourth line has the number of split candidates of the component model,
and the number of them whose parts have no edge to another part.

## Leak review

The leak review is the second part of pass 5. A worker explains each leak
group of the comparison record. `comparison finish` then publishes the
comparison of the run with these explanations. The worker works after the
freeze of the model: it can read the call graph and the comparison record,
and it changes no record of the model. The tool makes a proposal from a
selection of the worker. Each proposal stays in the record of the review.

Each action of the leak review first makes the two checks of
[`comparison start`](#comparison): the check of the frozen model, and the
check that `run.yaml` names a published call graph. As `collect` does, it
makes them after its checks of `start.json` and of the inventory, and before
each other check.

### The review list

`comparison collect` also saves `leak-groups.json`, the review list, and
`review-prompt.md`, the [prompt of the worker](#leak-review-prompt). It makes
the three records before it saves a file, so a refusal saves no file.

The review list has each leak group of `comparison.json`, in its order, with
what the worker must read. `collect` makes it from the comparison record and
from two records of the frozen model, each with the SHA-256 of the freeze
record. The interface model gives the reason of a class. The surface
inventory gives the declarations of a member.

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `groups` | One entry for each leak group of the comparison record. |
| `limits` | What the review list shows and does not show, in plain text. |

A group of the review list has these fields:

| Field | Value |
| --- | --- |
| `id`, `component`, `member`, `entry`, `callerComponent`, `callerRole` | The fields of the leak group in the comparison record. |
| `path`, `declarations` | The file of the member, and each declaration of the member in the surface inventory: its `kind`, its `lines` and its `signature`. |
| `reason` | The reason of the entry of the classification that gives the member the class `internal`. |
| `sites` | One entry for each site of the leak group, in its order: the `path` of the caller file, the `line` where the use starts, the `declaration` that holds the site, or `null`, and the `kind` of the edge. |

The named member of a leak group has its own entry in the classification, so
it is a member of the surface inventory. A surface inventory that does not
have the member stops `collect` with this sentence:

```text
The record interfaces-001-file@surface.json is not the surface inventory of the interface model interfaces-001-file@interface-model.json.
```

`collect` gives the same sentence for a member without a declaration or with
a declaration without a kind, and for a record that is not a surface
inventory of the attempt of the interface pass, with its members in files
that the attempt does not hide. An interface model whose entry of a leak
group has no reason gets the sentence of the interface model of the
[comparison](#comparison).

This example is the group of `formatLine` in the review list of the seeded
repository of the tests:

```json
{
  "id": "comparison-001-leak-2",
  "component": "billing",
  "member": "src/billing/invoice.ts#formatLine",
  "path": "src/billing/invoice.ts",
  "declarations": [
    { "kind": "function", "lines": [26, 28], "signature": "formatLine(row: Row): string" }
  ],
  "entry": 2,
  "reason": "These members show the format of a stored row, which the invoice store hides.",
  "callerComponent": "orders",
  "callerRole": "production",
  "sites": [
    { "path": "src/orders/orders.ts", "line": 8, "declaration": "OrderService.place", "kind": "call" }
  ]
}
```

After the four lines of the comparison record, `collect` prints one line for
the review list and one line for the prompt. For the seeded repository of the
tests, with `<N>` for the number of bytes:

```text
Saved evidence/comparison-001/leak-groups.json with 3 leak groups: 2 from production code, 1 from test code and 0 from other code.
Saved evidence/comparison-001/review-prompt.md with <N> bytes.
```

The first line has the singular for one leak group: `with 1 leak group`.

### Leak review prompt

`review-prompt.md` of the attempt of the comparison is the prompt of the
worker of the leak review. It is Markdown in UTF-8 with line feeds, and it is
at most 8 KiB. The same run, attempt and records give the same bytes.

The prompt has these parts, in this order:

| Part | Contents |
| --- | --- |
| Heading | The run ID, the snapshot ID and the attempt ID, and the task in one sentence. |
| What a leak group is | The frozen model, the comparison, and the definition of a leak group. A leak is a use against the interface that a worker proposed. It is not a rule violation. |
| Method | Five steps for each leak group: read each declaration of the member and the reason of its class; read the use sites; read the purpose of the two components and the interface of the component that owns the member; read the notes of the caller files and of the file of the member, and ask if each file is in the correct component (ticket L7); select one of the four selections. Then six rules for cases that the steps do not decide. |
| Evidence | The worker decides from the code of the member, the code of the use sites, and the purposes, the notes and the interfaces of the model. The worker can search for the other users of a member. The worker changes no record of the model and writes no new model. |
| Records and commands | The attempt folder, the review list with the number of its leak groups for each caller role, the comparison record, the paths in the run of the component model, of the interface model and of the call graph, the read records, the search records, the three command lines, and the folder of the record paths that the commands print. In an attempt that hides files, one paragraph between the search records and the command lines gives the number of [hidden files](#hidden-paths). |
| Rules | How the worker reads, and what the worker does not run or use. |
| Packet | One example of the [leak review packet](#leak-review-packet), and its rules. |

The four selections are these:

| Selection | Meaning | The explanation gives |
| --- | --- | --- |
| `leak` | The caller depends on an implementation detail. | The detail, and what the caller needs from it. When a public member gives the caller the same thing, the worker reads it and names it in `publicMember` (ticket L7). |
| `interface-too-narrow` | The member belongs in the public list. | The behavior in the purpose of the component that the member gives to another component, and each internal type in the signature of the member (ticket L7). |
| `wrong-owner` | The caller files of the group, or the file of the member, belong to the other component of the group. | Which files, and why. |
| `unclear` | The worker cannot decide. | The evidence that is missing. |

The six rules of the method are these:

| Case | Rule |
| --- | --- |
| A component uses the member, or many components use it | A use shows what the caller needs. It does not show that the member is the correct way to give it. A use alone is not a reason for `interface-too-narrow`. |
| The member hides how the component does its work | `interface-too-narrow`: the component can change its implementation, and the caller stays correct. |
| The member shows how the component does its work, such as a storage format, an intermediate step or a helper of one algorithm | `leak`: a change of the implementation can break the caller. |
| The caller files do the work of the component that owns the member, or the file of the member does the work of the caller component | `wrong-owner`. The selection is for whole files, and not for a part of a file (ticket L7). A test file that checks two components gets `wrong-owner` only when each use of the file goes to the other component (ticket D2). |
| Two or more groups of one member | Their selections agree: not `leak` for one group and `interface-too-narrow` for another. |
| A group from test code or from other code | It goes in `notExplained` with the reason. The worker explains it when its member also has a group from production code, or when the manager asks (ticket L7). Each group from production code gets an explanation. |

The last rule is a rule of the prompt, and the check of the packet does not
make it. A manager can decide that the workers explain only a part of the
leak groups, or each group from test code. The leak review then counts the
groups without an explanation.

Evaluation E6 gave the changes of ticket L7. Its worker did not ask for the
owner of a caller file, and it explained each group from test code because no
text gave a preference.

This example is an excerpt of `review-prompt.md` of the attempt of the
comparison of the seeded repository of the tests: its first 15 lines.

```text
# Leak review

Run: run-check
Snapshot: snapshot-check
Attempt: comparison-001

Explain each leak group of the comparison.

## What a leak group is

The model of this run is frozen: the components, the owner of each file and
the class of each member. A tool then compared each edge of the call graph
with the model. A leak group is one member with the class internal, and one
other component that uses it. A leak is a use against the interface that a
worker proposed. It is not a rule violation.
```

The prompt names the records by their paths in the run. It contains no path
of the computer that made the run. Its command lines name the tool checkout
as `$CHOOM_TOOLS`.

The worker reads source with `comparison read PATH [FIRST LAST]` and searches
text with `comparison search TEXT [--pattern]`. The two actions save
[read records](#read-records) and [search records](#search-records) in the
attempt of the comparison, as the actions of the component pass do. The
attempt hides the files that the component pass hid. No leak group names a
hidden file, because a hidden file has no owner.

### Leak review packet

The worker of the leak review writes its result as one YAML file, the leak
review packet. `comparison check PACKET [--all]` reads the file at the path
`PACKET` and checks it. The action saves nothing. The rules of the path and of
the file are those of the [interface packet](#interface-packet). The action
needs an attempt that has `comparison.json` and `leak-groups.json`.

| Field | Value |
| --- | --- |
| `formatVersion` | `1`. |
| `attemptId`, `snapshotRef` | The attempt ID and the snapshot ID of the attempt. |
| `explanations` | One entry for each leak group that the worker explains. The list can be empty. |
| `notExplained` | Optional. The leak groups that the worker does not explain. An entry has its `groups`, 1 to 1,000 IDs of leak groups, and its `reason`. |

An entry of `explanations` has these fields:

| Field | Value |
| --- | --- |
| `group` | The ID of a leak group of the review list. |
| `selection` | `leak`, `interface-too-narrow`, `wrong-owner` or `unclear`. |
| `explanation` | Why the group has this selection. |
| `owner` | Only with the selection `wrong-owner`. `caller`: the caller files of the group belong to the component of the member. `member`: the file of the member belongs to the caller component. |
| `publicMember` | Optional, and only with the selection `leak` (ticket L7). The ID of a member with the class `public` that gives the caller the same thing. |
| `readRefs` | One or more read references. An entry can cite more read records than the check asks for. |
| `searchRefs` | Optional (ticket L7). One or more search references. |

**Read references.** A read reference is the `id` of a
[read record](#read-records) of the attempt of the comparison, such as
`comparison-001-read-002`. A packet can cite a read record and a search record
of its attempt, and no other record. The read records that an entry cites hold
each line of each declaration of the member of its group, and the line of one
or more sites of the group: the worker read the member and a use. Two or more read records of one file can hold the lines of
one declaration together.

**Search references.** A search reference is the `id` of a
[search record](#search-records) of the attempt of the comparison, such as
`comparison-001-search-001`. The worker cites a search that its explanation
uses, such as a search for the other users of the member.

**The public member.** A leak explanation can name one public member: the
caller can use it in place of the internal member. It is a member of the
interface model with the class `public`, in each component. The check
compares the ID and the class. It does not ask for a read record of that
member, and it does not show that the member gives the caller the same thing.

**Limits.** The packet is at most 4 MiB of UTF-8 text. A text has 1 to 2,000
characters. The packet has only the fields of this section.

This example is `packet.yaml` of the attempt of the comparison of the seeded
repository of the tests. The packet explains the two groups from production
code. The group from test code is in `notExplained`:

```yaml
formatVersion: 1
attemptId: comparison-001
snapshotRef: snapshot-check
explanations:
  - group: comparison-001-leak-1
    selection: leak
    explanation: The function refund reads the fields key and value of a stored row.
      The row is the storage format of the invoice store. Orders needs the items
      of a saved invoice, and the public type Item gives them.
    publicMember: src/billing/invoice.ts#Item
    readRefs:
      - comparison-001-read-001
      - comparison-001-read-002
  - group: comparison-001-leak-2
    selection: interface-too-narrow
    explanation: Orders needs the text of one line for a receipt, and Billing owns
      the format of that text. The member belongs in the public list, with a
      parameter that does not name the stored row.
    readRefs:
      - comparison-001-read-001
      - comparison-001-read-003
    searchRefs:
      - comparison-001-search-001
notExplained:
  - groups:
      - comparison-001-leak-3
    reason: The group is from test code. A test of Orders reads the stored rows to
      check the store.
```

### The checks of the leak review packet

`comparison check` reads the review list from `leak-groups.json` of the
attempt, the read records from the `read-NNN.json` files and the search
records from the `search-NNN.json` files of the attempt, and the interface
model of the frozen model.
It refuses an attempt whose `leak-groups.json` is not the review list of the
attempt: a record with the fields of the contract, the attempt ID and the
snapshot ID of the attempt, and leak groups with an ID each. It also refuses
an attempt whose `read-NNN.json` is not a read record of the attempt, or
whose `search-NNN.json` is not a search record of the attempt. A search
record of the attempt has the fields of the contract and the ID of its file
name. Its attempt ID and its snapshot ID are those of the attempt. Each of its
matches is in a file of the inventory with its SHA-256 there, and in no file
that the attempt hides. The action reads the interface model with the
component model, as `collect` does. It does not read the call graph. It makes
these checks:

1. The file is a YAML mapping with the fields and the limits above. Its
   `attemptId` and `snapshotRef` are those of the attempt.
2. Each group that the packet names is a leak group of the review list. A
   leak group is in one entry of the packet at most, one time.
3. Each leak group of the review list is in an entry of `explanations` or of
   `notExplained`.
4. An entry with the selection `wrong-owner` has an `owner`. Each other entry
   of `explanations` has no `owner`.
5. Each read reference names a read record of the attempt.
6. The read records that an entry of `explanations` cites hold each line of
   each declaration of the member of its group.
7. The read records that an entry of `explanations` cites hold the line of
   one or more sites of its group.
8. The entries of the groups of one member do not have both the selection
   `leak` and the selection `interface-too-narrow`.
9. Only an entry with the selection `leak` has a `publicMember`. It names a
   member of the interface model that has the class `public`.
10. Each search reference names a search record of the attempt.

The action prints the problems as [`components check`](#the-checks-of-the-packet)
does: one sentence for each problem, at most 20 problems and then the number
of the others, or each problem with the option `--all`. The exit code is 1.
The problems are in the order of the checks, and in the order of the packet in
a check. In the order of the packet, each entry of `explanations` is before
each entry of `notExplained`. The problems of check 3 are in the order of the
review list. These are the sentences of checks 2 to 10:

```text
The entry 2 of explanations names comparison-001-leak-9, which is not a leak group of this attempt.
The entry 1 of notExplained names comparison-001-leak-9, which is not a leak group of this attempt.
The leak group comparison-001-leak-2 is in two entries of the packet: the entry 2 of explanations and the entry 1 of notExplained.
The entry 1 of notExplained names comparison-001-leak-3 two times.
The leak group comparison-001-leak-2 has no explanation, and no entry of notExplained names it.
The entry 1 of explanations has the selection wrong-owner and no owner.
The entry 2 of explanations has the selection interface-too-narrow, and it has an owner.
The entry 2 of explanations cites comparison-001-read-009, which is not a read record of this attempt.
The entry 2 of explanations explains comparison-001-leak-2, and its read records do not hold the lines 26 to 28 of src/billing/invoice.ts.
The entry 2 of explanations explains comparison-001-leak-2, and its read records hold no site of the group.
The member src/billing/invoice.ts#Row has the selection leak in the entry 1 of explanations and the selection interface-too-narrow in the entry 3 of explanations.
The entry 2 of explanations has the selection interface-too-narrow, and it has a publicMember.
The entry 1 of explanations names the public member src/billing/invoice.ts#nothing, which is not a member of the interface model.
The entry 1 of explanations names the public member src/billing/invoice.ts#formatLine, which has the class internal.
The entry 2 of explanations cites comparison-001-search-009, which is not a search record of this attempt.
```

A problem of the form of check 1 has the sentences of the component packet,
such as `The field explanation of the entry 2 of explanations must be a text
of 1 to 2,000 characters. It has 2,350 characters.` The form has these
sentences for the new fields: `selection` "must be leak, interface-too-narrow,
wrong-owner or unclear", `owner` "must be caller or member", and `groups`
"must be a list of 1 to 1,000 texts of 1 to 2,000 characters". `publicMember`
is a text, and `searchRefs` is a list of one or more texts, with the
sentences of those forms.

These rules decide the cases that the checks leave open:

- A leak group in three or more entries gets one sentence that names each
  entry: `is in 3 entries of the packet:` and then the entries. The problem
  belongs to the second of these entries.
- A leak group in two entries is a problem of check 2. For check 3, the group
  is in an entry.
- For check 4, an entry has an owner when it has the field `owner`, also with
  a value that breaks the form. An entry whose `selection` breaks the form
  takes no part in check 4.
- Checks 6, 7 and 8 do not read an entry whose `group` is not a leak group of
  the review list. Checks 6 and 7 do not read an entry whose `readRefs`
  breaks the form.
- For checks 6 and 7, a read reference that is a problem of check 5 holds no
  line.
- Check 8 gives one sentence for each member: it names the first entry with
  the selection `leak` and the first entry with the selection
  `interface-too-narrow`. The problem belongs to the later of the two
  entries.
- For check 9, an entry has a `publicMember` when it has the field, also with
  a value that breaks the form. An entry whose `selection` breaks the form
  takes no part in the first rule of the check. The check reads the class
  only for an entry with the selection `leak` whose value has its form. A
  member with the class `unknown` gets the sentence with that class.
- Check 10 gives one sentence for each search reference of an entry that is
  not a search record, one time for each entry, in the order of the list. It
  does not read an entry whose `searchRefs` breaks the form.

When the packet has no problem, the action prints one line with the number of
leak groups of each selection. The exit code is 0. For the reviewed packet of
the seeded repository:

```text
The packet has no problem: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained.
```

### Publish the comparison

`comparison finish FOLDER` publishes the comparison of the run with its leak
review. `FOLDER` is the absolute path of the review folder, which is outside
the run folder. The review folder has the three files of the
[review folder of the component pass](#component-model): `packet.yaml` with
the [leak review packet](#leak-review-packet), `llm-response.md` and
`llm-call.yaml`, with the same rules.

`finish` makes these checks before it writes a file:

1. The attempt has `comparison.json`, `leak-groups.json` and
   `review-prompt.md`.
2. The run has no published comparison.
3. The comparison record and the review list that the tool makes again, as
   `collect` does, have the bytes of the saved files. Thus no record that the
   comparison read changed after `collect`.
4. The packet has no problem. For a packet with problems, `finish` prints the
   problems as `comparison check` does without an option.
5. The response and the call record follow their rules.

A saved record with other bytes stops `finish` with one of these sentences:

```text
The file evidence/comparison-001/comparison.json is not the comparison record that comparison collect makes from the records of the run.
The file evidence/comparison-001/leak-groups.json is not the review list that comparison collect makes from the records of the run.
```

`finish` then saves four files in the attempt folder: the three files of the
review folder, with their bytes, and `leak-review.json`. It writes `run.yaml`
last, as the marker of the publication, with the rules of
[the run manifest of a pass run](#the-run-manifest-of-a-pass-run): the files of
the attempt in `artifacts`, `comparison: complete` in `progress`, and the entry
`comparison` in `passes` with the attempt and the artifact ID of
`leak-review.json`. After `finish`, the attempt is closed: `collect`, `read`
and `search` refuse it.

A run has one published comparison. `comparison start` and `collect` do not
refuse a new attempt in a run that has one, but `finish` refuses to publish a
second comparison.

`finish` changes no record of the model. A member with a proposal still has
the class `internal` in the interface model, and a file with a proposal still
has its owner in the component model.

`leak-review.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `packetRef`, `comparisonRef`, `listRef` | The artifact IDs in `run.yaml` of the saved packet, of the comparison record and of the review list of the attempt. |
| `groups` | One entry for each leak group of the comparison record, in its order. |
| `proposals` | The proposals that the tool makes from the selections. |
| `counts` | For each caller role (`production`, `test` and `other`), the number of leak groups of each selection: `leak`, `interfaceTooNarrow`, `wrongOwner`, `unclear` and `notExplained`. |
| `limits` | What the leak review shows and does not show, in plain text. |

A group of the leak review has these fields:

| Field | Value |
| --- | --- |
| `group` | The ID of the leak group in the comparison record. |
| `component`, `member`, `callerComponent`, `callerRole` | The fields of the leak group. |
| `sites` | The number of sites of the leak group. |
| `selection` | The selection of the packet. `not-explained` for a group that an entry of `notExplained` names. |
| `explanation` | The explanation of the packet, or the reason of the entry of `notExplained`. |
| `owner` | The `owner` of the packet, or `null`. |
| `publicMember` | The `publicMember` of the packet, or `null`. |
| `readRefs` | The read references of the packet. Empty for a group without an explanation. |
| `searchRefs` | The search references of the packet. Empty for an explanation without them, and for a group without an explanation. |

The tool makes three kinds of proposals. The first two are proposals for the
model. The third is a proposal for the code of the callers (ticket L7):

| Kind | Rule | Fields |
| --- | --- | --- |
| `make-public` | One proposal for each member that has one or more groups with the selection `interface-too-narrow`. | `member`, the ID of the member. `publicMember`, `from` and `to` are `null`, and `paths` is empty. |
| `change-owner` | One proposal for each pair of components, with its direction, that one or more groups with the selection `wrong-owner` give. With `owner: caller`, the caller files of the sites of the group go from the caller component to the component of the member. With `owner: member`, the file of the member goes from its component to the caller component. | `paths`, the files in the order of the paths, `from`, the component that owns the files in the frozen model, and `to`. `member` and `publicMember` are `null`. |
| `use-public` | One proposal for each pair of an internal member and a public member that one or more groups with the selection `leak` and a `publicMember` give. The callers of the groups can use the public member in place of the internal member. | `member`, the ID of the internal member, and `publicMember`, the ID of the public member. `from` and `to` are `null`, and `paths` is empty. |

Each proposal has its `id`, `<attempt ID>-proposal-<number>`, in the order of
the list, from 1, and `groupRefs`: the IDs of the groups that give the
proposal, in the order of the leak groups. The proposals are in the order of
their first group. A proposal is a statement for a later run or for the
owners of the code. No tool applies it.

The reviewed packet of the seeded repository of the tests gives two
proposals. The explanation of the group of `Row` names the public member
`Item`, so the first proposal has the kind `use-public`. This example is the
leak review of the group of `formatLine`, and the two proposals:

```json
{
  "group": "comparison-001-leak-2",
  "component": "billing",
  "member": "src/billing/invoice.ts#formatLine",
  "callerComponent": "orders",
  "callerRole": "production",
  "sites": 1,
  "selection": "interface-too-narrow",
  "explanation": "Orders needs the text of one line for a receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter that does not name the stored row.",
  "owner": null,
  "publicMember": null,
  "readRefs": ["comparison-001-read-001", "comparison-001-read-003"],
  "searchRefs": ["comparison-001-search-001"]
}
```

```json
[
  {
    "id": "comparison-001-proposal-1",
    "kind": "use-public",
    "groupRefs": ["comparison-001-leak-1"],
    "member": "src/billing/invoice.ts#Row",
    "publicMember": "src/billing/invoice.ts#Item",
    "paths": [],
    "from": null,
    "to": null
  },
  {
    "id": "comparison-001-proposal-2",
    "kind": "make-public",
    "groupRefs": ["comparison-001-leak-2"],
    "member": "src/billing/invoice.ts#formatLine",
    "publicMember": null,
    "paths": [],
    "from": null,
    "to": null
  }
]
```

### Verify the comparison

`comparison verify` checks a published comparison and writes nothing:

1. `run.yaml` has `comparison: complete` in `progress`, and
   `passes.comparison` names this attempt and its leak review.
2. Each file of the attempt folder is registered in `run.yaml`, and each
   registered file of the attempt has its SHA-256.
3. The comparison record and the review list that the tool makes again have
   the bytes of the saved files.
4. The saved packet has no problem.
5. The leak review that the tool makes from the saved packet has the bytes of
   the saved `leak-review.json`.

`finish` and `verify` each print one line. For the seeded repository of the
tests, with `<N>` for the number of files of the attempt folder:

```text
Published the comparison of comparison-001: 3 leak groups with 1 leak, 1 interface too narrow, 0 wrong owner, 0 unclear and 1 not explained, and 2 proposals. Run comparison verify.
Verified the comparison of comparison-001: <N> registered files, and the 3 frozen records have their SHA-256.
```

The first line has the singular for one leak group and for one proposal, and
`and 0 proposals` for a review without a proposal.

## Save

`save` is the command of the save pass (pass 6, ticket S1). A tool makes the
fixed files of the run: no LLM takes part. The fixed files are the fixed
baseline, the fixed discovery result, the fixed findings record and the
report (ticket S3). `save finish` writes each of them one time, and then the
run is complete.

| Action | Result |
| --- | --- |
| `save start` | The attempt folder with `start.json`. |
| `save collect` | The candidates of the four fixed files, and two records, in the attempt folder. The manager can read them before `finish`. |
| `save finish` | The four fixed files, and `run.yaml` with `status: completed`. |
| `save verify` | No file. It checks the complete run. |

`save start` makes the attempt, as each pass command does. After check 4 and
before check 5 of the [start checks](#attempts), it makes five more checks, in
this order:

1. The [check of the frozen model](#freeze-record) finds no difference.
2. `run.yaml` names a published call graph.
3. `run.yaml` names a published comparison: `progress` has
   `comparison: complete`, and `passes` has the entry `comparison`.
4. The run is not complete: `status` is `in-progress`, `progress` has
   `baselineRecovery: pending`, and `run.yaml` has no `baselineRef`,
   `discoveryRef`, `findingsRef`, `reportRef` or `completedAt`.
5. The run has no reference baseline: `referenceBaseline` is `null`.

Checks 3 to 5 have these sentences:

```text
Run comparison finish before save start: run.yaml names no published comparison.
The run run-check is complete: run.yaml names its fixed files.
The save pass has no support for a reference baseline, and the run run-check names one.
```

`save start` refuses `CHOOM_HIDE_PATHS`, and `start.json` has no field
`hidden`: the save pass reads no file of the snapshot and hides nothing. The
refusal is `The save pass hides no file, so save start refuses
CHOOM_HIDE_PATHS.` Each
later action makes checks 1 to 3 again, after its checks of `start.json` and of
the inventory. `collect` and `finish` also make checks 4 and 5.

### The records that the save pass reads

`save collect` reads eleven records, each with the SHA-256 that `run.yaml`
registers. `save.json` lists them in this order, with their artifact IDs:

| Kind | Record |
| --- | --- |
| `stage-1-inputs` | The inputs record of Stage 1 `start`, which has the baseline ID and the project key. |
| `stage-1-discovery` | The discovery result of Stage 1, `discovery-001`, with its questions and its gaps. |
| `inventory` | The inventory of the snapshot, which has the SHA-256 of each file. |
| `model-freeze`, `component-model`, `surface-inventory`, `interface-model` | The freeze record and the three records of the frozen model. |
| `scope-list` | The scope list of the attempt of the component pass, which gives the role of each file. |
| `call-graph` | The published call graph. |
| `comparison`, `leak-review` | The comparison record and the leak review of the published comparison. |

The leak review names its comparison record, and the comparison record names
the records of the model and the call graph with their SHA-256. A record of
another model or of another call graph stops `collect`:

```text
The comparison record comparison-001-file@comparison.json does not name the record call-graph-001-file@call-graph.json with its SHA-256.
```

A record that does not have the form that the save pass reads gets the
sentence of its kind, such as `The record comparison-001-file@leak-review.json
is not a leak review of the snapshot snapshot-001.`

`collect` reads the records of the model, the scope list and the call graph as
the [comparison](#comparison) reads them, with the same sentences. Check 2 has
the sentence of the comparison with the name of this command: `Run call-graph
finish before save start: run.yaml names no published call graph.` For the
scope notes of the boundary review, `collect` also reads the first read record
of each component of the component model, with the SHA-256 that `run.yaml`
registers. `save.json` lists these read records after the eleven records, with
the kind `read-record`, in the order of the components. A read record that two
components name is one input. These are the other sentences of the records:

```text
The record s1-file@evidence%2Fstage1-inputs.json is not the inputs record of Stage 1 of the run run-check.
The record discovery-001 is not the discovery result of Stage 1 of the run run-check.
The record comparison-001-file@comparison.json is not a comparison record of the snapshot snapshot-001.
The leak review comparison-001-file@leak-review.json does not name the comparison record comparison-001-file@comparison.json.
The leak review comparison-001-file@leak-review.json does not review the leak groups of the comparison record comparison-001-file@comparison.json.
The record components-001-file@read-001.json is not a read record of the attempt components-001.
```

A comparison record whose sites name an edge that the call graph does not
have, or a member that the interface model does not have, gets the sentence
of a record that is not a comparison record.

The fixed findings record takes the unbound call sites of each reason from
`unboundCounts` of the call graph (ticket S4). A call graph whose
`unboundCounts` does not have the six reasons in their order, each with a
whole number of sites, gets the sentence of a record that is not a call graph:
`The record call-graph-001-file@call-graph.json is not a call graph of the
snapshot snapshot-check.` The comparison does not read this field.

### The fixed baseline

The candidate is `baseline.candidate.yaml`, a baseline of format version 6.
Its `id` is the baseline ID of the Stage 1 inputs record, and its `parentId` is
`null`. It has no resources, no rules, no source usage and no system entry
points. Each statement has the status `proposed`.

An artifact ID of a read record is the evidence of a statement of a component
or of an interface, such as `components-001-file@read-003.json`.

| Part | Value |
| --- | --- |
| `formatVersion`, `id`, `parentId` | `6`, the baseline ID of the Stage 1 inputs record, and `null`. |
| `components` | The components of the component model, in its order: `id`, `name`, and the statements `purpose`, `membership` and `groupingReason`. `membership` has the `paths` and the `excludePaths` of the component. The evidence of the three statements is the read records of the component. |
| `interfaces` | The interfaces of the interface model, in its order: `id`, `name`, and the statements `owner` (the component), `publicAccess` (the member ID of each entry, in its order), `allowedConsumers` (`null`) and `promises` (`null`). The evidence is the read records that the classification entries of its public members cite. |
| `documentation` of an interface | The `summary`, and one entry for each documented public member: the `id`, the `name`, the `kind`, the `description` and the `signature` of the entry in the interface model, with the member ID as its `accessPoint`. Only an entry with the kind `function` has a `signature`. The evidence of the summary is the evidence of the interface. The evidence of an entry is the declaration note of its member. |
| `resources`, `rules` | Empty lists. The baseline has no `sourceUsage` and no `systemEntryPoints`. |
| `boundaryReview` | The boundary review below. |

**The documentation limit.** The shared model permits 32 documentation
entries for each interface. An interface of the interface model with 32
entries or fewer has each of them in its documentation, in its order. For an
interface with more entries, the documentation has 32: first the entries
whose member has a use group from production code in the comparison record,
in the order of the interface model, and then the other entries in that order.
The 32 entries are in the order of the interface model. `publicAccess` and
the operations of the boundary review have each entry.

**The boundary review.** The review has the status `current`. It has no
rules, no checks, no caller searches and no matches.

| Part | Value |
| --- | --- |
| `identity` | `projectKey` of the run; `snapshotRef`; `inventoryDigest`, the SHA-256 of the inventory file; `sourceKind: snapshot` and `baseCommit: null`; `analysisRoots: ["."]`; `mappingRef`, the artifact ID of the component model. |
| `componentScopes` | One scope for each component: its `name`, its `purpose`, the `roles` of the files that it owns in the component model, in the order `production`, `test`, `unknown`, and `basis: observed`. A component that owns no file of the component model has the role `unknown`. Its evidence is the scope note of the component. A scope with the role `unknown` has a `reason`. A component whose files are all test code has the roles `test` and `unknown` and `basis: unknown`, with a reason: see below. |
| `units` | One unit of the kind `file` for each file that an operation or an access names, in the order of the paths. The `id` is `unit-<number>`, from 1. `ownerId` is the owner of the file in the component model, or `null` with the reason of the component model. `roles` has the role of the file. The evidence is the first source note of the baseline on the path of the file: first the notes of the documentation of each interface, in the order of the interfaces, and then the notes of the review. |
| `operations` | One public operation for each entry of each interface, in the order of the interface model, and then one private operation for each internal member that an access names, in that order. |
| `accesses` | The use sites between components that the baseline keeps: see the selection below. |
| `sourceNotes` | The scope notes, then the declaration notes of the operations without a documentation entry, then the use notes. |
| `limitations` | What the review shows and does not show, in plain text. |

**A component of test code only.** The shared model permits a scope with only
the role `test` when a declaration or a complete review supports it. The
component pass has neither: it does not have to read test code. So the scope
of a component whose files are all test code has the roles `test` and
`unknown`, `basis: unknown`, and this reason: `Each file of this component is
test code. The component pass makes no complete review of test code.`

The role of a file is the [role](#the-role-of-a-file) of the comparison:
`production` and `test` are the roles of the baseline with those names, and
`other` is `unknown`. A unit with the role `unknown` has a reason.

An operation has these fields:

| Field | Public operation | Private operation |
| --- | --- | --- |
| `id` | `<interface ID>-<entry ID>`, such as `billing-api-create-invoice`. | `<component ID>-internal-<number>`, from 1 for each component. |
| `unitId` | The unit of the file of the member. | The same. |
| `member`, `name` | The symbol of the member, with its member path after a dot, such as `InvoiceStore.save`. | The same. |
| `roles` | The role of the file. | The same. |
| `visibility` | `public`. | `private`. |
| `interfaceId`, `entryId` | The interface, and the documentation entry when the member has one. | None. |
| `evidenceRefs` | The declaration note of the member. | The same. |
| `reason` | None. | `The proposed interface of <component name> does not list this member.` |

**Source notes.** A source note has an evidence reference, a description and
the location of a source range, with the SHA-256 of the file in the inventory.

| Note | Reference | Lines |
| --- | --- | --- |
| Scope note | The artifact ID of the first read record of the component in the component model. | The lines of that read record. |
| Declaration note | `declaration-<operation ID>`. | The lines of the first declaration of the member in the surface inventory. |
| Use note | `use-<access ID>`. | The line where the use starts. |

The declaration note of a member with a documentation entry is a source note
of the documentation of its interface, so that the Sources panel of the viewer
shows it. Each other declaration note is a source note of the review. The
description of a use note names the target of the edge, with its member path,
and the kind of the edge in the call graph, such as `A use of Row.key in
src/orders/refunds.ts, of the kind value.`

**The selection of accesses.** The comparison record has each use site. The
baseline keeps a part of them, in this order:

1. Each site of each leak group: first the groups from production code, then
   from test code, then from other code, each in the order of the comparison
   record.
2. The first site of each use group of a public member, in the same order of
   the caller roles.
3. For each pair of a caller file without an owner and an internal member that
   it uses: the first such site of the unowned sites.

A site gives no access when an earlier access has its caller file, its line,
its kind in the baseline, its member and its written path: the shared model
permits one access for such a site. `save.json` counts these merged sites,
before the point where a limit stops the list. The total of each kind in
`save.json` is the number in the comparison record: the sites of the leak
groups, the use groups, and the unowned sites with a caller file without an
owner and the class `internal`. Each such site counts, also a second site of
one pair of a file and a member.

The baseline has at most 2,000 accesses and 4,000 source notes, and its
boundary review is at most 2 MiB as compact JSON. These are limits of the
shared model. When a limit stops the list, the baseline has the accesses
before that point, and the limitations and `save.json` give the numbers. A
review that is larger than 2 MiB without an access stops `collect`:

```text
The boundary review of the baseline candidate is larger than 2097152 bytes as compact JSON without an access: it has 2101330 bytes.
```

An access has these fields:

| Field | Value |
| --- | --- |
| `id` | `<group ID>-site-<number>` for a site of a leak group or of a use group, with the place of the site in the group from 1. `<comparison attempt>-unowned-<number>` for a use from a file without an owner, from 1. |
| `callerUnitId`, `targetUnitId` | The units of the caller file and of the file of the member. |
| `member`, `operationId` | The operation of the named member of the site. A use of a member that another member holds is an access of the named member. |
| `kind` | The kind of the baseline for the kind of the edge: `call`, `new` and `jsx` are `call`; `type` is `type`; `value` is `import`. |
| `writtenPath` | The written path of the edge. For an edge without one, the path of the file of the member. |
| `context` | The compiler group of the edge in the call graph. |
| `callerRole`, `targetRole` | The roles of the two files. |
| `callerRef`, `evidenceRefs` | The use note, and then the declaration note of the member. |
| `reason` | Only for a caller file without an owner: `No component owns the caller file.` |

The viewer shows a leak as a private operation with a caller from another
component. It shows "Caller coverage incomplete" for each operation, because
the review has no caller search: the call graph is static and does not bind
each call site.

This example is an excerpt of the fixed baseline of the seeded repository of the
tests. It shows the private operation of `formatLine`, the access of its leak
group and the use note of that access:

```yaml
formatVersion: 6
id: baseline-check
parentId: null
components:
  - id: billing
    name: Billing
    purpose:
      value: Makes invoices and stores them.
      status: proposed
      evidenceRefs:
        - components-001-file@read-001.json
        - components-001-file@read-002.json
    # ... membership and groupingReason, with the same evidence
  # ... orders, reporting and plugins
interfaces:
  - id: billing-api
    name: Billing interface
    # ... owner, publicAccess, allowedConsumers, promises and documentation
  # ... orders-api, reporting-api and plugins-api
resources: []
rules: []
boundaryReview:
  status: current
  identity:
    projectKey: eebfde6a-e7cb-4700-9a0a-d9839faffa6a
    snapshotRef: snapshot-check
    inventoryDigest: f0dee78533a791055ccfd40cdd5d99cbf1d445043b421d6b13f3f1bae896d7d4
    sourceKind: snapshot
    baseCommit: null
    analysisRoots:
      - .
    mappingRef: components-001-file@component-model.json
  componentScopes:
    - componentId: billing
      name: Billing
      purpose: Makes invoices and stores them.
      roles:
        - production
      basis: observed
      evidenceRefs:
        - components-001-file@read-001.json
    # ... orders, reporting and plugins
  units:
    - id: unit-1
      path: src/billing/invoice.ts
      unitKind: file
      ownerId: billing
      roles:
        - production
      evidenceRefs:
        - declaration-billing-api-create-invoice
    # ... unit-2 to unit-8
  operations:
    # ... the 14 public operations, and billing-internal-1 for Row
    - id: billing-internal-2
      unitId: unit-1
      member: formatLine
      name: formatLine
      roles:
        - production
      visibility: private
      evidenceRefs:
        - declaration-billing-internal-2
      reason: The proposed interface of Billing does not list this member.
    # ... billing-internal-3 for InvoiceStore.rawRows
  accesses:
    # ... the 2 accesses of the leak group comparison-001-leak-1
    - id: comparison-001-leak-2-site-1
      callerUnitId: unit-3
      writtenPath: ../billing/index.js
      targetUnitId: unit-1
      member: formatLine
      operationId: billing-internal-2
      kind: call
      context: compiler-1
      callerRole: production
      targetRole: production
      callerRef: use-comparison-001-leak-2-site-1
      evidenceRefs:
        - use-comparison-001-leak-2-site-1
        - declaration-billing-internal-2
    # ... 8 more accesses
  rules: []
  checks: []
  callerSearches: []
  sourceNotes:
    # ... the 4 scope notes, the 3 declaration notes and the first 2 use notes
    - evidenceRef: use-comparison-001-leak-2-site-1
      description: A use of formatLine in src/orders/orders.ts, of the kind call.
      location:
        snapshotRef: snapshot-check
        path: src/orders/orders.ts
        sha256: 5df73807937c39b05a5571e1234ba4b2980dd59ffb38b666608b661ba9b7c0de
        lines:
          - 8
          - 8
    # ... 8 more use notes
  matches: []
  limitations:
    # ... 6 texts
```

### The fixed discovery result

The candidate is `discovery.candidate.yaml`, a discovery result of format
version 2 that names the candidate of the baseline by its ID and the SHA-256
of its bytes.

| Field | Value |
| --- | --- |
| `formatVersion`, `kind` | `2` and `architecture-discovery`. |
| `runRef` | The run ID. |
| `entryAnalysisRef`, `resourceAccessRef` | `<save attempt>-file@not-assessed.json#/entryAnalysis` and `#/resourceAccess`: the pass workflow does not assess these facts. |
| `codeMappingRef` | The artifact ID of the component model, which has the owner of each file. |
| `dependenciesRef` | The artifact ID of the call graph. |
| `overview` | A text with the numbers of the components, of the interfaces and their public members, of the leak groups and of the split candidates. It names the fixed findings record. Its evidence is the component model, the interface model, the call graph and the leak review. |
| `inspectedPaths` | An empty list. The read records of the passes have the source ranges that the workers read. |
| `questions` | The questions of the Stage 1 discovery result, in their order, and then the questions that the save pass makes from the findings (ticket S2). |
| `gaps` | The gaps of the Stage 1 discovery result, and then the gaps that the save pass makes. |
| `baselineRef`, `baselineDigest` | The ID of the candidate of the baseline, and the SHA-256 of its bytes. |

The save pass makes these gaps, with the IDs `<save attempt>-gap-<number>` in
this order:

| Kind | Number | Subject | Reason | Evidence |
| --- | --- | --- | --- | --- |
| `not-assessed` | Two | The snapshot ID | The pass workflow has no entry analysis; the pass workflow has no resource access record. | The two references into `not-assessed.json`. |
| `call-graph-limit` | One | The snapshot ID | The number of call sites that the call graph did not bind, and the kinds of calls that it cannot see. | The call graph. |
| `unknown-owner` | One for each entry of `unknownOwners` of the component model | The path selectors of the entry, 100 for each gap at most | The reason of the entry. | `<component model>#/unknownOwners/<index>`. |
| `unknown-class` | One for each component with a member of the class `unknown` | The component ID | The number of such members and the IDs of the first five. | The interface model. |

An entry of `unknownOwners` with more than 100 path selectors gives one gap
with its first 100 selectors. Its evidence names the entry, which has each
selector. The gap of the class `unknown` counts each member of the component
with that class in the interface model, also a member that has the class of a
member that holds it. The five IDs are in the order of the interface model. The
discovery result has the fields of the fixed discovery result of the six
stages, in their order, with `baselineRef` and `baselineDigest` last.

**The questions of the findings (ticket S2).** No reader of the viewer opens
the findings record. So the save pass makes a recorded question for each leak
group and for each split candidate. When a user attaches the discovery result,
the viewer shows a question on each component that a subject names. The
question of a leak group shows on the component that owns the member and on
the caller component (ticket S5). A question is a record for the owner of the
code. It is not a defect.

The questions have the IDs `<save attempt>-question-<number>`, from 1. The
leak groups come first, in the order of the findings record. Then come the
split candidates, in their order.

| Question | Subject | Evidence |
| --- | --- | --- |
| A leak group | The ID of the component that owns the member, and then the ID of the caller component (ticket S5). | `<fixed findings record>#/leakGroups/<index>` and `<comparison record>#/leakGroups/<index>`, with the place of the group from 0. |
| A split candidate | The ID of the component. | `<fixed findings record>#/splitCandidates/<index>` and `<component model>#/splitCandidates/<index>`. |

The text of the question of a leak group has four parts, each after one
space:

| Part | Text |
| --- | --- |
| The use | For a group with one site: `<caller name> uses <member> of <component name> from <role> code, in <path> at line <line>.` For more sites: `<caller name> uses <member> of <component name> from <role> code at <N> sites. The first is in <path> at line <line>.` |
| The model | `The proposed interface of <component name> does not list <member>.` |
| The review | `The leak review selected "<selection>": <explanation>` Then, for a group with a public member: `The review names the public member <member ID> for the caller.` For a group without an explanation: `The leak review has no explanation for this group: <reason>` |
| The question | See the table below. |

`<member>` is the symbol of the member with its member path, such as
`InvoiceStore.rawRows`. A name is the name of the component in the component
model. `<role>` is `production`, `test` or `other`. `<selection>` is `leak`,
`interface too narrow`, `wrong owner` or `unclear`. The explanation and the
reason are the texts of the worker, without a change. The first site and
`<N>` come from the group in the comparison record. `<N>` counts each site of
the group, also when the fixed findings record has only the first 100.

| Selection | The question |
| --- | --- |
| `leak` | `Must <caller name> stop this use?` |
| `interface-too-narrow` | `Is <member> a part of the interface of <component name>?` |
| `wrong-owner`, with the owner `caller` | `Do the caller files belong to <component name>?` |
| `wrong-owner`, with the owner `member` | `Does <path of the member> belong to <caller name>?` |
| `unclear` | `Is this use a leak, or is the interface of <component name> too narrow?` |
| `not-explained` | `Is <member> a part of the interface of <component name>, or does <caller name> use an internal detail?` |

The text of the question of a split candidate has these sentences, each after
one space:

1. `<component name> is a split candidate with <N> parts: <part names>.`
2. The reason of the worker of the component pass, without a change.
3. `The call graph has no edge between the parts.` or `The call graph has <N>
   edges between the parts.`
4. `Other components that use a part from production code: <part name>:
   <component names>; <part name>: none.` It has each part, in the order of
   the candidate, with the names of the users of the part, or `none`.
5. `Must <component name> be more than one component?`

In sentence 3, `<N>` is the number of edges from a file of one part to a file
of another part. It is the sum of `toParts` of the parts in the
[split evidence](#split-evidence). One edge gives `The call graph has 1 edge
between the parts.` The users of a part are its `users` in the split evidence.
A list of names has the form `a, b and c`.

Sentence 4 names at most 20 users of one part. A part with more users has the
names of the first 20, in the order of the split evidence. Then it has the
number of the other users: `a, b, c and 5 more`. The fixed findings record has
each user of the part.

These are two questions of the seeded repository of the tests:

```text
Orders uses formatLine of Billing from production code, in src/orders/orders.ts at line 8. The proposed interface of Billing does not list formatLine. The leak review selected "interface too narrow": Orders needs the text of one line for a receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter that does not name the stored row. Is formatLine a part of the interface of Billing?
Reporting is a split candidate with 2 parts: PDF rendering and email delivery. PDF rendering and email delivery change for different reasons: the PDF format and the mail service. The call graph has no edge between the parts. Other components that use a part from production code: PDF rendering: Orders; email delivery: none. Must Reporting be more than one component?
```

The shared model has three limits for these questions. When a run does not
obey a limit, `collect` stops with the sentence of a candidate with a problem.

| Limit of the shared model | When a run does not obey it |
| --- | --- |
| 5,000 questions and gaps together in one discovery result | The run has more leak groups and split candidates than that. |
| 4 MiB of UTF-8 for all text values of one discovery result | The questions fill this budget before the limit of 5,000. A question of the Choom run has 1,138 bytes of text on average. Approximately 3,600 such questions fill the budget. |
| 16 KiB of UTF-8 for the text of one question | A text of a worker has at most 2,000 characters, and sentence 4 has at most 20 names for each part. Thus the text of a question is larger only with names of thousands of characters, or with a split candidate of tens of parts. |

This example is an excerpt of the fixed discovery result of the seeded
repository of the tests. The question `s1-question-001` and the first two gaps
come from the Stage 1 discovery result:

```yaml
formatVersion: 2
kind: architecture-discovery
runRef: run-check
entryAnalysisRef: save-001-file@not-assessed.json#/entryAnalysis
codeMappingRef: components-001-file@component-model.json
dependenciesRef: call-graph-001-file@call-graph.json
resourceAccessRef: save-001-file@not-assessed.json#/resourceAccess
overview:
  text: The pass workflow found 4 components and 4 interfaces with 14 public
    members. The comparison of the call graph with this model has 3 leak groups,
    2 of them from production code, in 1 leaky component, and 1 split candidate.
    save-001-findings has the findings.
  evidenceRefs:
    - components-001-file@component-model.json
    - interfaces-001-file@interface-model.json
    - call-graph-001-file@call-graph.json
    - comparison-001-file@leak-review.json
inspectedPaths: []
questions:
  - id: s1-question-001
    subjectRefs:
      - package.json
    text: Which command starts the application?
    evidenceRefs:
      - inventory-001#/files/0
  - id: save-001-question-1
    subjectRefs:
      - billing
      - orders
    text: 'Orders uses Row of Billing from production code at 3 sites. The first is
      in src/orders/refunds.ts at line 5. The proposed interface of Billing does
      not list Row. The leak review selected "leak": The function refund reads
      the fields key and value of a stored row. The row is the storage format of
      the invoice store. Orders needs the items of a saved invoice, and the
      public type Item gives them. The review names the public member
      src/billing/invoice.ts#Item for the caller. Must Orders stop this use?'
    evidenceRefs:
      - save-001-findings#/leakGroups/0
      - comparison-001-file@comparison.json#/leakGroups/0
  # ... save-001-question-2 to save-001-question-4
gaps:
  # ... s1-gap-001, s1-git-identity-gap-001, save-001-gap-1 and save-001-gap-2
  - id: save-001-gap-3
    kind: call-graph-limit
    subjectRefs:
      - snapshot-check
    reason: The call graph did not bind 1 of 30 call sites. It has no edge for a
      call through an untyped value, a computed member, a callback registry or a
      message channel. A leak through such a call is not in the findings.
    evidenceRefs:
      - call-graph-001-file@call-graph.json
  # ... save-001-gap-4
baselineRef: baseline-check
baselineDigest: 79b785810f29a03861d074ba4cdb96b61f1fe6c72596f973bfe78ac20b47a553
```

### The fixed findings record

The candidate is `findings.candidate.yaml`, a findings record of format
version 1. The [shared contract](../../../cookbook/interfaces/findings.tsp)
gives its fields, and `validateFindings` of the shared model checks it against
the baseline. It names the candidate of the baseline by its ID and the SHA-256
of its bytes.

| Field | Source |
| --- | --- |
| `formatVersion`, `kind` | `1` and `architecture-findings`. |
| `runRef` | The run ID. |
| `baselineRef`, `baselineDigest` | The ID of the candidate of the baseline, and the SHA-256 of its bytes. |
| `records` | The artifact IDs of the component model, the interface model, the call graph, the comparison record and the leak review. |
| `coverage` | The call sites and the edges of the comparison record, the unbound call sites for each reason from `unboundCounts` of the call graph record (ticket S4), the files of the component model and those without an owner, and the members of the interface model with each class. |
| `components` | The summary of each component in the comparison record. `leaky` is `true` for a leaky component. |
| `splitCandidates` | Each split candidate of the component model with its reason and its parts, and the split evidence of the comparison record. A part has its path selectors and the number of its files. |
| `leakGroups` | Each group of the leak review, with the reason of the class of its member from the interface model, the number of its sites and of its sites of the kind `type`, and its first 100 sites. |
| `proposals`, `counts` | The proposals and the counts of the leak review. |
| `limits` | The limits of the comparison record and of the leak review that a reader of the findings needs, in plain text. |

This example is an excerpt of the fixed findings record of the seeded repository
of the tests:

```yaml
formatVersion: 1
kind: architecture-findings
runRef: run-check
baselineRef: baseline-check
baselineDigest: 79b785810f29a03861d074ba4cdb96b61f1fe6c72596f973bfe78ac20b47a553
records:
  componentModel: components-001-file@component-model.json
  interfaceModel: interfaces-001-file@interface-model.json
  callGraph: call-graph-001-file@call-graph.json
  comparison: comparison-001-file@comparison.json
  leakReview: comparison-001-file@leak-review.json
coverage:
  callSites:
    total: 30
    unbound: 1
  unboundReasons:
    - reason: computed-member
      sites: 1
    - reason: computed-callee
      sites: 0
    - reason: untyped-value
      sites: 0
    - reason: unresolved-type
      sites: 0
    - reason: unknown-member
      sites: 0
    - reason: unresolved-import
      sites: 0
  edges:
    total: 16
    sameOwner: 2
    publicUses: 8
    leaks: 5
    unclassified: 0
    unowned: 1
    omitted: 0
  files:
    total: 9
    withoutOwner: 1
  members:
    public: 19
    internal: 5
    unknown: 0
components:
  - componentId: billing
    leaky: true
    leaksIn:
      production:
        groups: 2
        sites: 4
        typeSites: 1
      # ... test and other
    # ... leaksOut, usesIn, publicMembers, unusedPublicMembers and callSites
  # ... orders, reporting and plugins
splitCandidates:
  - componentId: reporting
    reason: "PDF rendering and email delivery change for different reasons: the PDF
      format and the mail service."
    parts:
      - name: PDF rendering
        paths:
          - src/reporting/pdf.ts
        files: 1
        # ... the edges of the part, as in the split evidence
      # ... the part email delivery
    restFiles: 0
leakGroups:
  - id: comparison-001-leak-1
    componentId: billing
    member: src/billing/invoice.ts#Row
    classReason: These members show the format of a stored row, which the invoice
      store hides.
    callerComponentId: orders
    callerRole: production
    siteCount: 3
    typeSites: 1
    sites:
      - path: src/orders/refunds.ts
        line: 5
        kind: type
      # ... 2 more sites
    selection: leak
    explanation: The function refund reads the fields key and value of a stored row.
      The row is the storage format of the invoice store. Orders needs the items
      of a saved invoice, and the public type Item gives them.
    owner: null
    publicMember: src/billing/invoice.ts#Item
  # ... comparison-001-leak-2 and comparison-001-leak-3
proposals:
  # ... the two proposals of the leak review
counts:
  production:
    leak: 1
    interfaceTooNarrow: 1
    wrongOwner: 0
    unclear: 0
    notExplained: 0
  # ... test and other
limits:
  - A leak is a use of a member with the class internal from a file of another
    component. It is a leak against the interface that one worker proposed, and
    not a rule violation.
  # ... 6 more texts
```

### The report

The candidate is `report.candidate.md`, a Markdown text for a person (ticket
S3). The save pass makes it from the three other candidates: the baseline,
the discovery result and the findings record. It reads no other record, and
it has no time. Thus the same three records give the same bytes. The report
is a view of the three records. It has no fact of its own.

The fixed file is `runs/<run ID>/report.md`, beside the fixed discovery
result and the fixed findings record. The links of the report go from that
folder to the three fixed files.
[fixed-report.md](../../../packages/producer/test/fixtures/passes/fixed-report.md)
is the complete report of the seeded repository of the tests. It has
`<baseline SHA-256>` and `<inventory digest>` in the place of the two values
that change with each run.

**Texts and names.** These rules give each value its text:

| Value | Text |
| --- | --- |
| A text of a record: a purpose, a reason, a summary, an explanation, a limit, or the name of a component, of an interface or of a part | Each run of white space becomes one space, and the text has no space at its start and at its end. White space is a space, a tab, a line feed, a carriage return, a form feed or a vertical tab. Then a backslash goes before each of these 13 characters: `` \ ` * _ [ ] < > & ~ | # $ ``. Thus Markdown shows the text as the record has it. |
| An ID, a digest, a path, a path selector or the name of a member | A code span, such as `` `billing` ``. A value with a backtick is a text of a record, without a code span. |
| The name of a member | The text of the member ID after its first `#`, such as `InvoiceStore.save`. The path of the member is the text before that `#`. A member ID without `#` is the name, and the member has no path. |
| A member with its file | `` `Row` in `src/billing/invoice.ts` ``. A member without a path has its name only. |
| A list of items | `a`, then `a and b`, then `a, b and c`. |
| A long list | At most 20 items, and then the number of the other items as the last item: `a, b and 5 more`. The rule is for the names of the leaky components and of the split candidates, the path selectors and the excluded path selectors of a component, the members without a use, the users of a part, and the callers, the files and the leak groups of a proposal. |
| A share | `<part> (<percent>%)`, with one digit after the point: `29 (96.7%)`. The tool calculates with whole numbers. The number of tenths is the whole part of (2,000 × part + total) ÷ (2 × total), so a half goes up. |
| A number | Digits without a separator: `46756`. |
| A number with a noun | `14 public members`, `5 use sites` and `25 files`. The number 1 has the noun for one item: `1 public member`, `1 use site` and `1 file`. |
| A role | `production`, `test` or `other`. After `from`: `production code`, `test code` or `other code`. |
| A result of the leak review | `leak`, `interface too narrow`, `wrong owner`, `unclear` or `not explained`. |

**Blocks.** A block is a heading, a paragraph, a list or a table. One empty
line is between two blocks, and the report ends with one line feed. The
blocks come in the order of this section. The examples of this section are
excerpts of the report of the seeded repository: the table of the components
has two of its four rows, and the limits have one of their seven items.

**The head.** `<run ID>` is `runRef` of the findings record. It has no code
span in the heading. The snapshot ID and the inventory digest are in
`boundaryReview.identity` of the baseline.

```text
# Architecture report of the run <run ID>

A tool made this report from the three fixed records of the run, without an LLM call. The purposes, the reasons and the explanations are the texts of the workers of the passes, as the records have them. The report is a view of the records, and they have each fact with its evidence.

- Fixed baseline `<baseline ID>`: [baseline.yaml](../../baselines/<baseline ID>/baseline.yaml), with the SHA-256 `<baselineDigest of the findings record>`
- Fixed discovery result: [discovery.yaml](discovery.yaml)
- Fixed findings record: [findings.yaml](findings.yaml)
- Snapshot `<snapshot ID>`, with the inventory digest `<inventory digest>`
```

**The summary.** The public members are the entries of `publicAccess` of the
interfaces of the baseline. A leaky component has `leaky: true` in the
findings record. The names are in the order of the findings record, as a
long list, and a number 0 has no names: `Leaky components: 0`. The use sites
are the sum of `siteCount` of the leak groups, and the sites in a type are
the sum of `typeSites`. The table has one row for each role, with the
numbers of `counts` of the findings record. `Leak groups` is the sum of the
row.

```text
## Summary

- Components: 4
- Interfaces: 4, with 14 public members
- Leaky components: 1 (Billing)
- Split candidates: 1 (Reporting)
- Leak groups: 3, with 5 use sites, 1 of them in a type
- Proposals of the leak review: 2
- Recorded questions and gaps of the discovery result: 5 and 6

A member is internal when the proposed interface of its component does not list it. A leak group is one internal member and one other component that uses it, from code of one role. A component is leaky when production code of another component uses one of its internal members. Each of these is a statement about the proposed model. It is not a rule violation.

The leak review gave each leak group one result. This table has the number of leak groups with each result, for each role of the caller code:

| Caller code | Leak groups | Leak | Interface too narrow | Wrong owner | Unclear | Not explained |
| --- | --- | --- | --- | --- | --- | --- |
| Production | 2 | 1 | 1 | 0 | 0 | 0 |
| Test | 1 | 0 | 0 | 0 | 0 | 1 |
| Other | 0 | 0 | 0 | 0 | 0 | 0 |
```

**The coverage.** The numbers are those of `coverage` of the findings record.
A call site has a known target when it is not unbound: the share is
(`total` − `unbound`) of `total`. `Unbound call sites` names each reason of
`unboundReasons` with one or more sites, in their order, as a code span with
its number. With no unbound call site, the item is `Unbound call sites: 0.`
`Members` is the sum of the three classes. `Unclassified uses` is
`edges.unclassified`. A record with no call site has `Call sites: 0.` without
a second sentence.

```text
## Coverage

- Call sites: 30. With a known target: 29 (96.7%).
- Unbound call sites: 1. By reason: `computed-member` 1.
- JavaScript and TypeScript files: 9. Without an owner: 1.
- Members: 24. Public: 19. Internal: 5. Unknown: 0.
- Edges of the call graph: 16. In one component: 2. Uses of a public member: 8. Leaks: 5. Unclassified uses: 0. From or to a file without an owner: 1. Not in the call graph record: 0.

A call site with a known target calls a declaration of the snapshot, or a target outside the snapshot, such as a package. The leak groups are a lower limit: a leak through an unbound call site is not in this report. A use from or to a file without an owner is not a leak. An unclassified use is not a leak either: its member has the class unknown, or the edge has no named member.
```

**The components.** The part starts with a table that has one row for each
component of the baseline, in its order. The numbers are those of the
summary of the component in the findings record. `Public members` is
`publicMembers`. The two columns of the leak groups have the groups of
`leaksIn`: from production code, and from test code and other code together.
`Leak groups as the caller` is the sum of the groups of `leaksOut` of the
three roles. A component without a call site has `0 of 0` in the last column.

```text
## Components

| Component | Public members | Leak groups from production code | Leak groups from test and other code | Leak groups as the caller | Split candidate | Call sites with a known target |
| --- | --- | --- | --- | --- | --- | --- |
| Billing | 6 | 2 | 1 | 0 | no | 7 of 7 (100.0%) |
| Plugins | 2 | 0 | 0 | 0 | no | 0 of 1 (0.0%) |
```

Then each component has one section, in the order of the baseline. The
section starts with a heading and one list. The files are the path selectors
of the membership, as a long list. A component whose membership has
`excludePaths` has one more item after `Files`, with those path selectors as
a long list: ``- Excluded files: `src/billing/generated/**` ``. A component
without a call site has `Call sites: 0.` without a second sentence. `Split
candidate` is `yes` when the findings record has a split candidate for the
component.

```text
### Billing

- ID: `billing`
- Purpose: Makes invoices and stores them.
- Reason for the grouping: The invoice functions and the invoice store share the invoice types and the format of the stored rows.
- Files: `src/billing/**`
- Call sites: 7. With a known target: 7 (100.0%).
- Leaky: yes
- Split candidate: no
```

After the list, the section has these blocks, in this order:

1. **The split mark**, for each split candidate of the findings record with
   the ID of the component. The table has one row for each part. The row has
   the name of the part, its `files`, and the sum of the edges of its
   `toParts`. Its last cell has the names of its `users` as a long list, or
   `none`. The last paragraph starts with `restFiles` of the candidate.

   ```text
   Split mark: a worker of the component pass marked Reporting as a component that does more than one thing. Reason: PDF rendering and email delivery change for different reasons: the PDF format and the mail service.

   | Part | Files | Edges to the other parts | Users from production code of other components |
   | --- | --- | --- | --- |
   | PDF rendering | 1 | 0 | Orders |
   | email delivery | 1 | 0 | none |

   Files of the component in no part: 0. The numbers are evidence. They do not decide that a split is useful.
   ```

2. **The public members**, for each interface of the baseline whose owner is
   the component, in the order of the baseline. The paragraph has the number
   of entries of `publicAccess`, the ID and the name of the interface, and
   the summary of its documentation. An interface without a summary has no
   text after the name. The list has one item for each file, in the order in
   which the files first occur. The item has the names of its members, in
   the order of `publicAccess`. Then one paragraph gives the number and
   the names of `unusedPublicMembers` of the component, as a long list. A
   component with no such member has `0 of 6.` and no names. A component
   without an interface has one paragraph only: `Public members: 0. The
   baseline has no interface for Plugins.`

   ```text
   Public members: 6, in the interface `billing-api` (Billing interface). Makes invoices, opens the invoice store and saves invoices in it.

   - `src/billing/invoice.ts`: `createInvoice`, `loadStore`, `InvoiceStore`, `InvoiceStore.save`, `Invoice` and `Item`

   Without a use from production code of another component: 2 of 6 (`Item` and `Invoice`).
   ```

3. **The leak groups for members of the component**: the leak groups of the
   findings record whose `componentId` is the component. A component with no
   such group has one paragraph: `Leak groups for members of Orders: 0.` Else
   the first paragraph has the number of the groups and the groups of
   `leaksIn` for each role. Its last sentence names the interfaces of the
   component: `The interface `billing-api` does not list these members.`,
   `The interfaces `a` and `b` do not list these members.` or `The baseline
   has no interface for Billing.` Then the reasons: one item for each different `classReason` of
   these groups, in the order in which the reasons first occur, with the
   names of the members that have it, each name one time. Then each role
   that has a group has its label and a numbered list of its groups, in the
   order of the findings record.

   ```text
   Leak groups for members of Billing: 3 (production: 2, test: 1, other: 0). The interface `billing-api` does not list these members.

   Reasons for the class internal:

   - `Row`, `formatLine` and `InvoiceStore.rawRows`: These members show the format of a stored row, which the invoice store hides.

   From production code:

   1. `Row` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-1`)
      - Use sites: 3, in a type: 1. First site: `src/orders/refunds.ts`, line 5, kind: type.
      - Result of the leak review: leak. The function refund reads the fields key and value of a stored row. The row is the storage format of the invoice store. Orders needs the items of a saved invoice, and the public type Item gives them.
      - Public member for the caller: `Item` in `src/billing/invoice.ts`
   2. `formatLine` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-2`)
      - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.
      - Result of the leak review: interface too narrow. Orders needs the text of one line for a receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter that does not name the stored row.

   From test code:

   1. `InvoiceStore.rawRows` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-3`)
      - Use sites: 1, in a type: 0. First site: `test/orders.test.ts`, line 9, kind: call.
      - Result of the leak review: not explained. The group is from test code. A test of Orders reads the stored rows to check the store.
   ```

   The items of a group have an indent. The indent has as many spaces as the
   number of the group, its period and one space have. That is three spaces
   for the numbers 1 to 9, and four spaces for the numbers 10 to 99. Thus
   Markdown reads the items as a part of the group. The first site is the
   first entry of `sites`, with its `kind` as the record has it. The text
   after the result is the explanation of the group, or its reason when the
   review did not explain it. A group with an owner has one more item after
   the result. For the owner `caller`, the item is `Owner in the review: the
   caller files belong to Billing.`, with the name of the component of the
   member. For the owner `member`, it is `Owner in the review: the file of
   the member belongs to Orders.`, with the name of the caller component. A
   group with a public member has the last item `Public member for the
   caller:`.

4. **The leak groups where the component is the caller**: the leak groups
   whose `callerComponentId` is the component, in the order of the findings
   record. The numbers for each role are the groups of `leaksOut`. A
   component with no such group has one paragraph: `Leak groups where Billing
   is the caller: 0.`

   ```text
   Leak groups where Orders is the caller: 3 (production: 2, test: 1, other: 0).

   - `Row` of Billing, from production code, use sites: 3, result: leak (`comparison-001-leak-1`)
   - `formatLine` of Billing, from production code, use sites: 1, result: interface too narrow (`comparison-001-leak-2`)
   - `InvoiceStore.rawRows` of Billing, from test code, use sites: 1, result: not explained (`comparison-001-leak-3`)
   ```

**The proposals.** The list has the proposals of the findings record, in
their order. A findings record without a proposal has one paragraph after
the heading: `The leak review has no proposal.`

```text
## Proposals of the leak review

No tool applies a proposal. The baseline has the model before the review.

1. Use the public member `Item` in `src/billing/invoice.ts` in place of `Row` in `src/billing/invoice.ts`. Callers: Orders. Leak groups: `comparison-001-leak-1`.
2. Make `formatLine` in `src/billing/invoice.ts` a public member of Billing. Leak groups: `comparison-001-leak-2`.
```

| Kind | Text |
| --- | --- |
| `use-public` | `Use the public member <public member with its file> in place of <member with its file>. Callers: <names>. Leak groups: <IDs>.` The callers are the caller components of the groups of the proposal, each one time, in the order of the groups. |
| `make-public` | `Make <member with its file> a public member of <name>. Leak groups: <IDs>.` The name is that of the component of the first group. |
| `change-owner` | `Change the owner of <N> files from <name> to <name>: <paths>. Leak groups: <IDs>.` One file gives `1 file`. |

The callers, the paths and the IDs are long lists.

**The limits.** The last part has each text of `limits` of the findings
record as one item:

```text
## Limits

- A leak is a use of a member with the class internal from a file of another component. It is a leak against the interface that one worker proposed, and not a rule violation.
```

### The records of the attempt

`not-assessed.json` names the two facts that the pass workflow does not
assess, each with its reason. `save.json` has the eleven inputs and the read
records of the scope notes, the four candidates with their file names, the
paths of their fixed files and their SHA-256, and the numbers of the first
three candidates. The candidates are in this order: the baseline, the
discovery result, the findings record and the report. Its field `baseline` gives the
entries and the documented entries, the public and the private operations,
the units, the kept and the total number of leak sites, of use groups and of
unowned uses of internal members, the merged sites, the source notes and the
size of the review.

`not-assessed.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `entryAnalysis`, `resourceAccess` | The two facts that the pass workflow does not assess. Each has `status: not-assessed` and its `reason`. The fixed discovery result names these facts as `entryAnalysisRef` and `resourceAccessRef`. |
| `limits` | What the record shows and does not show, in plain text. |

This example is `not-assessed.json` of the seeded repository of the tests:

```json
{
  "formatVersion": 1,
  "attemptId": "save-001",
  "snapshotRef": "snapshot-check",
  "entryAnalysis": {
    "status": "not-assessed",
    "reason": "The pass workflow has no entry analysis. No entry point of the snapshot is assessed."
  },
  "resourceAccess": {
    "status": "not-assessed",
    "reason": "The pass workflow has no resource access record. No resource of the snapshot is assessed."
  },
  "limits": [
    "The pass workflow has no entry candidates, no Knip run, no resource access records and no system entry points (decision M8 of CR-006)."
  ]
}
```

`save.json` has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId`, `snapshotRef` | `1`, the attempt ID and the snapshot ID. |
| `inputs` | The [records that the save pass reads](#the-records-that-the-save-pass-reads), in the order of that table, and then the read records of the scope notes. Each has its `kind`, its `ref` (the artifact ID in `run.yaml`) and the `sha256` of the bytes that the save pass read. |
| `candidates` | The four candidates, in their order. Each has its `kind`: `baseline`, `discovery`, `findings` or `report`. It also has its file `name` in the attempt folder, the `fixedPath` of its fixed file in the run, and the `sha256` of its bytes. |
| `baseline` | The numbers of the candidate of the baseline, and its `id`. `components`, `interfaces`, `publicOperations`, `privateOperations`, `units` and `sourceNotes` count these items. `entries` counts the public entries of the interface model, and `documentedEntries` the entries of the documentation. The table below gives `accesses`. `reviewBytes` is the size of the boundary review as compact JSON, in bytes of UTF-8. |
| `discovery` | The numbers of `questions` and of `gaps` of the candidate of the discovery result. Of them, `madeQuestions` and `madeGaps` are the numbers that the save pass made. |
| `findings` | The numbers of `leakGroups`, of `splitCandidates` and of `proposals` of the candidate of the findings record. |
| `limits` | What the fixed files show and do not show, in plain text. |

The field `accesses` of `baseline` has these fields:

| Field | Value |
| --- | --- |
| `leakSites` | The sites of the leak groups: `kept`, the number of accesses, and `total`, the number in the comparison record. |
| `useGroups` | The use groups, with `kept` and `total`. A use group gives one access: its first site. |
| `unownedUses` | The uses of an internal member from a file without an owner, with `kept` and `total`. A pair of a caller file and a member gives one access. |
| `mergedSites` | The number of sites that give no access. An earlier access has their caller file, line, kind in the baseline, member and written path. |

This example is an excerpt of `save.json` of the seeded repository of the
tests. The record has 15 inputs: the eleven records, and the read records of
the scope notes of the four components:

```json
{
  "formatVersion": 1,
  "attemptId": "save-001",
  "snapshotRef": "snapshot-check",
  "inputs": [
    {
      "kind": "stage-1-inputs",
      "ref": "s1-file@evidence%2Fstage1-inputs.json",
      "sha256": "0003a4db1657f8ea2725022ec7988e6d0f1c69ef37eb4fb3b4ef9ce16d97d675"
    },
    ...
    {
      "kind": "read-record",
      "ref": "components-001-file@read-001.json",
      "sha256": "4ab5d05122388ef6297ab67a5b26c158764ccb5b9b8cbbe47148e20c4b1a49f9"
    },
    ...
  ],
  "candidates": [
    {
      "kind": "baseline",
      "name": "baseline.candidate.yaml",
      "fixedPath": "baselines/baseline-check/baseline.yaml",
      "sha256": "79b785810f29a03861d074ba4cdb96b61f1fe6c72596f973bfe78ac20b47a553"
    },
    ...
  ],
  "baseline": {
    "id": "baseline-check",
    "components": 4,
    "interfaces": 4,
    "entries": 14,
    "documentedEntries": 14,
    "publicOperations": 14,
    "privateOperations": 3,
    "units": 8,
    "accesses": {
      "leakSites": { "kept": 4, "total": 5 },
      "useGroups": { "kept": 6, "total": 6 },
      "unownedUses": { "kept": 1, "total": 1 },
      "mergedSites": 1
    },
    "sourceNotes": 18,
    "reviewBytes": 17765
  },
  "discovery": { "questions": 5, "gaps": 6, "madeQuestions": 4, "madeGaps": 4 },
  "findings": { "leakGroups": 3, "splitCandidates": 1, "proposals": 2 },
  "limits": [
    "A tool made the four candidates from the registered records of the run. No LLM took part.",
    ...
  ]
}
```

`collect` makes the six records before it saves a file: the four candidates,
`not-assessed.json` and `save.json`. It checks the first three candidates,
and then it makes the report from them:

- The baseline passes the schema of the shared model, the producer profile
  and the display limits of the viewer, and the bounded YAML reader of the
  viewer reads its bytes.
- The discovery result passes `validateDiscoveryResult` with the bytes of the
  baseline, and the bounded YAML reader reads its bytes.
- The findings record passes `validateFindings` with the baseline.

A problem stops `collect` with one sentence that names the candidate and the
first problem, such as:

```text
The candidate evidence/save-001/discovery.candidate.yaml has a problem: The viewer could not open the fixed discovery result. The discovery result has 5001 questions and gaps. The limit is 5000 together.
```

Two problems of the model have their own sentences. `collect` makes these
checks before it makes the candidates: first the path selectors of each
component, in the order of the component model, and then the interface IDs.

```text
The interface ID billing-api of the interface model is also the ID of a component. A baseline needs different IDs.
The path selector src/a#b.ts of the component billing cannot be a membership selector of a baseline.
```

`collect` prints five lines. The seeded repository of the tests has five leak
sites. Two of them are on one line and name the fields of `Row`, so they are
one access, and the baseline has four accesses for the leaks, six for the use
groups and one for the use from the file without an owner. The line of the
report has the number of the components and the number of the lines of the
text:

```text
Saved evidence/save-001/baseline.candidate.yaml: 4 components, 4 interfaces with 14 entries, 17 operations and 11 accesses.
Saved evidence/save-001/discovery.candidate.yaml: 5 questions and 6 gaps.
Saved evidence/save-001/findings.candidate.yaml: 3 leak groups, 1 split candidate and 2 proposals.
Saved evidence/save-001/report.candidate.md: the report of 4 components, in 179 lines.
Saved evidence/save-001/not-assessed.json and evidence/save-001/save.json.
```

`save finish` saves one more record in the attempt, `finish.json`, before it
writes the fixed files ([publish the fixed files](#publish-the-fixed-files)). It
has these fields:

| Field | Value |
| --- | --- |
| `formatVersion`, `attemptId` | `1` and the attempt ID. The record has no snapshot ID. |
| `completedAt` | The time of the first `save finish` of the attempt, in UTC. `run.yaml` gets this time as `completedAt`. |
| `fixed` | The four fixed files, in the order of the candidates. Each has its `kind`, its `ref` (the artifact ID in `run.yaml`), its `path` in the run and the `sha256` of its bytes. |

This example is `finish.json` of the seeded repository of the tests:

```json
{
  "formatVersion": 1,
  "attemptId": "save-001",
  "completedAt": "2026-11-29T18:15:23.994Z",
  "fixed": [
    {
      "kind": "baseline",
      "ref": "baseline-check",
      "path": "baselines/baseline-check/baseline.yaml",
      "sha256": "79b785810f29a03861d074ba4cdb96b61f1fe6c72596f973bfe78ac20b47a553"
    },
    {
      "kind": "discovery",
      "ref": "save-001-discovery",
      "path": "runs/run-check/discovery.yaml",
      "sha256": "b8cdce8c4cf06e141529e7cef0852516e24fb635d76e961f08ebbc127c0fa393"
    },
    {
      "kind": "findings",
      "ref": "save-001-findings",
      "path": "runs/run-check/findings.yaml",
      "sha256": "b326841d8f562a88e709c9a7741f857a7032d4d9e02b3bab9208e6a9a4d6141f"
    },
    {
      "kind": "report",
      "ref": "save-001-report",
      "path": "runs/run-check/report.md",
      "sha256": "931d9f026f47cea9bf58b5bd13f1a7b4968ee5a484c2a61beae68fb147a3b377"
    }
  ]
}
```

### Publish the fixed files

`save finish` takes no review folder. It makes these checks before it writes a
file:

1. The attempt has its six records.
2. The six records that the tool makes again, as `collect` does, have the
   bytes of the saved files. Thus no record that the save pass read changed
   after `collect`.
3. `run.yaml` registers no file of the attempt, and no artifact with the ID of
   a fixed file.
4. Each path of a fixed file is free, or it has a file with the bytes of its
   candidate. Each folder of the path that exists is a folder, and not a file
   or a link.

A saved record with other bytes, and a fixed file with other bytes, stop
`finish`:

```text
The file evidence/save-001/baseline.candidate.yaml is not the candidate that save collect makes from the records of the run.
The fixed file baselines/baseline-check/baseline.yaml exists with other bytes.
```

The other refusals of the checks have these sentences. A saved
`not-assessed.json` or `save.json` with other bytes is not the record that
`collect` makes. A registered file of the attempt gets the sentence of a
published attempt.

```text
Run save collect before save finish: the attempt save-001 has no baseline.candidate.yaml.
The file evidence/save-001/save.json is not the record that save collect makes from the records of the run.
run.yaml already registers save-001-findings, which is the artifact ID of a fixed file.
The fixed file runs/run-check/findings.yaml cannot be written: runs is not a folder.
```

`finish` then holds the publication lock of the run, as the `finish` action
of each pass does. It makes checks 3 and 4 and the checks of `save start`
again, and writes in this order:

1. `finish.json` in the attempt, with the time of completion and the four
   fixed files. A `finish.json` of a stopped `finish` stays as it is. It must
   have the bytes that `finish` writes for its time, which is a time of UTC.
   Else `finish` stops: `The file evidence/save-001/finish.json is not the
   record of the fixed files of the attempt save-001.`
2. The fixed files, each one time, with the bytes of its candidate:

   | Fixed file | Path in the run | Artifact ID |
   | --- | --- | --- |
   | Baseline | `baselines/<baseline ID>/baseline.yaml` | The baseline ID. |
   | Discovery result | `runs/<run ID>/discovery.yaml` | `<save attempt>-discovery`. |
   | Findings record | `runs/<run ID>/findings.yaml` | `<save attempt>-findings`. |
   | Report | `runs/<run ID>/report.md` | `<save attempt>-report`. |

   `finish` writes a fixed file to a new file in the folder of the fixed
   file, with the name `.<file name>.next`, such as
   `runs/run-check/.report.md.next`. Then the new file gets the name of the
   fixed file. Thus the path of a fixed file never has a part of the file.
   A new file that a stopped `finish` left is removed first.
3. The working drafts `baseline.yaml` and `discovery.yaml` of the run folder,
   with the bytes of the two fixed files. Each is written to a new file that
   then gets its name.
4. `run.yaml`, last, in the same way.

A fixed file or a working draft that has these bytes stays.

`finish` changes these fields of `run.yaml`, and no other field:

| Field | Value |
| --- | --- |
| `artifacts` | One new entry for each file of the attempt folder, and one for each fixed file. |
| `status` | `completed`. |
| `progress` | `baselineRecovery: complete`. |
| `coverage` | The summary of the pass run: see below. |
| `passes` | The new entry `save`: the attempt, and the artifact ID of the fixed findings record. |
| `baselineRef`, `discoveryRef`, `findingsRef`, `reportRef` | The artifact IDs of the four fixed files. `reportRef` is the last key of `run.yaml`. |
| `completedAt` | The time of `finish.json`. |

The summary has three texts. `inventoried` does not change: it is the text of
Stage 1, which counts the regular files of the inventory, and `verify` makes it
again from the inventory. For the seeded repository of the tests, the two
others are these:

```text
inspected: components-001-file@component-model.json#/fileNotes lists the production source files that the workers of the component pass read, with their read records. The read records of the interface pass and of the comparison have the other source ranges that a worker read. Tool reads are not LLM inspection.
recorded: save-001-discovery records 5 questions and 6 gaps. save-001-findings records 3 leak groups, 1 split candidate and 2 proposals.
```

A `finish` action can stop before it wrote `run.yaml`. Then run `finish`
again: it completes the publication. After `finish`, the run is complete:
`save start` and `save collect` refuse it.

### Verify the complete run

`save verify` checks a complete pass run and writes nothing:

1. `run.yaml` has `status: completed` and `baselineRecovery: complete`.
   `passes.save` names this attempt and the fixed findings record.
   `baselineRef`, `discoveryRef`, `findingsRef` and `reportRef` name the four
   fixed files, and `completedAt` is the time of `finish.json`.
2. Each file of the attempt folder is registered in `run.yaml`, and each
   registered file of the attempt has its SHA-256.
3. Each fixed file has the SHA-256 of `run.yaml` and the bytes of its
   candidate. The working drafts `baseline.yaml` and `discovery.yaml` have the
   bytes of the two fixed files.
4. The six records that the tool makes again from the records of the run
   have the bytes of the saved files.
5. The three checks of `collect` accept the fixed baseline, the fixed
   discovery result and the fixed findings record. Then the tool makes the
   report from the values that the readers give for these three files, and
   the fixed report has its bytes.
6. `coverage` has the three texts of the summary.

Check 1 takes the time of `finish.json`. After check 4, `finish.json` must
also be the record of the fixed files, so a record of the run that changed
after the publication gets the sentence of check 4. Each refusal is one
sentence that names the field or the file, such as:

```text
run.yaml does not have status: completed.
run.yaml does not have completedAt: 2026-11-28T08:00:00.000Z, the time of evidence/save-001/finish.json.
The fixed file runs/run-check/findings.yaml does not have the SHA-256 of run.yaml.
The fixed file runs/run-check/findings.yaml does not have the bytes of its candidate evidence/save-001/findings.candidate.yaml.
The working draft baseline.yaml does not have the bytes of the fixed file baselines/baseline-check/baseline.yaml.
run.yaml does not have the summary of the complete run in coverage.recorded.
```

Check 2 has the sentences of `verify` of the other passes, and check 5 names
the fixed file and its first problem, as `collect` names a candidate. A fixed
report with other bytes gets this sentence in check 5: `The fixed file
runs/run-check/report.md is not the report of the three fixed records.`

`finish` and `verify` each print one line. For the seeded repository of the
tests, with `<N>` for the number of files of the attempt folder:

```text
Published the fixed files of save-001: baselines/baseline-check/baseline.yaml, runs/run-check/discovery.yaml, runs/run-check/findings.yaml and runs/run-check/report.md. The run run-check is complete. Run save verify.
Verified the complete run run-check: <N> registered files of save-001, the 4 fixed files have their SHA-256, and the 3 frozen records have their SHA-256.
```
