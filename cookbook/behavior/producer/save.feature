@producer @cr006
Feature: Save the fixed result
  The save pass makes the fixed files of a pass run (CR-006, pass 6, ticket
  S1). A tool makes them from the published records of the run: the frozen
  model, the call graph, the comparison and the leak review. No LLM takes
  part. The fixed baseline has the components and the interfaces of the model,
  and a boundary review that shows each leak as a private member with a caller
  from another component. The fixed discovery result keeps the questions and
  the gaps of Stage 1. The fixed findings record has the leak groups with the
  result of their review, the proposals and the split candidates. Each fixed
  file is written one time, and then the run is complete. The discovery result
  also has a recorded question for each leak group and each split candidate,
  so the viewer shows the findings on their components (ticket S2). The
  question of a leak group shows on the component that owns the member and on
  the caller component (ticket S5). The report is a Markdown text that a tool
  makes from the three fixed records, with one section for each component
  (ticket S3).

  Scenario: The run completes with a findings record
    Given a run with a published leak review
    When save finish and save verify run
    Then the run has a fixed baseline, a fixed discovery result and a fixed findings record
    And the findings record names the baseline by its ID and the SHA-256 of its file

  Scenario: The fixed baseline shows a leak as a private member with its caller
    Given a run with a published leak review
    When save collect makes the candidates
    Then the baseline lists formatLine as a private operation of Billing
    And the baseline has an access from Orders to formatLine at the call site

  Scenario: The fixed discovery result keeps the records of Stage 1
    Given a run with a published leak review
    When save collect makes the candidates
    Then the discovery result has each question and each gap of the Stage 1 discovery result
    And it has one gap for the entry analysis and one for the resource access, which the pass workflow does not assess

  Scenario: The discovery result carries the findings as recorded questions
    Given the fixed baseline and discovery result of the seeded repository
    When I open the baseline and attach the discovery result
    Then Billing shows a recorded question about formatLine and the Orders call
    And Orders shows the three recorded questions about its uses of Billing
    And Reporting shows a recorded question about its two parts

  Scenario: The report has one section for each component
    Given a run with a published leak review
    When save finish writes report.md
    Then each component has its purpose, its split mark, its public members and its leaks
    And the report states the share of call sites with a known target and the unbound call sites for each reason

  Scenario: The save pass needs the comparison of the run
    Given a pass run with a published call graph and no published comparison
    When the operator runs save start
    Then the command refuses and names comparison finish
    And the run has no folder of the save attempt

  Scenario: A fixed file changes after the publication
    Given a complete pass run
    And the fixed findings record of the run changes
    When the operator runs save verify
    Then the command refuses and names the fixed findings record
