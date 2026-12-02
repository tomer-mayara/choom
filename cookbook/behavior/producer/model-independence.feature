@producer @cr006
Feature: Keep the model independent of the call graph
  The workers of the component pass and of the interface pass make the model
  before a call graph exists (CR-006, ticket C4). The call graph command
  refuses a run whose model is not frozen, and it stops when a frozen record
  changes. A packet of these two passes can cite only a read record of its
  attempt.

  Scenario: The call graph cannot start before the freeze
    Given a pass run whose interface pass is not complete
    When the operator runs call-graph start
    Then the command refuses and says that the model is not frozen
    And the run has no folder of the call graph attempt

  Scenario: The call graph stops when a frozen record changes
    Given a pass run with a frozen model and a started call graph attempt
    And the component model of the run changes after the freeze
    When the operator runs call-graph collect
    Then the command refuses and names the component model
    And the attempt has no call graph

  Scenario: A component packet cites a record that the pass did not make
    Given a component packet whose component Billing cites the dependency graph file graph-results.json
    When components check reads the packet
    Then the check refuses and names graph-results.json

  Scenario: An interface packet cites a record that the pass did not make
    Given an interface packet whose public entry cites the call graph edge call-graph-001-edge-1
    When interfaces check reads the packet
    Then the check refuses and names call-graph-001-edge-1
