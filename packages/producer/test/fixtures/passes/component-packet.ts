import type { ComponentFileNote, ComponentPacket } from "../../../src/generated/contracts.ts";
import { components, ownerOf } from "./fixed-files.ts";
import { seededRepository } from "./seeded-repository.ts";

// The reviewed component packet of the seeded repository (CR-006, ticket C3): the
// result of a worker of the component pass that read each source file one time. The
// components are those of the fixed files (fixed-files.ts). No component owns
// src/legacy/exporter.ts, and an entry of unknownOwners gives the reason. Reporting is
// a split candidate with two parts. The packet has no declaration, because the seeded
// repository declares no component.

// The JavaScript and TypeScript files of the seeded repository, in path order.
export const seededSources = Object.keys(seededRepository).filter((path) => path.endsWith(".ts")).sort();

// The ID of the read record of each source file, by path, such as components-001-read-003.
export type SeededReads = Readonly<Record<string, string>>;
// The IDs of the attempt of the packet.
export interface PacketAttempt { attemptId: string; snapshotRef: string }

type Note = Omit<ComponentFileNote, "path" | "readRefs">;

const notes: Record<string, Note> = {
  "src/billing/index.ts": { does: "Exports each declaration of the invoice file.", hides: [], state: null, words: ["billing"] },
  "src/billing/invoice.ts": { does: "Makes invoices and keeps the rows of each saved invoice.",
    hides: ["The format of a stored row."], state: "The rows of each saved invoice.", words: ["invoice", "item", "row", "store"] },
  "src/legacy/exporter.ts": { does: "Exports one stored row as text.", hides: [], state: null, words: ["row", "sku"] },
  "src/orders/orders.ts": { does: "Places an order: makes its invoice, saves the invoice and renders a PDF receipt.",
    hides: ["The text of a receipt."], state: null, words: ["order", "receipt", "invoice"] },
  "src/orders/refunds.ts": { does: "Makes the invoice of a refund from the stored rows of an order.",
    hides: ["A refund is an invoice with negative amounts."], state: null, words: ["refund", "invoice", "row"] },
  "src/plugins/plugins.ts": { does: "Adds named handlers and runs a handler by its name.", hides: ["The table of named handlers."],
    state: "The table of named handlers.", words: ["handler", "plugin"] },
  "src/reporting/email.ts": { does: "Sends a report to one address.", hides: ["The address of the mail service."], state: null,
    words: ["report", "email"] },
  "src/reporting/pdf.ts": { does: "Renders the text of a report as the bytes of a PDF file.", hides: ["The PDF format."], state: null,
    words: ["report", "PDF"] },
  "test/orders.test.ts": { does: "Tests that an order gives a PDF receipt.", hides: [], state: null, words: ["order", "receipt"] },
};

// The read record of a source file.
function readOf(reads: SeededReads, path: string): string {
  const read = reads[path];
  if (read === undefined) throw new Error(`The packet cites a read record of ${path}, but no read record of that file is given.`);
  return read;
}

// The reviewed packet of the attempt, which cites the read records `reads`.
export function reviewedPacket({ attemptId, snapshotRef }: PacketAttempt, reads: SeededReads): ComponentPacket {
  return {
    formatVersion: 1, attemptId, snapshotRef,
    fileNotes: seededSources.map((path) => ({ path, ...notes[path] as Note, readRefs: [readOf(reads, path)] })),
    components: components.map(({ id, name, purpose, groupingReason, paths }) => ({ id, name, purpose, groupingReason,
      paths: [...paths], readRefs: seededSources.filter((path) => ownerOf(path)?.id === id).map((path) => readOf(reads, path)) })),
    unknownOwners: [{ paths: ["src/legacy/**"],
      reason: "The exporter formats a stored row of Billing for an old export. The README names no component that exports rows." }],
    splitCandidates: [{ component: "reporting",
      reason: "PDF rendering and email delivery change for different reasons: the PDF format and the mail service.",
      parts: [{ name: "PDF rendering", paths: ["src/reporting/pdf.ts"], readRefs: [readOf(reads, "src/reporting/pdf.ts")] },
        { name: "email delivery", paths: ["src/reporting/email.ts"], readRefs: [readOf(reads, "src/reporting/email.ts")] }] }],
  };
}
