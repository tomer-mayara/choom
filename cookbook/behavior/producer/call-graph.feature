@producer @cr006
Feature: Make the call graph
  A tool makes the call graph of a snapshot (CR-006, pass 4). No LLM takes part.
  Each edge goes from a use site to the declaration that the site names.
  The record counts the call sites of each file, and it lists each call site
  that the tool cannot bind. The command works on a run with a frozen model,
  and its finish action registers the call graph in the run manifest.

  Scenario: A method calls a function of another file through a barrel
    Given a pass run where OrderService.place in orders.ts calls createInvoice through the Billing barrel
    When the operator runs call-graph collect
    Then one edge goes from OrderService.place to createInvoice in invoice.ts
    And the edge records the call site, the written import path and the kind call

  Scenario: A call on an instance goes to the method
    Given a pass run where OrderService.place makes an InvoiceStore and calls save on it
    When the operator runs call-graph collect
    Then the call store.save has an edge to the member save of InvoiceStore
    And the call on the awaited result of loadStore has an edge to the same member

  Scenario: A computed call has no known target
    Given a pass run where the function run in plugins.ts calls a handler through handlers[name]
    When the operator runs call-graph collect
    Then the unbound list has the call site handlers[name] with the reason computed-member
    And the coverage of plugins.ts counts one call site and one unbound call site

  Scenario: A file imports a workspace package by the name of the package
    Given a pass run on a workspace where the package app imports priceOf from the package model by its name
    When the operator runs call-graph collect
    Then one edge goes from the caller in app to priceOf in the source file of model
    And the name of the package model is not in the list of module names that do not resolve

  Scenario: The comparison can find the call graph of the run
    Given a pass run with a collected call graph attempt
    When the operator runs call-graph finish
    Then the run manifest names the call graph of that attempt
    And each file of the attempt is registered with its SHA-256
    And call-graph verify finds the published call graph
