import "@typespec/json-schema";
import "./discovery-result.tsp";
import "./producer-boundary-intake.tsp";

using TypeSpec.JsonSchema;

// The records that the producer saves in a run and that only the producer reads.
// The ticket that first adds or changes such a record adds its model here, and
// docs/design/app-a/record-format.md describes it. The required gaps are a record of
// a run of the six stages, which ticket R1 of CR-006 retired. That document no
// longer describes them, and the model stays for the runs that have them.
@jsonSchema
namespace Choom.Producer;

// The gaps that the outcomes of the tool records of one action required, in a run
// of the six stages, which are retired (CR-006, ticket R1). The action saved them
// with its tool records. Each gap cites the record that gives it. It names only
// files of the snapshot or the snapshot ID as subjects, as each discovery gap does.
// Its reason names a missing input, such as a declaration file that the snapshot
// does not hold. The review copied each gap exactly into the entry analysis, and
// the publishing action refused a review that left out or changed a required gap.
// No ID form was reserved: another question or gap could have any ID that no
// required gap had. Stage 1 gives the gaps of its tool records in the same form
// (tool-gaps.ts). Stage 2 `run` saved required-gaps.json with the gaps
// of the Knip preflight and runs, with IDs <attempt>-knip-gap-NNN.
// Stage 3 `collect` saved required-gaps.json with the gap of its symbol mentions,
// with the ID <attempt>-symbol-mentions-gap-001, and each Stage 3 `exports` request
// saved exports-NNN.required-gaps.json with the gaps of its exports record, with IDs
// <attempt>-exports-NNN-gap-MMM.
// Stage 4 `collect` saved required-gaps.json with the gaps of its candidate
// records, with IDs <attempt>-behavior-entry-gap-NNN and
// <attempt>-resource-access-gap-NNN.
@extension("additionalProperties", false)
model RequiredGaps {
  formatVersion: 1;

  // Each gap is a discovery gap, so the review can copy it without a change.
  gaps: Choom.BaselineModel.DiscoveryGap[];
}

// The run manifest, run.yaml. Stage 1 `finish` writes it. Each later publisher
// writes it again, last, as the marker of its publication: it keeps the identity
// of the run and the snapshot, and it changes the progress, the summary and the
// registry. `save finish` also adds the fixed records and the time of completion,
// as Stage 6 did in a run of the six stages.
@extension("additionalProperties", false)
model RunManifest {
  formatVersion: 1;
  id: string;
  mode: "A";

  // The workflow of the run (CR-006). Stage 1 `start` selects it from
  // CHOOM_WORKFLOW. A pass run has `passes`. A run of the six stages has no
  // field. The six stages are retired (ticket R1): Stage 1 `start` refuses the
  // setting stages, and a pass command refuses a run of the six stages.
  workflow?: "passes";

  status: "in-progress" | "completed";

  // The project key and the frozen reference baseline that Stage 1 `start` selected.
  projectKey: Choom.BaselineModel.baselineText;

  referenceBaseline: FrozenBaselineReference | null;
  progress: RunProgress;
  snapshot: RunSnapshot;
  coverage: RunCoverage;

  // The published passes of a pass run (CR-006). The `finish` action of a
  // pass adds its entry. A run of the six stages has no field.
  passes?: RunPasses;

  // The saved records of the run, by artifact ID.
  artifacts: Record<RunArtifact>;

  // `save finish` of a pass run (CR-006) adds the IDs of the fixed baseline, of the
  // fixed discovery result, of the fixed findings record and of the report, and the
  // time of completion. In a run of the six stages, Stage 6 added the IDs of the
  // fixed baseline and discovery result, and the time of completion from its receipt.
  baselineRef?: Choom.BaselineModel.baselineId;

  discoveryRef?: string;
  completedAt?: string;
  findingsRef?: string;
  reportRef?: string;
}

// The progress of the run: the one place for the state of each stage. Each stage
// sets its key to complete when it publishes. A stage that has no key yet has not
// completed.
@extension("additionalProperties", false)
model RunProgress {
  inventory: "complete";
  entryAnalysis?: "complete";
  inspectionPriorities?: "pending" | "complete";
  componentRecovery?: "complete";
  remainingCode?: "complete";
  baselineRecovery: "pending" | "complete";

  // The component pass of a pass run (CR-006). `components finish` sets it.
  components?: "complete";

  // The interface pass of a pass run. `interfaces finish` sets it, and the
  // model of the run is then frozen.
  interfaces?: "complete";

  // The call graph of a pass run. `call-graph finish` sets it.
  callGraph?: "complete";

  // The comparison of a pass run with its leak review. `comparison finish`
  // sets it.
  comparison?: "complete";
}

// The published passes of a pass run, by pass.
@extension("additionalProperties", false)
model RunPasses {
  components?: RunPublishedPass;
  interfaces?: RunPublishedPass;
  callGraph?: RunPublishedPass;
  comparison?: RunPublishedPass;

  // The save pass (ticket S1). Its record is the fixed findings record.
  save?: RunPublishedPass;
}

// One published pass: its attempt, and the artifact ID of the record that the
// later passes read, such as the component model.
@extension("additionalProperties", false)
model RunPublishedPass {
  attemptRef: string;
  recordRef: string;
}

// The snapshot of the run and how Stage 1 captured it.
@extension("additionalProperties", false)
model RunSnapshot {
  id: string;
  root: "snapshot";
  inventoryRef: string;
  exclusions: "exclusions.txt";
  captureMethod: string;
  captureLimit: string;
  sourcePath: string;
  capturedAt: string;
}

// A saved record of the run: its path in the run folder and the SHA-256 of its
// bytes.
@extension("additionalProperties", false)
model RunArtifact {
  path: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;
}

// The summary of the run (DB4). Each publisher writes a new summary from the
// records that it selects, in place of the summary of the earlier stage. The
// summary has three fields. It does not give the state of a stage, because
// `progress` has the state of each stage. Choom does not decide which question
// or gap is answered, so the summary gives record counts and no status.
@extension("additionalProperties", false)
model RunCoverage {
  // The number of regular files that the selected inventory lists.
  inventoried: string;

  // The selected review with the reviewed source ranges: the Stage 1 review. In a
  // run of the six stages, the selected entry analysis, and from Stage 4 also the
  // selected code mapping.
  inspected: string;

  // The record counts of the questions and gaps, with history and linked notes.
  recorded: string;
}
