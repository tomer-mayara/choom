import type * as TsMorph from 'ts-morph';
import { CallerFile, declaredModule } from './call-graph-caller.ts';
import type { GroupModules } from './call-graph-modules.ts';
import type { CallGraph, CallGraphFileCoverage, CallGraphModuleKind, CallGraphUnboundCount, CallGraphUnboundReason,
  CallGraphUnboundSite } from './generated/contracts.ts';
import { snapshotPath, virtualRoot } from './snapshot-project.ts';
import { type Checking, declared, symbolAt } from './snapshot-references.ts';

// The call sites of the files of the call graph (CR-006, ticket G3). Each call site is in
// one class: bound, outside, or unbound with a reason. The class comes from the callee
// only. docs/design/app-a/pass-records.md gives the forms of a call site, the classes and
// the reasons.
type Ts = typeof TsMorph.ts;
type Node = TsMorph.ts.Node;
type TsSymbol = TsMorph.ts.Symbol;
type Reason = CallGraphUnboundReason;
type Class = 'bound' | 'outside' | Reason;
type UnboundSite = Omit<CallGraphUnboundSite, 'id'>;
// What a call site starts, and its callee.
interface CallSite { kind: CallGraphUnboundSite['kind']; callee: Node }
// The call sites of one file: the number of each class, and the unbound sites in source order.
export interface FileCallSites { coverage: Omit<CallGraphFileCoverage, 'path'>; unbound: UnboundSite[] }

// The reasons in the order of the contract.
const reasons: readonly Reason[] = ['computed-member', 'computed-callee', 'untyped-value', 'unresolved-type', 'unknown-member',
  'unresolved-import'];
const expressionLimit = 200;

// An expression without its parentheses, type assertions and non-null assertions.
function inner(ts: Ts, expression: Node): Node {
  let current = expression;
  while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression;
  return current;
}

// Whether a JSX tag names an element of the host, as TypeScript decides it: a name that
// starts with a lowercase letter or that holds a hyphen, or a name with a namespace.
const hostElement = (ts: Ts, tag: Node): boolean =>
  ts.isJsxNamespacedName(tag) || (ts.isIdentifier(tag) && (/^[a-z]/.test(tag.text) || tag.text.includes('-')));

// The call site that a node starts, or undefined for another node. super(...), a dynamic
// import(...), a decorator that is a call and a JSX element of the host are not call sites.
function callSite(ts: Ts, node: Node): CallSite | undefined {
  if (ts.isCallExpression(node)) {
    const { kind } = node.expression;
    return kind === ts.SyntaxKind.SuperKeyword || kind === ts.SyntaxKind.ImportKeyword ? undefined
      : { kind: 'call', callee: inner(ts, node.expression) };
  }
  if (ts.isNewExpression(node)) return { kind: 'new', callee: inner(ts, node.expression) };
  if (ts.isTaggedTemplateExpression(node)) return { kind: 'call', callee: inner(ts, node.tag) };
  if (ts.isDecorator(node)) {
    const callee = inner(ts, node.expression);
    return ts.isCallExpression(callee) ? undefined : { kind: 'call', callee };
  }
  return (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && !hostElement(ts, node.tagName)
    ? { kind: 'jsx', callee: node.tagName } : undefined;
}

// The name of a callee that the type checker can bind: the callee name, the name of the
// member of a member access, or the text of an element access. Undefined for another callee.
function calleeName(ts: Ts, callee: Node): Node | undefined {
  if (ts.isIdentifier(callee)) return callee;
  if (ts.isPropertyAccessExpression(callee)) return callee.name;
  return ts.isElementAccessExpression(callee) && ts.isStringLiteral(callee.argumentExpression) ? callee.argumentExpression : undefined;
}

// The first name of a callee: the name at the start of a path of member accesses and
// element accesses with a text, through parentheses, type assertions and non-null
// assertions. Another expression in the path, such as a call, a new expression or await,
// ends the path: then the callee has no first name.
function firstName(ts: Ts, callee: Node): TsMorph.ts.Identifier | undefined {
  let current = callee;
  while (ts.isPropertyAccessExpression(current) || (ts.isElementAccessExpression(current) &&
    ts.isStringLiteral(current.argumentExpression))) current = inner(ts, current.expression);
  return ts.isIdentifier(current) ? current : undefined;
}

// The call sites of one file of a group, each in one class.
export class FileSites {
  readonly #checking: Checking;
  readonly #source: TsMorph.ts.SourceFile;
  readonly #group: string;
  readonly #modules: GroupModules;
  readonly #caller: CallerFile;
  readonly #counts = { bound: 0, outside: 0, unbound: 0 };
  readonly #unbound: { offset: number; site: UnboundSite }[] = [];

  // `modules` gives the kinds of the module names with the compiler settings of the group.
  constructor(checking: Checking, source: TsMorph.ts.SourceFile, group: string, modules: GroupModules) {
    this.#checking = checking;
    this.#source = source;
    this.#group = group;
    this.#modules = modules;
    this.#caller = new CallerFile(checking, source);
  }

  sites(): FileCallSites {
    const { ts } = this.#checking;
    const visit = (node: Node): void => {
      const site = callSite(ts, node);
      if (site !== undefined) this.#add(site);
      ts.forEachChild(node, visit);
    };
    visit(this.#source);
    const { bound, outside, unbound } = this.#counts;
    // Source order is the order of the names that the sites give, and the order of the syntax tree for one name.
    return { coverage: { callSites: bound + outside + unbound, bound, outside, unbound },
      unbound: this.#unbound.sort((first, second) => first.offset - second.offset).map(({ site }) => site) };
  }

  // Counts a call site in its class, and keeps an unbound site.
  #add(site: CallSite): void {
    const found = this.#class(site.callee);
    if (found === 'bound' || found === 'outside') {
      this.#counts[found]++;
      return;
    }
    this.#counts.unbound++;
    this.#unbound.push(this.#unboundSite(site, found));
  }

  // The class of a callee, by the first rule that applies.
  #class(callee: Node): Class {
    const { ts } = this.#checking;
    if (ts.isFunctionExpression(callee) || ts.isArrowFunction(callee) || ts.isClassExpression(callee)) return 'bound';
    if (ts.isElementAccessExpression(callee) && !ts.isStringLiteral(callee.argumentExpression)) return 'computed-member';
    const name = calleeName(ts, callee);
    if (name === undefined) return 'computed-callee';
    const symbol = declared(this.#checking, symbolAt(this.#checking, name));
    if (symbol !== undefined)
      return symbol.declarations?.some(item => item.getSourceFile().fileName.startsWith(virtualRoot + '/')) ? 'bound' : 'outside';
    return this.#firstNameClass(callee) ?? this.#valueClass(callee);
  }

  // The class that the first name of a callee gives, or undefined when the first name is
  // bound or the callee has none. A name that no file declares is outside. For a name of an
  // import that the type checker cannot resolve, the kind of a module name decides (see
  // #importKind): relative, alias and snapshot-package give unresolved-import, and external
  // gives outside. A name of a file of the snapshot that is not source code also gives outside.
  #firstNameClass(callee: Node): Class | undefined {
    const { ts } = this.#checking;
    const first = firstName(ts, callee);
    const symbol = first === undefined ? undefined : symbolAt(this.#checking, first);
    if (first === undefined || declared(this.#checking, symbol) !== undefined) return undefined;
    const kind = symbol !== undefined && symbol.flags & ts.SymbolFlags.Alias ? this.#importKind(symbol) : undefined;
    return kind === undefined || kind === 'external' ? 'outside' : 'unresolved-import';
  }

  // The kind of the module name that decides the class of a name of an import that the
  // type checker cannot resolve. The name can come through files of the snapshot that
  // export it from another module, such as export { cn } from 'cn'. The call graph follows
  // that chain of imports and exports, one alias at a time, to the first module name that
  // the type checker cannot resolve, and takes its kind for the file that writes it. When
  // the chain has no such step, such as for a name of export * from a module that does not
  // resolve, it takes the kind of the module name that this file writes. Undefined for an
  // alias without a module name.
  #importKind(alias: TsSymbol): CallGraphModuleKind | undefined {
    const { ts, checker } = this.#checking;
    const kindOf = (name: TsMorph.ts.StringLiteralLike): CallGraphModuleKind | undefined =>
      this.#modules.kind(snapshotPath(name.getSourceFile().fileName), name.text);
    const seen = new Set<TsSymbol>();
    for (let step: TsSymbol | undefined = alias; step !== undefined && step.flags & ts.SymbolFlags.Alias && !seen.has(step);
      step = checker.getImmediateAliasedSymbol(step)) {
      seen.add(step);
      const declaration = step.declarations?.[0];
      if (declaration === undefined) break;
      const name = declaredModule(ts, declaration);
      if (name !== undefined && !this.#modules.resolves(name)) return kindOf(name);
    }
    const own = alias.declarations?.[0];
    const name = own === undefined ? undefined : declaredModule(ts, own);
    return name === undefined ? undefined : kindOf(name);
  }

  // The reason that the type of the value before the member gives. TypeScript gives the
  // error type to a value whose type it cannot resolve. It marks that type with the
  // internal name error, which the public API does not show, so the call graph reads the
  // internal field, as parseDiagnostics in snapshot-project.ts does.
  #valueClass(callee: Node): Reason {
    const { ts, checker } = this.#checking;
    const value = ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee) ? callee.expression : callee;
    const type = checker.getTypeAtLocation(value);
    if ((type as TsMorph.ts.Type & { intrinsicName?: string }).intrinsicName === 'error') return 'unresolved-type';
    return type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown) ? 'untyped-value' : 'unknown-member';
  }

  // An unbound site, at the name of the member that it calls, else at its callee.
  #unboundSite({ kind, callee }: CallSite, reason: Reason): { offset: number; site: UnboundSite } {
    const { ts } = this.#checking;
    const at = calleeName(ts, callee) ?? callee;
    const first = firstName(ts, callee);
    return { offset: at.getStart(this.#source), site: { group: this.#group, kind, reason, from: this.#caller.site(at),
      expression: callee.getText(this.#source).slice(0, expressionLimit),
      writtenPath: first === undefined ? null : this.#caller.nameModule(first, true) } };
  }
}

// The call sites of the files in path order, as the record holds them: one coverage entry
// for each file, and the unbound sites, the first `limit` sites of each reason.
export class SiteList {
  readonly #attemptId: string;
  readonly #limit: number;
  readonly #coverage: CallGraphFileCoverage[] = [];
  readonly #unbound: CallGraphUnboundSite[] = [];
  readonly #counts = new Map<Reason, CallGraphUnboundCount>(reasons.map(reason => [reason, { reason, sites: 0, saved: 0 }]));

  constructor(attemptId: string, limit: number) {
    this.#attemptId = attemptId;
    this.#limit = limit;
  }

  // Adds the call sites of the next file in path order.
  add(path: string, { coverage, unbound }: FileCallSites): void {
    this.#coverage.push({ path, ...coverage });
    for (const site of unbound) {
      const count = this.#counts.get(site.reason) as CallGraphUnboundCount;
      count.sites++;
      if (count.saved >= this.#limit) continue;
      count.saved++;
      this.#unbound.push({ id: `${this.#attemptId}-unbound-${this.#unbound.length + 1}`, ...site });
    }
  }

  fields(): Pick<CallGraph, 'coverage' | 'unbound' | 'unboundCounts'> {
    return { coverage: this.#coverage, unbound: this.#unbound, unboundCounts: [...this.#counts.values()] };
  }
}
