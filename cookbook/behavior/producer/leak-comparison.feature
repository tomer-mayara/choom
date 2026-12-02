@producer @cr006
Feature: Compare the call graph with the frozen model
  A tool compares each edge of the call graph with the frozen model (CR-006,
  pass 5). No LLM takes part. A use of a member that the frozen classification
  gives the class internal, from a file of another component, is a leak
  against the proposed interface. A use of a public member is not a leak, also
  through an implementation file. The tool groups the leaks, lists the leaky
  components and counts the leaks and the uses of each component. A leak from
  test code is apart from a leak from production code. The record shows what
  the leak list does not have: the uses without an owner, the uses that the
  tool cannot classify, and the call sites that the call graph did not bind.
  For each split candidate, the record counts the edges between its parts and
  the users of each part.

  Scenario: Orders calls an internal member of Billing
    Given the frozen model lists createInvoice as public and formatLine as internal
    And the call graph has a production call from Orders to formatLine
    When comparison collect compares them
    Then one leak group names Billing, formatLine, Orders and the call site
    And Billing is in the list of leaky components

  Scenario: Orders imports a public member from an implementation file
    Given createInvoice is public, and Orders imports it from billing/invoice.ts and not from the barrel
    When comparison collect compares them
    Then the use is not a leak
    And the record keeps the written path

  Scenario: The summary of a component counts its leaks and the uses of its public members
    Given a pass run of the seeded repository with a frozen model and a published call graph
    When comparison collect compares them
    Then each edge of the call graph is in one class
    And the summary of Billing counts 2 leak groups from production code that come in and 4 use groups from production code
    And the summary of Orders counts 2 leak groups from production code that go out
    And sendReport is a public member of Reporting without a use

  Scenario: A test reads an internal member
    Given a test file of Orders calls InvoiceStore.rawRows, which is internal to Billing
    When comparison collect compares them
    Then the leak group has the caller role test
    And Billing has no production leak from this call

  Scenario: A use in a type is a leak of the kind type
    Given Orders names the internal type Row of Billing in a type of refunds.ts
    When comparison collect compares them
    Then the leak group of Row has a site of the kind type
    And the summary of Billing counts 1 leak of the kind type from production code

  Scenario: The caller file has no owner
    Given a call to formatLine from a file with an unknown owner
    When comparison collect compares them
    Then the site is in the unowned list and is not a leak
    And the summary says that the leak list includes only bound sites with known owners
    And the record counts the call sites that the call graph did not bind

  Scenario: The parts of a split candidate do not call each other
    Given Reporting is a split candidate with the parts PDF rendering and email delivery
    And no edge connects the two parts, and Orders uses only PDF rendering
    When comparison collect compares them
    Then the split evidence shows no edge between the parts
    And it lists Orders as the only outside user of PDF rendering

  Scenario: The comparison needs the call graph of the run
    Given a pass run with a frozen model and no published call graph
    When the operator runs comparison start
    Then the command refuses and names call-graph finish
    And the run has no folder of the comparison attempt
