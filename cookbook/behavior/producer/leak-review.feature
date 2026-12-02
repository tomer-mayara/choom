@producer @cr006
Feature: Explain each leak
  A worker explains each leak group of the comparison (CR-006, pass 5, ticket
  L6). The worker reads the declaration of the member and a use site of each
  group. Then it selects one of four results: leak, interface too narrow,
  wrong owner or unclear. comparison finish publishes the comparison of the
  run with the leak review. The tool makes a proposal from a selection. A
  proposal changes no record of the model: the model stays frozen. A leak
  explanation can name a public member that the caller can use in place of
  the internal member (ticket L7).

  Scenario: The worker finds that the interface is too narrow
    Given a leak group for formatLine and a reviewed packet that selects "interface too narrow"
    When comparison finish publishes the review
    Then the leak review keeps the leak group, the selection and a proposal to make formatLine public
    And the frozen classification still lists formatLine as internal

  Scenario: The worker finds that a caller file belongs to the other component
    Given a reviewed packet that selects "wrong owner" for the leak group of Row, with the owner caller
    When comparison finish publishes the review
    Then the leak review has a proposal to move src/orders/refunds.ts from Orders to Billing
    And the frozen component model still gives src/orders/refunds.ts to Orders

  Scenario: The worker names a public member for the caller
    Given a reviewed packet whose explanation of the leak group of Row names the public member Item
    When comparison finish publishes the review
    Then the leak review has a proposal to use Item in place of Row
    And the frozen classification still lists Row as internal

  Scenario: The member that an explanation names for the caller is not public
    Given a packet whose explanation of the leak group of Row names formatLine as the public member
    When comparison check reads the packet
    Then the check refuses and says that formatLine has the class internal

  Scenario: A leak group has no explanation
    Given a packet that names each leak group but the leak group of formatLine
    When comparison check reads the packet
    Then the check refuses and names the leak group of formatLine

  Scenario: An explanation does not cite the declaration of the member
    Given a packet whose explanation of the leak group of formatLine cites only a read of the use site
    When comparison check reads the packet
    Then the check refuses and names the lines of the declaration of formatLine

  Scenario: An explanation cites no use site
    Given a packet whose explanation of the leak group of formatLine cites only a read of the declaration
    When comparison check reads the packet
    Then the check refuses and says that the read records hold no site of the group

  Scenario: The comparison cannot finish after a frozen record changes
    Given a comparison attempt with a reviewed packet
    And the interface model of the run changes after the freeze
    When the operator runs comparison finish
    Then the command refuses and names the interface model
    And the run has no published comparison
