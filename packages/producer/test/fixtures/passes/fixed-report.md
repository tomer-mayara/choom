# Architecture report of the run run-check

A tool made this report from the three fixed records of the run, without an LLM call. The purposes, the reasons and the explanations are the texts of the workers of the passes, as the records have them. The report is a view of the records, and they have each fact with its evidence.

- Fixed baseline `baseline-check`: [baseline.yaml](../../baselines/baseline-check/baseline.yaml), with the SHA-256 `<baseline SHA-256>`
- Fixed discovery result: [discovery.yaml](discovery.yaml)
- Fixed findings record: [findings.yaml](findings.yaml)
- Snapshot `snapshot-check`, with the inventory digest `<inventory digest>`

## Summary

- Components: 4
- Interfaces: 4, with 14 public members
- Leaky components: 1 (Billing)
- Split candidates: 1 (Reporting)
- Leak groups: 3, with 5 use sites, 1 of them in a type
- Proposals of the leak review: 2
- Recorded questions and gaps of the discovery result: 5 and 6

A member is internal when the proposed interface of its component does not list it. A leak group is one internal member and one other component that uses it, from code of one role. A component is leaky when production code of another component uses one of its internal members. Each of these is a statement about the proposed model. It is not a rule violation.

The leak review gave each leak group one result. This table has the number of leak groups with each result, for each role of the caller code:

| Caller code | Leak groups | Leak | Interface too narrow | Wrong owner | Unclear | Not explained |
| --- | --- | --- | --- | --- | --- | --- |
| Production | 2 | 1 | 1 | 0 | 0 | 0 |
| Test | 1 | 0 | 0 | 0 | 0 | 1 |
| Other | 0 | 0 | 0 | 0 | 0 | 0 |

## Coverage

- Call sites: 30. With a known target: 29 (96.7%).
- Unbound call sites: 1. By reason: `computed-member` 1.
- JavaScript and TypeScript files: 9. Without an owner: 1.
- Members: 24. Public: 19. Internal: 5. Unknown: 0.
- Edges of the call graph: 16. In one component: 2. Uses of a public member: 8. Leaks: 5. Unclassified uses: 0. From or to a file without an owner: 1. Not in the call graph record: 0.

A call site with a known target calls a declaration of the snapshot, or a target outside the snapshot, such as a package. The leak groups are a lower limit: a leak through an unbound call site is not in this report. A use from or to a file without an owner is not a leak. An unclassified use is not a leak either: its member has the class unknown, or the edge has no named member.

## Components

| Component | Public members | Leak groups from production code | Leak groups from test and other code | Leak groups as the caller | Split candidate | Call sites with a known target |
| --- | --- | --- | --- | --- | --- | --- |
| Billing | 6 | 2 | 1 | 0 | no | 7 of 7 (100.0%) |
| Orders | 4 | 0 | 0 | 3 | no | 17 of 17 (100.0%) |
| Reporting | 2 | 0 | 0 | 0 | yes | 4 of 4 (100.0%) |
| Plugins | 2 | 0 | 0 | 0 | no | 0 of 1 (0.0%) |

### Billing

- ID: `billing`
- Purpose: Makes invoices and stores them.
- Reason for the grouping: The invoice functions and the invoice store share the invoice types and the format of the stored rows.
- Files: `src/billing/**`
- Call sites: 7. With a known target: 7 (100.0%).
- Leaky: yes
- Split candidate: no

Public members: 6, in the interface `billing-api` (Billing interface). Makes invoices, opens the invoice store and saves invoices in it.

- `src/billing/invoice.ts`: `createInvoice`, `loadStore`, `InvoiceStore`, `InvoiceStore.save`, `Invoice` and `Item`

Without a use from production code of another component: 2 of 6 (`Item` and `Invoice`).

Leak groups for members of Billing: 3 (production: 2, test: 1, other: 0). The interface `billing-api` does not list these members.

Reasons for the class internal:

- `Row`, `formatLine` and `InvoiceStore.rawRows`: These members show the format of a stored row, which the invoice store hides.

From production code:

1. `Row` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-1`)
   - Use sites: 3, in a type: 1. First site: `src/orders/refunds.ts`, line 5, kind: type.
   - Result of the leak review: leak. The function refund reads the fields key and value of a stored row. The row is the storage format of the invoice store. Orders needs the items of a saved invoice, and the public type Item gives them.
   - Public member for the caller: `Item` in `src/billing/invoice.ts`
2. `formatLine` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-2`)
   - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.
   - Result of the leak review: interface too narrow. Orders needs the text of one line for a receipt, and Billing owns the format of that text. The member belongs in the public list, with a parameter that does not name the stored row.

From test code:

1. `InvoiceStore.rawRows` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-3`)
   - Use sites: 1, in a type: 0. First site: `test/orders.test.ts`, line 9, kind: call.
   - Result of the leak review: not explained. The group is from test code. A test of Orders reads the stored rows to check the store.

Leak groups where Billing is the caller: 0.

### Orders

- ID: `orders`
- Purpose: Places orders and makes refunds.
- Reason for the grouping: The order service and the refund function make the invoices of orders. The test checks the order service.
- Files: `src/orders/**` and `test/orders.test.ts`
- Call sites: 17. With a known target: 17 (100.0%).
- Leaky: no
- Split candidate: no

Public members: 4, in the interface `orders-api` (Orders interface). Places an order and makes the invoice of a refund.

- `src/orders/orders.ts`: `OrderService`, `OrderService.place` and `OrderService.receipt`
- `src/orders/refunds.ts`: `refund`

Without a use from production code of another component: 4 of 4 (`OrderService`, `OrderService.place`, `OrderService.receipt` and `refund`).

Leak groups for members of Orders: 0.

Leak groups where Orders is the caller: 3 (production: 2, test: 1, other: 0).

- `Row` of Billing, from production code, use sites: 3, result: leak (`comparison-001-leak-1`)
- `formatLine` of Billing, from production code, use sites: 1, result: interface too narrow (`comparison-001-leak-2`)
- `InvoiceStore.rawRows` of Billing, from test code, use sites: 1, result: not explained (`comparison-001-leak-3`)

### Reporting

- ID: `reporting`
- Purpose: Renders PDF reports and sends reports by email.
- Reason for the grouping: Both files change the text of a report into output: the bytes of a PDF file or an email.
- Files: `src/reporting/**`
- Call sites: 4. With a known target: 4 (100.0%).
- Leaky: no
- Split candidate: yes

Split mark: a worker of the component pass marked Reporting as a component that does more than one thing. Reason: PDF rendering and email delivery change for different reasons: the PDF format and the mail service.

| Part | Files | Edges to the other parts | Users from production code of other components |
| --- | --- | --- | --- |
| PDF rendering | 1 | 0 | Orders |
| email delivery | 1 | 0 | none |

Files of the component in no part: 0. The numbers are evidence. They do not decide that a split is useful.

Public members: 2, in the interface `reporting-api` (Reporting interface). Renders a report as a PDF file and sends a report by email.

- `src/reporting/pdf.ts`: `renderPdf`
- `src/reporting/email.ts`: `sendReport`

Without a use from production code of another component: 1 of 2 (`sendReport`).

Leak groups for members of Reporting: 0.

Leak groups where Reporting is the caller: 0.

### Plugins

- ID: `plugins`
- Purpose: Runs named handlers.
- Reason for the grouping: The two functions share one table of named handlers.
- Files: `src/plugins/**`
- Call sites: 1. With a known target: 0 (0.0%).
- Leaky: no
- Split candidate: no

Public members: 2, in the interface `plugins-api` (Plugins interface). Adds a named handler and runs a handler by its name.

- `src/plugins/plugins.ts`: `register` and `run`

Without a use from production code of another component: 2 of 2 (`register` and `run`).

Leak groups for members of Plugins: 0.

Leak groups where Plugins is the caller: 0.

## Proposals of the leak review

No tool applies a proposal. The baseline has the model before the review.

1. Use the public member `Item` in `src/billing/invoice.ts` in place of `Row` in `src/billing/invoice.ts`. Callers: Orders. Leak groups: `comparison-001-leak-1`.
2. Make `formatLine` in `src/billing/invoice.ts` a public member of Billing. Leak groups: `comparison-001-leak-2`.

## Limits

- A leak is a use of a member with the class internal from a file of another component. It is a leak against the interface that one worker proposed, and not a rule violation.
- A selection is a judgment with a reason. Two careful reviews can agree on the facts of a group and select different results. Thus the number of groups of each selection is not a measurement.
- A proposal changes no record. The baseline has the model before the review: a member with a proposal is still not in the public list, and a file with a proposal still has its owner.
- The call graph is static. It did not bind 1 of 30 call sites, and it has no edge for a call through an untyped value, a computed member, a callback registry or a message channel. Thus the leak groups are a lower limit.
- A use from or to a file without an owner is not a leak, and a use of a member with the class unknown is not a leak. The coverage counts them.
- A leak group has its first 100 use sites. The comparison record comparison-001-file@comparison.json has each site.
- The numbers of a split candidate are evidence. They do not decide that a split is useful. A part whose files other code starts only as commands can have no edge.
