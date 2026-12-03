@producer @cr006
Feature: List the surface of a component and publish a complete interface
  The interface pass (CR-006) finds the members of each component that other
  components can use. Its first record is the surface inventory: each member
  of a component that code outside the component can name, with its
  declaration, its signature and its export routes. The inventory has no usage
  data: it does not say which code uses a member. The worker gives each member
  the class public, internal or unknown, and writes the interface of each
  component. The pass checks that the classification is complete, and that the
  worker read each public member. Then it publishes the interface model and
  freezes the model of the run.

  Scenario: A barrel exports a class again
    Given a pass run with a published component pass
    And Billing owns src/billing/invoice.ts, which exports class InvoiceStore with the methods save and rawRows and a private method flush
    And Billing owns src/billing/index.ts, which exports everything of invoice.ts again
    When the operator runs interfaces collect
    Then Billing has the members InvoiceStore, InvoiceStore.save and InvoiceStore.rawRows, each one time, with both export routes
    And flush is not a member

  Scenario: The interface pass needs the published components
    Given a pass run with a collected component pass attempt
    When the operator runs interfaces start
    Then the command refuses and says that the run has no published component pass

  Scenario: The interface prompt says how to classify a member
    Given a pass run with a published component pass
    When the operator runs interfaces collect
    Then the attempt has a prompt that defines the classes public, internal and unknown and forbids a decision from the callers
    And the prompt gives the rules of a shared helper, of a type of a public member inside its component, of an export for a test, and of a command or a file that a framework loads
    And the prompt says that a missing comment about other components is not a reason for the class internal
    And the prompt says what the worker does with a use that it sees without a search
    And the interface prompt is at most 8 KiB

  Scenario: The reviewed classification is complete
    Given a pass run with a collected interface pass attempt
    And the reviewed interface packet, which marks createInvoice public and formatLine internal
    When the operator runs interfaces check on the packet
    Then the check accepts the packet with 19 public members, 5 internal members and 4 interfaces

  Scenario: The classification leaves a member out
    Given a pass run with a collected interface pass attempt
    And a reviewed interface packet that has no classification of loadStore
    When the operator runs interfaces check on the packet
    Then the check refuses and names the member src/billing/invoice.ts#loadStore

  Scenario: A public member has no entry in the interface
    Given a pass run with a collected interface pass attempt
    And a reviewed interface packet whose interface of billing has no entry for createInvoice
    When the operator runs interfaces check on the packet
    Then the check refuses and names the component billing and the member src/billing/invoice.ts#createInvoice

  Scenario: A public entry changes the signature
    Given a pass run with a collected interface pass attempt
    And a reviewed interface packet whose entry of InvoiceStore.save has the signature "save(invoice: Invoice): Promise<number>"
    When the operator runs interfaces check on the packet
    Then the check refuses and shows that signature and the signature "save(invoice: Invoice): Promise<void>" of the inventory

  Scenario: A public member returns an internal type
    Given a pass run with a collected interface pass attempt
    And a reviewed interface packet that marks createInvoice public and its return type Invoice internal
    When the operator runs interfaces check on the packet
    Then the check refuses and names the type src/billing/invoice.ts#Invoice and the member src/billing/invoice.ts#createInvoice

  Scenario: A member is public without a read range
    Given a pass run with a collected interface pass attempt
    And a reviewed interface packet that marks createInvoice public and cites no read record of its declaration
    When the operator runs interfaces check on the packet
    Then the check refuses and names the member src/billing/invoice.ts#createInvoice and the lines of its declaration

  Scenario: The interface pass publishes the model and freezes it
    Given a pass run with a collected interface pass attempt
    And a review folder with the reviewed interface packet
    When the operator runs interfaces finish on the review folder
    Then the published interface model gives each member its class and each component with a public member its interface
    And the public access of the interface of billing equals the public members of billing
    And the freeze record has the SHA-256 of the component model, of the surface inventory and of the interface model
    And the run manifest names the published interface model

  Scenario: A record of the model changes after the freeze
    Given a pass run with a published interface pass
    And the component model of the run has other bytes, with their SHA-256 in the run manifest
    When the operator runs interfaces verify
    Then the command refuses and says that the component model changed after the freeze of the model
