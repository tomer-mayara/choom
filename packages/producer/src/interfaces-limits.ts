import { settingsRef } from './compiler-settings.ts';

// What the surface inventory of interfaces collect (CR-006, ticket I1) shows and does not
// show, in the words of the record.

const shown = [
  'The surface inventory lists, for each component of the component model, each member that code outside the component ' +
    'can name. It has no usage data: it does not say which code imports, calls or names a member.',
  'The inventory reads the JavaScript and TypeScript files that a component owns in the component model. It does not ' +
    'read a file without an owner, or a file that has the Stage 1 role tests in the scope list of the component pass: a ' +
    'test file has no members. A file of a component that is not UTF-8 text or that is larger than 2 MiB is in skipped. ' +
    'The type checker does not see a file that is not UTF-8 text or that is larger than 2 MiB.',
  'Files with the same compiler settings of ' + settingsRef + ' are one group with its own type checker, as in the call ' +
    'graph. The type checker can read other files of the snapshot to resolve the module names. It does not use the links ' +
    'of the workspace members of the call graph.',
  'A member is a top-level declaration of a file of the component that has one or more export routes, or a declaration ' +
    'that such a declaration holds, at each depth: a method, a property or an accessor of a class; a member of an ' +
    'interface or of an enum; a member of an object type that is the type of a type alias or of a property, also when ' +
    'that type is a union or an intersection of object types; a member of an object literal or of a class expression ' +
    'that is the value of a variable, of a property, or of a default export or export =; and an exported declaration of ' +
    'a namespace.',
  'These are not members: a private member, with the TypeScript modifier private or with a #name, and each declaration ' +
    'that it holds; a constructor; a declaration in the body of a function or of a method; a member whose name is ' +
    'computed and is not a text, such as [KEY], and each declaration that it holds; and the members of another type, ' +
    'such as an array, a type with type arguments, a function type or the type of a parameter property.',
  'The identity of a member is its path, its symbol and its member. They have the values of the field to of an edge of ' +
    'the call graph that goes to the same declaration. symbol is default for a default export without a name, and ' +
    'export= for an export = of an expression. One name gives one member: overloads, a get and a set accessor, and the ' +
    'other declarations with one name are the declarations of one member.',
  'An export route is a file of the same component that exports the top-level declaration, with the export name. The ' +
    'type checker gives the exports of each file. It follows a renamed export, an export list, a default export, ' +
    'export * from and export { } from. A route goes only through the files of the component that the inventory reads. ' +
    'A file of another component, a file without an owner and a test file are not routes, and a route does not go ' +
    'through them. A name that export * as gives is not a route. A CommonJS export, such as module.exports = or ' +
    'exports.name =, gives no route. A declaration that a top-level declaration holds has the routes of that declaration.',
  'A declaration that is a function, a method or an accessor has a signature: the text of the source, with each run of ' +
    'white space as one space. The tool computes no type. Each other declaration has the signature null. An auto ' +
    'accessor, such as accessor count = 0, is a property.',
  'lines has the first and the last line of a declaration, from 1, without the comments above it. A name of a variable ' +
    'statement has the lines of the statement. CRLF, CR and LF end a line, and a byte order mark is not counted.',
  'visibility is protected when each declaration of the member has the TypeScript modifier protected, or is held by a ' +
    'declaration with it. static is true when each declaration of the member is a static member of a class.',
  'The members of a component are in the order of the paths of their files. In a file, each top-level declaration is in ' +
    'the order of its first declaration, and the members that it holds follow it in source order.',
];

// What the inventory shows and does not show, with its limit of members.
export function surfaceLimits(memberLimit: number): string[] {
  return [...shown, 'interfaces collect refuses an inventory of more than ' + memberLimit.toLocaleString('en-US') + ' members.'];
}
