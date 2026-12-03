# Pass 4: call graph

The call graph is pass 4 of the [pass workflow](start-here.md). It starts after
the freeze of the model. A tool finds each use of a declaration of another file
of the snapshot, and the call sites that it cannot bind. Pass 5 compares these
uses with the frozen model.

## Contents

- [Goal and method](#goal-and-method)
- [Inputs and result](#inputs-and-result)
- [Commands](#commands)
- [The worker](#the-worker)
- [Review before finish](#review-before-finish)
- [Problems and what to do](#problems-and-what-to-do)
- [Records](#records)

## Goal and method

The run looks for the uses that go around the proposed interfaces
([goal and method](start-here.md#goal-and-method)). The call graph gives these
uses. An edge goes from a use site to a declaration in another file of the
snapshot. It names the calling declaration, such as `OrderService.place`, and
the target, such as `InvoiceStore.save`.

A tool makes the call graph. No LLM takes part. These rules make the result
useful:

- **The model comes first (decision O3).** Each action makes the check of the
  frozen model. Thus no call graph exists while the workers of passes 2 and 3
  make the model. The call graph does not read the model.
- **The type checker names the member (decision M1).** The tool uses the
  TypeScript type checker of the snapshot project. A file graph cannot name a
  member. The pass needs no Docker engine.
- **One type checker for each group.** The files with the same compiler
  settings are one group. The settings come from the settings record of Stage 1.
- **Each call site is in one class (ticket G3).** A call site is `bound` to a
  declaration of the snapshot, `outside` the snapshot, or `unbound`. An unbound
  call site stays in the record with its reason.
- **The record counts a call outside the snapshot, and does not list it
  (decision M9).** A snapshot holds no `node_modules`. A call of a package that
  the snapshot does not hold is thus `outside`.
- **A workspace member resolves by its name (ticket G5).** The tool gives the
  type checker a link for each workspace member, as a package manager does.
- **The call graph is static.** It does not see a call through an untyped
  value, a computed member, a callback registry or a message channel. Thus the
  leak list of pass 5 is a lower limit.

`call-graph start` refuses `CHOOM_HIDE_PATHS`, because the call graph needs each
file of the snapshot. Your work in this pass is the review of the coverage.

## Inputs and result

| Part | Records |
| --- | --- |
| Reads | Each JavaScript and TypeScript file of the inventory, and each `package.json` and `pnpm-workspace.yaml` for the workspaces. The settings record `settings-001` of Stage 1 gives the compiler settings. |
| Checks | The frozen model: the freeze record and its three records, each with its SHA-256 in `run.yaml`. |
| Saves | `start.json` and `call-graph.json` in `evidence/<attempt ID>`. `finish` saves no file. |
| `finish` changes in `run.yaml` | `artifacts`: the two files of the attempt. `progress`: `callGraph: complete`. `passes`: the entry `callGraph`, with the attempt and the artifact ID of `call-graph.json`. |

The section [call graph](pass-records.md#call-graph) of the pass records gives
the fields of `call-graph.json`.

## Commands

Set these values in the shell that runs the actions. The two folders are
canonical absolute paths, without a link.

```sh
export CHOOM_TOOLS="/absolute/path/to/choom"
export CHOOM_WORK="/absolute/path/to/run-001"
export CHOOM_ATTEMPT_ID="call-graph-001"
unset CHOOM_HIDE_PATHS
```

Run each action as
`node "$CHOOM_TOOLS/packages/producer/src/cli.ts" call-graph <action>`, in this
order. The lines below are those of the seeded repository of the tests.

1. `start` makes the attempt folder and saves `start.json`.

   ```text
   Saved evidence/call-graph-001/start.json.
   ```

2. `collect` reads the files with the type checker and saves `call-graph.json`.

   ```text
   Saved evidence/call-graph-001/call-graph.json with 1 compiler group, 16 edges, 30 call sites, 1 unbound call site and 0 skipped files.
   ```

   The record holds the first 100,000 edges. When it omits edges, a second line
   gives their number. In evaluation E4, the call graph of Choom needed 4.2
   seconds.

3. Make the [review of the coverage](#review-before-finish).
4. `finish` registers the two files of the attempt in `run.yaml`, and closes
   the attempt.

   ```text
   Published the call graph of call-graph-001: 16 edges. Run call-graph verify.
   ```

5. `verify` checks the published call graph and writes nothing. It does not make
   the call graph again.

   ```text
   Verified the call graph of call-graph-001: 2 registered files, and the 3 frozen records have their SHA-256.
   ```

Mark pass 4 complete in `progress.md` only after `verify`
([progress report](start-here.md#keep-the-progress-report-current)).

## The worker

The call graph has no worker. The tool makes each record, and no LLM reads the
code in this pass. You run the actions and make the review.

## Review before finish

A run has one published call graph, and `finish` publishes it as it is. Thus
review its coverage before `finish`. Read these parts of `call-graph.json`. The
record of a large repository is large: 11.5 MB in the Choom run `run-pass-009`.
Print each part with a script of your own.

1. **The share of call sites with a known target.** A call site has a known
   target when it is not `unbound`: the classes `bound` and `outside` of
   `coverage`. The report of pass 6 gives this share. The line of `collect`
   gives the numbers. On Choom, 36,827 of 46,756 call sites (78.8%) have a
   known target: 15,697 `bound` and 21,130 `outside`.
2. **The unbound call sites.** Read `unboundCounts`, the number for each
   reason. `unbound` holds the first 2,000 sites of each reason. On Choom,
   9,290 of the 9,929 unbound call sites have the reason `unresolved-type`.
   Most of their values get their types from packages that the snapshot does
   not hold.
3. **The files with unbound call sites.** Read `coverage`, the call sites of
   each file in the three classes. A leak through an unbound call site is not
   in the leak list. On Choom, the viewer components have the largest share of
   unbound call sites. The snapshot does not have the types of React.
4. **The modules that do not resolve.** Read `unresolvedModules`. A name of the
   kind `relative`, `alias` or `snapshot-package` can hide a use of a file of
   the snapshot. Its call sites have the reason `unresolved-import`. On Choom,
   each of the 49 names is `external`.
5. **The packages.** Read `packages`, the links of the workspace members. A
   package of the snapshot that is not a workspace member gets no link. On
   Choom, `@choom/baseline-model` and `@choom/producer` have a link. Before
   ticket G5, 178 imports of `@choom/baseline-model` did not resolve.
6. **The files that the call graph did not read.** Read `skipped`: each file
   that is not UTF-8 text or that is larger than 2 MiB. The type checker does
   not see such a file. On Choom, the list is empty.
7. **The groups and the omitted edges.** A group with
   `compilerSettingsRef: null` uses no compiler settings. On Choom, the group
   `fallback` has 18 files. `omittedEdges` counts the edges that the
   comparison does not read.

The coverage is a limit of the run. Write the share, the unbound call sites for
each reason and the other limits in `progress.md`. The report gives the share
and the number of unbound call sites, but not their reasons. Give the reasons
to the user with the other limits of the run
([hand-off](start-here.md#check-completion-and-hand-off)).

## Problems and what to do

A refusal prints one sentence, and the exit code is 1. The guide gives the
general rules ([refusals](start-here.md#handle-a-refusal-or-a-stopped-action)).

| The action prints | What to do |
| --- | --- |
| `The model of the run is not frozen: run interfaces finish.` | Complete pass 3 with `interfaces finish` and `interfaces verify`. `start` made no attempt folder. |
| `The call graph needs each file of the snapshot, so call-graph start refuses CHOOM_HIDE_PATHS.` | Run `unset CHOOM_HIDE_PATHS`, and run `start` again. |
| `The attempt folder evidence/call-graph-001 already exists.` | Set a new attempt ID, such as `call-graph-002`. |
| `Run call-graph collect before call-graph finish: the attempt call-graph-001 has no call-graph.json.` | Run `collect`, and make the review. |
| `The attempt call-graph-001 is published. Start a new attempt.` | The attempt is closed. Its call graph is the call graph of the run. |
| `The run already has a published call graph.` | A run has one published call graph. Go on with pass 5. |
| `The component model components-001-file@component-model.json changed after the freeze of the model.` | Stop. A changed frozen record stops each action, also with a new SHA-256 in `run.yaml`. A run has one freeze. Restore the frozen bytes, or make a new run. |
| `Set CHOOM_WORK to the canonical path of the run folder.` | Give the absolute path without a link in it. `CHOOM_TOOLS` has the same rule. |
| `The producer code changed after this run started.` and the recorded commit | Continue with the producer code that has the recorded code digest, or make a new run. The commit alone does not give that code when the checkout had local changes. |

## Records

- `start.json`: [attempts](pass-records.md#attempts).
- `call-graph.json`: [call graph](pass-records.md#call-graph). Its parts are
  the [coverage](pass-records.md#call-sites-and-coverage), the
  [unbound call sites](pass-records.md#unbound-call-sites), the
  [modules](pass-records.md#modules-that-do-not-resolve), the
  [packages](pass-records.md#packages-of-the-snapshot) and the
  [skipped files](pass-records.md#files-that-the-call-graph-did-not-read).
- The check of the frozen model: [freeze record](pass-records.md#freeze-record).
- `finish`, `verify` and the changes of `run.yaml`:
  [publish the call graph](pass-records.md#publish-the-call-graph) and
  [the run manifest of a pass run](pass-records.md#the-run-manifest-of-a-pass-run).
- The plan: tickets G1 to G6 of
  [CR-006](../../change-requests/CR-006-component-passes-and-leak-findings.md#g-call-graph),
  and decisions O3, M1 and M9 in its
  [decisions](../../change-requests/CR-006-component-passes-and-leak-findings.md#decisions).
