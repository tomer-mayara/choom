// Generated from TypeSpec by bun run contracts:generate. Do not edit.

import type * as ChoomBaselineModel from "./records";

export type * from "./records";

export interface Findings {
  formatVersion: 1;
  kind: "architecture-findings";
  runRef: ChoomBaselineModel.findingsReference;
  baselineRef: ChoomBaselineModel.baselineId;
  baselineDigest: ChoomBaselineModel.baselineFileDigest;
  records: FindingsRecords;
  coverage: FindingsCoverage;
  components: Array<FindingsComponent>;
  splitCandidates: Array<FindingsSplitCandidate>;
  leakGroups: Array<FindingsLeakGroup>;
  proposals: Array<FindingsProposal>;
  counts: FindingsRoleSelections;
  limits: Array<ChoomBaselineModel.findingsText>;
}

export interface FindingsCallSites {
  total: ChoomBaselineModel.findingsCount;
  unbound: ChoomBaselineModel.findingsCount;
}

export interface FindingsComponent {
  componentId: ChoomBaselineModel.baselineId;
  leaky: boolean;
  leaksIn: FindingsRoleCounts;
  leaksOut: FindingsRoleCounts;
  usesIn: FindingsRoleCounts;
  publicMembers: ChoomBaselineModel.findingsCount;
  unusedPublicMembers: Array<ChoomBaselineModel.findingsReference>;
  callSites: FindingsCallSites;
}

export interface FindingsCount {
  groups: ChoomBaselineModel.findingsCount;
  sites: ChoomBaselineModel.findingsCount;
  typeSites: ChoomBaselineModel.findingsCount;
}

export interface FindingsCoverage {
  callSites: FindingsCallSites;
  unboundReasons: Array<FindingsUnboundCount>;
  edges: FindingsEdges;
  files: FindingsFiles;
  members: FindingsMembers;
}

export interface FindingsEdges {
  total: ChoomBaselineModel.findingsCount;
  sameOwner: ChoomBaselineModel.findingsCount;
  publicUses: ChoomBaselineModel.findingsCount;
  leaks: ChoomBaselineModel.findingsCount;
  unclassified: ChoomBaselineModel.findingsCount;
  unowned: ChoomBaselineModel.findingsCount;
  omitted: ChoomBaselineModel.findingsCount;
}

export interface FindingsFiles {
  total: ChoomBaselineModel.findingsCount;
  withoutOwner: ChoomBaselineModel.findingsCount;
}

export interface FindingsLeakGroup {
  id: ChoomBaselineModel.findingsReference;
  componentId: ChoomBaselineModel.baselineId;
  member: ChoomBaselineModel.findingsReference;
  classReason: ChoomBaselineModel.findingsText;
  callerComponentId: ChoomBaselineModel.baselineId;
  callerRole: FindingsRole;
  siteCount: ChoomBaselineModel.findingsLine;
  typeSites: ChoomBaselineModel.findingsCount;
  sites: Array<FindingsSite>;
  selection: FindingsSelection;
  explanation: ChoomBaselineModel.findingsText;
  owner: "caller" | "member" | null;
  publicMember: ChoomBaselineModel.findingsReference | null;
}

export interface FindingsMembers {
  public: ChoomBaselineModel.findingsCount;
  internal: ChoomBaselineModel.findingsCount;
  unknown: ChoomBaselineModel.findingsCount;
}

export interface FindingsPartEdges {
  part: ChoomBaselineModel.findingsText;
  edges: ChoomBaselineModel.findingsCount;
}

export interface FindingsPartUser {
  componentId: ChoomBaselineModel.baselineId;
  edges: ChoomBaselineModel.findingsCount;
}

export interface FindingsProposal {
  id: ChoomBaselineModel.findingsReference;
  kind: "make-public" | "change-owner" | "use-public";
  groupRefs: Array<ChoomBaselineModel.findingsReference>;
  member: ChoomBaselineModel.findingsReference | null;
  publicMember: ChoomBaselineModel.findingsReference | null;
  paths: Array<ChoomBaselineModel.findingsReference>;
  from: ChoomBaselineModel.baselineId | null;
  to: ChoomBaselineModel.baselineId | null;
}

export interface FindingsRecords {
  componentModel: ChoomBaselineModel.findingsReference;
  interfaceModel: ChoomBaselineModel.findingsReference;
  callGraph: ChoomBaselineModel.findingsReference;
  comparison: ChoomBaselineModel.findingsReference;
  leakReview: ChoomBaselineModel.findingsReference;
}

export type FindingsRole = "production" | "test" | "other";

export interface FindingsRoleCounts {
  production: FindingsCount;
  test: FindingsCount;
  other: FindingsCount;
}

export interface FindingsRoleSelections {
  production: FindingsSelections;
  test: FindingsSelections;
  other: FindingsSelections;
}

export type FindingsSelection = "leak" | "interface-too-narrow" | "wrong-owner" | "unclear" | "not-explained";

export interface FindingsSelections {
  leak: ChoomBaselineModel.findingsCount;
  interfaceTooNarrow: ChoomBaselineModel.findingsCount;
  wrongOwner: ChoomBaselineModel.findingsCount;
  unclear: ChoomBaselineModel.findingsCount;
  notExplained: ChoomBaselineModel.findingsCount;
}

export interface FindingsSite {
  path: ChoomBaselineModel.findingsReference;
  line: ChoomBaselineModel.findingsLine;
  kind: "call" | "new" | "jsx" | "type" | "value";
}

export interface FindingsSplitCandidate {
  componentId: ChoomBaselineModel.baselineId;
  reason: ChoomBaselineModel.findingsText;
  parts: Array<FindingsSplitPart>;
  restFiles: ChoomBaselineModel.findingsCount;
}

export interface FindingsSplitPart {
  name: ChoomBaselineModel.findingsText;
  paths: Array<ChoomBaselineModel.findingsReference>;
  files: ChoomBaselineModel.findingsCount;
  internalEdges: ChoomBaselineModel.findingsCount;
  toParts: Array<FindingsPartEdges>;
  toRest: ChoomBaselineModel.findingsCount;
  fromRest: ChoomBaselineModel.findingsCount;
  users: Array<FindingsPartUser>;
  otherUses: ChoomBaselineModel.findingsCount;
  unownedUses: ChoomBaselineModel.findingsCount;
}

export interface FindingsUnboundCount {
  reason: FindingsUnboundReason;
  sites: ChoomBaselineModel.findingsCount;
}

export type FindingsUnboundReason = "computed-member" | "computed-callee" | "untyped-value" | "unresolved-type" | "unknown-member" | "unresolved-import";
