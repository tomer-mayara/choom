@producer @cr005
Feature: Publish reviewed component boundaries

  @s1-1
  Scenario: A shared helper has one known test use
    Given a test runner uses a helper and its production use has not been checked
    When stage-1 finish accepts the role review
    Then the saved review cites the test use and leaves the helper's overall role unknown

  @s1-2
  Scenario: A follow-up run selects its previous baseline
    Given a saved v6 reference for project TraceRelic
    When I start a new run with that reference
    Then the run keeps the same project key and records the reference file's exact digest

  @cr006
  Scenario: A role selector selects no file
    Given a Stage 1 role review that gives the role tests to the selector lib/**
    When the operator runs stage-1 finish
    Then the command refuses and names the selector lib/** and the form of a selector
