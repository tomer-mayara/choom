import { describe, expect, test } from "bun:test";
import type { FindingsLeakGroup, FindingsProposal } from "@choom/baseline-model/contracts";
import { FixedReportBuilder, type ReportRecords } from "../../src/save-report.ts";
import { baselineInterface, changed, count, digests, invoice, leakGroup, part, roleCounts, seededRecords, unboundReasons }
  from "../support/report-records.ts";
import { blocks, line, seededReport, under } from "../support/report-text.ts";

// The report of a pass run (CR-006, tickets S3 and S4): the Markdown text that the save pass makes
// from the three fixed records, the baseline, the discovery result and the findings record. The
// records of report-records.ts are those of the seeded repository of the tests, and
// fixed-report.md has their report. A test changes the records that it needs and writes the
// expected text from the rules of docs/design/app-a/pass-records.md. The builder reads no file.
// save-report-items.test.ts has more tests of the items of the report.

const report = (records: ReportRecords = seededRecords()): string => new FixedReportBuilder(records).build();
// The list at the start of the section of a component: the ID, the purpose, the reason for the grouping, the files, the call
// sites and the two marks.
const sectionList = (id: string, [purpose, reason]: [string, string], [files, sites]: [string, string], [leaky, split]: [string, string]):
  string => [`- ID: \`${id}\``, `- Purpose: ${purpose}`, `- Reason for the grouping: ${reason}`, `- Files: ${files}`,
  `- Call sites: ${sites}`, `- Leaky: ${leaky}`, `- Split candidate: ${split}`].join("\n");
// The lines of the item of the leak group `id` in the section of Billing: its first line and its items, which start with three
// spaces.
function groupItem(text: string, id: string): string[] {
  const lines = under(text, "### Billing").join("\n").split("\n");
  const start = lines.findIndex((item) => /^[0-9]+\. /.test(item) && item.endsWith(`(\`${id}\`)`));
  const end = lines.findIndex((item, index) => index > start && !item.startsWith("   "));
  return start < 0 ? [] : lines.slice(start, end < 0 ? undefined : end);
}
// The IDs or the names p1 to p<count>, made by `item`.
const numbered = (count: number, item: (number: number) => string): string[] =>
  Array.from({ length: count }, (_value, index) => item(index + 1));

describe("the head", () => {
  test("names the run, links the three fixed files from the folder of the run, and names the snapshot", () => {
    expect(blocks(report()).slice(0, 3)).toEqual(["# Architecture report of the run run-check",
      "A tool made this report from the three fixed records of the run, without an LLM call. The purposes, the reasons and the " +
        "explanations are the texts of the workers of the passes, as the records have them. The report is a view of the records, " +
        "and they have each fact with its evidence.",
      [`- Fixed baseline \`baseline-check\`: [baseline.yaml](../../baselines/baseline-check/baseline.yaml), with the SHA-256 ` +
        `\`${digests.baseline}\``, "- Fixed discovery result: [discovery.yaml](discovery.yaml)",
      "- Fixed findings record: [findings.yaml](findings.yaml)",
      `- Snapshot \`snapshot-check\`, with the inventory digest \`${digests.inventory}\``].join("\n")]);
  });

  test("has the run ID and the SHA-256 of the findings record, and the IDs and the inventory digest of the baseline", () => {
    const records = changed(({ baseline, findings }) => {
      Object.assign(findings, { runRef: "run-other", baselineDigest: "d".repeat(64) });
      baseline.id = "baseline-other";
      Object.assign(baseline.boundaryReview.identity, { snapshotRef: "snapshot-other", inventoryDigest: "e".repeat(64) });
    });
    const [heading, , links] = blocks(report(records));
    expect(heading).toBe("# Architecture report of the run run-other");
    expect(line(links, "- Fixed baseline")).toBe("- Fixed baseline `baseline-other`: " +
      `[baseline.yaml](../../baselines/baseline-other/baseline.yaml), with the SHA-256 \`${"d".repeat(64)}\``);
    expect(line(links, "- Snapshot")).toBe(`- Snapshot \`snapshot-other\`, with the inventory digest \`${"e".repeat(64)}\``);
  });
});

describe("the summary", () => {
  test("has the numbers of the three records, the meaning of a leak, and the results of the leak review for each role", () => {
    expect(under(report(), "## Summary")).toEqual(["## Summary",
      ["- Components: 4", "- Interfaces: 4, with 14 public members", "- Leaky components: 1 (Billing)", "- Split candidates: 1 (Reporting)",
        "- Leak groups: 3, with 5 use sites, 1 of them in a type", "- Proposals of the leak review: 2",
        "- Recorded questions and gaps of the discovery result: 5 and 6"].join("\n"),
      "A member is internal when the proposed interface of its component does not list it. A leak group is one internal member " +
        "and one other component that uses it, from code of one role. A component is leaky when production code of another " +
        "component uses one of its internal members. Each of these is a statement about the proposed model. It is not a rule " +
        "violation.",
      "The leak review gave each leak group one result. This table has the number of leak groups with each result, for each role " +
        "of the caller code:",
      ["| Caller code | Leak groups | Leak | Interface too narrow | Wrong owner | Unclear | Not explained |",
        "| --- | --- | --- | --- | --- | --- | --- |", "| Production | 2 | 1 | 1 | 0 | 0 | 0 |", "| Test | 1 | 0 | 0 | 0 | 0 | 1 |",
        "| Other | 0 | 0 | 0 | 0 | 0 | 0 |"].join("\n")]);
  });

  test("has the number 0 and no names when no component is leaky and no component is a split candidate", () => {
    const records = changed(({ findings }) => {
      for (const summary of findings.components) summary.leaky = false;
      findings.splitCandidates = [];
    });
    const [, list] = under(report(records), "## Summary");
    expect(line(list, "- Leaky components")).toBe("- Leaky components: 0");
    expect(line(list, "- Split candidates")).toBe("- Split candidates: 0");
  });

  test("names the leaky components and the split candidates in the order of the findings record", () => {
    const records = changed(({ findings }) => {
      for (const summary of findings.components) summary.leaky = summary.componentId !== "orders";
      const [reporting] = findings.splitCandidates;
      if (reporting !== undefined) findings.splitCandidates.push({ ...reporting, componentId: "billing" });
    });
    const [, list] = under(report(records), "## Summary");
    expect(line(list, "- Leaky components")).toBe("- Leaky components: 3 (Billing, Reporting and Plugins)");
    expect(line(list, "- Split candidates")).toBe("- Split candidates: 2 (Reporting and Billing)");
  });

  test("sums the use sites and the type sites of the leak groups, and each row of the results", () => {
    const records = changed(({ findings }) => {
      findings.leakGroups = findings.leakGroups.map((group) => ({ ...group, siteCount: 40, typeSites: 7 }));
      findings.counts.other = { leak: 1, interfaceTooNarrow: 2, wrongOwner: 3, unclear: 4, notExplained: 5 };
    });
    const [, list, , , table] = under(report(records), "## Summary");
    expect(line(list, "- Leak groups")).toBe("- Leak groups: 3, with 120 use sites, 21 of them in a type");
    expect(line(table, "| Other")).toBe("| Other | 15 | 1 | 2 | 3 | 4 | 5 |");
  });
});

describe("the coverage", () => {
  test("has the numbers of the coverage of the findings record, and the members of the three classes together", () => {
    expect(under(report(), "## Coverage")).toEqual(["## Coverage",
      ["- Call sites: 30. With a known target: 29 (96.7%).", "- Unbound call sites: 1. By reason: `computed-member` 1.",
        "- JavaScript and TypeScript files: 9. Without an owner: 1.", "- Members: 24. Public: 19. Internal: 5. Unknown: 0.",
        "- Edges of the call graph: 16. In one component: 2. Uses of a public member: 8. Leaks: 5. Unclassified uses: 0. From or to " +
          "a file without an owner: 1. Not in the call graph record: 0."].join("\n"),
      "A call site with a known target calls a declaration of the snapshot, or a target outside the snapshot, such as a package. The " +
        "leak groups are a lower limit: a leak through an unbound call site is not in this report. A use from or to a file without an " +
        "owner is not a leak. An unclassified use is not a leak either: its member has the class unknown, or the edge has no named " +
        "member."]);
  });

  // The number of tenths is the whole part of (2000 × part + total) ÷ (2 × total).
  test.each<[number, number, string]>([[30, 1, "29 (96.7%)"], [16, 15, "1 (6.3%)"], [2000, 1999, "1 (0.1%)"], [2001, 2000, "1 (0.0%)"],
    [3, 1, "2 (66.7%)"], [3, 2, "1 (33.3%)"], [7, 7, "0 (0.0%)"], [7, 0, "7 (100.0%)"]])(
    "gives the call sites with a known target of %i with %i unbound as a share with one digit after the point, a half up",
    (total, unbound, share) => {
      const records = changed(({ findings }) => {
        findings.coverage.callSites = { total, unbound };
      });
      expect(line(under(report(records), "## Coverage")[1], "- Call sites")).toBe(`- Call sites: ${total}. With a known target: ${share}.`);
    });

  test("has one sentence for a record without a call site, and digits without a separator for a large number", () => {
    const records = changed(({ findings }) => {
      findings.coverage.callSites = { total: 0, unbound: 0 };
      findings.coverage.unboundReasons = unboundReasons();
      findings.coverage.edges = { total: 46756, sameOwner: 10000, publicUses: 20000, leaks: 16756, unclassified: 0, unowned: 0,
        omitted: 1234567 };
    });
    const [, list] = under(report(records), "## Coverage");
    expect(line(list, "- Call sites")).toBe("- Call sites: 0.");
    expect(line(list, "- Unbound call sites")).toBe("- Unbound call sites: 0.");
    expect(line(list, "- Edges")).toBe("- Edges of the call graph: 46756. In one component: 10000. Uses of a public member: 20000. " +
      "Leaks: 16756. Unclassified uses: 0. From or to a file without an owner: 0. Not in the call graph record: 1234567.");
  });
});

describe("the table of the components", () => {
  test("has one row for each component of the baseline, in its order, with the numbers of its summary", () => {
    expect(under(report(), "## Components").slice(0, 2)).toEqual(["## Components",
      ["| Component | Public members | Leak groups from production code | Leak groups from test and other code | Leak groups as the " +
        "caller | Split candidate | Call sites with a known target |", "| --- | --- | --- | --- | --- | --- | --- |",
      "| Billing | 6 | 2 | 1 | 0 | no | 7 of 7 (100.0%) |", "| Orders | 4 | 0 | 0 | 3 | no | 17 of 17 (100.0%) |",
      "| Reporting | 2 | 0 | 0 | 0 | yes | 4 of 4 (100.0%) |", "| Plugins | 2 | 0 | 0 | 0 | no | 0 of 1 (0.0%) |"].join("\n")]);
  });

  test("adds the groups from test and other code, and the groups of the three roles as the caller", () => {
    const records = changed(({ findings }) => {
      const [billing] = findings.components;
      if (billing === undefined) return;
      billing.leaksIn = roleCounts({ production: count(1, 1), test: count(2, 2), other: count(4, 4) });
      billing.leaksOut = roleCounts({ production: count(8, 8), test: count(16, 16), other: count(32, 32) });
    });
    expect(line(under(report(records), "## Components")[1], "| Billing")).toBe("| Billing | 6 | 1 | 6 | 56 | no | 7 of 7 (100.0%) |");
  });

  test("has 0 of 0 for a component without a call site, whose section has one sentence for its call sites", () => {
    const records = changed(({ findings }) => {
      const plugins = findings.components.at(-1);
      if (plugins !== undefined) plugins.callSites = { total: 0, unbound: 0 };
      const reporting = findings.components[2];
      if (reporting !== undefined) reporting.callSites = { total: 16, unbound: 15 };
    });
    const text = report(records);
    const [, table] = under(text, "## Components");
    expect(line(table, "| Plugins")).toBe("| Plugins | 2 | 0 | 0 | 0 | no | 0 of 0 |");
    expect(line(table, "| Reporting")).toBe("| Reporting | 2 | 0 | 0 | 0 | yes | 1 of 16 (6.3%) |");
    expect(line(under(text, "### Plugins")[1], "- Call sites")).toBe("- Call sites: 0.");
    expect(line(under(text, "### Reporting")[1], "- Call sites")).toBe("- Call sites: 16. With a known target: 1 (6.3%).");
  });
});

describe("the section of a component", () => {
  test("of a component without a leak group has its list, its public members and two paragraphs without leak groups", () => {
    expect(under(report(), "### Plugins")).toEqual(["### Plugins",
      sectionList("plugins", ["Runs named handlers.", "The two functions share one table of named handlers."],
        ["`src/plugins/**`", "1. With a known target: 0 (0.0%)."], ["no", "no"]),
      "Public members: 2, in the interface `plugins-api` (Plugins interface). Adds a named handler and runs a handler by its name.",
      "- `src/plugins/plugins.ts`: `register` and `run`",
      "Without a use from production code of another component: 2 of 2 (`register` and `run`).",
      "Leak groups for members of Plugins: 0.", "Leak groups where Plugins is the caller: 0."]);
  });

  test("of a leaky component has the reasons for the class internal and the leak groups of its members for each role", () => {
    expect(under(report(), "### Billing")).toEqual(["### Billing",
      sectionList("billing", ["Makes invoices and stores them.", "The invoice functions and the invoice store share the invoice " +
        "types and the format of the stored rows."], ["`src/billing/**`", "7. With a known target: 7 (100.0%)."], ["yes", "no"]),
      "Public members: 6, in the interface `billing-api` (Billing interface). Makes invoices, opens the invoice store and saves " +
        "invoices in it.",
      "- `src/billing/invoice.ts`: `createInvoice`, `loadStore`, `InvoiceStore`, `InvoiceStore.save`, `Invoice` and `Item`",
      "Without a use from production code of another component: 2 of 6 (`Item` and `Invoice`).",
      "Leak groups for members of Billing: 3 (production: 2, test: 1, other: 0). The interface `billing-api` does not list these " +
        "members.",
      "Reasons for the class internal:",
      "- `Row`, `formatLine` and `InvoiceStore.rawRows`: These members show the format of a stored row, which the invoice store hides.",
      "From production code:",
      ["1. `Row` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-1`)",
        "   - Use sites: 3, in a type: 1. First site: `src/orders/refunds.ts`, line 5, kind: type.",
        "   - Result of the leak review: leak. The function refund reads the fields key and value of a stored row. The row is the " +
          "storage format of the invoice store. Orders needs the items of a saved invoice, and the public type Item gives them.",
        "   - Public member for the caller: `Item` in `src/billing/invoice.ts`",
        "2. `formatLine` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-2`)",
        "   - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.",
        "   - Result of the leak review: interface too narrow. Orders needs the text of one line for a receipt, and Billing owns the " +
          "format of that text. The member belongs in the public list, with a parameter that does not name the stored row."].join("\n"),
      "From test code:",
      ["1. `InvoiceStore.rawRows` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-3`)",
        "   - Use sites: 1, in a type: 0. First site: `test/orders.test.ts`, line 9, kind: call.",
        "   - Result of the leak review: not explained. The group is from test code. A test of Orders reads the stored rows to " +
          "check the store."].join("\n"),
      "Leak groups where Billing is the caller: 0."]);
  });

  test("of a split candidate has the split mark with one row for each part before its public members", () => {
    expect(under(report(), "### Reporting")).toEqual(["### Reporting",
      sectionList("reporting", ["Renders PDF reports and sends reports by email.", "Both files change the text of a report into output: " +
        "the bytes of a PDF file or an email."], ["`src/reporting/**`", "4. With a known target: 4 (100.0%)."], ["no", "yes"]),
      "Split mark: a worker of the component pass marked Reporting as a component that does more than one thing. Reason: PDF " +
        "rendering and email delivery change for different reasons: the PDF format and the mail service.",
      ["| Part | Files | Edges to the other parts | Users from production code of other components |", "| --- | --- | --- | --- |",
        "| PDF rendering | 1 | 0 | Orders |", "| email delivery | 1 | 0 | none |"].join("\n"),
      "Files of the component in no part: 0. The numbers are evidence. They do not decide that a split is useful.",
      "Public members: 2, in the interface `reporting-api` (Reporting interface). Renders a report as a PDF file and sends a report " +
        "by email.",
      ["- `src/reporting/pdf.ts`: `renderPdf`", "- `src/reporting/email.ts`: `sendReport`"].join("\n"),
      "Without a use from production code of another component: 1 of 2 (`sendReport`).",
      "Leak groups for members of Reporting: 0.", "Leak groups where Reporting is the caller: 0."]);
  });

  test("of a caller component lists its leak groups in the order of the findings record, with one item for each file", () => {
    const orders = under(report(), "### Orders");
    expect(orders[1]).toBe(sectionList("orders", ["Places orders and makes refunds.", "The order service and the refund function make " +
      "the invoices of orders. The test checks the order service."], ["`src/orders/**` and `test/orders.test.ts`",
      "17. With a known target: 17 (100.0%)."], ["no", "no"]));
    expect(orders.slice(3)).toEqual([
      ["- `src/orders/orders.ts`: `OrderService`, `OrderService.place` and `OrderService.receipt`", "- `src/orders/refunds.ts`: `refund`"]
        .join("\n"),
      "Without a use from production code of another component: 4 of 4 (`OrderService`, `OrderService.place`, " +
        "`OrderService.receipt` and `refund`).",
      "Leak groups for members of Orders: 0.", "Leak groups where Orders is the caller: 3 (production: 2, test: 1, other: 0).",
      ["- `Row` of Billing, from production code, use sites: 3, result: leak (`comparison-001-leak-1`)",
        "- `formatLine` of Billing, from production code, use sites: 1, result: interface too narrow (`comparison-001-leak-2`)",
        "- `InvoiceStore.rawRows` of Billing, from test code, use sites: 1, result: not explained (`comparison-001-leak-3`)"].join("\n")]);
  });
});

describe("the public members of a component", () => {
  test("of a component without an interface are one paragraph", () => {
    const records = changed(({ baseline }) => {
      baseline.interfaces = baseline.interfaces.filter(({ id }) => id !== "plugins-api");
    });
    expect(under(report(records), "### Plugins").slice(2)).toEqual(["Public members: 0. The baseline has no interface for Plugins.",
      "Leak groups for members of Plugins: 0.", "Leak groups where Plugins is the caller: 0."]);
  });

  test("of a component with two interfaces are in the order of the baseline, and then come the members without a use", () => {
    const records = changed(({ baseline, findings }) => {
      baseline.interfaces.splice(1, 0, baselineInterface("billing-admin", "Billing admin interface", "billing", "Repairs the store.",
        ["src/billing/admin.ts#repair", `${invoice}#InvoiceStore.check`, "src/billing/admin.ts#Repair"]));
      const [billing] = findings.components;
      if (billing !== undefined) billing.publicMembers = 9;
    });
    const billing = under(report(records), "### Billing");
    expect(billing.slice(2, 8)).toEqual([
      "Public members: 6, in the interface `billing-api` (Billing interface). Makes invoices, opens the invoice store and saves " +
        "invoices in it.",
      "- `src/billing/invoice.ts`: `createInvoice`, `loadStore`, `InvoiceStore`, `InvoiceStore.save`, `Invoice` and `Item`",
      "Public members: 3, in the interface `billing-admin` (Billing admin interface). Repairs the store.",
      ["- `src/billing/admin.ts`: `repair` and `Repair`", "- `src/billing/invoice.ts`: `InvoiceStore.check`"].join("\n"),
      "Without a use from production code of another component: 2 of 9 (`Item` and `Invoice`).",
      "Leak groups for members of Billing: 3 (production: 2, test: 1, other: 0). The interfaces `billing-api` and `billing-admin` " +
        "do not list these members."]);
  });

  test("of a component without a member without a use have the number 0 of its public members and no names", () => {
    const records = changed(({ findings }) => {
      const [billing] = findings.components;
      if (billing !== undefined) billing.unusedPublicMembers = [];
    });
    expect(under(report(records), "### Billing")[4]).toBe("Without a use from production code of another component: 0 of 6.");
  });

  test("without a use are a long list: the first 20 names of 21 and the number of the other names", () => {
    const records = changed(({ findings }) => {
      const plugins = findings.components.at(-1);
      if (plugins !== undefined) Object.assign(plugins, { publicMembers: 21,
        unusedPublicMembers: numbered(21, (number) => `src/plugins/plugins.ts#p${number}`) });
    });
    expect(under(report(records), "### Plugins")[4]).toBe("Without a use from production code of another component: 21 of 21 " +
      `(${numbered(20, (number) => `\`p${number}\``).join(", ")} and 1 more).`);
  });
});

describe("the files of a component", () => {
  test.each<[number, string]>([[20, `${numbered(19, (number) => `\`src/p${number}/**\``).join(", ")} and \`src/p20/**\``],
    [21, `${numbered(20, (number) => `\`src/p${number}/**\``).join(", ")} and 1 more`]])(
    "are the path selectors of the membership as a long list: %i selectors", (selectors, files) => {
      const records = changed(({ baseline }) => {
        const plugins = baseline.components.at(-1);
        if (plugins !== undefined) plugins.membership.value.paths = numbered(selectors, (number) => `src/p${number}/**`);
      });
      expect(line(under(report(records), "### Plugins")[1], "- Files")).toBe(`- Files: ${files}`);
    });
});

describe("the leak groups for the members of a component", () => {
  // The group of Row from production code of Orders, with three sites and the selection leak. The section of Orders has the
  // result too.
  test.each<[string, Partial<FindingsLeakGroup>, string, string[]]>([
    ["leak", { publicMember: null }, "leak", []],
    ["leak with a public member", {}, "leak", ["   - Public member for the caller: `Item` in `src/billing/invoice.ts`"]],
    ["interface-too-narrow", { selection: "interface-too-narrow", publicMember: null }, "interface too narrow", []],
    ["wrong-owner with the owner caller", { selection: "wrong-owner", owner: "caller", publicMember: null }, "wrong owner",
      ["   - Owner in the review: the caller files belong to Billing."]],
    ["wrong-owner with the owner member", { selection: "wrong-owner", owner: "member", publicMember: null }, "wrong owner",
      ["   - Owner in the review: the file of the member belongs to Orders."]],
    ["unclear", { selection: "unclear", publicMember: null }, "unclear", []],
    ["not-explained", { selection: "not-explained", publicMember: null }, "not explained", []],
  ])("give the result of the review: %s", (_name, change, result, items) => {
    const records = changed(({ findings }) => {
      findings.leakGroups = findings.leakGroups.map((group, index) => (index === 0 ? { ...group, ...change,
        explanation: "A text of the worker." } : group));
    });
    const text = report(records);
    expect(groupItem(text, "comparison-001-leak-1")).toEqual(["1. `Row` in `src/billing/invoice.ts`, used by Orders " +
      "(`comparison-001-leak-1`)", "   - Use sites: 3, in a type: 1. First site: `src/orders/refunds.ts`, line 5, kind: type.",
    `   - Result of the leak review: ${result}. A text of the worker.`, ...items]);
    expect(line(under(text, "### Orders").at(-1), "- `Row`")).toBe(`- \`Row\` of Billing, from production code, use sites: 3, ` +
      `result: ${result} (\`comparison-001-leak-1\`)`);
  });

  test("have the label and the numbered list of each role that has a group, also of other code", () => {
    const records = changed(({ findings }) => {
      findings.leakGroups.push(leakGroup(4, "src/billing/store.ts#Opaque", { callerRole: "other", selection: "unclear",
        sites: [{ path: "scripts/seed.ts", line: 2, kind: "value" }] }));
      const [billing, orders] = findings.components;
      if (billing !== undefined) billing.leaksIn.other = count(1, 1);
      if (orders !== undefined) orders.leaksOut.other = count(1, 1);
    });
    const text = report(records);
    const billing = under(text, "### Billing");
    expect(billing[5]).toBe("Leak groups for members of Billing: 4 (production: 2, test: 1, other: 1). The interface `billing-api` " +
      "does not list these members.");
    expect(billing.slice(-3)).toEqual(["From other code:", ["1. `Opaque` in `src/billing/store.ts`, used by Orders " +
      "(`comparison-001-leak-4`)", "   - Use sites: 1, in a type: 0. First site: `scripts/seed.ts`, line 2, kind: value.",
    "   - Result of the leak review: unclear. A text of the worker."].join("\n"), "Leak groups where Billing is the caller: 0."]);
    expect(under(text, "### Orders").slice(-2)).toEqual(["Leak groups where Orders is the caller: 4 (production: 2, test: 1, other: 1).",
      ["- `Row` of Billing, from production code, use sites: 3, result: leak (`comparison-001-leak-1`)",
        "- `formatLine` of Billing, from production code, use sites: 1, result: interface too narrow (`comparison-001-leak-2`)",
        "- `InvoiceStore.rawRows` of Billing, from test code, use sites: 1, result: not explained (`comparison-001-leak-3`)",
        "- `Opaque` of Billing, from other code, use sites: 1, result: unclear (`comparison-001-leak-4`)"].join("\n")]);
  });

  test("have one item for each different reason, in the order in which the reasons first occur, with each member one time", () => {
    const records = changed(({ findings }) => {
      const [, formatLine] = findings.leakGroups;
      if (formatLine !== undefined) formatLine.classReason = "It formats a stored row.";
      findings.leakGroups.push(leakGroup(4, `${invoice}#Row`, { callerComponentId: "reporting" }));
    });
    const billing = under(report(records), "### Billing");
    expect(billing[billing.indexOf("Reasons for the class internal:") + 1]).toBe(["- `Row` and `InvoiceStore.rawRows`: These members " +
      "show the format of a stored row, which the invoice store hides.", "- `formatLine`: It formats a stored row."].join("\n"));
  });

  test("of a component without an interface say that the baseline has no interface for it", () => {
    const records = changed(({ baseline }) => {
      baseline.interfaces = baseline.interfaces.filter(({ owner }) => owner.value !== "billing");
    });
    const billing = under(report(records), "### Billing");
    expect(billing.slice(2, 4)).toEqual(["Public members: 0. The baseline has no interface for Billing.",
      "Leak groups for members of Billing: 3 (production: 2, test: 1, other: 0). The baseline has no interface for Billing."]);
  });
});

describe("the split mark", () => {
  test("has the files, the edges to the other parts and the users of each part, and the files of the component in no part", () => {
    const records = changed(({ findings }) => {
      const parts = [{ ...part("PDF rendering", "src/reporting/pdf.ts", "email delivery", ["orders", "billing"]), files: 3,
        toParts: [{ part: "email delivery", edges: 2 }, { part: "templates", edges: 3 }] },
      { ...part("email delivery", "src/reporting/email/**", "PDF rendering", ["plugins"]),
        toParts: [{ part: "PDF rendering", edges: 0 }, { part: "templates", edges: 1 }] },
      part("templates", "src/reporting/templates.ts", "PDF rendering", [])];
      findings.splitCandidates = [{ componentId: "reporting", reason: "It does three things.", parts, restFiles: 2 }];
    });
    expect(under(report(records), "### Reporting").slice(2, 5)).toEqual(["Split mark: a worker of the component pass marked " +
      "Reporting as a component that does more than one thing. Reason: It does three things.",
    ["| Part | Files | Edges to the other parts | Users from production code of other components |", "| --- | --- | --- | --- |",
      "| PDF rendering | 3 | 5 | Orders and Billing |", "| email delivery | 1 | 1 | Plugins |", "| templates | 1 | 0 | none |"]
      .join("\n"),
    "Files of the component in no part: 2. The numbers are evidence. They do not decide that a split is useful."]);
  });
});

describe("the proposals of the leak review", () => {
  const proposals = (records: ReportRecords): string[] => under(report(records), "## Proposals of the leak review");
  // The records with the proposal `proposal` of the kind `kind` and with the leak groups 4 and 5 of Row, from production code of
  // Reporting and of Orders.
  const proposed = (proposal: Partial<FindingsProposal>): ReportRecords => changed(({ findings }) => {
    findings.leakGroups.push(leakGroup(4, `${invoice}#Row`, { callerComponentId: "reporting" }), leakGroup(5, `${invoice}#Row`));
    findings.proposals = [{ id: "comparison-001-proposal-1", kind: "use-public", groupRefs: [], member: null, publicMember: null,
      paths: [], from: null, to: null, ...proposal }];
  });
  // The item of the one proposal.
  const item = (records: ReportRecords): string | undefined => proposals(records)[2];

  test("are a numbered list in the order of the findings record, after the sentence that no tool applies a proposal", () => {
    expect(proposals(seededRecords())).toEqual(["## Proposals of the leak review",
      "No tool applies a proposal. The baseline has the model before the review.",
      ["1. Use the public member `Item` in `src/billing/invoice.ts` in place of `Row` in `src/billing/invoice.ts`. Callers: Orders. " +
        "Leak groups: `comparison-001-leak-1`.",
      "2. Make `formatLine` in `src/billing/invoice.ts` a public member of Billing. Leak groups: `comparison-001-leak-2`."].join("\n")]);
  });

  test("of a findings record without a proposal are one paragraph", () => {
    const records = changed(({ findings }) => {
      findings.proposals = [];
    });
    expect(proposals(records)).toEqual(["## Proposals of the leak review", "The leak review has no proposal."]);
  });

  test("name the caller of each group of a use-public proposal one time, in the order of the groups", () => {
    const records = proposed({ groupRefs: ["comparison-001-leak-1", "comparison-001-leak-4", "comparison-001-leak-5"],
      member: `${invoice}#Row`, publicMember: `${invoice}#Item` });
    expect(item(records)).toBe("1. Use the public member `Item` in `src/billing/invoice.ts` in place of `Row` in " +
      "`src/billing/invoice.ts`. Callers: Orders and Reporting. Leak groups: `comparison-001-leak-1`, `comparison-001-leak-4` and " +
      "`comparison-001-leak-5`.");
  });

  test("name the component of the first group of a make-public proposal", () => {
    const records = proposed({ kind: "make-public", groupRefs: ["comparison-001-leak-6"], member: "src/orders/orders.ts#helper" });
    records.findings.leakGroups.push(leakGroup(6, "src/orders/orders.ts#helper", { componentId: "orders",
      callerComponentId: "billing" }));
    expect(item(records)).toBe("1. Make `helper` in `src/orders/orders.ts` a public member of Orders. Leak groups: " +
      "`comparison-001-leak-6`.");
  });

  test.each<[string[], string]>([[["src/orders/orders.ts"], "1 file from Orders to Billing: `src/orders/orders.ts`"],
    [["src/orders/orders.ts", "src/orders/refunds.ts"], "2 files from Orders to Billing: `src/orders/orders.ts` and " +
      "`src/orders/refunds.ts`"]])("change the owner of the files of a change-owner proposal: %p", (paths, files) => {
    const records = proposed({ kind: "change-owner", groupRefs: ["comparison-001-leak-4"], paths, from: "orders", to: "billing" });
    expect(item(records)).toBe(`1. Change the owner of ${files}. Leak groups: \`comparison-001-leak-4\`.`);
  });

  test("have the files and the leak groups as long lists", () => {
    const records = proposed({ kind: "change-owner", groupRefs: numbered(21, (number) => `group-${number}`),
      paths: numbered(21, (number) => `src/f${number}.ts`), from: "billing", to: "orders" });
    expect(item(records)).toBe("1. Change the owner of 21 files from Billing to Orders: " +
      `${numbered(20, (number) => `\`src/f${number}.ts\``).join(", ")} and 1 more. Leak groups: ` +
      `${numbered(20, (number) => `\`group-${number}\``).join(", ")} and 1 more.`);
  });
});

describe("the limits", () => {
  test("are the last part of the report, with each text of the findings record as one item", () => {
    const records = changed(({ findings }) => {
      findings.limits = ["The first limit.", "The second limit."];
    });
    const text = report(records);
    expect(blocks(text).slice(-2)).toEqual(["## Limits", "- The first limit.\n- The second limit."]);
    expect(text.endsWith("- The second limit.\n")).toBe(true);
  });
});

describe("the complete report", () => {
  test("of the seeded repository is fixed-report.md, with the two values of the run in place of the two marks", () => {
    expect(report()).toBe(seededReport(digests));
  });

  test("has the same bytes for the same three records", () => {
    const records = seededRecords();
    const builder = new FixedReportBuilder(records);
    const text = builder.build();
    expect(builder.build()).toBe(text);
    expect(Buffer.from(report(structuredClone(records)))).toEqual(Buffer.from(text));
    expect(report(seededRecords())).toBe(text);
  });
});

describe("the texts and the names", () => {
  // A text with each kind of white space, at its start, at its end and in runs, with each of the 13 characters that get a
  // backslash, and with other characters, which keep their form.
  const marked = " \tA\\b`c*d_e[f]g<h>i&j~k|l#m$n\n\n(o) {p}\r\n!q +r\f-s .t\v'u \"v %w ^x =y @z \r";
  const shown = "A\\\\b\\`c\\*d\\_e\\[f\\]g\\<h\\>i\\&j\\~k\\|l\\#m\\$n (o) {p} !q +r -s .t 'u \"v %w ^x =y @z";

  test.each<[string, (records: ReportRecords) => void, string[]]>([
    ["a purpose", ({ baseline }) => Object.assign(baseline.components[0]?.purpose ?? {}, { value: marked }), [`- Purpose: ${shown}`]],
    ["a reason for the grouping", ({ baseline }) => Object.assign(baseline.components[0]?.groupingReason ?? {}, { value: marked }),
      [`- Reason for the grouping: ${shown}`]],
    ["the name of a component", ({ baseline }) => Object.assign(baseline.components[3] ?? {}, { name: marked }),
      [`### ${shown}`, `| ${shown} | 2 | 0 | 0 | 0 | no | 0 of 1 (0.0%) |`, `Leak groups where ${shown} is the caller: 0.`]],
    ["the name of an interface", ({ baseline }) => Object.assign(baseline.interfaces[3] ?? {}, { name: marked }),
      [`Public members: 2, in the interface \`plugins-api\` (${shown}). Adds a named handler and runs a handler by its name.`]],
    ["the summary of an interface", ({ baseline }) => Object.assign(baseline.interfaces[3]?.documentation?.summary ?? {},
      { value: marked }), [`Public members: 2, in the interface \`plugins-api\` (Plugins interface). ${shown}`]],
    ["the reason of a split candidate", ({ findings }) => Object.assign(findings.splitCandidates[0] ?? {}, { reason: marked }),
      [`Split mark: a worker of the component pass marked Reporting as a component that does more than one thing. Reason: ${shown}`]],
    ["the name of a part", ({ findings }) => Object.assign(findings.splitCandidates[0]?.parts[0] ?? {}, { name: marked }),
      [`| ${shown} | 1 | 0 | Orders |`]],
    ["an explanation", ({ findings }) => Object.assign(findings.leakGroups[1] ?? {}, { explanation: marked }),
      [`   - Result of the leak review: interface too narrow. ${shown}`]],
    ["a reason for the class internal", ({ findings }) => findings.leakGroups.forEach((group) => Object.assign(group,
      { classReason: marked })), [`- \`Row\`, \`formatLine\` and \`InvoiceStore.rawRows\`: ${shown}`]],
    ["a limit", ({ findings }) => Object.assign(findings, { limits: [marked] }), [`- ${shown}`]],
  ])("have one space for each run of white space and a backslash before each of the 13 characters: %s", (_name, change, expected) => {
    const lines = report(changed(change)).split("\n");
    for (const item of expected) expect(lines).toContain(item);
  });

  test("are code spans for a path and the name of a member, without a backslash, and a text of a record with a backtick", () => {
    const records = changed(({ baseline }) => {
      Object.assign(baseline.interfaces[3]?.publicAccess ?? {}, { value: ["src/plug`ins.ts#register",
        "src/plugins/plugins.ts#run`now", "src/plugins/a_b*c.ts#x_y|z"] });
    });
    expect(under(report(records), "### Plugins")[3]).toBe(["- src/plug\\`ins.ts: `register`", "- `src/plugins/plugins.ts`: run\\`now",
      "- `src/plugins/a_b*c.ts`: `x_y|z`"].join("\n"));
  });

  test("have the name of a member, the text of its ID after the first #, and only the name for a member without a path", () => {
    const records = changed(({ findings }) => {
      findings.leakGroups = findings.leakGroups.map((group, index) => (index === 0 ? { ...group, member: "Row",
        publicMember: "src/billing/invoice.ts#Item#2" } : group));
    });
    expect(groupItem(report(records), "comparison-001-leak-1")).toEqual(["1. `Row`, used by Orders (`comparison-001-leak-1`)",
      "   - Use sites: 3, in a type: 1. First site: `src/orders/refunds.ts`, line 5, kind: type.",
      "   - Result of the leak review: leak. The function refund reads the fields key and value of a stored row. The row is the " +
        "storage format of the invoice store. Orders needs the items of a saved invoice, and the public type Item gives them.",
      "   - Public member for the caller: `Item#2` in `src/billing/invoice.ts`"]);
  });
});
