import "@typespec/json-schema";

using TypeSpec.JsonSchema;

// The records of the pass workflow (CR-006) that the producer saves in a run and
// that only the producer reads. The ticket that first adds or changes such a
// record adds its model here, and docs/design/app-a/pass-records.md describes it.
namespace Choom.Producer;

// The start record of one attempt of a pass command, start.json. The `start`
// action of the command saves it when it makes the attempt folder
// evidence/<attemptId>. Each later action of the attempt reads the inventory
// that this record names.
@extension("additionalProperties", false)
model PassAttemptStart {
  formatVersion: 1;

  // The pass command of the attempt, such as components.
  command: string;

  attemptId: string;
  runRef: string;
  snapshotRef: string;

  // The artifact ID of the inventory in run.yaml, and the SHA-256 of its bytes.
  inventoryRef: string;

  @pattern("^[a-f0-9]{64}$")
  inventorySha256: string;

  startedAt: string;

  // The files that the attempt hides from the worker. Only when the operator
  // set CHOOM_HIDE_PATHS for the start action.
  hidden?: PassHiddenPaths;
}

// The files of the snapshot that an attempt hides from the worker of a pass.
// The read action refuses a hidden path, and the text search does not search
// a hidden file.
@extension("additionalProperties", false)
model PassHiddenPaths {
  // The patterns of CHOOM_HIDE_PATHS, as picomatch reads them.
  @minItems(1)
  @maxItems(100)
  patterns: string[];

  // The regular files of the inventory that the patterns match, in the order
  // of the paths.
  @minItems(1)
  paths: string[];
}

// The parser of a syntax record: its name, the versions of Node, ts-morph and
// the TypeScript that ts-morph brings, and the SHA-256 of each tool file that
// the parser loaded.
@extension("additionalProperties", false)
model SyntaxTool {
  name: string;
  node: string;
  tsMorph: string;
  typescript: string;
  modules: Record<string>;
}

// The outline of the source files of a snapshot, outline.json (pass 2).
// `components collect` saves it. For each JavaScript and TypeScript file of the
// inventory, it lists the top-level declarations and their members, from the
// syntax of that file alone. It lists no import, no caller and no reference:
// the component pass gets no usage data from a tool.
@extension("additionalProperties", false)
model Outline {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  tool: SyntaxTool;

  // The files that the outline read, in the order of their paths.
  files: OutlineFile[];

  // The JavaScript and TypeScript files that the outline did not read, each
  // with the reason: not UTF-8 text, larger than 2 MiB, or after the limit of
  // 50,000 declarations in one outline. A file that the attempt hides is not
  // in this list.
  skipped: OutlineSkippedFile[];

  // What the outline shows and does not show, in plain text.
  limits: string[];
}

@extension("additionalProperties", false)
model OutlineFile {
  path: string;

  // The SHA-256 of the file in the inventory.
  @pattern("^[a-f0-9]{64}$")
  sha256: string;

  // The number of lines, counted as the excerpt helpers count them.
  lineCount: integer;

  // One entry for each name that a top-level statement declares, in source
  // order, and one entry for a default export or an `export =` of an expression.
  declarations: OutlineDeclaration[];

  // The number of `export ... from` statements. The outline does not name the
  // modules of these statements.
  reExports: integer;

  // The number of syntax errors that the parser found in the file.
  syntaxErrors: integer;
}

@extension("additionalProperties", false)
model OutlineDeclaration {
  // The declared name, or null for a default export or an `export =` of an
  // expression that has no name.
  name: string | null;

  kind:
    | "function"
    | "class"
    | "interface"
    | "type"
    | "enum"
    | "variable"
    | "namespace"
    | "expression";

  // The names under which the file exports the declaration, such as
  // `OrderService`, `default` or `export=`. Empty when the file does not
  // export it.
  exportNames: string[];

  // The first and the last line of the statement, from 1.
  @minItems(2)
  @maxItems(2)
  lines: integer[];

  // The members of a class, an interface, an enum or an object literal, in
  // source order. Empty for other declarations.
  members: OutlineMember[];
}

@extension("additionalProperties", false)
model OutlineMember {
  // The name as the source writes it.
  name: string;

  kind: "constructor" | "method" | "property" | "accessor";

  // `private` for the TypeScript modifier and for a `#name`.
  visibility: "public" | "protected" | "private";

  static: boolean;

  // The first and the last line of the member, from 1.
  @minItems(2)
  @maxItems(2)
  lines: integer[];
}

@extension("additionalProperties", false)
model OutlineSkippedFile {
  path: string;
  reason: string;
}

// The files of the component pass with their Stage 1 roles, scope.json
// (pass 2). `components collect` saves it. The list tells the worker which
// files are production source files: the component packet needs a note for
// each of them.
@extension("additionalProperties", false)
model ComponentScope {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The artifact ID of the Stage 1 review in run.yaml, such as review-001.
  reviewRef: string;

  // Each JavaScript and TypeScript file of the inventory that the attempt
  // does not hide, in the order of the paths.
  files: ComponentScopeFile[];

  // What the scope list shows and does not show, in plain text.
  limits: string[];
}

@extension("additionalProperties", false)
model ComponentScopeFile {
  path: string;

  // The Stage 1 roles of the file, in the order of the text: the roles of each
  // role record of the Stage 1 review that selects the file. Empty when no
  // role record selects the file.
  roles: string[];

  // The role records that select the file, such as review-001#/roles/3, in
  // the order of the review.
  roleRefs: string[];

  // True for a production source file. No role record gives the file the role
  // tests or generated, and the file has the role source or no role other
  // than unknown.
  noteRequired: boolean;
}

// The result of the worker of the component pass: one YAML file, the
// component packet. `components check` reads it. A path selector is the exact
// path of a file of the inventory, or a folder with /** for each file below
// that folder. A read reference is the ID of a read record of the attempt,
// <attempt ID>-read-<NNN>.
@extension("additionalProperties", false)
model ComponentPacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // One note for each production source file, and for each other file that
  // the worker wants to describe.
  fileNotes: ComponentPacketNote[];

  components: ComponentPacketComponent[];

  // The files that have no owner, each group with its reason.
  unknownOwners?: ComponentPacketUnknownOwner[];

  // The components that do more than one thing.
  splitCandidates?: ComponentPacketSplitCandidate[];

  // The component declarations that the worker found in the target.
  declarations?: ComponentPacketDeclaration[];
}

union ComponentPacketNote {
  ComponentFileNote,
  ComponentUnreadFile,
}

// The note of a file that the worker read.
@extension("additionalProperties", false)
model ComponentFileNote {
  path: string;

  // What the file does.
  does: string;

  // The decisions that the file hides, such as a data format, an algorithm, a
  // policy or an external system.
  hides: string[];

  // The state that the file owns, or null.
  state: string | null;

  // The domain words that the file uses.
  words: string[];

  // The read records of this file that support the note.
  @minItems(1)
  readRefs: string[];
}

// The note of a file that the worker did not read.
@extension("additionalProperties", false)
model ComponentUnreadFile {
  path: string;

  // Why the worker did not read the file.
  notRead: string;
}

@extension("additionalProperties", false)
model ComponentPacketComponent {
  // Lowercase letters, digits and hyphens, at most 64 characters.
  @pattern("^[a-z0-9]+(?:-[a-z0-9]+)*$")
  id: string;

  name: string;

  // The one behavior of the component.
  purpose: string;

  // The decision that the files of the component hide.
  groupingReason: string;

  // The path selectors of the files that the component owns.
  @minItems(1)
  paths: string[];

  // The path selectors of the files that `paths` selects and that the
  // component does not own.
  excludePaths?: string[];

  // Read records of files that the component owns.
  @minItems(1)
  readRefs: string[];
}

@extension("additionalProperties", false)
model ComponentPacketUnknownOwner {
  @minItems(1)
  paths: string[];

  // Why the files have no owner.
  reason: string;
}

// A mark on a component that does more than one thing. The mark is not a
// redesign proposal.
@extension("additionalProperties", false)
model ComponentPacketSplitCandidate {
  // The ID of a component of the packet.
  component: string;

  // Why the notes show more than one behavior.
  reason: string;

  // Two or more parts. No file is in two parts.
  @minItems(2)
  parts: ComponentPacketSplitPart[];
}

@extension("additionalProperties", false)
model ComponentPacketSplitPart {
  name: string;

  @minItems(1)
  paths: string[];

  @minItems(1)
  readRefs: string[];
}

// A component declaration of the target, such as a component.yaml file. The
// declaration is a claim that the worker compares with the code.
@extension("additionalProperties", false)
model ComponentPacketDeclaration {
  path: string;

  // True when the components of the packet agree with the declaration.
  kept: boolean;

  // How the declaration agrees or does not agree with the code.
  note: string;

  // Read records of the declaration file.
  @minItems(1)
  readRefs: string[];
}

// The published result of the component pass, component-model.json (pass 2).
// `components finish` makes it from the checked component packet: the values
// of the packet, and the owner of each file of the scope list. The interface
// pass, the comparison and the save pass read the components from this record.
@extension("additionalProperties", false)
model ComponentModel {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The artifact ID of the saved packet in run.yaml.
  packetRef: string;

  // The components of the packet, in the order of the packet.
  components: ComponentPacketComponent[];

  // Each file of the scope list with its owner, in the order of the paths.
  files: ComponentModelFile[];

  // The notes of the packet, in the order of the packet.
  fileNotes: ComponentPacketNote[];

  // The entries of the packet for the files that have no owner. Empty when
  // the packet has no such entry.
  unknownOwners: ComponentPacketUnknownOwner[];

  // The split candidates of the packet. Empty when the packet has none.
  splitCandidates: ComponentPacketSplitCandidate[];

  // The declarations of the packet. Empty when the packet has none.
  declarations: ComponentPacketDeclaration[];

  // The files that the attempt hid from the worker, as start.json has them.
  // Only when the attempt hid files.
  hidden?: PassHiddenPaths;

  // What the component model shows and does not show, in plain text.
  limits: string[];
}

// The owner of one file of the scope list.
@extension("additionalProperties", false)
model ComponentModelFile {
  path: string;

  // The ID of the component that owns the file, or null for an unknown owner.
  owner: string | null;

  // The reason of the entry of unknownOwners that selects the file, or null
  // for a file with an owner.
  reason: string | null;
}

// The surface inventory of the interface pass, surface.json (pass 3).
// `interfaces collect` saves it. For each component of the published component
// model, it lists each member that code outside the component can name: a
// top-level declaration that a file of the component exports, and each
// declaration that such a declaration holds. It has no usage data: it does not
// say which code uses a member.
@extension("additionalProperties", false)
model SurfaceInventory {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The artifact ID of the component model in run.yaml.
  componentModelRef: string;

  // The SHA-256 that run.yaml registers for the component model.
  @pattern("^[a-f0-9]{64}$")
  componentModelSha256: string;

  // The type checker that found the export routes.
  tool: SyntaxTool;

  // One entry for each component of the component model, in the order of the
  // model.
  components: SurfaceComponent[];

  // The files of a component that the inventory did not read, in the order of
  // the paths, each with the reason: not UTF-8 text, or larger than 2 MiB.
  skipped: SurfaceSkippedFile[];

  // What the inventory shows and does not show, in plain text.
  limits: string[];
}

// The surface of one component.
@extension("additionalProperties", false)
model SurfaceComponent {
  // The ID of the component in the component model.
  id: string;

  // The files of the component that the inventory read, in the order of the
  // paths: the JavaScript and TypeScript files that the component owns, less
  // the files with the Stage 1 role `tests` and the skipped files.
  files: string[];

  // The members, in the order of the paths of their files. In a file, each
  // top-level declaration is in source order, and the members that it holds
  // follow it in source order.
  members: SurfaceMember[];
}

// One member that code outside the component can name.
@extension("additionalProperties", false)
model SurfaceMember {
  // `<path>#<symbol>` for a top-level declaration, and
  // `<path>#<symbol>.<member>` for a declaration that it holds.
  id: string;

  // The file that declares the member.
  path: string;

  // The top-level declaration, as an edge of the call graph names it: its
  // name, `default` for a default export without a name, or `export=`.
  symbol: string;

  // The path of the member in the top-level declaration, such as `save` or
  // `Inner.run`, as an edge of the call graph names it. Null for the top-level
  // declaration.
  member: string | null;

  // `protected` for the TypeScript modifier, also when a declaration that
  // holds the member has it. A private member is not in the inventory.
  visibility: "public" | "protected";

  // True for a static member of a class.
  static: boolean;

  // The declarations of the member in its file, in source order. A member has
  // more than one for overloads, for a get and a set accessor, and for
  // declarations with one name that TypeScript merges.
  @minItems(1)
  declarations: SurfaceDeclaration[];

  // The export routes of the top-level declaration, in the order of the paths
  // and then of the names. A declaration that a top-level declaration holds
  // has the routes of that top-level declaration.
  @minItems(1)
  exportRoutes: SurfaceExportRoute[];
}

// One declaration of a member.
@extension("additionalProperties", false)
model SurfaceDeclaration {
  kind:
    | "function"
    | "class"
    | "interface"
    | "type"
    | "enum"
    | "variable"
    | "namespace"
    | "expression"
    | "method"
    | "property"
    | "accessor"
    | "enum-member";

  // The first and the last line of the declaration, from 1, without the
  // comments above it.
  @minItems(2)
  @maxItems(2)
  lines: integer[];

  // The signature of a function, a method or an accessor, as the source
  // writes it, with each run of white space as one space. Null for another
  // declaration.
  signature: string | null;
}

// One export route: a file of the component that exports the top-level
// declaration, and the export name in that file.
@extension("additionalProperties", false)
model SurfaceExportRoute {
  path: string;

  // The export name, such as `InvoiceStore`, `default` or `export=`.
  name: string;
}

// A file of a component that the inventory did not read, with the reason.
@extension("additionalProperties", false)
model SurfaceSkippedFile {
  path: string;
  reason: string;
}

// The result of the worker of the interface pass: one YAML file, the
// interface packet. `interfaces check` reads it. A member is the `id` of a
// member of the surface inventory of the attempt.
@extension("additionalProperties", false)
model InterfacePacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The class of each top-level member of the surface inventory, and of each
  // other member whose class differs from the class of the member that holds
  // it.
  classification: InterfacePacketClassification[];

  // One interface for each component that has a member with the class
  // `public` in the classification.
  interfaces: InterfacePacketInterface[];
}

// One class and one reason for one or more members.
@extension("additionalProperties", false)
model InterfacePacketClassification {
  @minItems(1)
  @maxItems(1000)
  members: string[];

  // `public`: another component needs the member to use the behavior in the
  // purpose of the component. `internal`: the member shows how the component
  // does its work. `unknown`: the code and the documents do not let the
  // worker decide.
  class: "public" | "internal" | "unknown";

  // Why the members have this class.
  reason: string;

  // Read records of the attempt. An entry with the class `public` needs
  // them: they hold each line of each declaration of its members.
  readRefs?: string[];
}

// The proposed interface of one component.
@extension("additionalProperties", false)
model InterfacePacketInterface {
  // The ID of the component in the component model.
  component: string;

  // What another component can do with the interface.
  summary: string;

  // One entry for each member of the component that an entry of the
  // classification marks public.
  @minItems(1)
  entries: InterfacePacketEntry[];
}

// One public member of an interface.
@extension("additionalProperties", false)
model InterfacePacketEntry {
  member: string;

  // What the member does for its user.
  description: string;

  // The worker does not have to write a signature: the tool takes it from the
  // surface inventory. A signature in the packet must equal a signature of the
  // member in the inventory.
  signature?: string;
}

// The published result of the interface pass, interface-model.json (pass 3).
// `interfaces finish` makes it from the checked interface packet and the
// surface inventory: the class of each member, and the proposed interface of
// each component. The comparison and the save pass read it.
@extension("additionalProperties", false)
model InterfaceModel {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The artifact ID of the saved packet in run.yaml.
  packetRef: string;

  // The artifact ID of the surface inventory of the attempt in run.yaml.
  surfaceRef: string;

  // The artifact ID of the component model of the run in run.yaml.
  componentModelRef: string;

  // The entries of the classification of the packet, in the order of the
  // packet.
  classification: InterfacePacketClassification[];

  // Each member of the surface inventory with its class, in the order of the
  // inventory.
  members: InterfaceModelMember[];

  // The interface of each component that has a public member, in the order
  // of the components of the inventory.
  interfaces: InterfaceModelInterface[];

  // What the interface model shows and does not show, in plain text.
  limits: string[];
}

// The class of one member of the surface inventory.
@extension("additionalProperties", false)
model InterfaceModelMember {
  // The ID of the member in the surface inventory.
  id: string;

  // The ID of the component of the member.
  component: string;

  class: "public" | "internal" | "unknown";

  // The number, from 1, of the entry of the classification that gives the
  // class.
  entry: integer;

  // True when that entry names a member that holds this member, and not this
  // member.
  inherited: boolean;
}

// The proposed interface of one component, with the fields that an interface
// of the baseline needs.
@extension("additionalProperties", false)
model InterfaceModelInterface {
  // `<component ID>-api`.
  id: string;

  // The name of the component and the word `interface`.
  name: string;

  // The ID of the component that owns the interface.
  component: string;

  summary: string;

  // The IDs of the public members of the component: the members of the
  // entries, in their order.
  publicAccess: string[];

  @minItems(1)
  entries: InterfaceModelEntry[];
}

// One public member of an interface of the model.
@extension("additionalProperties", false)
model InterfaceModelEntry {
  // A local ID from the name of the member, such as `invoice-store-save`. Each
  // entry of an interface has its own ID.
  id: string;

  // The name of the member: its symbol, and its member path after a dot.
  name: string;

  // The ID of the member in the surface inventory.
  member: string;

  // `function` for a member with a signature. Else `type` for a class, an
  // interface, a type, an enum or a namespace, and `data` for each other
  // member.
  kind: "function" | "type" | "data";

  description: string;

  // The signature of the packet, or the first signature of the member in the
  // surface inventory. Null for a member without a signature.
  signature: string | null;
}

// The freeze record of the model, freeze.json (pass 3). `interfaces finish`
// saves it. It names each record of the model with its SHA-256. Each later
// pass compares the records with these digests and stops on a difference.
@extension("additionalProperties", false)
model ModelFreeze {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The component model, the surface inventory and the interface model, in
  // this order.
  @minItems(3)
  @maxItems(3)
  records: ModelFreezeRecord[];

  // What the freeze shows and does not show, in plain text.
  limits: string[];
}

// One frozen record.
@extension("additionalProperties", false)
model ModelFreezeRecord {
  kind: "component-model" | "surface-inventory" | "interface-model";

  // The artifact ID of the record in run.yaml.
  ref: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;
}

// A position in a source file: the line and the column, each from 1. A byte
// order mark is not counted.
@extension("additionalProperties", false)
model CallGraphPosition {
  line: integer;
  column: integer;
}

// The call graph of a snapshot, call-graph.json (pass 4). `call-graph collect`
// saves it. No LLM takes part. The TypeScript type checker of the snapshot
// project binds each use site to the declaration that it names. An edge goes
// from a use site in one file to a declaration in another file of the
// snapshot. A use of a declaration of the same file has no edge. The record
// also counts the call sites of each file, and it lists the call sites that
// the type checker cannot bind.
@extension("additionalProperties", false)
model CallGraph {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  tool: SyntaxTool;

  // One group for each set of compiler settings that the settings record
  // gives to the files, in the order of the first file of each group.
  groups: CallGraphGroup[];

  // The edges in the order of the caller paths, and in source order in a file.
  // The record holds the first 100,000 edges.
  edges: CallGraphEdge[];

  // The number of edges after the first 100,000, which the record does not hold.
  omittedEdges: integer;

  // The call sites of each file of a group, in the order of the paths.
  coverage: CallGraphFileCoverage[];

  // The call sites that the type checker cannot bind, in the order of the
  // caller paths, and in source order in a file. The record holds the first
  // 2,000 sites of each reason.
  unbound: CallGraphUnboundSite[];

  // One entry for each reason, in the order of CallGraphUnboundReason.
  unboundCounts: CallGraphUnboundCount[];

  // The module names that the files of the groups load and that the compiler
  // settings do not resolve to a file, in the order of the names.
  unresolvedModules: CallGraphUnresolvedModule[];

  // The workspace members that the type checker finds by their names, in the
  // order of the names.
  packages: CallGraphPackage[];

  // The files that the call graph did not read, in the order of the paths.
  skipped: CallGraphSkippedFile[];

  // What the call graph shows and does not show, in plain text.
  limits: string[];
}

@extension("additionalProperties", false)
model CallGraphGroup {
  // The name of the compiler group, such as compiler-1.
  id: string;

  // The reference of the compiler settings in the settings record, or null
  // for a group that has no settings.
  compilerSettingsRef: string | null;

  // The files of the group in the order of their paths. The type checker of
  // the group makes edges only from these files.
  files: string[];
}

@extension("additionalProperties", false)
model CallGraphEdge {
  // <attempt ID>-edge-<number>, in the order of the record.
  id: string;

  // The ID of the compiler group whose type checker made the edge.
  group: string;

  // call: a call of a function. new: a `new` expression. jsx: a JSX element.
  // type: a use in a type. value: each other use of the value.
  kind: "call" | "new" | "jsx" | "type" | "value";

  from: CallGraphSite;
  to: CallGraphTarget;

  // The module name of the import that gives the caller the name, as the
  // source writes it, such as `../billing/index.js`. Null when no import of
  // the caller file gives the name.
  writtenPath: string | null;
}

// The use site of an edge.
@extension("additionalProperties", false)
model CallGraphSite {
  path: string;

  // The top-level declaration that holds the site, such as `OrderService`.
  // Null for a site at the top level of the module.
  symbol: string | null;

  // The nearest function or method with a name that holds the site, such as
  // `OrderService.place`. Null when no such function or method holds the site.
  declaration: string | null;

  start: CallGraphPosition;
  end: CallGraphPosition;
}

// The declaration that the use site names.
@extension("additionalProperties", false)
model CallGraphTarget {
  // The file that declares the target.
  path: string;

  // The top-level declaration, such as `createInvoice` or `InvoiceStore`.
  symbol: string;

  // The member of the declaration, such as `save` for `InvoiceStore.save`.
  // Null for the declaration itself.
  member: string | null;
}

// The call sites of one file. A call site is a call, a `new` expression, a
// tagged template, a decorator that is not a call, or a JSX element whose tag
// names a component. Each call site is in one of three classes.
@extension("additionalProperties", false)
model CallGraphFileCoverage {
  path: string;

  // The number of call sites of the file: bound + outside + unbound.
  callSites: integer;

  // The call sites whose callee the type checker binds to a declaration of
  // the snapshot: of another file, or of the same file.
  bound: integer;

  // The call sites whose target is outside the snapshot: a declaration of a
  // library file, a name of a package that the snapshot does not hold, or a
  // name that no file declares.
  outside: integer;

  // The call sites that the type checker cannot bind. `unbound` of the record
  // lists them, up to its limit.
  unbound: integer;
}

// Why the type checker cannot bind a call site.
// computed-member: the callee is an element access whose argument is not a
// text literal, such as handlers[name]().
// computed-callee: the callee is the value of an expression that is not a
// name or a member, such as pick(kind)().
// untyped-value: the callee is a member of a value of the type any or unknown.
// unresolved-type: the callee is a member of a value whose type the type
// checker cannot resolve, such as a type of a package that the snapshot does
// not hold.
// unknown-member: the type of the value does not have the member.
// unresolved-import: the callee starts with a name of an import that the type
// checker cannot resolve, and the module name has the kind relative, alias or
// snapshot-package.
union CallGraphUnboundReason {
  "computed-member",
  "computed-callee",
  "untyped-value",
  "unresolved-type",
  "unknown-member",
  "unresolved-import",
}

// A call site that the type checker cannot bind.
@extension("additionalProperties", false)
model CallGraphUnboundSite {
  // <attempt ID>-unbound-<number>, in the order of the record.
  id: string;

  // The ID of the compiler group whose type checker read the site.
  group: string;

  // What the site starts. call: a call, a tagged template or a decorator.
  // new: a `new` expression. jsx: a JSX element.
  kind: "call" | "new" | "jsx";

  reason: CallGraphUnboundReason;

  // The site. `start` and `end` give the name of the member that the site
  // calls, such as `run` in `data.run()`. Without such a name, they give the
  // callee, such as `handlers[name]`.
  from: CallGraphSite;

  // The first 200 code units of the text of the callee, such as `handlers[name]`.
  expression: string;

  // The module name of the import that gives the first name of the callee, as
  // the source writes it. Null when no import of the caller file gives it.
  writtenPath: string | null;
}

// The number of unbound call sites with one reason.
@extension("additionalProperties", false)
model CallGraphUnboundCount {
  reason: CallGraphUnboundReason;

  // The number of unbound call sites with this reason.
  sites: integer;

  // The number of these sites that `unbound` of the record holds.
  saved: integer;
}

// The kind of a module name that does not resolve to a file.
// relative: the name starts with ./, ../ or /.
// alias: the name matches a key of the paths option as TypeScript matches it,
// or it starts with #. A key * alone does not make an alias.
// snapshot-package: the name is the name of a package whose package.json is in
// the snapshot.
// external: another name, such as a package or a module of the runtime that
// the snapshot does not hold.
union CallGraphModuleKind {
  "relative",
  "alias",
  "snapshot-package",
  "external",
}

// A module name that files of the groups load and that the compiler settings
// do not resolve to a file.
@extension("additionalProperties", false)
model CallGraphUnresolvedModule {
  // The module name as the source writes it, such as `node:test`.
  name: string;

  kind: CallGraphModuleKind;

  // The number of imports of the files of the groups that write this name.
  imports: integer;
}

// A workspace member of the snapshot that the type checker of the call graph
// finds by its name, as through a link in a node_modules folder.
@extension("additionalProperties", false)
model CallGraphPackage {
  // The name of the package, such as `@shop/model`.
  name: string;

  // The folder of the package in the snapshot, such as `packages/model`.
  path: string;

  // The file that declares the workspace, such as `package.json` or
  // `pnpm-workspace.yaml`.
  workspace: string;
}

// A file that the call graph did not read, with the reason.
@extension("additionalProperties", false)
model CallGraphSkippedFile {
  path: string;
  reason: string;
}

// The comparison of the call graph with the frozen model, comparison.json
// (pass 5). `comparison collect` saves it. No LLM takes part. The tool reads
// each edge of the call graph one time and puts it in one class: a use in one
// component, a use of a public member, a leak, an unclassified use or an
// unowned use. A leak is a use of a member that the frozen classification
// gives the class internal, from a file of another component. It is a leak
// against the proposed interface, and not a rule violation. The record lists
// each edge that is not a use in one component.
@extension("additionalProperties", false)
model Comparison {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The records that the comparison read: the freeze record, the component
  // model, the interface model, the call graph and the scope list of the
  // component pass, in this order.
  @minItems(5)
  @maxItems(5)
  inputs: ComparisonInput[];

  // The number of edges of the call graph in each class.
  edges: ComparisonEdgeCounts;

  // The call sites of the call graph record, and those that the type checker
  // did not bind. The comparison cannot compare an unbound call site.
  callSites: ComparisonCallSites;

  // The totals of the leak groups and of the use groups, by the role of the
  // caller.
  leaks: ComparisonRoleCounts;

  uses: ComparisonRoleCounts;

  // The leak groups, in the order of the target components in the component
  // model, then of the members in the interface model, then of the caller
  // components in the component model, then of the caller roles.
  leakGroups: ComparisonGroup[];

  // The groups of the uses of public members, in the same order.
  useGroups: ComparisonGroup[];

  // The groups of the unclassified uses, in the order of the target
  // components in the component model, then of the member IDs, then of the
  // caller components, then of the caller roles.
  unclassifiedGroups: ComparisonUnclassifiedGroup[];

  // The unowned uses, in the order of the edges of the call graph.
  unownedSites: ComparisonUnownedSite[];

  // Each file without an owner that is an end of an unowned use, in the order
  // of the paths.
  unownedFiles: ComparisonUnownedFile[];

  // The IDs of the components that one or more leak groups with the caller
  // role production name as the target, in the order of the component model.
  leakyComponents: string[];

  // The summary of each component of the component model, in its order.
  components: ComparisonComponent[];

  // The split evidence of each split candidate of the component model, in
  // its order.
  splitEvidence: ComparisonSplitEvidence[];

  // What the comparison shows and does not show, in plain text.
  limits: string[];
}

// A record that the comparison read, with the SHA-256 of the bytes that it
// read.
@extension("additionalProperties", false)
model ComparisonInput {
  kind:
    | "model-freeze"
    | "component-model"
    | "interface-model"
    | "call-graph"
    | "scope-list";

  // The artifact ID of the record in run.yaml.
  ref: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;
}

// The edges of the call graph record by class. Each edge is in one class, so
// the five classes together have `total` edges.
@extension("additionalProperties", false)
model ComparisonEdgeCounts {
  // The edges that the call graph record holds.
  total: integer;

  // The caller file and the target file have the same owner.
  sameOwner: integer;

  // The files have different owners, and the class of the member is public.
  publicUses: integer;

  // The files have different owners, and the class of the member is internal.
  leaks: integer;

  // The files have different owners, and the member has the class unknown or
  // is not in the surface inventory.
  unclassified: integer;

  // The caller file or the target file has no owner.
  unowned: integer;

  // The edges that the call graph record does not hold. The comparison did
  // not read them.
  omitted: integer;
}

// A number of call sites of the call graph record, and the number of them
// that the type checker did not bind.
@extension("additionalProperties", false)
model ComparisonCallSites {
  total: integer;
  unbound: integer;
}

// The role of a file, from the scope list of the component pass. test: the
// file has the Stage 1 role tests. production: the file is a production
// source file of the scope list. other: each other file, such as a generated
// file, and a file that the scope list does not have.
union ComparisonRole {
  "production",
  "test",
  "other",
}

// The use sites of one caller component and one caller role that go to one
// member of another component: a leak group when the class of the member is
// internal, and a use group when it is public.
@extension("additionalProperties", false)
model ComparisonGroup {
  // <attempt ID>-leak-<number> or <attempt ID>-use-<number>, in the order of
  // the list, from 1.
  id: string;

  // The ID of the component that owns the member.
  component: string;

  // The ID of the member that an entry of the classification names: the
  // target of each site, or the nearest member that holds the target.
  member: string;

  // The number, from 1, of that entry of the classification in the interface
  // model.
  entry: integer;

  // The ID of the component that owns the caller files.
  callerComponent: string;

  // The role of the caller files.
  callerRole: ComparisonRole;

  // The use sites, in the order of the edges of the call graph.
  @minItems(1)
  sites: ComparisonSite[];
}

// One use site of a group: one edge of the call graph.
@extension("additionalProperties", false)
model ComparisonSite {
  // The ID of the edge in the call graph.
  edgeRef: string;

  // A site with the kind type is a use in a type. The record counts such a
  // leak apart.
  kind: "call" | "new" | "jsx" | "type" | "value";

  // The use site of the edge.
  from: CallGraphSite;

  // The target of the edge in the form of a member ID: <path>#<symbol>, and
  // the member after a dot. It is the member of the group, or a member that
  // the member of the group holds.
  target: string;

  // The written path of the edge. A use of a public member through an
  // implementation file is not a leak, and the record keeps the path.
  writtenPath: string | null;
}

// The uses of one caller component and one caller role that the comparison
// cannot classify, and that go to one declaration of another component.
@extension("additionalProperties", false)
model ComparisonUnclassifiedGroup {
  // <attempt ID>-unclassified-<number>, in the order of the list, from 1.
  id: string;

  // The ID of the component that owns the target file.
  component: string;

  // unknown-class: the classification gives the named member the class
  // unknown. test-file: the target file has the role test, so the surface
  // inventory has no member of it. no-member: no member of the interface
  // model is or holds the target.
  reason: "unknown-class" | "test-file" | "no-member";

  // unknown-class: the ID of the named member. Else the top-level declaration
  // of the target, in the form <path>#<symbol>.
  member: string;

  // unknown-class: the number, from 1, of the entry of the classification
  // that names the member. Else null.
  entry: integer | null;

  callerComponent: string;
  callerRole: ComparisonRole;

  @minItems(1)
  sites: ComparisonSite[];
}

// One unowned use: an edge whose caller file or target file has no owner.
@extension("additionalProperties", false)
model ComparisonUnownedSite {
  edgeRef: string;
  kind: "call" | "new" | "jsx" | "type" | "value";
  from: CallGraphSite;

  // The target of the edge in the form of a member ID.
  target: string;

  writtenPath: string | null;

  // The owner and the role of the caller file. Null for a file without an
  // owner.
  callerComponent: string | null;

  callerRole: ComparisonRole;

  // The owner and the role of the target file.
  component: string | null;

  targetRole: ComparisonRole;

  // The class of the named member of the target, when the target file has an
  // owner and the edge has a named member. Else null. With the class
  // internal, the use is a leak when the caller file gets another owner.
  class: "public" | "internal" | "unknown" | null;
}

// A file without an owner that is an end of one or more unowned uses.
@extension("additionalProperties", false)
model ComparisonUnownedFile {
  path: string;

  // The reason of the component model for a file without an owner. Null for
  // a file that the component model does not list.
  reason: string | null;

  role: ComparisonRole;

  // The number of unowned uses whose caller file is this file, and the number
  // of them that go to a member with the class internal.
  usesOut: integer;

  internalUsesOut: integer;

  // The number of unowned uses whose target file is this file, and the IDs of
  // the components that own their caller files, in the order of the
  // component model.
  usesIn: integer;

  callerComponents: string[];
}

// The summary of one component.
@extension("additionalProperties", false)
model ComparisonComponent {
  // The ID of the component.
  id: string;

  // The leak groups whose member the component owns, by caller role.
  leaksIn: ComparisonRoleCounts;

  // The leak groups whose caller files the component owns, by caller role.
  leaksOut: ComparisonRoleCounts;

  // The use groups whose member the component owns, by caller role.
  usesIn: ComparisonRoleCounts;

  // The number of members of the component that an entry of the
  // classification names with the class public.
  publicMembers: integer;

  // The IDs of those members that no site of a use group with the caller
  // role production uses, in the order of the interface model. A site uses a
  // member when its target is the member or a member that it holds.
  unusedPublicMembers: string[];

  // The call sites of the files that the component owns, and those that the
  // type checker did not bind.
  callSites: ComparisonCallSites;
}

// The edges of the call graph for one split candidate of the component
// model: the uses between its parts, and the users of each part. The numbers
// are evidence for the candidate or against it. They decide nothing.
@extension("additionalProperties", false)
model ComparisonSplitEvidence {
  // The ID of the component of the split candidate.
  component: string;

  // The parts of the candidate, in its order.
  @minItems(2)
  parts: ComparisonSplitPart[];

  // The number of files of the component model that the component owns and
  // that are in no part.
  restFiles: integer;
}

// One part of a split candidate with the edges of its files.
@extension("additionalProperties", false)
model ComparisonSplitPart {
  // The name of the part in the split candidate.
  name: string;

  // The files of the component model that the path selectors of the part
  // select, in the order of the paths.
  files: string[];

  // The edges between two files of the part.
  internalEdges: integer;

  // The edges from a file of this part to a file of each other part, in the
  // order of the parts.
  toParts: ComparisonPartEdges[];

  // The edges from a file of this part to a file of the component that is
  // in no part, and the edges in the other direction.
  toRest: integer;

  fromRest: integer;

  // The other components whose production files use a file of this part,
  // with the number of edges, in the order of the component model.
  users: ComparisonPartUser[];

  // The edges to a file of this part from a test file or another file that
  // is not production code, of another component.
  otherUses: integer;

  // The edges to a file of this part from a file without an owner.
  unownedUses: integer;
}

// The edges to the files of another part of the same split candidate.
@extension("additionalProperties", false)
model ComparisonPartEdges {
  part: string;
  edges: integer;
}

// A component that uses a part of a split candidate from production code.
@extension("additionalProperties", false)
model ComparisonPartUser {
  component: string;
  edges: integer;
}

// The review list of the leak review, leak-groups.json (pass 5, ticket L6).
// `comparison collect` saves it for the worker that explains the leak groups.
// It has each leak group of the comparison record with what the worker needs
// to read: the declarations of the member, the reason of its class, and the
// use sites.
@extension("additionalProperties", false)
model ComparisonReviewList {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // Each leak group of the comparison record, in its order.
  groups: ComparisonReviewGroup[];

  // What the review list shows and does not show, in plain text.
  limits: string[];
}

// One leak group of the review list.
@extension("additionalProperties", false)
model ComparisonReviewGroup {
  // The ID of the leak group in the comparison record.
  id: string;

  // The component that owns the member, and the ID of the member.
  component: string;

  member: string;

  // The file of the member, and its declarations in the surface inventory.
  path: string;

  @minItems(1)
  declarations: ComparisonReviewDeclaration[];

  // The number of the entry of the classification that gives the member the
  // class internal, and the reason of that entry.
  entry: integer;

  reason: string;
  callerComponent: string;
  callerRole: ComparisonRole;

  // Each use site of the group, in the order of the comparison record.
  @minItems(1)
  sites: ComparisonReviewSite[];
}

// A declaration of the member of a leak group, from the surface inventory.
@extension("additionalProperties", false)
model ComparisonReviewDeclaration {
  kind: string;

  // The first and the last line, from 1.
  @minItems(2)
  @maxItems(2)
  lines: integer[];

  signature: string | null;
}

// A use site of a leak group in the review list.
@extension("additionalProperties", false)
model ComparisonReviewSite {
  path: string;

  // The line of the site, from 1.
  line: integer;

  // The nearest function or method with a name that holds the site, or null.
  declaration: string | null;

  kind: "call" | "new" | "jsx" | "type" | "value";
}

// The packet of the worker of the leak review, packet.yaml of the review
// folder of `comparison finish`. `comparison check` reads it.
@extension("additionalProperties", false)
model ComparisonReviewPacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // One entry for each leak group that the worker explains.
  explanations: ComparisonPacketExplanation[];

  // The leak groups that the worker does not explain, with the reason.
  notExplained?: ComparisonPacketNotExplained[];
}

// The selection of the worker for a leak group. leak: the caller depends on
// an implementation detail. interface-too-narrow: the member belongs in the
// public list. wrong-owner: the caller files or the file of the member
// belong to the other component of the group. unclear: evidence is missing.
union ComparisonReviewSelection {
  "leak",
  "interface-too-narrow",
  "wrong-owner",
  "unclear",
}

// The explanation of one leak group.
@extension("additionalProperties", false)
model ComparisonPacketExplanation {
  // The ID of the leak group.
  group: string;

  selection: ComparisonReviewSelection;
  explanation: string;

  // Only for the selection wrong-owner. caller: the caller files of the
  // group belong to the component of the member. member: the file of the
  // member belongs to the component of the caller.
  owner?: "caller" | "member";

  // Only for the selection leak (ticket L7): the ID of a member with the
  // class public that gives the caller the same thing.
  publicMember?: string;

  // Read records of the attempt that hold each declaration of the member
  // and one or more use sites of the group.
  @minItems(1)
  readRefs: string[];

  // Search records of the attempt that the explanation uses (ticket L7).
  @minItems(1)
  searchRefs?: string[];
}

// Leak groups without an explanation, such as groups from test code.
@extension("additionalProperties", false)
model ComparisonPacketNotExplained {
  @minItems(1)
  @maxItems(1000)
  groups: string[];

  reason: string;
}

// The leak review, leak-review.json (pass 5, ticket L6). `comparison finish`
// saves it. It has the selection of the worker for each leak group, and the
// proposals that the tool makes from the selections. A proposal is a
// separate record: the frozen model does not change.
@extension("additionalProperties", false)
model ComparisonReview {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The artifact IDs in run.yaml of the saved packet, of the comparison
  // record and of the review list of the attempt.
  packetRef: string;

  comparisonRef: string;
  listRef: string;

  // Each leak group of the comparison record, in its order.
  groups: ComparisonReviewedGroup[];

  // The proposals, in the order of the first leak group of each proposal.
  proposals: ComparisonProposal[];

  // The number of leak groups of each selection, for each caller role.
  counts: ComparisonReviewRoleCounts;

  // What the leak review shows and does not show, in plain text.
  limits: string[];
}

// One leak group of the leak review, with the selection of the worker.
@extension("additionalProperties", false)
model ComparisonReviewedGroup {
  // The ID of the leak group in the comparison record.
  group: string;

  component: string;
  member: string;
  callerComponent: string;
  callerRole: ComparisonRole;

  // The number of use sites of the group.
  sites: integer;

  // The selection of the packet, or not-explained for a group of
  // notExplained.
  selection: ComparisonReviewSelection | "not-explained";

  // The explanation of the packet, or the reason of the entry of
  // notExplained.
  explanation: string;

  // The owner of the packet for the selection wrong-owner. Else null.
  owner: "caller" | "member" | null;

  // The public member of the packet for the selection leak, or null
  // (ticket L7).
  publicMember: string | null;

  // The read references of the explanation. Empty for a group that is not
  // explained.
  readRefs: string[];

  // The search references of the explanation. Empty when it has none
  // (ticket L7).
  searchRefs: string[];
}

// A proposal, from one or more selections. make-public: the member belongs
// in the public list. change-owner: files belong to another component.
// use-public (ticket L7): the callers can use a public member in place of
// the internal member. The first two are proposals for the model, and the
// third is a proposal for the code of the callers. No tool applies a
// proposal.
@extension("additionalProperties", false)
model ComparisonProposal {
  // <attempt ID>-proposal-<number>, in the order of the list, from 1.
  id: string;

  kind: "make-public" | "change-owner" | "use-public";

  // The leak groups whose selections give the proposal, in their order.
  @minItems(1)
  groupRefs: string[];

  // make-public: the ID of the member. use-public: the ID of the internal
  // member of the groups. Else null.
  member: string | null;

  // use-public: the ID of the public member. Else null.
  publicMember: string | null;

  // change-owner: the files, the component that owns them now, and the
  // component of the proposal. Else an empty list and null.
  paths: string[];

  from: string | null;
  to: string | null;
}

// The counts of the leak review for each caller role.
@extension("additionalProperties", false)
model ComparisonReviewRoleCounts {
  production: ComparisonReviewCounts;
  test: ComparisonReviewCounts;
  other: ComparisonReviewCounts;
}

// The number of leak groups of each selection of the leak review.
@extension("additionalProperties", false)
model ComparisonReviewCounts {
  leak: integer;
  interfaceTooNarrow: integer;
  wrongOwner: integer;
  unclear: integer;
  notExplained: integer;
}

// The counts of the groups of each caller role.
@extension("additionalProperties", false)
model ComparisonRoleCounts {
  production: ComparisonCount;
  test: ComparisonCount;
  other: ComparisonCount;
}

// A number of groups, the number of their sites, and the number of those
// sites that have the kind type.
@extension("additionalProperties", false)
model ComparisonCount {
  groups: integer;
  sites: integer;
  typeSites: integer;
}

// A source range that the worker of a pass read, read-NNN.json. The `read`
// action of a pass command saves it. A packet of the pass cites the record by
// its `id`. A read is at most 300 lines and 100 KiB of numbered text, from a
// UTF-8 file of at most 2 MiB that the inventory lists.
@extension("additionalProperties", false)
model PassRead {
  formatVersion: 1;

  // <attempt ID>-read-<NNN>, with the number of the file name.
  id: string;

  attemptId: string;
  snapshotRef: string;
  path: string;

  // The SHA-256 of the file in the inventory.
  @pattern("^[a-f0-9]{64}$")
  sha256: string;

  // The first and the last line of the range, from 1.
  @minItems(2)
  @maxItems(2)
  lines: integer[];

  // The number of lines of the file, counted as the outline counts them.
  totalLines: integer;

  // The lines of the range, each as `<number>: <text>`, joined with line feeds.
  text: string;
}

// One text search of the snapshot by the worker of a pass, search-NNN.json. The
// `search` action of a pass command saves it. ripgrep searches each regular
// file of the snapshot that the attempt does not hide. A match is a line of
// text. It is not a resolved reference, an import or a use.
@extension("additionalProperties", false)
model PassSearch {
  formatVersion: 1;

  // <attempt ID>-search-<NNN>, with the number of the file name.
  id: string;

  attemptId: string;
  snapshotRef: string;
  query: PassSearchQuery;

  // truncated when the record does not hold each matching line. A truncated
  // list and a no-match outcome do not show that a text is absent outside the
  // scope and the limits of the search.
  outcome: "match" | "no-match" | "truncated";

  tool: PassSearchTool;
  scope: PassSearchScope;
  limits: PassSearchLimits;

  // The number of matching lines that ripgrep reported.
  matchedLines: integer;

  matches: PassSearchMatch[];

  // The files in which ripgrep stopped at the limit of matching lines for a file.
  filesAtMatchLimit: string[];

  // What the search covers and does not cover, in plain text.
  notes: string[];
}

@extension("additionalProperties", false)
model PassSearchQuery {
  text: string;

  // fixed-string for the exact text, pattern for a ripgrep regular expression.
  kind: "fixed-string" | "pattern";
}

// The ripgrep program of the tool checkout and its call.
@extension("additionalProperties", false)
model PassSearchTool {
  name: "ripgrep";
  version: string;
  program: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;

  // The arguments of the call. In an attempt that hides files, the call also
  // has one exclusion for each hidden file, which the record does not list.
  arguments: string[];

  removedEnvironment: string[];
  exitCode: integer | null;
}

// The files that the search covers.
@extension("additionalProperties", false)
model PassSearchScope {
  root: "snapshot";
  inventoryRef: string;
  indexedRegularFiles: integer;
  searchedFiles: integer;
  symbolicLinks: integer;
  captureExclusions: PassSearchExclusions;

  // The number of files that the attempt hides. ripgrep did not search them.
  // Only when the attempt hides files.
  hiddenFiles?: integer;
}

// The capture exclusion rules of Stage 1, which decided the files of the snapshot.
@extension("additionalProperties", false)
model PassSearchExclusions {
  ref: string;
  path: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;

  rules: string[];
}

@extension("additionalProperties", false)
model PassSearchLimits {
  maxMatchesPerFile: integer;
  maxMatches: integer;
  maxLineCodeUnits: integer;
  maxOutputBytes: integer;
  timeoutMs: integer;
}

@extension("additionalProperties", false)
model PassSearchMatch {
  path: string;

  @pattern("^[a-f0-9]{64}$")
  sha256: string;

  line: integer;

  // The line without its line ending. truncated when the record cut a long line.
  text: string;

  truncated: boolean;
  validUtf8: boolean;
}

// The record of the save pass, save.json (pass 6, ticket S1). `save collect`
// saves it with the four candidates of the fixed files: the baseline, the
// discovery result, the findings record and the report (ticket S3). It names
// each record that the pass read, and it gives the numbers of the first three
// candidates.
@extension("additionalProperties", false)
model SaveRecord {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;

  // The records that the save pass read, each with the SHA-256 of the bytes
  // that it read.
  @minItems(1)
  inputs: SaveInput[];

  // The four candidates, in this order: the baseline, the discovery result,
  // the findings record and the report.
  @minItems(4)
  @maxItems(4)
  candidates: SaveCandidate[];

  baseline: SaveBaselineNumbers;

  // The numbers of questions and of gaps of the discovery result, and of
  // them, the number that the save pass made.
  discovery: SaveDiscoveryNumbers;

  findings: SaveFindingsNumbers;

  // What the fixed files show and do not show, in plain text.
  limits: string[];
}

// A record that the save pass read. read-record: the first read record of a
// component, which gives the scope note of the component. These records come
// after the eleven other records, in the order of the components.
@extension("additionalProperties", false)
model SaveInput {
  kind:
    | "stage-1-inputs"
    | "stage-1-discovery"
    | "inventory"
    | "model-freeze"
    | "component-model"
    | "scope-list"
    | "surface-inventory"
    | "interface-model"
    | "call-graph"
    | "comparison"
    | "leak-review"
    | "read-record";

  // The artifact ID of the record in run.yaml.
  ref: string;

  sha256: string;
}

// A candidate of a fixed file in the attempt of the save pass. report: the
// Markdown text that the tool makes from the three other candidates.
@extension("additionalProperties", false)
model SaveCandidate {
  kind: "baseline" | "discovery" | "findings" | "report";

  // The file name in the attempt folder, and the path of the fixed file in
  // the run that `save finish` writes.
  name: string;

  fixedPath: string;
  sha256: string;
}

// The numbers of the candidate of the fixed baseline.
@extension("additionalProperties", false)
model SaveBaselineNumbers {
  id: string;
  components: integer;
  interfaces: integer;

  // The public entries of the interface model, and the entries that the
  // documentation of the baseline has. An interface has at most 32
  // documentation entries.
  entries: integer;

  documentedEntries: integer;
  publicOperations: integer;
  privateOperations: integer;
  units: integer;
  accesses: SaveAccessNumbers;
  sourceNotes: integer;

  // The size of the boundary review as compact JSON, in bytes of UTF-8.
  reviewBytes: integer;
}

// The use sites of the comparison record that are accesses of the baseline.
// kept is the number of accesses, and total is the number in the comparison
// record.
@extension("additionalProperties", false)
model SaveAccessNumbers {
  // The sites of the leak groups.
  leakSites: SaveKept;

  // The groups of uses of public members. A group gives one access: its
  // first site.
  useGroups: SaveKept;

  // The uses of an internal member from a file without an owner. A pair of a
  // caller file and a member gives one access.
  unownedUses: SaveKept;

  // The sites that have the line, the kind, the member and the written path
  // of an earlier access of the baseline. They give no access.
  mergedSites: integer;
}

@extension("additionalProperties", false)
model SaveKept {
  kept: integer;
  total: integer;
}

@extension("additionalProperties", false)
model SaveDiscoveryNumbers {
  questions: integer;
  gaps: integer;
  madeQuestions: integer;
  madeGaps: integer;
}

@extension("additionalProperties", false)
model SaveFindingsNumbers {
  leakGroups: integer;
  splitCandidates: integer;
  proposals: integer;
}

// The record of the facts that the pass workflow does not assess,
// not-assessed.json (pass 6, ticket S1). The fixed discovery result names it
// as its entry analysis and as its resource access record.
@extension("additionalProperties", false)
model SaveNotAssessed {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  entryAnalysis: SaveNotAssessedFact;
  resourceAccess: SaveNotAssessedFact;
  limits: string[];
}

@extension("additionalProperties", false)
model SaveNotAssessedFact {
  status: "not-assessed";
  reason: string;
}

// The record of the publication of the save pass, finish.json. `save finish`
// saves it first. It has the time of completion of the run, and each fixed
// file with its artifact ID, its path and the SHA-256 of its bytes.
@extension("additionalProperties", false)
model SaveFinish {
  formatVersion: 1;
  attemptId: string;

  // The time of the first `save finish` of the attempt, in UTC.
  completedAt: string;

  @minItems(4)
  @maxItems(4)
  fixed: SaveFixedFile[];
}

@extension("additionalProperties", false)
model SaveFixedFile {
  kind: "baseline" | "discovery" | "findings" | "report";
  ref: string;
  path: string;
  sha256: string;
}
