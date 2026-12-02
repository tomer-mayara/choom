// The texts of the four recorded questions that save collect makes from the findings of the
// seeded repository (CR-006, ticket S2), in their order: the leak groups of Row, formatLine and
// InvoiceStore.rawRows of Billing, and the split candidate Reporting. The explanations and the
// reason of the group from test code are the texts of the reviewed leak review packet
// (leak-review-packet.ts), and the reason of the split candidate is the text of the component
// packet (component-packet.ts). pass-records.md has the questions of formatLine and Reporting as
// its examples.
export const seededQuestions = {
  row: "Orders uses Row of Billing from production code at 3 sites. The first is in src/orders/refunds.ts at line 5. The " +
    "proposed interface of Billing does not list Row. The leak review selected \"leak\": The function refund reads the fields " +
    "key and value of a stored row. The row is the storage format of the invoice store. Orders needs the items of a saved " +
    "invoice, and the public type Item gives them. The review names the public member src/billing/invoice.ts#Item for the " +
    "caller. Must Orders stop this use?",
  formatLine: "Orders uses formatLine of Billing from production code, in src/orders/orders.ts at line 8. The proposed " +
    "interface of Billing does not list formatLine. The leak review selected \"interface too narrow\": Orders needs the text of " +
    "one line for a receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter " +
    "that does not name the stored row. Is formatLine a part of the interface of Billing?",
  rawRows: "Orders uses InvoiceStore.rawRows of Billing from test code, in test/orders.test.ts at line 9. The proposed " +
    "interface of Billing does not list InvoiceStore.rawRows. The leak review has no explanation for this group: The group is " +
    "from test code. A test of Orders reads the stored rows to check the store. Is InvoiceStore.rawRows a part of the " +
    "interface of Billing, or does Orders use an internal detail?",
  reporting: "Reporting is a split candidate with 2 parts: PDF rendering and email delivery. PDF rendering and email delivery " +
    "change for different reasons: the PDF format and the mail service. The call graph has no edge between the parts. Other " +
    "components that use a part from production code: PDF rendering: Orders; email delivery: none. Must Reporting be more " +
    "than one component?",
};
