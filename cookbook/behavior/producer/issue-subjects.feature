@producer
Feature: Questions and gaps name things that the run saved
  A subject names a snapshot file or folder, the snapshot ID, a question or gap,
  an entry candidate, or a baseline item. An entry candidate is one of an entry
  analysis that the run registers, also of an earlier attempt, or of the record
  that the stage checks. The shared record checks refuse a question or gap whose
  subject names nothing, also when a later change orphans an earlier subject.
  Stage 1 refuses such a question or gap when it adds it. Stages 2 to 6 are
  retired (CR-006, ticket R1).

  Scenario Outline: An early stage refuses a gap whose subject names nothing
    Given a <stage> review with a new gap whose subject is "src/no-such-file.ts"
    When the operator finishes <stage>
    Then the <stage> result is not published
    And the operator is told that the subject "src/no-such-file.ts" of the gap names nothing

    Examples:
      | stage   |
      | Stage 1 |
