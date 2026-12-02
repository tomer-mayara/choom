import "@typespec/json-schema";
import "./baseline.tsp";
import "./baseline-decisions.tsp";

using TypeSpec.JsonSchema;

namespace Choom.BaselineModel;

// A text of a findings record, such as an explanation or a limit. Runtime
// validation also limits it to 16 KiB of UTF-8 bytes.
@pattern("\\S")
@maxLength(16384)
scalar findingsText extends string;

// An ID, a member ID, a path or a reference of a findings record. Runtime
// validation also limits it to 4 KiB of UTF-8 bytes.
@pattern("\\S")
@maxLength(4096)
scalar findingsReference extends string;

// A number of records, files, edges or sites: a whole number from 0.
@minValue(0)
@maxValue(9007199254740991)
scalar findingsCount extends integer;

// A line of a source file, or a number of one or more sites: a whole number
// from 1.
@minValue(1)
@maxValue(9007199254740991)
scalar findingsLine extends integer;

// The role of the code of a caller: production code, test code, or other
// code, such as a generated file or a configuration file.
union FindingsRole {
  "production",
  "test",
  "other",
}

// The result of the review of a leak group. not-explained: the review has a
// reason and no selection for the group.
union FindingsSelection {
  "leak",
  "interface-too-narrow",
  "wrong-owner",
  "unclear",
  "not-explained",
}

// The fixed findings record of a pass run, format version 1 (CR-006, ticket
// S1). It has the results of the comparison of the call graph with the frozen
// model: the leak groups with the result of their review, the proposals, the
// split candidates with their evidence, the summary of each component and the
// coverage of the call graph. A finding is a statement about the proposed
// model of the baseline. It is not a rule violation.
//
// The record belongs to one baseline file: baselineRef is the ID of the
// baseline, and baselineDigest is the SHA-256 of the bytes of its file.
// Runtime validation also checks these rules:
// - each component ID is a component of that baseline, and each component of
//   the baseline has one summary;
// - the IDs of the leak groups and of the proposals are unique, and a
//   proposal names leak groups of the record;
// - the counts are the numbers of the leak groups of each selection;
// - coverage.unboundReasons has the six reasons, each one time and in the
//   order of FindingsUnboundReason, and their sites together are
//   coverage.callSites.unbound;
// - all text values together are at most 4 MiB of UTF-8 bytes.
@extension("additionalProperties", false)
model Findings {
  formatVersion: 1;
  kind: "architecture-findings";
  runRef: findingsReference;
  baselineRef: baselineId;

  // The SHA-256 of the fixed baseline file bytes.
  baselineDigest: baselineFileDigest;

  // The records of the run that the findings come from.
  records: FindingsRecords;

  coverage: FindingsCoverage;

  // One summary for each component of the baseline, in its order.
  @maxItems(500)
  components: FindingsComponent[];

  @maxItems(500)
  splitCandidates: FindingsSplitCandidate[];

  @maxItems(5000)
  leakGroups: FindingsLeakGroup[];

  @maxItems(5000)
  proposals: FindingsProposal[];

  // The number of leak groups of each selection, for each caller role.
  counts: FindingsRoleSelections;

  // What the findings show and do not show, in plain text.
  @maxItems(100)
  limits: findingsText[];
}

// The artifact IDs in the run manifest of the records that the findings come
// from. The viewer does not read these files.
@extension("additionalProperties", false)
model FindingsRecords {
  componentModel: findingsReference;
  interfaceModel: findingsReference;
  callGraph: findingsReference;
  comparison: findingsReference;
  leakReview: findingsReference;
}

// How much of the code the comparison read.
@extension("additionalProperties", false)
model FindingsCoverage {
  // The call sites of the call graph, and those that the type checker did
  // not bind. A leak through an unbound call site is not in the findings.
  callSites: FindingsCallSites;

  // The unbound call sites for each reason, from unboundCounts of the call
  // graph record (ticket S4).
  @minItems(6)
  @maxItems(6)
  unboundReasons: FindingsUnboundCount[];

  // The edges of the call graph in each class of the comparison.
  edges: FindingsEdges;

  // The JavaScript and TypeScript files of the model, and those without an
  // owner. A use from or to a file without an owner is not a leak.
  files: FindingsFiles;

  // The members of the surface inventory with each class. A use of a member
  // with the class unknown is not a leak.
  members: FindingsMembers;
}

@extension("additionalProperties", false)
model FindingsCallSites {
  total: findingsCount;
  unbound: findingsCount;
}

// The reason why the type checker did not bind a call site, as the call graph
// record names it.
union FindingsUnboundReason {
  "computed-member",
  "computed-callee",
  "untyped-value",
  "unresolved-type",
  "unknown-member",
  "unresolved-import",
}

// The number of unbound call sites with one reason.
@extension("additionalProperties", false)
model FindingsUnboundCount {
  reason: FindingsUnboundReason;
  sites: findingsCount;
}

@extension("additionalProperties", false)
model FindingsEdges {
  total: findingsCount;
  sameOwner: findingsCount;
  publicUses: findingsCount;
  leaks: findingsCount;
  unclassified: findingsCount;
  unowned: findingsCount;

  // The edges that the call graph record does not hold.
  omitted: findingsCount;
}

@extension("additionalProperties", false)
model FindingsFiles {
  total: findingsCount;
  withoutOwner: findingsCount;
}

@extension("additionalProperties", false)
model FindingsMembers {
  public: findingsCount;
  internal: findingsCount;
  `unknown`: findingsCount;
}

// A number of groups, the number of their use sites, and the number of those
// sites that are a use in a type.
@extension("additionalProperties", false)
model FindingsCount {
  groups: findingsCount;
  sites: findingsCount;
  typeSites: findingsCount;
}

// The counts of the groups of each caller role.
@extension("additionalProperties", false)
model FindingsRoleCounts {
  production: FindingsCount;
  test: FindingsCount;
  other: FindingsCount;
}

// The summary of one component.
@extension("additionalProperties", false)
model FindingsComponent {
  componentId: baselineId;

  // True when a leak group from production code names a member of the
  // component.
  leaky: boolean;

  // The leak groups whose member the component owns, and the leak groups
  // whose caller files the component owns.
  leaksIn: FindingsRoleCounts;

  leaksOut: FindingsRoleCounts;

  // The groups of uses of its public members from other components.
  usesIn: FindingsRoleCounts;

  publicMembers: findingsCount;

  // The public members without a use from production code of another
  // component, by their member IDs.
  @maxItems(5000)
  unusedPublicMembers: findingsReference[];

  // The call sites of the files of the component, and those that the type
  // checker did not bind.
  callSites: FindingsCallSites;
}

// A component that does more than one thing, as a worker marked it from
// reading, with the edges of the call graph between its parts. The numbers
// are evidence. They do not decide that a split is useful.
@extension("additionalProperties", false)
model FindingsSplitCandidate {
  componentId: baselineId;
  reason: findingsText;

  @minItems(2)
  @maxItems(100)
  parts: FindingsSplitPart[];

  // The files of the component that are in no part.
  restFiles: findingsCount;
}

@extension("additionalProperties", false)
model FindingsSplitPart {
  name: findingsText;

  // The path selectors of the part, as the worker wrote them.
  @minItems(1)
  @maxItems(1000)
  paths: findingsReference[];

  files: findingsCount;

  // The edges between two files of the part.
  internalEdges: findingsCount;

  // The edges from this part to each other part of the candidate.
  @maxItems(100)
  toParts: FindingsPartEdges[];

  toRest: findingsCount;
  fromRest: findingsCount;

  // The other components whose production code uses this part.
  @maxItems(500)
  users: FindingsPartUser[];

  // The edges to this part from test code or other code of another
  // component, and from a file without an owner.
  otherUses: findingsCount;

  unownedUses: findingsCount;
}

@extension("additionalProperties", false)
model FindingsPartEdges {
  part: findingsText;
  edges: findingsCount;
}

@extension("additionalProperties", false)
model FindingsPartUser {
  componentId: baselineId;
  edges: findingsCount;
}

// One leak group: a member with the class internal, and one other component
// that uses it, from code of one role.
@extension("additionalProperties", false)
model FindingsLeakGroup {
  id: findingsReference;

  // The component that owns the member, and the ID of the member:
  // <path>#<symbol>, with the member after a dot.
  componentId: baselineId;

  member: findingsReference;

  // Why the member has the class internal, in the words of the worker of the
  // interface pass.
  classReason: findingsText;

  callerComponentId: baselineId;
  callerRole: FindingsRole;

  // The number of use sites of the group, and the number of them that are a
  // use in a type.
  siteCount: findingsLine;

  typeSites: findingsCount;

  // The first use sites of the group, at most 100.
  @minItems(1)
  @maxItems(100)
  sites: FindingsSite[];

  selection: FindingsSelection;

  // The explanation of the review, or its reason for a group that is not
  // explained.
  explanation: findingsText;

  // Only for the selection wrong-owner: caller when the caller files belong
  // to the component of the member, member when the file of the member
  // belongs to the caller component. Else null.
  owner: "caller" | "member" | null;

  // Only for the selection leak: the ID of a public member that gives the
  // caller the same thing, when the review names one. Else null.
  publicMember: findingsReference | null;
}

// A use site: the caller file, the line where the use starts, from 1, and
// the kind of the use.
@extension("additionalProperties", false)
model FindingsSite {
  path: findingsReference;
  line: findingsLine;
  kind: "call" | "new" | "jsx" | "type" | "value";
}

// A proposal from the review. make-public and change-owner are proposals for
// the model. use-public is a proposal for the code of the callers. No tool
// applies a proposal.
@extension("additionalProperties", false)
model FindingsProposal {
  id: findingsReference;
  kind: "make-public" | "change-owner" | "use-public";

  // The leak groups whose selections give the proposal.
  @minItems(1)
  @maxItems(5000)
  groupRefs: findingsReference[];

  // make-public: the ID of the member. use-public: the ID of the internal
  // member. Else null.
  member: findingsReference | null;

  // use-public: the ID of the public member. Else null.
  publicMember: findingsReference | null;

  // change-owner: the files, the component that owns them in the baseline,
  // and the component of the proposal. Else an empty list and null.
  @maxItems(5000)
  paths: findingsReference[];

  from: baselineId | null;
  to: baselineId | null;
}

// The number of leak groups of each selection.
@extension("additionalProperties", false)
model FindingsSelections {
  leak: findingsCount;
  interfaceTooNarrow: findingsCount;
  wrongOwner: findingsCount;
  unclear: findingsCount;
  notExplained: findingsCount;
}

@extension("additionalProperties", false)
model FindingsRoleSelections {
  production: FindingsSelections;
  test: FindingsSelections;
  other: FindingsSelections;
}
