// Generated from TypeSpec by bun run contracts:generate. Do not edit.

import type * as ChoomProducer from "./pass-records";

export type * from "./pass-records";

export interface CallGraph {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  tool: ChoomProducer.SyntaxTool;
  groups: Array<CallGraphGroup>;
  edges: Array<CallGraphEdge>;
  omittedEdges: number;
  coverage: Array<CallGraphFileCoverage>;
  unbound: Array<CallGraphUnboundSite>;
  unboundCounts: Array<CallGraphUnboundCount>;
  unresolvedModules: Array<CallGraphUnresolvedModule>;
  packages: Array<CallGraphPackage>;
  skipped: Array<CallGraphSkippedFile>;
  limits: Array<string>;
}

export interface CallGraphEdge {
  id: string;
  group: string;
  kind: "call" | "new" | "jsx" | "type" | "value";
  from: CallGraphSite;
  to: CallGraphTarget;
  writtenPath: string | null;
}

export interface CallGraphFileCoverage {
  path: string;
  callSites: number;
  bound: number;
  outside: number;
  unbound: number;
}

export interface CallGraphGroup {
  id: string;
  compilerSettingsRef: string | null;
  files: Array<string>;
}

export type CallGraphModuleKind = "relative" | "alias" | "snapshot-package" | "external";

export interface CallGraphPackage {
  name: string;
  path: string;
  workspace: string;
}

export interface CallGraphPosition {
  line: number;
  column: number;
}

export interface CallGraphSite {
  path: string;
  symbol: string | null;
  declaration: string | null;
  start: CallGraphPosition;
  end: CallGraphPosition;
}

export interface CallGraphSkippedFile {
  path: string;
  reason: string;
}

export interface CallGraphTarget {
  path: string;
  symbol: string;
  member: string | null;
}

export interface CallGraphUnboundCount {
  reason: CallGraphUnboundReason;
  sites: number;
  saved: number;
}

export type CallGraphUnboundReason = "computed-member" | "computed-callee" | "untyped-value" | "unresolved-type" | "unknown-member" | "unresolved-import";

export interface CallGraphUnboundSite {
  id: string;
  group: string;
  kind: "call" | "new" | "jsx";
  reason: CallGraphUnboundReason;
  from: CallGraphSite;
  expression: string;
  writtenPath: string | null;
}

export interface CallGraphUnresolvedModule {
  name: string;
  kind: CallGraphModuleKind;
  imports: number;
}

export interface Comparison {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  inputs: Array<ComparisonInput>;
  edges: ComparisonEdgeCounts;
  callSites: ComparisonCallSites;
  leaks: ComparisonRoleCounts;
  uses: ComparisonRoleCounts;
  leakGroups: Array<ComparisonGroup>;
  useGroups: Array<ComparisonGroup>;
  unclassifiedGroups: Array<ComparisonUnclassifiedGroup>;
  unownedSites: Array<ComparisonUnownedSite>;
  unownedFiles: Array<ComparisonUnownedFile>;
  leakyComponents: Array<string>;
  components: Array<ComparisonComponent>;
  splitEvidence: Array<ComparisonSplitEvidence>;
  limits: Array<string>;
}

export interface ComparisonCallSites {
  total: number;
  unbound: number;
}

export interface ComparisonComponent {
  id: string;
  leaksIn: ComparisonRoleCounts;
  leaksOut: ComparisonRoleCounts;
  usesIn: ComparisonRoleCounts;
  publicMembers: number;
  unusedPublicMembers: Array<string>;
  callSites: ComparisonCallSites;
}

export interface ComparisonCount {
  groups: number;
  sites: number;
  typeSites: number;
}

export interface ComparisonEdgeCounts {
  total: number;
  sameOwner: number;
  publicUses: number;
  leaks: number;
  unclassified: number;
  unowned: number;
  omitted: number;
}

export interface ComparisonGroup {
  id: string;
  component: string;
  member: string;
  entry: number;
  callerComponent: string;
  callerRole: ComparisonRole;
  sites: Array<ComparisonSite>;
}

export interface ComparisonInput {
  kind: "model-freeze" | "component-model" | "interface-model" | "call-graph" | "scope-list";
  ref: string;
  sha256: string;
}

export interface ComparisonPacketExplanation {
  group: string;
  selection: ComparisonReviewSelection;
  explanation: string;
  owner?: "caller" | "member";
  publicMember?: string;
  readRefs: Array<string>;
  searchRefs?: Array<string>;
}

export interface ComparisonPacketNotExplained {
  groups: Array<string>;
  reason: string;
}

export interface ComparisonPartEdges {
  part: string;
  edges: number;
}

export interface ComparisonPartUser {
  component: string;
  edges: number;
}

export interface ComparisonProposal {
  id: string;
  kind: "make-public" | "change-owner" | "use-public";
  groupRefs: Array<string>;
  member: string | null;
  publicMember: string | null;
  paths: Array<string>;
  from: string | null;
  to: string | null;
}

export interface ComparisonReview {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  packetRef: string;
  comparisonRef: string;
  listRef: string;
  groups: Array<ComparisonReviewedGroup>;
  proposals: Array<ComparisonProposal>;
  counts: ComparisonReviewRoleCounts;
  limits: Array<string>;
}

export interface ComparisonReviewCounts {
  leak: number;
  interfaceTooNarrow: number;
  wrongOwner: number;
  unclear: number;
  notExplained: number;
}

export interface ComparisonReviewDeclaration {
  kind: string;
  lines: Array<number>;
  signature: string | null;
}

export interface ComparisonReviewGroup {
  id: string;
  component: string;
  member: string;
  path: string;
  declarations: Array<ComparisonReviewDeclaration>;
  entry: number;
  reason: string;
  callerComponent: string;
  callerRole: ComparisonRole;
  sites: Array<ComparisonReviewSite>;
}

export interface ComparisonReviewList {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  groups: Array<ComparisonReviewGroup>;
  limits: Array<string>;
}

export interface ComparisonReviewPacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  explanations: Array<ComparisonPacketExplanation>;
  notExplained?: Array<ComparisonPacketNotExplained>;
}

export interface ComparisonReviewRoleCounts {
  production: ComparisonReviewCounts;
  test: ComparisonReviewCounts;
  other: ComparisonReviewCounts;
}

export type ComparisonReviewSelection = "leak" | "interface-too-narrow" | "wrong-owner" | "unclear";

export interface ComparisonReviewSite {
  path: string;
  line: number;
  declaration: string | null;
  kind: "call" | "new" | "jsx" | "type" | "value";
}

export interface ComparisonReviewedGroup {
  group: string;
  component: string;
  member: string;
  callerComponent: string;
  callerRole: ComparisonRole;
  sites: number;
  selection: ComparisonReviewSelection | "not-explained";
  explanation: string;
  owner: "caller" | "member" | null;
  publicMember: string | null;
  readRefs: Array<string>;
  searchRefs: Array<string>;
}

export type ComparisonRole = "production" | "test" | "other";

export interface ComparisonRoleCounts {
  production: ComparisonCount;
  test: ComparisonCount;
  other: ComparisonCount;
}

export interface ComparisonSite {
  edgeRef: string;
  kind: "call" | "new" | "jsx" | "type" | "value";
  from: CallGraphSite;
  target: string;
  writtenPath: string | null;
}

export interface ComparisonSplitEvidence {
  component: string;
  parts: Array<ComparisonSplitPart>;
  restFiles: number;
}

export interface ComparisonSplitPart {
  name: string;
  files: Array<string>;
  internalEdges: number;
  toParts: Array<ComparisonPartEdges>;
  toRest: number;
  fromRest: number;
  users: Array<ComparisonPartUser>;
  otherUses: number;
  unownedUses: number;
}

export interface ComparisonUnclassifiedGroup {
  id: string;
  component: string;
  reason: "unknown-class" | "test-file" | "no-member";
  member: string;
  entry: number | null;
  callerComponent: string;
  callerRole: ComparisonRole;
  sites: Array<ComparisonSite>;
}

export interface ComparisonUnownedFile {
  path: string;
  reason: string | null;
  role: ComparisonRole;
  usesOut: number;
  internalUsesOut: number;
  usesIn: number;
  callerComponents: Array<string>;
}

export interface ComparisonUnownedSite {
  edgeRef: string;
  kind: "call" | "new" | "jsx" | "type" | "value";
  from: CallGraphSite;
  target: string;
  writtenPath: string | null;
  callerComponent: string | null;
  callerRole: ComparisonRole;
  component: string | null;
  targetRole: ComparisonRole;
  class: "public" | "internal" | "unknown" | null;
}
