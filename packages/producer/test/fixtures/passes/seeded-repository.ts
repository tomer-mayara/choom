// The seeded repository of the pass workflow (CR-006). All pass tickets share it.
// Each file is text, so that the checks of this repository do not read it as its
// own code. A test writes the files to a scratch folder with writeFiles.

// The text of one file: it starts after the first line break, and a backslash stays
// as written, as in the saved file.
const file = (parts: TemplateStringsArray): string => parts.raw.join("").replace(/^\n/, "");

export const seededRepository: Record<string, string> = {
  "package.json": file`
{
  "name": "seeded-shop",
  "private": true,
  "type": "module"
}
`,
  "tsconfig.json": file`
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "noEmit": true
  },
  "include": ["src", "test"]
}
`,
  "README.md": file`
# Seeded shop

A small shop for the tests of the pass workflow.

- Billing makes invoices and stores them.
- Orders places orders and makes refunds.
- Reporting renders PDF reports and sends reports by email.
- Plugins run named handlers.
`,
  "src/billing/invoice.ts": file`
/** One item that a customer buys. */
export interface Item {
  sku: string;
  cents: number;
}

/** An invoice for one order. */
export interface Invoice {
  id: string;
  items: Item[];
  total: number;
}

/** One stored row of an invoice: the storage format of the invoice store. */
export interface Row {
  key: string;
  value: number;
}

/** Makes the invoice of an order from its items. */
export function createInvoice(id: string, items: Item[]): Invoice {
  return { id, items, total: items.reduce((sum, item) => sum + item.cents, 0) };
}

/** Formats one stored row as text. */
export function formatLine(row: Row): string {
  return row.key + ':' + row.value;
}

/** Keeps the rows of each saved invoice. */
export class InvoiceStore {
  private readonly rows = new Map<string, Row[]>();

  async save(invoice: Invoice): Promise<void> {
    this.rows.set(invoice.id, invoice.items.map(item => ({ key: item.sku, value: item.cents })));
    this.flush();
  }

  rawRows(id: string): Row[] {
    return this.rows.get(id) ?? [];
  }

  private flush(): void {
    // The seeded store keeps its rows in memory.
  }
}

/** Opens the invoice store. */
export async function loadStore(): Promise<InvoiceStore> {
  return new InvoiceStore();
}
`,
  "src/billing/index.ts": file`
export * from './invoice.js';
`,
  "src/orders/orders.ts": file`
import { createInvoice, formatLine, InvoiceStore, loadStore } from '../billing/index.js';
import { renderPdf } from '../reporting/pdf.js';

/** Places orders. */
export class OrderService {
  async place(id: string, sku: string, cents: number): Promise<Uint8Array> {
    const invoice = createInvoice(id, [{ sku, cents }]);
    const label = formatLine({ key: sku, value: cents });
    const store = new InvoiceStore();
    await store.save(invoice);
    const loaded = await loadStore();
    await loaded.save(invoice);
    return renderPdf(this.receipt(id) + ' ' + label);
  }

  receipt(id: string): string {
    return 'order ' + id;
  }
}
`,
  "src/orders/refunds.ts": file`
import { createInvoice } from '../billing/invoice.js';
import type { Row } from '../billing/invoice.js';

/** Makes the invoice of a refund from the stored rows of an order. */
export function refund(id: string, rows: Row[]) {
  return createInvoice('refund-' + id, rows.map(row => ({ sku: row.key, cents: -row.value })));
}
`,
  "src/reporting/pdf.ts": file`
/** Renders the text of a report as the bytes of a PDF file. */
export function renderPdf(text: string): Uint8Array {
  return new TextEncoder().encode('%PDF-1.7\n' + text);
}
`,
  "src/reporting/email.ts": file`
/** Sends a report to one address. */
export async function sendReport(to: string, body: string): Promise<void> {
  await fetch('https://mail.example/send', { method: 'POST', body: JSON.stringify({ to, body }) });
}
`,
  "src/plugins/plugins.ts": file`
type Handler = () => void;

const handlers: Record<string, Handler> = {};

/** Adds a named handler. */
export function register(name: string, handler: Handler): void {
  handlers[name] = handler;
}

/** Runs the handler with the given name. */
export function run(name: string): void {
  handlers[name]();
}
`,
  "src/legacy/exporter.ts": file`
import { formatLine } from '../billing/invoice.js';

/** Exports one row as text. */
export function exportRow(sku: string, cents: number): string {
  return formatLine({ key: sku, value: cents });
}
`,
  "test/orders.test.ts": file`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { InvoiceStore } from '../src/billing/index.js';
import { OrderService } from '../src/orders/orders.js';

test('an order gives a PDF receipt', async () => {
  const pdf = await new OrderService().place('o1', 'pen', 120);
  assert.ok(pdf.length > 0);
  assert.deepEqual(new InvoiceStore().rawRows('o1'), []);
});
`,
};

// Three component declarations that a target can add to the seeded repository (ticket
// C6). An attempt of the component pass can hide them from the worker. Only these files
// hold the text component-declaration.
export const componentDeclarations: Record<string, string> = {
  "src/billing/component.yaml": file`
kind: component-declaration
id: billing
purpose: Makes invoices and stores them.
paths: [src/billing/**]
`,
  "src/orders/component.yaml": file`
kind: component-declaration
id: orders
purpose: Places orders and makes refunds.
paths: [src/orders/**, test/orders.test.ts]
`,
  "src/reporting/component.yaml": file`
kind: component-declaration
id: reporting
purpose: Renders PDF reports and sends reports by email.
paths: [src/reporting/**]
`,
};
