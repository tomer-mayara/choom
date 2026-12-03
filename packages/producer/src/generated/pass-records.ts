// Generated from TypeSpec by bun run contracts:generate. Do not edit.

export interface ComponentFileNote {
  path: string;
  does: string;
  hides: Array<string>;
  state: string | null;
  words: Array<string>;
  readRefs: Array<string>;
}

export interface ComponentModel {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  packetRef: string;
  components: Array<ComponentPacketComponent>;
  files: Array<ComponentModelFile>;
  fileNotes: Array<ComponentPacketNote>;
  unknownOwners: Array<ComponentPacketUnknownOwner>;
  splitCandidates: Array<ComponentPacketSplitCandidate>;
  declarations: Array<ComponentPacketDeclaration>;
  hidden?: PassHiddenPaths;
  limits: Array<string>;
}

export interface ComponentModelFile {
  path: string;
  owner: string | null;
  reason: string | null;
}

export interface ComponentPacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  fileNotes: Array<ComponentPacketNote>;
  components: Array<ComponentPacketComponent>;
  unknownOwners?: Array<ComponentPacketUnknownOwner>;
  splitCandidates?: Array<ComponentPacketSplitCandidate>;
  declarations?: Array<ComponentPacketDeclaration>;
}

export interface ComponentPacketComponent {
  id: string;
  name: string;
  purpose: string;
  groupingReason: string;
  paths: Array<string>;
  excludePaths?: Array<string>;
  readRefs: Array<string>;
}

export interface ComponentPacketDeclaration {
  path: string;
  kept: boolean;
  note: string;
  readRefs: Array<string>;
}

export type ComponentPacketNote = ComponentFileNote | ComponentUnreadFile;

export interface ComponentPacketSplitCandidate {
  component: string;
  reason: string;
  parts: Array<ComponentPacketSplitPart>;
}

export interface ComponentPacketSplitPart {
  name: string;
  paths: Array<string>;
  readRefs: Array<string>;
}

export interface ComponentPacketUnknownOwner {
  paths: Array<string>;
  reason: string;
}

export interface ComponentScope {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  reviewRef: string;
  files: Array<ComponentScopeFile>;
  limits: Array<string>;
}

export interface ComponentScopeFile {
  path: string;
  roles: Array<string>;
  roleRefs: Array<string>;
  noteRequired: boolean;
}

export interface ComponentUnreadFile {
  path: string;
  notRead: string;
}

export interface InterfaceModel {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  packetRef: string;
  surfaceRef: string;
  componentModelRef: string;
  classification: Array<InterfacePacketClassification>;
  members: Array<InterfaceModelMember>;
  interfaces: Array<InterfaceModelInterface>;
  limits: Array<string>;
}

export interface InterfaceModelEntry {
  id: string;
  name: string;
  member: string;
  kind: "function" | "type" | "data";
  description: string;
  signature: string | null;
}

export interface InterfaceModelInterface {
  id: string;
  name: string;
  component: string;
  summary: string;
  publicAccess: Array<string>;
  entries: Array<InterfaceModelEntry>;
}

export interface InterfaceModelMember {
  id: string;
  component: string;
  class: "public" | "internal" | "unknown";
  entry: number;
  inherited: boolean;
}

export interface InterfacePacket {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  classification: Array<InterfacePacketClassification>;
  interfaces: Array<InterfacePacketInterface>;
}

export interface InterfacePacketClassification {
  members: Array<string>;
  class: "public" | "internal" | "unknown";
  reason: string;
  readRefs?: Array<string>;
}

export interface InterfacePacketEntry {
  member: string;
  description: string;
  signature?: string;
}

export interface InterfacePacketInterface {
  component: string;
  summary: string;
  entries: Array<InterfacePacketEntry>;
}

export interface ModelFreeze {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  records: Array<ModelFreezeRecord>;
  limits: Array<string>;
}

export interface ModelFreezeRecord {
  kind: "component-model" | "surface-inventory" | "interface-model";
  ref: string;
  sha256: string;
}

export interface Outline {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  tool: SyntaxTool;
  files: Array<OutlineFile>;
  skipped: Array<OutlineSkippedFile>;
  limits: Array<string>;
}

export interface OutlineDeclaration {
  name: string | null;
  kind: "function" | "class" | "interface" | "type" | "enum" | "variable" | "namespace" | "expression";
  exportNames: Array<string>;
  lines: Array<number>;
  members: Array<OutlineMember>;
}

export interface OutlineFile {
  path: string;
  sha256: string;
  lineCount: number;
  declarations: Array<OutlineDeclaration>;
  reExports: number;
  syntaxErrors: number;
}

export interface OutlineMember {
  name: string;
  kind: "constructor" | "method" | "property" | "accessor";
  visibility: "public" | "protected" | "private";
  static: boolean;
  lines: Array<number>;
}

export interface OutlineSkippedFile {
  path: string;
  reason: string;
}

export interface PassAttemptStart {
  formatVersion: 1;
  command: string;
  attemptId: string;
  runRef: string;
  snapshotRef: string;
  inventoryRef: string;
  inventorySha256: string;
  startedAt: string;
  hidden?: PassHiddenPaths;
}

export interface PassHiddenPaths {
  patterns: Array<string>;
  paths: Array<string>;
}

export interface PassRead {
  formatVersion: 1;
  id: string;
  attemptId: string;
  snapshotRef: string;
  path: string;
  sha256: string;
  lines: Array<number>;
  totalLines: number;
  text: string;
}

export interface PassSearch {
  formatVersion: 1;
  id: string;
  attemptId: string;
  snapshotRef: string;
  query: PassSearchQuery;
  outcome: "match" | "no-match" | "truncated";
  tool: PassSearchTool;
  scope: PassSearchScope;
  limits: PassSearchLimits;
  matchedLines: number;
  matches: Array<PassSearchMatch>;
  filesAtMatchLimit: Array<string>;
  notes: Array<string>;
}

export interface PassSearchExclusions {
  ref: string;
  path: string;
  sha256: string;
  rules: Array<string>;
}

export interface PassSearchLimits {
  maxMatchesPerFile: number;
  maxMatches: number;
  maxLineCodeUnits: number;
  maxOutputBytes: number;
  timeoutMs: number;
}

export interface PassSearchMatch {
  path: string;
  sha256: string;
  line: number;
  text: string;
  truncated: boolean;
  validUtf8: boolean;
}

export interface PassSearchQuery {
  text: string;
  kind: "fixed-string" | "pattern";
}

export interface PassSearchScope {
  root: "snapshot";
  inventoryRef: string;
  indexedRegularFiles: number;
  searchedFiles: number;
  symbolicLinks: number;
  captureExclusions: PassSearchExclusions;
  hiddenFiles?: number;
}

export interface PassSearchTool {
  name: "ripgrep";
  version: string;
  program: string;
  sha256: string;
  arguments: Array<string>;
  removedEnvironment: Array<string>;
  exitCode: number | null;
}

export interface SurfaceComponent {
  id: string;
  files: Array<string>;
  members: Array<SurfaceMember>;
}

export interface SurfaceDeclaration {
  kind: "function" | "class" | "interface" | "type" | "enum" | "variable" | "namespace" | "expression" | "method" | "property" | "accessor" | "enum-member";
  lines: Array<number>;
  signature: string | null;
}

export interface SurfaceExportRoute {
  path: string;
  name: string;
}

export interface SurfaceInventory {
  formatVersion: 1;
  attemptId: string;
  snapshotRef: string;
  componentModelRef: string;
  componentModelSha256: string;
  tool: SyntaxTool;
  components: Array<SurfaceComponent>;
  skipped: Array<SurfaceSkippedFile>;
  limits: Array<string>;
}

export interface SurfaceMember {
  id: string;
  path: string;
  symbol: string;
  member: string | null;
  visibility: "public" | "protected";
  static: boolean;
  declarations: Array<SurfaceDeclaration>;
  exportRoutes: Array<SurfaceExportRoute>;
}

export interface SurfaceSkippedFile {
  path: string;
  reason: string;
}

export interface SyntaxTool {
  name: string;
  node: string;
  tsMorph: string;
  typescript: string;
  modules: Record<string, string>;
}
