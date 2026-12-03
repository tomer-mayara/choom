@producer @cr006
Feature: Read a code base without usage data
  The component pass (CR-006) finds the components from the code. Its outline
  has no usage data: no import, no caller and no reference. The worker reads
  source ranges and searches text, and the pass saves each read and each search.
  The worker writes the result as a packet, and the pass checks the packet
  and publishes the component model.

  Scenario: The outline lists what a file declares
    Given a pass run on a snapshot file that imports two modules and exports a class with two methods
    When the operator runs components collect
    Then the outline names the class, its methods, their lines and the export
    And it lists no import, no caller and no reference

  Scenario: The component prompt says what a component is
    Given a pass run with a component pass attempt
    When the operator runs components collect
    Then the attempt has a prompt that defines a component, gives the four method steps and lists the evidence that the pass cannot use
    And the method gives each behavior its own component, and a split candidate only to two behaviors that share a hidden decision
    And the method puts a format with the files that define or repeat its rule, and not with the files that only call its code
    And the prompt gives the limits of a note text and says what the state of a file is
    And the prompt is at most 8 KiB

  Scenario: A read range becomes a saved source record
    Given a pass run with a component pass attempt
    When the operator runs components read src/orders/orders.ts 1 19
    Then the attempt has a source record with the path, the digest and the lines 1 to 19
    And the read prints the ID of the record and the numbered lines

  Scenario: A read range ends at the last line of the file
    Given a pass run with a component pass attempt
    When the operator runs components read src/orders/orders.ts 10 400
    Then the attempt has a source record with the lines 10 to 19

  Scenario: A text search becomes a saved record
    Given a pass run with a component pass attempt
    When the operator runs components search formatLine
    Then the attempt has a search record with the query, the matches and their files
    And the command prints the ID of the record and each match of the record

  Scenario: The scope list gives the Stage 1 roles of each file
    Given a pass run whose Stage 1 review gives the folder test the role tests
    When the operator runs components collect
    Then the scope list gives test/orders.test.ts the role tests and needs no note for it
    And the scope list needs a note for src/orders/orders.ts

  Scenario: A file has no owner and no reason
    Given a pass run with a collected component pass attempt
    And a reviewed packet that leaves src/legacy/exporter.ts without an owner and without a reason
    When the operator runs components check on the packet
    Then the check refuses and names the file src/legacy/exporter.ts

  Scenario: A note has a text that is too long
    Given a pass run with a collected component pass attempt
    And a reviewed packet whose note of src/billing/invoice.ts has a text of 530 characters in hides
    When the operator runs components check on the packet
    Then the check refuses and names the field hides, the number of the text and its 530 characters

  Scenario: The check prints each problem on request
    Given a pass run with a collected component pass attempt
    And a reviewed packet with 25 more notes of files that the snapshot does not have
    When the operator runs components check on the packet with the option --all
    Then the check refuses and prints each of the 25 problems

  Scenario: A part of a split candidate names a file outside the component
    Given a pass run with a collected component pass attempt
    And a reviewed packet whose part "email delivery" of reporting names src/billing/invoice.ts
    When the operator runs components check on the packet
    Then the check refuses and names the part "email delivery" and the file src/billing/invoice.ts

  Scenario: Reporting renders PDF files and sends email
    Given a pass run with a collected component pass attempt
    And a review folder whose packet marks reporting with the parts "PDF rendering" and "email delivery"
    When the operator runs components finish on the review folder
    Then the published component model keeps the two parts, their files and the reason
    And reporting stays one component of the published model
    And the run manifest names the published component model

  Scenario: The pass hides the component.yaml files of the target
    Given a pass run on a snapshot with three component.yaml files
    And a component pass attempt that hides the files with the pattern **/component.yaml
    When the operator runs components read on a hidden component.yaml file
    Then the read refuses with the sentence of a path that the inventory does not have
    And the start record of the attempt lists the three hidden paths
