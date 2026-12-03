@producer
Feature: A run uses one workflow
  Stage 1 `start` selects the workflow of a run from CHOOM_WORKFLOW (CR-006).
  Without a setting, the run uses the passes (ticket D1). The six stages are
  retired (ticket R1), so the setting stages is refused.

  Scenario: The six stages are retired
    Given a target repository
    When the operator runs stage-1 start with CHOOM_WORKFLOW=stages
    Then the command refuses and names the pass workflow

  Scenario: A run without a workflow setting uses the pass workflow
    Given a target repository
    When the operator runs stage-1 start without a workflow setting
    Then the Stage 1 inputs name the pass workflow
