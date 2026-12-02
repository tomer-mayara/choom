import { settingsRef } from './compiler-settings.ts';

// What the call graph of call-graph collect (CR-006, pass 4) shows and does not show,
// in the words of the record.

// The limits of size of the record: the number of edges, and of the unbound call sites of
// each reason, that it holds.
export interface CallGraphLimits { edges: number; unboundSites: number }

// The scope, the groups and the edges.
const edgeLimits = [
  'An edge shows that a file names a declaration of another file of the snapshot at a use site: a top-level declaration ' +
    '(a function, a class, an interface, a type alias, an enum, a variable, a namespace, or a default export or export = ' +
    'of an expression), or a member that a top-level declaration holds. The TypeScript type checker of the snapshot ' +
    'project binds each name to its declaration. A CommonJS export of an expression, such as exports.name = function () ' +
    '{}, is not a top-level declaration.',
  'The call graph is static. It does not run the code, and it does not show that a use runs or how often. It does not ' +
    'see a use through an untyped value, a computed member, a callback registry, a message channel or shared state.',
  'The scope is each JavaScript and TypeScript file of the inventory (.js, .jsx, .mjs, .cjs, .ts, .tsx, .mts or .cts, ' +
    'which includes declaration files). A file that is not UTF-8 text or that is larger than 2 MiB is not read: it is in ' +
    'no group, and the type checker does not see it, so an import of it does not resolve.',
  'Each file gets the compiler settings of ' + settingsRef + ': the first fully parsed configuration that selects the ' +
    'file, else the named Choom parsing profile, else no settings. The files with the same settings are one group with ' +
    'its own type checker, which also gets allowJs. The type checker can read other files of the snapshot to resolve ' +
    'imports, but it makes edges only from the files of its group. An edge names the group that made it.',
  'The type checker loads the TypeScript library files, such as lib.es5.d.ts, from the copy that ts-morph keeps in ' +
    '@ts-morph/common; tool.modules gives the SHA-256 of that module. The compiler settings of a group choose the library ' +
    'files, as TypeScript does. A declaration of a library file is outside the snapshot.',
  'The type checker follows each name to its declaration through renamed imports and exports, namespace imports, default ' +
    'imports, import =, the JavaScript require calls that the compiler resolves, and chains of export ... from and ' +
    'export *. to.symbol is the declared name, not the name that the caller uses.',
  'These uses have no edge: a use of a declaration of the same file; the names of an import, an import =, a JavaScript ' +
    'require that binds a name, an export ... from, an export list, and export default or export = of an imported name, ' +
    'which are routes and not uses; a use of a declaration outside the snapshot, such as a package or a library type; a ' +
    'use that the type checker cannot bind, such as a name of an import that does not resolve; and a type in a JSDoc comment.',
  'A member is a method, a property or an accessor of a class, an interface, an object type, an enum or an object ' +
    'literal, or a declaration in a namespace. The use site of a member is its name in a member access, such as save in ' +
    'store.save() or store?.save(), in an element access with a text, such as store[\'save\'], or in a destructuring that ' +
    'takes it from a value. The edge goes to the declaration of the member: for a value with an interface type, the ' +
    'member of the interface; for an inherited member, the class that declares it. Each name at a site has its own edge: ' +
    'in InvoiceStore.open(), InvoiceStore is a value use of the class, and open is a call of its member.',
  'For an edge to a member, to.symbol is the top-level declaration that holds the member, and to.member is the name of ' +
    'the member after the names of the classes, interfaces, enums, namespaces, type aliases, variables and properties ' +
    'between them, joined with dots: save for InvoiceStore.save, Inner.run for the method run of a class Inner in a ' +
    'namespace, and billing.load for the method load of the property billing of an object. A function, a method, a class ' +
    'expression, and a type or an object without a name, add no name. A member of a type alias of an object type, such ' +
    'as key in type Row = { key: string }, has the symbol Row. to.member is null for a top-level declaration.',
  'These member uses have no edge: a member of a declaration of the same file; a member that a package or a library ' +
    'file declares, such as map in rows.map(); a property of an object literal, such as key in { key: sku }, and a JSX ' +
    'attribute, which declare a member and do not use one; a member that no top-level declaration holds, such as a ' +
    'property that a JavaScript statement adds to a prototype; a member with a computed name that is not a text, such as ' +
    '[KEY]() {}; and a member that the type checker cannot bind, such as a member of an untyped value or a computed ' +
    'member.',
  'A destructuring that takes a declaration from a module object, such as const { createInvoice } = await ' +
    'import(\'./invoice.js\'), or a member from a value, such as const { save } = store, is a value edge at the property ' +
    'name. The uses of the local names that it binds are uses of a declaration of the same file, so they have no edge.',
  'kind is call when the name is the callee of a call, a tagged template or a decorator; new for a new expression; jsx ' +
    'for the tag name of an opening or self-closing JSX element (a closing tag has no edge); type for a use in a type, ' +
    'such as an annotation, typeof in a type, an implements clause or a type argument; and value for each other use, such ' +
    'as an argument, an assignment, a class extends clause or a member access on the name. The name of a member takes ' +
    'the kind of its whole member access, such as call for save in store.save() and new for Inner in new Billing.Inner().',
  'from.symbol is the top-level declaration that holds the site, or null at the top level of the module. ' +
    'from.declaration is the nearest function or method with a name that holds the site, such as OrderService.place: a ' +
    'function without a name takes the name of the variable or the property whose value it is, and a callback without a ' +
    'name is skipped. It is null when no function or method with a name holds the site.',
  'writtenPath is the module name, as the caller file writes it, of the import, import =, JavaScript require, dynamic ' +
    'import or import type of the caller file that gives the name, also through one variable whose value is such a name, ' +
    'such as billing in const { createInvoice } = billing. It is null when no import of the caller file gives the name, ' +
    'such as for a global declaration of a script file. For a member of an imported name, such as InvoiceStore.open(), ' +
    'it is the module name of that import. For a member of a value, such as store.save(), it is null, because no import ' +
    'gives the member.',
  'from.start is the first character of the name at the site, and from.end is the position after its last character: ' +
    'for billing.createInvoice(), the name is createInvoice. Lines and columns start at 1 and count UTF-16 code units. A ' +
    'byte order mark is not counted.',
];

// The call sites, their classes and the reasons of the unbound call sites.
const siteLimits = [
  'A call site is one of these forms: a call, a new expression, a tagged template, or a decorator that is not a call. ' +
    'A JSX element is a call site when its tag names a component. A tag such as div names an element of the host and is ' +
    'not a call site. Such a tag starts with a lowercase letter or holds a hyphen. super(...) and a dynamic import(...) ' +
    'are not call sites. For @Component(), the call is the call site.',
  'The callee is the expression that the site calls, without parentheses, type assertions and non-null assertions.',
  'coverage has one entry for each file of a group, in path order. It puts each call site of the file in one class. ' +
    'The class comes from the callee only. callSites is the sum of the three classes. The numbers come from the call ' +
    'sites and not from the edges: InvoiceStore.open() is one call site with two edges.',
  'bound: the type checker binds the callee to a declaration of the snapshot, in another file or in the same file. A ' +
    'function or a class in place, such as (() => 1)(), is also bound. A call through a local name, such as a parameter ' +
    'that holds a callback, is bound to that name. The record does not show which function the name holds.',
  'outside: the target is outside the snapshot. The type checker binds the callee to a declaration of a library file, ' +
    'such as map in rows.map(). Or the first name of the callee comes from an import of an external module that does ' +
    'not resolve, such as assert in assert.ok(). Or the first name is a name that no file declares, such as process ' +
    'when the snapshot holds no types of the runtime.',
  'unbound: the type checker cannot bind the callee, and the target can be in the snapshot. unbound lists each such ' +
    'site with one reason. The rules apply in this order. computed-member: the callee is an element access whose ' +
    'argument is not a text, such as handlers[name](). computed-callee: the callee is not a name, a member access or an ' +
    'element access with a text, such as pick(kind)(). unresolved-import: the first name is a name of an import that the ' +
    'type checker cannot resolve. The kind of its module name is relative, alias or snapshot-package.',
  'A name of an import can come through files of the snapshot that export it again, such as export { cn } from \'cn\'. ' +
    'Then the first module name on that chain that the type checker cannot resolve decides, with its kind for ' +
    'the file that writes it. When the chain has no such step, the module name that the caller writes decides. An ' +
    'example is a name of export * from a module that does not resolve. writtenPath stays the module name that the ' +
    'caller writes.',
  'When these rules give no reason, the type of the value before the member gives the reason. untyped-value: the type ' +
    'is any or unknown, such as data.run() for data: any. unresolved-type: the type checker cannot resolve the type, ' +
    'such as the type of a value of a package that the snapshot does not hold. unknown-member: the type does not have ' +
    'the member, such as store.missing().',
  'The first name of a callee is the name at the start of its path, such as assert in assert.ok(). The path has member ' +
    'accesses and element accesses with a text. Parentheses, type assertions and non-null assertions do not stop the ' +
    'path. A call, a new expression, await or another expression stops the path. Then the callee has no first name, ' +
    'such as expect(value).toBe(1), and the type of its value gives the reason.',
  'An unbound site has the from fields of an edge. from.start and from.end give the name of the member that the site ' +
    'calls, such as run in data.run(). Without such a name, they give the callee, such as handlers[name]. expression is ' +
    'the first 200 code units of the text of the callee. writtenPath is the module name of the import that gives the ' +
    'first name of the callee, as for an edge, or null.',
];

// The module names that do not resolve.
const moduleLimits = [
  'unresolvedModules lists the module names that the files of a group load and that the settings of the group do not ' +
    'resolve to a file. The list is in the order of the names. A load is an import, an export ... from, an import = or ' +
    'an import type. A dynamic import or a require call of a JavaScript file is also a load when its module name is a ' +
    'literal. imports is the number of the loads that write the name.',
  'The kind of a module name is the first of these kinds that applies. relative: the name starts with ./, ../ or /. ' +
    'alias: the name matches a key of the paths option as TypeScript matches it, or it starts with #. A key * alone ' +
    'matches each package name, so it does not make an alias. snapshot-package: the name names a package whose ' +
    'package.json is in the snapshot. The type checker did not find that package by this name. The package has no link, ' +
    'or its entry point names a file that the snapshot does not hold. external: another name, such as node:test. When ' +
    'the settings of two groups give one name two kinds, the name has one entry for each kind.',
  'The package names of the snapshot come from the name field of each package.json of the inventory. A package.json ' +
    'that is not JSON, or that has no text in name, gives no package name. The package name of a module name is its ' +
    'first part, or its first two parts when it starts with @.',
  'A relative name or an alias can name a file of the snapshot that is not JavaScript or TypeScript, such as ' +
    './theme.css. Such a name is not in unresolvedModules. The file holds no declaration, so a call site that starts ' +
    'with the name is outside.',
];

// The links of the workspace members.
const packageLimits = [
  'A snapshot holds no node_modules folder. So the call graph gives the type checker a link for each workspace member, ' +
    'as a package manager does. packages lists the links, in the order of the names, then of the workspace files. An ' +
    'entry has the name of the package, path, the folder of the member, and workspace, the path of the file that ' +
    'declares the workspace. The path of the root folder of the snapshot is .',
  'A workspace member is a folder of the snapshot that holds a package.json with a text in name. The folder also ' +
    'matches a workspace pattern. The patterns are the texts of the workspaces list of a package.json, or of the ' +
    'packages list of its workspaces object. The texts of the packages list of a pnpm-workspace.yaml are also patterns. ' +
    'A pattern is relative to the folder of the file that declares the pattern, and . is that folder. picomatch matches ' +
    'the pattern without dot files. A ./ at the start and a / at the end have no effect. A pattern that starts with ! ' +
    'removes the folders that it matches, in any order of the patterns. A pattern that picomatch cannot read, such as an ' +
    'empty pattern, matches no folder.',
  'A package.json that is not JSON, and a pnpm-workspace.yaml that is not YAML, declare no workspace. A package.json or ' +
    'a pnpm-workspace.yaml in a node_modules folder declares no workspace, and such a package.json is not a member.',
  'The type checker finds a member by its name from each file in the folder of the file that declares the workspace. It ' +
    'also finds the member from each file below that folder, as through a link in the node_modules folder of that ' +
    'folder. TypeScript then reads the exports, types and main fields of the package.json of the member, as for a ' +
    'package in node_modules. The module resolution of the settings of the group applies. The files of the member keep ' +
    'their snapshot paths, also when the settings set preserveSymlinks. Thus the type checker holds one file for one ' +
    'snapshot file, and an edge names packages/model/src/index.ts.',
  'Two members with the same name that would get a link in one node_modules folder get no link, such as two members of ' +
    'one workspace. Two members in different folders with the same name and the same version get no link. TypeScript ' +
    'takes the two members for one package. A member whose name is not name or @scope/name, such as ../model, gets no ' +
    'link. A member gets no link when the snapshot holds its link folder, such as a node_modules folder that the capture ' +
    'did not exclude. A package that is not a workspace member, such as an example project, gets no link.',
  'An entry point of a member can name a file that the snapshot does not hold, such as build output in dist. Then the ' +
    'import does not resolve, and the module name stays in unresolvedModules with the kind snapshot-package. A call site ' +
    'that starts with a name of that import has the reason unresolved-import.',
];

// The files that the call graph did not read.
const fileLimit = 'skipped lists each file that the call graph did not read, in path order, with the reason. The file is ' +
  'not UTF-8 text, or it is larger than 2 MiB. The call graph reads the JavaScript and TypeScript files of the inventory. ' +
  'It reads each package.json of the inventory for its package name and its workspace. It reads each pnpm-workspace.yaml ' +
  'of the inventory outside the node_modules folders for its workspace. It also reads each other file that the type ' +
  'checker looks for or reads, such as a JSON module. It reads no other file. The type checker does not see a skipped ' +
  'file, so an import of that file does not resolve. A skipped package.json gives no module format, no package name and ' +
  'no workspace. A skipped pnpm-workspace.yaml gives no workspace.';

// What the call graph shows and does not show, with its limits of size.
export function callGraphLimits({ edges, unboundSites }: CallGraphLimits): string[] {
  const count = (value: number): string => value.toLocaleString('en-US');
  return [...edgeLimits,
    'The edges are in the order of the caller paths, and in source order in a file. The record holds the first ' +
      count(edges) + ' edges. omittedEdges is the number of the other edges.',
    ...siteLimits,
    'unbound is in the order of the caller paths, and in source order in a file. Source order is the order of the names ' +
      'of the members, or of the callees. It holds the first ' + count(unboundSites) + ' sites of each reason. ' +
      'unboundCounts has one entry for each reason, in the order of the contract, with the number of sites and the number ' +
      'that unbound holds (saved). unbound lists call sites only. It does not list a read of a member of an untyped ' +
      'value, such as data.total. It does not list a type that comes from an import that does not resolve.',
    ...moduleLimits, ...packageLimits, fileLimit];
}
