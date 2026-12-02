import { describe, expect, test } from "bun:test";
import type { FindingsProposal, FindingsUnboundReason } from "@choom/baseline-model/contracts";
import { FixedReportBuilder, type ReportRecords } from "../../src/save-report.ts";
import { baselineInterface, changed, invoice, leakGroup, seededRecords, unboundReasons } from "../support/report-records.ts";
import { line, under } from "../support/report-text.ts";

// The items of the report of a pass run (CR-006, tickets S3 and S4) that save-report.test.ts does
// not test: the indent of the items of a leak group with a number of more than one digit, the
// excluded files of a component, a number with a noun, and the unbound call sites of each reason.
// The records of report-records.ts are those of the seeded repository of the tests, and a test
// changes the records that it needs and writes the expected text from the rules of
// docs/design/app-a/pass-records.md.

const report = (records: ReportRecords = seededRecords()): string => new FixedReportBuilder(records).build();
// The records with `count` more leak groups of members of Billing from production code of Orders, comparison-001-leak-4 and
// the next ones, with the members m4 and the next ones.
const withGroups = (count: number): ReportRecords => changed(({ findings }) => {
  findings.leakGroups.push(...Array.from({ length: count }, (_value, index) => leakGroup(index + 4, `${invoice}#m${index + 4}`)));
});
// The lines of the numbered list of the leak groups of Billing from production code.
const productionGroups = (text: string): string[] => {
  const billing = under(text, "### Billing");
  return billing[billing.indexOf("From production code:") + 1]?.split("\n") ?? [];
};
// The lines of a list from the item that starts with `start` to the end of the list, or no line when the list has no such item.
function from(lines: readonly string[], start: string): string[] {
  const index = lines.findIndex((item) => item.startsWith(start));
  return index < 0 ? [] : lines.slice(index);
}
// The proposal of the kind change-owner of the group comparison-001-leak-2 for the paths.
const changeOwner = (paths: string[]): FindingsProposal => ({ id: "comparison-001-proposal-1", kind: "change-owner",
  groupRefs: ["comparison-001-leak-2"], member: null, publicMember: null, paths, from: "orders", to: "billing" });

describe("the items of a leak group", () => {
  // The list of production code has the groups 1 and 2 of the seeded repository and then the groups 4 to 12, as the numbers 3
  // to 11. The last group has an owner and a public member, so it has two more items.
  test("start with as many spaces as the number, the period and the space have: three for 9, and four for 10 and 11", () => {
    const records = withGroups(9);
    const last = records.findings.leakGroups.at(-1);
    if (last !== undefined) Object.assign(last, { selection: "wrong-owner", owner: "member", publicMember: `${invoice}#Item` });
    expect(from(productionGroups(report(records)), "9. ")).toEqual([
      "9. `m10` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-10`)",
      "   - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.",
      "   - Result of the leak review: leak. A text of the worker.",
      "10. `m11` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-11`)",
      "    - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.",
      "    - Result of the leak review: leak. A text of the worker.",
      "11. `m12` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-12`)",
      "    - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.",
      "    - Result of the leak review: wrong owner. A text of the worker.",
      "    - Owner in the review: the file of the member belongs to Orders.",
      "    - Public member for the caller: `Item` in `src/billing/invoice.ts`"]);
  });

  // The number of spaces is the number of digits and 2: five spaces for the number 100.
  test("start with five spaces for the number 100", () => {
    expect(from(productionGroups(report(withGroups(98))), "100. ")).toEqual([
      "100. `m101` in `src/billing/invoice.ts`, used by Orders (`comparison-001-leak-101`)",
      "     - Use sites: 1, in a type: 0. First site: `src/orders/orders.ts`, line 8, kind: call.",
      "     - Result of the leak review: leak. A text of the worker."]);
  });
});

describe("the excluded files of a component", () => {
  // The excludePaths of the membership of Billing, or no excludePaths when the value is undefined.
  const excluded = (selectors: string[] | undefined): ReportRecords => changed(({ baseline }) => {
    const membership = baseline.components[0]?.membership.value;
    if (membership !== undefined && selectors !== undefined) membership.excludePaths = selectors;
  });
  const billingList = (records: ReportRecords): string[] => under(report(records), "### Billing")[1]?.split("\n") ?? [];

  test("are one more item after the files, with the path selectors of excludePaths", () => {
    expect(billingList(excluded(["src/billing/generated/**"]))).toEqual(["- ID: `billing`",
      "- Purpose: Makes invoices and stores them.", "- Reason for the grouping: The invoice functions and the invoice store share " +
        "the invoice types and the format of the stored rows.", "- Files: `src/billing/**`",
      "- Excluded files: `src/billing/generated/**`", "- Call sites: 7. With a known target: 7 (100.0%).", "- Leaky: yes",
      "- Split candidate: no"]);
  });

  test.each<[number, string]>([[2, "`src/billing/gen1.ts` and `src/billing/gen2.ts`"],
    [21, `${Array.from({ length: 20 }, (_value, index) => `\`src/billing/gen${index + 1}.ts\``).join(", ")} and 1 more`]])(
    "are a long list: %i selectors", (count, files) => {
      const selectors = Array.from({ length: count }, (_value, index) => `src/billing/gen${index + 1}.ts`);
      expect(line(billingList(excluded(selectors)).join("\n"), "- Excluded files")).toBe(`- Excluded files: ${files}`);
    });

  test.each<[string, string[] | undefined]>([["without excludePaths", undefined], ["with an empty list of excludePaths", []]])(
    "have no item for a membership %s", (_name, selectors) => {
      expect(billingList(excluded(selectors)).filter((item) => item.startsWith("- Excluded files"))).toEqual([]);
      expect(billingList(excluded(selectors))[3]).toBe("- Files: `src/billing/**`");
    });
});

describe("a number with a noun", () => {
  test("has the noun for one item for the number 1: 1 public member, 1 use site and 1 file", () => {
    const records = changed(({ baseline, findings }) => {
      baseline.interfaces = [baselineInterface("plugins-api", "Plugins interface", "plugins", "Adds a named handler.",
        ["src/plugins/plugins.ts#register"])];
      findings.leakGroups = findings.leakGroups.filter(({ id }) => id === "comparison-001-leak-2");
      findings.proposals = [changeOwner(["src/orders/orders.ts"])];
    });
    const text = report(records);
    const [, list] = under(text, "## Summary");
    expect(line(list, "- Interfaces")).toBe("- Interfaces: 1, with 1 public member");
    expect(line(list, "- Leak groups")).toBe("- Leak groups: 1, with 1 use site, 0 of them in a type");
    expect(under(text, "## Proposals of the leak review")[2]).toBe("1. Change the owner of 1 file from Orders to Billing: " +
      "`src/orders/orders.ts`. Leak groups: `comparison-001-leak-2`.");
  });

  test("has the noun for more items for the number 0: 0 public members and 0 use sites", () => {
    const records = changed(({ baseline, findings }) => {
      baseline.interfaces = [];
      findings.leakGroups = [];
      findings.proposals = [];
    });
    const [, list] = under(report(records), "## Summary");
    expect(line(list, "- Interfaces")).toBe("- Interfaces: 0, with 0 public members");
    expect(line(list, "- Leak groups")).toBe("- Leak groups: 0, with 0 use sites, 0 of them in a type");
  });
});

describe("the call sites of the coverage", () => {
  type Sites = Partial<Record<FindingsUnboundReason, number>>;
  // The first two items of the coverage for `total` call sites, with the unbound call sites of each reason in `sites`.
  const coverage = (total: number, sites: Sites): string[] => {
    const records = changed(({ findings }) => {
      const reasons = unboundReasons(sites);
      findings.coverage.callSites = { total, unbound: reasons.reduce((sum, reason) => sum + reason.sites, 0) };
      findings.coverage.unboundReasons = reasons;
    });
    return under(report(records), "## Coverage")[1]?.split("\n").slice(0, 2) ?? [];
  };

  // A site with a known target is a site that is not unbound: 46756 - 9929 = 36827.
  test("have the share with a known target, and then each reason with one or more unbound sites, in their order", () => {
    expect(coverage(46756, { "computed-member": 1, "untyped-value": 420, "unresolved-type": 9390, "unresolved-import": 118 })).toEqual([
      "- Call sites: 46756. With a known target: 36827 (78.8%).", "- Unbound call sites: 9929. By reason: `computed-member` 1, " +
        "`untyped-value` 420, `unresolved-type` 9390 and `unresolved-import` 118."]);
  });

  test.each<[string, Sites, string]>([
    ["two reasons", { "computed-callee": 2, "unknown-member": 3 }, "5. By reason: `computed-callee` 2 and `unknown-member` 3."],
    ["the six reasons", { "computed-member": 1, "computed-callee": 2, "untyped-value": 3, "unresolved-type": 4, "unknown-member": 5,
      "unresolved-import": 6 }, "21. By reason: `computed-member` 1, `computed-callee` 2, `untyped-value` 3, `unresolved-type` 4, " +
      "`unknown-member` 5 and `unresolved-import` 6."],
  ])("name the reasons as a list of items: %s", (_name, sites, text) => {
    expect(coverage(100, sites)[1]).toBe(`- Unbound call sites: ${text}`);
  });

  test("have one sentence for the unbound call sites when no call site is unbound", () => {
    expect(coverage(30, {})).toEqual(["- Call sites: 30. With a known target: 30 (100.0%).", "- Unbound call sites: 0."]);
  });
});
