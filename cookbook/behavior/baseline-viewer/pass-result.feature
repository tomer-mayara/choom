@baseline-viewer @cr006
Feature: Open a pass result
  The pass workflow (CR-006) saves a fixed baseline and a fixed discovery result.
  The current readers open both files without a change to the viewer.

  Scenario: The current readers accept the fixed baseline and discovery
    Given a fixed baseline and a fixed discovery result of the seeded repository, written by hand in the planned form
    When the shared baseline reader and the discovery reader open them
    Then both readers accept the files
    And the component view lists formatLine under Billing with the Orders caller
