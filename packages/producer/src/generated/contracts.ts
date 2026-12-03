// Generated from TypeSpec by bun run contracts:generate. Do not edit.

import type * as ChoomBaselineModel from "@choom/baseline-model/contracts";

export type * from "./call-graph-records";

export interface FrozenBaselineReference {
  artifactRef: "reference-baseline-001";
  sha256: ChoomBaselineModel.baselineSourceDigest;
}

export interface RequiredGaps {
  formatVersion: 1;
  gaps: Array<ChoomBaselineModel.DiscoveryGap>;
}

export interface ReviewedRoleUse {
  role: ChoomBaselineModel.BoundaryRole;
  evidenceRefs: Array<string>;
}

export interface RunArtifact {
  path: string;
  sha256: string;
}

export interface RunCoverage {
  inventoried: string;
  inspected: string;
  recorded: string;
}

export interface RunManifest {
  formatVersion: 1;
  id: string;
  mode: "A";
  workflow?: "passes";
  status: "in-progress" | "completed";
  projectKey: ChoomBaselineModel.baselineText;
  referenceBaseline: FrozenBaselineReference | null;
  progress: RunProgress;
  snapshot: RunSnapshot;
  coverage: RunCoverage;
  passes?: RunPasses;
  artifacts: Record<string, RunArtifact>;
  baselineRef?: ChoomBaselineModel.baselineId;
  discoveryRef?: string;
  completedAt?: string;
  findingsRef?: string;
  reportRef?: string;
}

export interface RunPasses {
  components?: RunPublishedPass;
  interfaces?: RunPublishedPass;
  callGraph?: RunPublishedPass;
  comparison?: RunPublishedPass;
  save?: RunPublishedPass;
}

export interface RunProgress {
  inventory: "complete";
  entryAnalysis?: "complete";
  inspectionPriorities?: "pending" | "complete";
  componentRecovery?: "complete";
  remainingCode?: "complete";
  baselineRecovery: "pending" | "complete";
  components?: "complete";
  interfaces?: "complete";
  callGraph?: "complete";
  comparison?: "complete";
}

export interface RunProject {
  projectKey: ChoomBaselineModel.baselineText;
  referenceBaseline: FrozenBaselineReference | null;
}

export interface RunPublishedPass {
  attemptRef: string;
  recordRef: string;
}

export interface RunSnapshot {
  id: string;
  root: "snapshot";
  inventoryRef: string;
  exclusions: "exclusions.txt";
  captureMethod: string;
  captureLimit: string;
  sourcePath: string;
  capturedAt: string;
}

export interface SaveAccessNumbers {
  leakSites: SaveKept;
  useGroups: SaveKept;
  unownedUses: SaveKept;
  mergedSites: number;
}

export interface SaveBaselineNumbers {
  id: string;
  components: number;
  interfaces: number;
  entries: number;
  documentedEntries: number;
  publicOperations: number;
  privateOperations: number;
  units: number;
  accesses: SaveAccessNumbers;
  sourceNotes: number;
  reviewBytes: number;
}

export interface SaveCandidate {
  kind: "baseline" | "discovery" | "findings" | "report";
  name: string;
  fixedPath: string;
  sha256: string;
}

export interface SaveDiscoveryNumbers {
  questions: number;
  gaps: number;
  madeQuestions: number;
  madeGaps: number;
}

export interface SaveFindingsNumbers {
  leakGroups: number;
  splitCandidates: number;
  proposals: number;
}

export interface SaveFinish {
  formatVersion: 1;
  attemptId: string;
  completedAt: string;
  fixed: Array<SaveFixedFile>;
}

export interface SaveFixedFile {
  kind: "baseline" | "discovery" | "findings" | "report";
  ref: string;
  path: string;
  sha256: string;
}

export interface SaveInput {
  kind: "stage-1-inputs" | "stage-1-discovery" | "inventory" | "model-freeze" | "component-model" | "scope-list" | "surface-inventory" | "interface-model" | "call-graph" | "comparison" | "leak-review" | "read-record";
  ref: string;
  sha256: string;
}

export interface SaveKept {
  kept: number;
  total: number;
}

export interface SaveNotAssessed {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  entryAnalysis: SaveNotAssessedFact;
  resourceAccess: SaveNotAssessedFact;
  limits: Array<string>;
}

export interface SaveNotAssessedFact {
  status: "not-assessed";
  reason: string;
}

export interface SaveRecord {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  inputs: Array<SaveInput>;
  candidates: Array<SaveCandidate>;
  baseline: SaveBaselineNumbers;
  discovery: SaveDiscoveryNumbers;
  findings: SaveFindingsNumbers;
  limits: Array<string>;
}

export interface UnitUseReview {
  unitScope: ChoomBaselineModel.BoundaryRole | "mixed";
  basis: "declaration" | "complete-review" | "partial-review";
  uses: Array<ReviewedRoleUse>;
  evidenceRefs: Array<string>;
  limits: Array<string>;
}
