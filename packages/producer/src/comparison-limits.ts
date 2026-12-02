// What the comparison shows and does not show (CR-006, pass 5, tickets L1 to L5): the field
// limits of comparison.json, in plain text. Ticket L6 adds the last sentence, for the split
// evidence of ticket L5. docs/design/app-a/pass-records.md gives the rules.
export const comparisonLimits: readonly string[] = [
  'The comparison puts each edge of the call graph record in one class. The five classes are a use in one component, a use ' +
    'of a public member, a leak, an unclassified use and an unowned use. An edge whose caller file or target file has no ' +
    'owner is an unowned use.',
  'The component model gives the owner of each file, and the interface model gives the class of each member. The ' +
    'comparison does not read the surface inventory.',
  'The scope list of the component pass gives the role of each file. A file with the Stage 1 role tests has the role test. ' +
    'A production source file of the scope list has the role production. Each other file has the role other, such as a ' +
    'generated file and a file that the scope list does not have.',
  'A leak is a use of a member with the class internal from a file of another component. It is a leak against the proposed ' +
    'interface of a worker, and not a rule violation.',
  'A leak of the kind type is a leak: a use of an internal member in a type. The record counts the sites with the kind type ' +
    'apart.',
  'Each group names a member that an entry of the classification names. This member is the target of each site, or the ' +
    'nearest member that holds the target. Thus a use of a field of an internal type is in the leak group of that type.',
  'Each group has one caller component and one caller role. Only a leak group with the caller role production makes its ' +
    'component leaky. A leak group from test code or from other code does not.',
  'A use of a public member is not a leak, also through an import of an implementation file of its component. Each site ' +
    'keeps the written path of its edge.',
  'The leak list has only the uses that the call graph bound, whose two files have an owner and whose named member is ' +
    'internal.',
  'The record lists each edge that is not a use in one component. Each such edge is a site of a leak group, of a use group ' +
    'or of an unclassified group, or an unowned site. An unclassified group has a reason: unknown-class, test-file or no-member.',
  'An unowned site has the class of its target when the target file has an owner. With the class internal, the use is a ' +
    'leak when the caller file gets another owner.',
  'The call graph is static. It does not see a call through an untyped value, a computed member, a callback registry or a ' +
    'message channel. The comparison cannot compare a call site that the call graph did not bind. It does not read the ' +
    'edges that the call graph record omits. Thus the leak list is a lower limit.',
  'The record and the summary of each component count the call sites that the call graph did not bind. A leak through such ' +
    'a call site is not in the leak list.',
  'A use through an inferred type has no edge. An example is the type of a value that a function returns, when the code ' +
    'does not write the name of the type. Thus a public type can have no use in this record when another component uses ' +
    'its values.',
  'A public member has a use when a site of a use group goes to the member or to a member that it holds. Only a use group ' +
    'with the caller role production counts. A use in its own component and a use from a file without an owner do not count.',
  'The split evidence counts the edges of the call graph for each split candidate, and it does not decide that a split is useful.',
  'The call graph has no edge for the start of a process. A part whose files other code starts only as commands can have no ' +
    'edge, and that is not evidence that the part needs no other part.',
];
