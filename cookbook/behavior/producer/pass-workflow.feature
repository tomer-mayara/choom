@producer
Feature: A run uses one workflow
  Stage 1 `start` selects the workflow of a run from CHOOM_WORKFLOW: the six
  stages or the passes (CR-006). A command of one workflow refuses a run of the
  other workflow.

  Scenario: A stage command meets a pass run
    Given a run that completed Stage 1 with the pass workflow
    When the operator runs stage-2 start on that run
    Then the command refuses and names the pass workflow
