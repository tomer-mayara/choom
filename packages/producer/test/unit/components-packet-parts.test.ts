import { describe, expect, test } from "bun:test";
import type { ComponentPacket, ComponentPacketComponent, ComponentPacketSplitCandidate, ComponentPacketSplitPart }
  from "../../src/generated/contracts.ts";
import { packet, problems, readIds, readmeRead } from "../support/component-packet-check.ts";

// Check 7 of components check (CR-006, ticket C5): the rules of the parts of a split
// candidate, on changed copies of the reviewed packet of the seeded repository. Its split
// candidate of reporting has the parts PDF rendering (src/reporting/pdf.ts) and email
// delivery (src/reporting/email.ts).
const read = (path: string): string => readIds[path] as string;
const pdfPart: ComponentPacketSplitPart = { name: "PDF rendering", paths: ["src/reporting/pdf.ts"],
  readRefs: [read("src/reporting/pdf.ts")] };
const emailPart: ComponentPacketSplitPart = { name: "email delivery", paths: ["src/reporting/email.ts"],
  readRefs: [read("src/reporting/email.ts")] };
const reporting = (parts: ComponentPacketSplitPart[]): ComponentPacketSplitCandidate => ({ component: "reporting",
  reason: "PDF rendering and email delivery change for different reasons.", parts });
// The packet with these split candidates.
const marked = (...splitCandidates: ComponentPacketSplitCandidate[]) => (value: ComponentPacket): ComponentPacket =>
  ({ ...value, splitCandidates });
// The packet with a change to the component orders.
const orders = (change: (item: ComponentPacketComponent) => ComponentPacketComponent) => (value: ComponentPacket): ComponentPacket =>
  ({ ...value, components: value.components.map((item) => (item.id === "orders" ? change(item) : item)) });

describe("the parts of a split candidate", () => {
  test("accepts the two parts of reporting in the reviewed packet", () => {
    expect(packet().splitCandidates?.map((candidate) => [candidate.component, candidate.parts]))
      .toEqual([["reporting", [pdfPart, emailPart]]]);
    expect(problems((value) => value)).toEqual([]);
  });

  test.each<[string, (value: ComponentPacket) => unknown, string[]]>([
    ["a split candidate with one part", marked(reporting([pdfPart])),
      ["The split candidate of reporting has one part. A split candidate needs two or more parts."]],
    ["two parts with one name", marked(reporting([pdfPart, { ...emailPart, name: "PDF rendering" }])),
      ["Two parts of the split candidate of reporting have the name PDF rendering."]],
    ["two split candidates of one component", marked(reporting([pdfPart, emailPart]), reporting([emailPart, pdfPart])),
      ["The component reporting has two split candidates. A component has one split candidate at most."]],
    ["a part that names a file that the component does not own", marked(reporting([pdfPart,
      { ...emailPart, paths: ["src/reporting/email.ts", "src/billing/invoice.ts"] }])),
    ["The part email delivery of the split candidate of reporting names src/billing/invoice.ts, which the component does not own."]],
    ["a file in two parts", marked(reporting([pdfPart, { ...emailPart, paths: ["src/reporting/**"] }])),
      ["The file src/reporting/pdf.ts is in two parts of the split candidate of reporting: PDF rendering and email delivery."]],
    ["a file in three parts", marked(reporting([pdfPart, { ...emailPart, paths: ["src/reporting/**"] },
      { name: "receipts", paths: ["src/reporting/pdf.ts"], readRefs: [read("src/reporting/pdf.ts")] }])),
    ["The file src/reporting/pdf.ts is in 3 parts of the split candidate of reporting: PDF rendering, email delivery and receipts."]],
    ["a part that cites a read record of a file that it does not have", marked(reporting([{ ...pdfPart,
      readRefs: [read("src/reporting/email.ts")] }, emailPart])),
    [`The part PDF rendering of the split candidate of reporting cites ${read("src/reporting/email.ts")}, which is a read record ` +
      "of src/reporting/email.ts. That file is not in the part."]],
  ])("names %s", (_name, change, expected) => {
    expect(problems(change)).toEqual(expected);
  });

  // Orders takes src/orders/refunds.ts out with excludePaths, and an entry of unknownOwners gives the file its reason.
  test("names a file that a folder selector of a part selects and that excludePaths takes out of the component", () => {
    const withoutRefunds = orders((item) => ({ ...item, excludePaths: ["src/orders/refunds.ts"],
      readRefs: item.readRefs.filter((ref) => ref !== read("src/orders/refunds.ts")) }));
    const split: ComponentPacketSplitCandidate = { component: "orders", reason: "Placing orders and testing them differ.",
      parts: [{ name: "placing", paths: ["src/orders/**"], readRefs: [read("src/orders/orders.ts")] },
        { name: "testing", paths: ["test/orders.test.ts"], readRefs: [read("test/orders.test.ts")] }] };
    expect(problems((value) => {
      const changed = withoutRefunds(value);
      return { ...changed, unknownOwners: [...changed.unknownOwners ?? [], { paths: ["src/orders/refunds.ts"],
        reason: "A refund makes an invoice of Billing." }], splitCandidates: [...changed.splitCandidates ?? [], split] };
    })).toEqual(["The part placing of the split candidate of orders names src/orders/refunds.ts, which the component does not own."]);
  });

  test("gives the problems of one split candidate in the order of the rules, and the files of a part in path order", () => {
    const pdfAndMore = { ...pdfPart, paths: ["src/reporting/**", "src/plugins/plugins.ts"], readRefs: [readmeRead] };
    expect(problems(marked(reporting([emailPart, pdfPart]), reporting([pdfAndMore, emailPart])))).toEqual([
      "The component reporting has two split candidates. A component has one split candidate at most.",
      "The part PDF rendering of the split candidate of reporting names src/plugins/plugins.ts, which the component does not own.",
      `The part PDF rendering of the split candidate of reporting cites ${readmeRead}, which is a read record of README.md. ` +
        "That file is not in the part.",
      "The file src/reporting/email.ts is in two parts of the split candidate of reporting: PDF rendering and email delivery.",
    ]);
  });

  test("checks the files of a part only against a component of the packet", () => {
    expect(problems(marked({ ...reporting([pdfPart, { ...emailPart, paths: ["src/billing/invoice.ts"],
      readRefs: [read("src/billing/invoice.ts")] }]), component: "shipping" }))).toEqual([
      "The split candidate of shipping names no component of the packet."]);
  });

  // Ticket C8 added the last sentence of the first problem.
  test("names the part number of a part without a name", () => {
    expect(problems(marked(reporting([pdfPart, { ...emailPart, name: "", paths: ["src/reporting/**"] }])))).toEqual([
      "The field name of the part number 2 of the split candidate of reporting must be a text of 1 to 2,000 characters. It " +
        "has 0 characters.",
      "The file src/reporting/pdf.ts is in two parts of the split candidate of reporting: PDF rendering and the part number 2.",
    ]);
  });
});
