import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { After, AfterAll, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse, stringify } from "yaml";
import type { ComparisonPacketExplanation, ComparisonReview, ComparisonReviewGroup, ComparisonReviewList, ComparisonReviewPacket,
  ComponentModel, InterfaceModel, RunManifest } from "../../packages/producer/src/generated/contracts.ts";
import { leakReviewPaths, reviewedLeakPacket, rowPublicMember, wrongOwnerLeakPacket }
  from "../../packages/producer/test/fixtures/passes/leak-review-packet.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { leakReviewRuns } from "../../packages/producer/test/support/leak-review-run.ts";
import { commandOutcome, passCommand, replaceArtifact } from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios of tickets L6 and L7 (CR-006, pass 5) on copies of one pass run of the seeded
// repository through the command line, after the published call graph, comparison start and
// collect, a read of the three files of the leak review and the search of formatLine in the
// attempt comparison-001 (leak-review-run.ts). Its Stage 1 review gives the folder test the role
// tests, so the comparison has two leak groups from production code of Orders, Row and
// formatLine, and one from the test file of Orders. The first scenario of the test process that
// needs the run makes it, and each scenario copies it. The steps write the reviewed leak review
// packet, or a changed copy of it, outside the run, and run comparison check or comparison
// finish. The reviewed explanation of the group of Row names the public member Item (ticket L7).
// The steps read the saved review list, the leak review and the frozen records of the run.
interface LeakReviewWorld extends World {
  leakReviewScratch?: string;
  leakReviewRun?: StageOneRun;
  // The packet of a Given step, the path of its file and the review folder of finish.
  leakPacket?: ComparisonReviewPacket;
  leakPacketPath?: string;
  leakReviewFolder?: string;
  // The SHA-256 of the frozen interface model and component model before finish.
  frozenBefore?: Record<string, string>;
  // The result of comparison check, and the result of comparison finish with whether it changed the run.
  leakCheck?: CommandResult;
  leakFinish?: CommandResult & { changedRun: boolean };
}

const attemptId = "comparison-001";
const invoicePath = "src/billing/invoice.ts";
const refundsPath = "src/orders/refunds.ts";
const formatLine = `${invoicePath}#formatLine`;
const row = `${invoicePath}#Row`;
// The member of each name that the steps name.
const members: Record<string, string> = { formatLine, Row: row };
const interfaceModelRef = "interfaces-001-file@interface-model.json";
// The frozen records that the steps read, by their paths in the run.
const frozenPaths = { components: "evidence/components-001/component-model.json", interfaces: "evidence/interfaces-001/interface-model.json" };

const savedJson = <Saved>(run: StageOneRun, path: string): Saved => JSON.parse(readFileSync(join(run.work, path), "utf8")) as Saved;
const sha256 = (run: StageOneRun, path: string): string => createHash("sha256").update(readFileSync(join(run.work, path))).digest("hex");

function reviewRun(world: LeakReviewWorld): StageOneRun {
  assert.ok(world.leakReviewRun, "Make the pass run first.");
  return world.leakReviewRun;
}

// A copy of the collected run in a new scratch folder of the scenario, with the SHA-256 of the two frozen records.
function copyRun(world: LeakReviewWorld): StageOneRun {
  world.leakReviewScratch = makeScratch();
  world.leakReviewRun = leakReviewRuns.copy(join(world.leakReviewScratch, "run"));
  world.frozenBefore = Object.fromEntries(Object.values(frozenPaths).map((path) => [path, sha256(world.leakReviewRun as StageOneRun, path)]));
  return world.leakReviewRun;
}

// The one group of the saved review list of the member from production code of Orders.
function listGroup(world: LeakReviewWorld, member: string): ComparisonReviewGroup {
  const groups = savedJson<ComparisonReviewList>(reviewRun(world), `evidence/${attemptId}/leak-groups.json`).groups
    .filter((group) => group.member === member && group.callerRole === "production");
  assert.equal(groups.length, 1, `The review list must have one group of ${member} from production code.`);
  return groups[0] as ComparisonReviewGroup;
}

// The ID of the component of the frozen component model with the name, such as billing for Billing.
function componentId(world: LeakReviewWorld, name: string): string {
  const component = savedJson<ComponentModel>(reviewRun(world), frozenPaths.components).components.find((item) => item.name === name);
  assert.ok(component, `The frozen component model has no component ${name}.`);
  return component.id;
}

// The reviewed leak review packet of the run, which cites the read records and the search record of the run.
const reviewedPacket = (): ComparisonReviewPacket => reviewedLeakPacket({ attemptId, snapshotRef: "snapshot-check" },
  leakReviewRuns.records);

// The reviewed packet with a change to the explanation of the leak group of the member from production code. The change gives
// undefined to remove it.
function withExplanation(world: LeakReviewWorld, member: string,
  change: (entry: ComparisonPacketExplanation) => ComparisonPacketExplanation | undefined): ComparisonReviewPacket {
  const { id } = listGroup(world, member);
  const packet = reviewedPacket();
  assert.ok(packet.explanations.some(({ group }) => group === id), `The reviewed packet must explain the leak group of ${member}.`);
  return { ...packet, explanations: packet.explanations.flatMap((entry) => {
    const changed = entry.group === id ? change(entry) : entry;
    return changed === undefined ? [] : [changed];
  }) };
}

// The read record of the leak review of the file in the run.
function readOf(path: string): string {
  const read = leakReviewRuns.records.reads[path];
  assert.ok(read, `The run has no read record of ${path}.`);
  return read;
}

// The number from 1 of the entry of explanations of the packet of the scenario that explains the leak group.
const entryOf = (world: LeakReviewWorld, id: string): number =>
  (world.leakPacket?.explanations.findIndex(({ group }) => group === id) ?? -1) + 1;

// The class of a member in the frozen interface model of the run.
const frozenClass = (world: LeakReviewWorld, member: string): string | undefined =>
  savedJson<InterfaceModel>(reviewRun(world), frozenPaths.interfaces).members.find(({ id }) => id === member)?.class;

// Writes the packet of the scenario outside the run.
function writePacket(world: LeakReviewWorld, packet: ComparisonReviewPacket): void {
  world.leakPacket = packet;
  world.leakPacketPath = join(world.leakReviewScratch as string, "packet.yaml");
  writeFileSync(world.leakPacketPath, stringify(packet));
}

// The saved leak review of the attempt after a finish that published it.
function savedReview(world: LeakReviewWorld): ComparisonReview {
  assert.equal(world.leakFinish?.status, 0, `comparison finish failed: ${world.leakFinish?.stderr ?? "run it first."}`);
  return savedJson<ComparisonReview>(reviewRun(world), `evidence/${attemptId}/leak-review.json`);
}

// The check refused the packet with the one problem.
function refusedWith(world: LeakReviewWorld, problem: string): void {
  assert.deepEqual(world.leakCheck, { status: 1, stdout: "", stderr: problem + "\n" });
}

After({ tags: "@producer" }, function (this: LeakReviewWorld) {
  if (this.leakReviewScratch) removeScratch(this.leakReviewScratch);
});

AfterAll(() => leakReviewRuns.remove());

Given('a leak group for formatLine and a reviewed packet that selects "interface too narrow"', { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    const group = listGroup(this, formatLine);
    assert.deepEqual({ component: group.component, callerComponent: group.callerComponent },
      { component: componentId(this, "Billing"), callerComponent: componentId(this, "Orders") });
    const packet = reviewedPacket();
    assert.deepEqual(packet.explanations.filter((entry) => entry.group === group.id).map(({ selection }) => selection),
      ["interface-too-narrow"]);
    this.leakPacket = packet;
    this.leakReviewFolder = leakReviewRuns.reviewFolder(this.leakReviewScratch as string, packet);
  });

Given('a reviewed packet that selects "wrong owner" for the leak group of Row, with the owner caller', { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    const group = listGroup(this, row);
    assert.ok(group.sites.every(({ path }) => path === refundsPath), `Each site of the leak group of Row must be in ${refundsPath}.`);
    const packet = wrongOwnerLeakPacket({ attemptId, snapshotRef: "snapshot-check" }, leakReviewRuns.records);
    assert.deepEqual(packet.explanations.filter((entry) => entry.group === group.id).map(({ selection, owner }) => ({ selection, owner })),
      [{ selection: "wrong-owner", owner: "caller" }]);
    this.leakPacket = packet;
    this.leakReviewFolder = leakReviewRuns.reviewFolder(this.leakReviewScratch as string, packet);
  });

// Ticket L7: the explanation of the group of Row names the public member Item, which the frozen interface model gives the class
// public.
Given("a reviewed packet whose explanation of the leak group of Row names the public member Item", { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    const group = listGroup(this, row);
    const packet = reviewedPacket();
    assert.deepEqual(packet.explanations.filter((entry) => entry.group === group.id).map(({ selection, publicMember }) =>
      ({ selection, publicMember })), [{ selection: "leak", publicMember: `${invoicePath}#Item` }]);
    assert.equal(frozenClass(this, rowPublicMember), "public");
    this.leakPacket = packet;
    this.leakReviewFolder = leakReviewRuns.reviewFolder(this.leakReviewScratch as string, packet);
  });

Given("a packet whose explanation of the leak group of Row names formatLine as the public member", { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    writePacket(this, withExplanation(this, row, (entry) => ({ ...entry, publicMember: formatLine })));
  });

Given("a packet that names each leak group but the leak group of formatLine", { timeout: 300_000 }, function (this: LeakReviewWorld) {
  copyRun(this);
  const packet = withExplanation(this, formatLine, () => undefined);
  const { id } = listGroup(this, formatLine);
  assert.ok(!JSON.stringify(packet).includes(`"${id}"`), "The packet must not name the leak group of formatLine.");
  writePacket(this, packet);
});

// The read record 003 holds the whole file src/orders/orders.ts, which has the site of the group of formatLine.
Given("a packet whose explanation of the leak group of formatLine cites only a read of the use site", { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    const [site] = listGroup(this, formatLine).sites;
    assert.equal(site?.path, leakReviewPaths[2]);
    writePacket(this, withExplanation(this, formatLine, (entry) => ({ ...entry, readRefs: [readOf(site?.path ?? "")] })));
  });

// The read record 001 holds the whole file of the member.
Given("a packet whose explanation of the leak group of formatLine cites only a read of the declaration", { timeout: 300_000 },
  function (this: LeakReviewWorld) {
    copyRun(this);
    assert.equal(listGroup(this, formatLine).path, leakReviewPaths[0]);
    writePacket(this, withExplanation(this, formatLine, (entry) => ({ ...entry, readRefs: [readOf(invoicePath)] })));
  });

Given("a comparison attempt with a reviewed packet", { timeout: 300_000 }, function (this: LeakReviewWorld) {
  copyRun(this);
  this.leakPacket = reviewedPacket();
  this.leakReviewFolder = leakReviewRuns.reviewFolder(this.leakReviewScratch as string, this.leakPacket);
});

// The same interface model as JSON without the indent: other bytes, with their SHA-256 in run.yaml but not in the freeze record.
Given("the interface model of the run changes after the freeze", function (this: LeakReviewWorld) {
  const run = reviewRun(this);
  replaceArtifact(run, interfaceModelRef, JSON.stringify(savedJson(run, frozenPaths.interfaces)) + "\n");
});

When("comparison finish publishes the review", { timeout: 60_000 }, function (this: LeakReviewWorld) {
  const run = reviewRun(this);
  this.leakFinish = commandOutcome(run, () => passCommand(run, attemptId, ["comparison", "finish", this.leakReviewFolder ?? ""]));
});

When("the operator runs comparison finish", { timeout: 60_000 }, function (this: LeakReviewWorld) {
  const run = reviewRun(this);
  this.leakFinish = commandOutcome(run, () => passCommand(run, attemptId, ["comparison", "finish", this.leakReviewFolder ?? ""]));
});

When("comparison check reads the packet", { timeout: 60_000 }, function (this: LeakReviewWorld) {
  const { status, stdout, stderr } = passCommand(reviewRun(this), attemptId, ["comparison", "check", this.leakPacketPath ?? ""]);
  this.leakCheck = { status, stdout, stderr };
});

// The group of the leak review copies the leak group and the explanation of the packet with its search record, and one
// make-public proposal names it. The use-public proposal of the group of Row comes first (ticket L7), so the proposal of
// formatLine is the proposal 2.
Then("the leak review keeps the leak group, the selection and a proposal to make formatLine public", function (this: LeakReviewWorld) {
  const group = listGroup(this, formatLine);
  const review = savedReview(this);
  const explanation = this.leakPacket?.explanations.find((entry) => entry.group === group.id);
  assert.deepEqual(review.groups.filter((item) => item.group === group.id), [{ group: group.id, component: group.component,
    member: formatLine, callerComponent: group.callerComponent, callerRole: "production", sites: group.sites.length,
    selection: "interface-too-narrow", explanation: explanation?.explanation, owner: null, publicMember: null,
    readRefs: explanation?.readRefs, searchRefs: explanation?.searchRefs }]);
  assert.deepEqual(review.proposals.filter(({ kind }) => kind === "make-public"), [{ id: `${attemptId}-proposal-2`,
    kind: "make-public", groupRefs: [group.id], member: formatLine, publicMember: null, paths: [], from: null, to: null }]);
});

// The interface model has the bytes of the freeze, and its member still has the class internal.
Then(/^the frozen classification still lists (formatLine|Row) as internal$/, function (this: LeakReviewWorld, name: string) {
  const run = reviewRun(this);
  assert.equal(sha256(run, frozenPaths.interfaces), this.frozenBefore?.[frozenPaths.interfaces]);
  const member = savedJson<InterfaceModel>(run, frozenPaths.interfaces).members.find(({ id }) => id === members[name]);
  assert.deepEqual({ class: member?.class, inherited: member?.inherited }, { class: "internal", inherited: false });
});

// Ticket L7: the group of Row keeps the public member of the packet, and the first proposal is the use-public proposal of the
// pair of Row and Item.
Then("the leak review has a proposal to use Item in place of Row", function (this: LeakReviewWorld) {
  const group = listGroup(this, row);
  const review = savedReview(this);
  assert.deepEqual(review.groups.filter((item) => item.group === group.id).map(({ selection, publicMember }) =>
    ({ selection, publicMember })), [{ selection: "leak", publicMember: rowPublicMember }]);
  assert.deepEqual(review.proposals.filter(({ kind }) => kind === "use-public"), [{ id: `${attemptId}-proposal-1`,
    kind: "use-public", groupRefs: [group.id], member: row, publicMember: rowPublicMember, paths: [], from: null, to: null }]);
});

Then("the leak review has a proposal to move src\\/orders\\/refunds.ts from Orders to Billing", function (this: LeakReviewWorld) {
  const group = listGroup(this, row);
  assert.deepEqual(savedReview(this).proposals.filter(({ kind }) => kind === "change-owner").map(({ groupRefs, member, paths, from, to }) =>
    ({ groupRefs, member, paths, from, to })), [{ groupRefs: [group.id], member: null, paths: [refundsPath],
    from: componentId(this, "Orders"), to: componentId(this, "Billing") }]);
});

Then("the frozen component model still gives src\\/orders\\/refunds.ts to Orders", function (this: LeakReviewWorld) {
  const run = reviewRun(this);
  assert.equal(sha256(run, frozenPaths.components), this.frozenBefore?.[frozenPaths.components]);
  assert.equal(savedJson<ComponentModel>(run, frozenPaths.components).files.find(({ path }) => path === refundsPath)?.owner,
    componentId(this, "Orders"));
});

Then("the check refuses and names the leak group of formatLine", function (this: LeakReviewWorld) {
  refusedWith(this, `The leak group ${listGroup(this, formatLine).id} has no explanation, and no entry of notExplained names it.`);
});

Then("the check refuses and names the lines of the declaration of formatLine", function (this: LeakReviewWorld) {
  const { id, path, declarations: [declaration] } = listGroup(this, formatLine);
  refusedWith(this, `The entry ${entryOf(this, id)} of explanations explains ${id}, and its read records do not hold the lines ` +
    `${declaration?.lines.join(" to ")} of ${path}.`);
});

Then("the check refuses and says that the read records hold no site of the group", function (this: LeakReviewWorld) {
  const { id } = listGroup(this, formatLine);
  refusedWith(this, `The entry ${entryOf(this, id)} of explanations explains ${id}, and its read records hold no site of the group.`);
});

// Ticket L7: check 9 compares the public member with the frozen interface model, which gives formatLine the class internal.
Then("the check refuses and says that formatLine has the class internal", function (this: LeakReviewWorld) {
  assert.equal(frozenClass(this, formatLine), "internal");
  refusedWith(this, `The entry ${entryOf(this, listGroup(this, row).id)} of explanations names the public member ${formatLine}, ` +
    "which has the class internal.");
});

Then("the command refuses and names the interface model", function (this: LeakReviewWorld) {
  assert.deepEqual(this.leakFinish, { status: 1, stdout: "", changedRun: false,
    stderr: `The interface model ${interfaceModelRef} changed after the freeze of the model.\n` });
});

Then("the run has no published comparison", function (this: LeakReviewWorld) {
  const run = reviewRun(this);
  const { progress, passes } = parse(readFileSync(join(run.work, "run.yaml"), "utf8")) as RunManifest;
  assert.deepEqual({ progress: progress.comparison, passes: passes?.comparison }, { progress: undefined, passes: undefined });
  assert.equal(existsSync(join(run.work, "evidence", attemptId, "leak-review.json")), false);
});
