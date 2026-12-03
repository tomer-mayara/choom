import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Given, Then, When, type World } from "@cucumber/cucumber";
import { parse, stringify } from "yaml";
import type { ComponentModel, ComponentPacketComponent, InterfaceModel, InterfacePacket, ModelFreeze, SurfaceInventory, SurfaceMember }
  from "../../packages/producer/src/generated/contracts.ts";
import { type DeclarationReads, reviewedInterfacePacket } from "../../packages/producer/test/fixtures/passes/interface-packet.ts";
import { seededRepository } from "../../packages/producer/test/fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch } from "../../packages/producer/test/support/commands.ts";
import { publishSeededComponentPass } from "../../packages/producer/test/support/component-pass-run.ts";
import { PromptParts } from "../../packages/producer/test/support/component-prompt-parts.ts";
import { writeComponentReview } from "../../packages/producer/test/support/component-review.ts";
import { collectedInterfacePass, interfaceReview } from "../../packages/producer/test/support/interface-pass-run.ts";
import { commandOutcome, passCommand, replaceArtifact, seededPassRun } from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios make a pass run of the seeded repository through the command line
// (CR-006, ticket I1), and run the interfaces command in a new attempt. The first
// scenario publishes the component pass of the reviewed packet, runs interfaces start
// and collect, and reads the members of Billing in the saved surface.json. The second
// scenario reuses the step of the component pass that makes a collected attempt, and
// reads the refusal of interfaces start. Ticket I2 reads the saved review-prompt.md, and
// checks the reviewed interface packet of the seeded repository and changed copies of it
// with interfaces check. Ticket I3 gives the entry of one member a signature, and reads the
// problem of check 7. Ticket I4: the collected attempt also has a read record of the
// declaration of each member that the reviewed packet marks public, and the packet cites
// them. The last scenarios publish the reviewed packet with interfaces finish, and change a
// frozen record before interfaces verify. Ticket I5 reads the rules after the method steps
// and the rule of a use that the worker sees without a search in the saved prompt. Ticket I6
// reads the three corrected rules, and the sentence about a use that disagrees with a class.
// Ticket D2 reads the type rule B-same and the rule of a file that a framework loads by its path.
interface InterfacePassWorld extends World {
  // The scratch folder and the pass run, with the names of the steps of the component
  // pass. The After hook of producer-component-pass.steps.ts removes the scratch folder.
  componentScratch?: string;
  componentRun?: StageOneRun;
  // The file that declares the class of the scenario, the class, and the file that exports it again.
  declaringFile?: string;
  declaredClass?: string;
  barrelFile?: string;
  surface?: SurfaceInventory;
  startResult?: CommandResult;
  // What the last interfaces action of the When step of collect printed: the lines of collect.
  collectOutput?: string;
  // The interface packet of a Given step, its file, and the result of interfaces check.
  interfacePacket?: InterfacePacket;
  interfacePacketPath?: string;
  interfaceCheck?: CommandResult;
  // The read record of the declaration of each member that the reviewed packet marks public (ticket I4).
  interfaceReads?: DeclarationReads;
  // The review folder of interfaces finish, the result of finish, and the result of interfaces verify (ticket I4).
  interfaceReviewFolder?: string;
  interfaceFinish?: CommandResult;
  interfaceVerify?: CommandResult & { changedRun: boolean };
}

const componentAttempt = "components-001";
const attemptId = "interfaces-001";
const refusal = "Run components finish before interfaces start: run.yaml names no published component pass.";
// The definitions of the three classes in the second method step of the interface prompt, and the rule of the evidence part
// that forbids a decision from the callers of a member.
const classDefinitions = [
  "- public: another component needs it to use the behavior in the purpose of the component.",
  "- internal: it shows how the component does its work, such as a helper, a storage format or an intermediate step.",
  "- unknown: the code and the documents do not let you decide. Give the reason.",
];
const callersRule = "Do not decide from who calls the member. You do not have that information in this pass, and you must not " +
  "collect it.";
// The rule of a shared helper (ticket I5). Ticket I6 adds a second sentence: the rule works in one direction, so a missing
// comment is not a reason for the class internal.
const helperRule = "A member is public when a comment of its file or the note of its file says that other components use " +
  "it, also when it is a helper.";
const missingComment = "Without such a comment, decide from the purpose: its absence is not a reason for internal.";
// Four of the seven rules after the method steps (tickets I5, I6 and D2): a shared helper, a type of a public member inside
// its component (the rule B-same, which check 10 of interfaces check enforces), an export for the tests, and a file that
// other components start only as a command or that a framework loads by its path.
const caseRules = [
  `${helperRule} ${missingComment}`,
  "A type is public when a public function, value or class of its component names it in its signature or its type. A public " +
    "member of such a class or value counts too. Each type of that component in a field of such a type, or in such a type " +
    "alias, is public too, at each depth. A type of another component does not change class by this rule.",
  "A member that a file exports only for its tests is internal.",
  "A file that other components start only as a command, or that a framework loads by its path, such as a route handler or a " +
    "page of Next.js, has no public member.",
];
// The paragraph of the evidence part on a use that the worker sees without a search (ticket I5). Since ticket I6, the worker
// keeps the class when the use agrees or disagrees with it.
const unsoughtUses = "You see some uses without a search: the import lines of a file that you read, a line of a search " +
  "result, and a note of a file of another component. Do not give such a use as the reason of a class. When a class agrees " +
  "or disagrees with a use that you saw, keep the class and say so in your last message.";

function passRun(world: InterfacePassWorld): StageOneRun {
  assert.ok(world.componentRun, "Make the pass run first.");
  return world.componentRun;
}

// The component of the published component model with this name. The model gives it the file at `path`.
function owner(world: InterfacePassWorld, name: string, path: string): ComponentPacketComponent {
  const model = JSON.parse(readFileSync(join(passRun(world).work, "evidence", componentAttempt, "component-model.json"),
    "utf8")) as ComponentModel;
  const component = model.components.find((item) => item.name === name);
  assert.ok(component, `The published component model has no component ${name}.`);
  assert.equal(model.files.find((file) => file.path === path)?.owner, component.id, `The component ${name} does not own ${path}.`);
  return component;
}

// The members of the component with this name in the saved surface inventory.
function members(world: InterfacePassWorld, name: string): SurfaceMember[] {
  assert.ok(world.surface, "Run interfaces collect first.");
  const { id } = owner(world, name, world.declaringFile ?? "");
  const component = world.surface.components.find((item) => item.id === id);
  assert.ok(component, `The surface inventory has no component ${id}.`);
  return component.members;
}

Given("a pass run with a published component pass", { timeout: 240_000 }, function (this: InterfacePassWorld) {
  this.componentScratch = makeScratch();
  this.componentRun = seededPassRun(this.componentScratch);
  publishSeededComponentPass(this.componentRun, componentAttempt, join(this.componentScratch, "review"));
});

// The class part of the step is one group, such as "class InvoiceStore with the methods save and rawRows and a private
// method flush", so that the step function keeps the limit of parameters.
Given(/^(\S+) owns (\S+), which exports (class .+)$/, function (this: InterfacePassWorld, component: string, path: string,
  description: string) {
  const parts = /^class (\S+) with the methods (\S+) and (\S+) and a private method (\S+)$/.exec(description);
  assert.ok(parts, `The step does not know the class part: ${description}`);
  const [, name = "", first = "", second = "", hidden = ""] = parts;
  owner(this, component, path);
  const text = seededRepository[path] ?? "";
  assert.match(text, new RegExp(`^export class ${name} \\{$`, "m"), `The seeded ${path} must export the class ${name}.`);
  for (const method of [first, second])
    assert.match(text, new RegExp(`^ {2}(?:async )?${method}\\(`, "m"), `The class ${name} must have the method ${method}.`);
  assert.match(text, new RegExp(`^ {2}private ${hidden}\\(`, "m"), `The class ${name} must have the private method ${hidden}.`);
  this.declaringFile = path;
  this.declaredClass = name;
});

Given("{word} owns {word}, which exports everything of {word} again", function (this: InterfacePassWorld, component: string,
  path: string, file: string) {
  owner(this, component, path);
  assert.equal(seededRepository[path], `export * from './${file.replace(/\.ts$/, ".js")}';\n`,
    `The seeded ${path} must export everything of ${file} again.`);
  this.barrelFile = path;
});

When("the operator runs interfaces collect", { timeout: 120_000 }, function (this: InterfacePassWorld) {
  const run = passRun(this);
  for (const action of ["start", "collect"]) {
    const result = passCommand(run, attemptId, ["interfaces", action]);
    assert.equal(result.status, 0, `interfaces ${action} failed: ${result.stderr}`);
    this.collectOutput = result.stdout;
  }
  this.surface = JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "surface.json"), "utf8")) as SurfaceInventory;
});

// Each member has the routes of its class: the barrel and the file that declares the class, in the order of the paths.
Then("{word} has the members {word}, {word} and {word}, each one time, with both export routes", function (this: InterfacePassWorld,
  component: string, first: string, second: string, third: string) {
  const { declaringFile = "", declaredClass = "", barrelFile = "" } = this;
  const routes = [barrelFile, declaringFile].sort().map((path) => ({ path, name: declaredClass }));
  const found = members(this, component);
  for (const name of [first, second, third]) {
    const same = found.filter((member) => member.id === `${declaringFile}#${name}`);
    assert.equal(same.length, 1, `The component ${component} must have the member ${name} one time: ${JSON.stringify(same)}`);
    assert.deepEqual(same[0]?.exportRoutes, routes, `The member ${name} must have both export routes.`);
  }
});

Then("{word} is not a member", function (this: InterfacePassWorld, name: string) {
  assert.ok(this.surface, "Run interfaces collect first.");
  const named = this.surface.components.flatMap((component) => component.members)
    .filter((member) => member.symbol === name || (member.member ?? "").split(".").includes(name));
  assert.deepEqual(named, [], `The surface inventory names ${name}.`);
});

When("the operator runs interfaces start", { timeout: 60_000 }, function (this: InterfacePassWorld) {
  this.startResult = passCommand(passRun(this), attemptId, ["interfaces", "start"]);
});

Then("the command refuses and says that the run has no published component pass", function (this: InterfacePassWorld) {
  const { status, stdout, stderr } = this.startResult ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "", stderr: refusal + "\n" });
  assert.equal(existsSync(join(passRun(this).work, "evidence", attemptId)), false, "A refused start made the attempt folder.");
});

// The bytes of the prompt that interfaces collect saved in the attempt.
const savedPrompt = (world: InterfacePassWorld): Buffer =>
  readFileSync(join(passRun(world).work, "evidence", attemptId, "review-prompt.md"));

// Ticket I2: the second method step defines the classes, and the evidence part forbids a decision from the callers.
Then("the attempt has a prompt that defines the classes public, internal and unknown and forbids a decision from the callers",
  function (this: InterfacePassWorld) {
    const parts = new PromptParts(savedPrompt(this).toString("utf8"));
    const classify = parts.methodSteps()[1] ?? "";
    assert.ok(classify.startsWith("2. Classify each top-level member of the component:"), `The second method step differs: ${classify}`);
    for (const definition of classDefinitions)
      assert.ok(classify.includes(definition), `The second method step does not say: ${definition}`);
    assert.ok(parts.part("Evidence").includes(callersRule), `The evidence part does not say: ${callersRule}`);
  });

// Ticket I5: the rules follow the four method steps in one list. Ticket D2: the type rule works inside the component of the
// type, and the rule of a command also covers a file that a framework loads by its path.
Then("the prompt gives the rules of a shared helper, of a type of a public member inside its component, of an export for a test, " +
  "and of a command or a file that a framework loads", function (this: InterfacePassWorld) {
  const parts = new PromptParts(savedPrompt(this).toString("utf8"));
  assert.equal(parts.methodSteps().length, 4, "The method must have four steps before its rules.");
  const rules = parts.methodRules();
  for (const rule of caseRules) assert.ok(rules.includes(rule), `The rules after the method steps do not say: ${rule}`);
});

// Ticket I6: the rule of a shared helper ends with the sentence about a missing comment.
Then("the prompt says that a missing comment about other components is not a reason for the class internal",
  function (this: InterfacePassWorld) {
    const rules = new PromptParts(savedPrompt(this).toString("utf8")).methodRules();
    const helper = rules.find((rule) => rule.startsWith(helperRule));
    assert.ok(helper?.endsWith(` ${missingComment}`), `The rule of a shared helper does not end with: ${missingComment}`);
  });

// Ticket I5: the evidence part names these uses, forbids them as the reason of a class, and asks for a sentence in the last
// message of the worker. Ticket I6: the worker keeps the class and says so, also when a use disagrees with the class.
Then("the prompt says what the worker does with a use that it sees without a search", function (this: InterfacePassWorld) {
  const evidence = new PromptParts(savedPrompt(this).toString("utf8")).part("Evidence");
  assert.ok(evidence.includes(unsoughtUses), `The evidence part does not say: ${unsoughtUses}`);
});

// Ticket I2: collect prints the line of the inventory, and then the line of the prompt with its number of bytes.
Then("the interface prompt is at most {int} KiB", function (this: InterfacePassWorld, kibibytes: number) {
  const size = savedPrompt(this).length;
  assert.ok(size > 0 && size <= kibibytes * 1024, `The interface prompt has ${size} bytes.`);
  assert.equal(this.collectOutput?.split("\n")[1], `Saved evidence/${attemptId}/review-prompt.md with ${size} bytes.`);
});

// Ticket I4: the worker reads the declaration of each member that the reviewed packet marks public before the check.
function collectedInterfaceRun(world: InterfacePassWorld): StageOneRun {
  world.componentScratch = makeScratch();
  const run = seededPassRun(world.componentScratch);
  world.componentRun = run;
  publishSeededComponentPass(run, componentAttempt, join(world.componentScratch, "review"));
  world.interfaceReads = collectedInterfacePass(run, attemptId);
  world.surface = JSON.parse(readFileSync(join(run.work, "evidence", attemptId, "surface.json"), "utf8")) as SurfaceInventory;
  return run;
}

Given("a pass run with a collected interface pass attempt", { timeout: 300_000 }, function (this: InterfacePassWorld) {
  collectedInterfaceRun(this);
});

// The member of the surface inventory with this symbol and no member path, such as src/billing/invoice.ts#loadStore.
function topLevel(world: InterfacePassWorld, symbol: string): SurfaceMember {
  assert.ok(world.surface, "Run interfaces collect first.");
  const found = world.surface.components.flatMap(({ members }) => members).filter((item) => item.symbol === symbol && item.member === null);
  assert.equal(found.length, 1, `The surface inventory must have one top-level member ${symbol}.`);
  return found[0] as SurfaceMember;
}

// The member of the surface inventory with this name, such as InvoiceStore.save: its symbol, and then its member path after a dot.
function memberNamed(world: InterfacePassWorld, name: string): SurfaceMember {
  assert.ok(world.surface, "Run interfaces collect first.");
  const found = world.surface.components.flatMap(({ members }) => members)
    .filter(({ symbol, member }) => symbol + (member === null ? "" : `.${member}`) === name);
  assert.equal(found.length, 1, `The surface inventory must have one member ${name}.`);
  return found[0] as SurfaceMember;
}

// The component of the surface inventory that has the member.
function componentOf(world: InterfacePassWorld, member: string): string {
  const component = world.surface?.components.find(({ members }) => members.some((item) => item.id === member));
  assert.ok(component, `The surface inventory has no member ${member}.`);
  return component.id;
}

// Writes the interface packet in the scratch folder, outside the run.
function writeInterfacePacket(world: InterfacePassWorld, packet: InterfacePacket): void {
  world.interfacePacket = packet;
  world.interfacePacketPath = join(world.componentScratch ?? "", "interface-packet.yaml");
  writeFileSync(world.interfacePacketPath, stringify(packet));
}

// A new copy of the reviewed interface packet of the seeded repository, which cites the read records of the collected attempt.
function seededInterfacePacket(world: InterfacePassWorld): InterfacePacket {
  assert.ok(world.interfaceReads, "Read the declarations in the attempt first.");
  return reviewedInterfacePacket({ attemptId, snapshotRef: "snapshot-check" }, world.interfaceReads);
}

Given("the reviewed interface packet, which marks {word} public and {word} internal", function (this: InterfacePassWorld,
  open: string, internal: string) {
  const packet = seededInterfacePacket(this);
  const marks: [symbol: string, value: string][] = [[open, "public"], [internal, "internal"]];
  for (const [symbol, value] of marks) {
    const { id } = topLevel(this, symbol);
    assert.deepEqual(packet.classification.filter((entry) => entry.members.includes(id)).map((entry) => entry.class), [value],
      `The reviewed interface packet must mark ${id} ${value} in one entry.`);
  }
  writeInterfacePacket(this, packet);
});

Given("a reviewed interface packet that has no classification of {word}", function (this: InterfacePassWorld, symbol: string) {
  const { id } = topLevel(this, symbol);
  const packet = seededInterfacePacket(this);
  const classification = packet.classification.map((entry) => ({ ...entry, members: entry.members.filter((member) => member !== id) }));
  assert.ok(classification.every((entry) => entry.members.length > 0), `An entry of the reviewed packet names only ${id}.`);
  writeInterfacePacket(this, { ...packet, classification });
});

Given("a reviewed interface packet whose interface of {word} has no entry for {word}", function (this: InterfacePassWorld,
  component: string, symbol: string) {
  const { id } = topLevel(this, symbol);
  const packet = seededInterfacePacket(this);
  const interfaces = packet.interfaces.map((item) => (item.component === component
    ? { ...item, entries: item.entries.filter((entry) => entry.member !== id) } : item));
  assert.notDeepEqual(interfaces, packet.interfaces, `The interface of ${component} in the reviewed packet has no entry for ${id}.`);
  writeInterfacePacket(this, { ...packet, interfaces });
});

When("the operator runs interfaces check on the packet", { timeout: 60_000 }, function (this: InterfacePassWorld) {
  assert.ok(this.interfacePacketPath, "Write the interface packet first.");
  this.interfaceCheck = passCommand(passRun(this), attemptId, ["interfaces", "check", this.interfacePacketPath]);
});

// The numbers of unknown members and of entries come from the surface inventory and from the packet.
Then("the check accepts the packet with {int} public members, {int} internal members and {int} interfaces",
  function (this: InterfacePassWorld, open: number, internal: number, interfaces: number) {
    const members = (this.surface?.components ?? []).reduce((total, component) => total + component.members.length, 0);
    const entries = (this.interfacePacket?.interfaces ?? []).reduce((total, item) => total + item.entries.length, 0);
    const { status, stdout, stderr } = this.interfaceCheck ?? {};
    assert.deepEqual({ status, stdout, stderr }, { status: 0, stderr: "", stdout: `The packet has no problem: ${open} public, ` +
      `${internal} internal and ${members - open - internal} unknown members, and ${interfaces} interfaces with ${entries} entries.\n` });
  });

// The check refuses with these problems, each on its own line.
function assertProblems(world: InterfacePassWorld, problems: string[]): void {
  const { status, stdout, stderr } = world.interfaceCheck ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "", stderr: problems.join("\n") + "\n" });
}

// Check 3 names the member. The interface of its component still has an entry for it, which check 6 names.
Then("the check refuses and names the member {word}", function (this: InterfacePassWorld, member: string) {
  assertProblems(this, [`The member ${member} has no classification.`, `The interface of ${componentOf(this, member)} has an ` +
    `entry for ${member}, which no entry of classification marks public.`]);
});

Then("the check refuses and names the component {word} and the member {word}", function (this: InterfacePassWorld,
  component: string, member: string) {
  assertProblems(this, [`The interface of ${component} has no entry for the public member ${member}.`]);
});

// Ticket I3: the reviewed packet in which the entry of one member of its interface has a signature.
Given("a reviewed interface packet whose entry of {word} has the signature {string}", function (this: InterfacePassWorld, name: string,
  signature: string) {
  const { id } = memberNamed(this, name);
  const packet = seededInterfacePacket(this);
  const interfaces = packet.interfaces.map((item) => ({ ...item,
    entries: item.entries.map((entry) => (entry.member === id ? { ...entry, signature } : entry)) }));
  assert.notDeepEqual(interfaces, packet.interfaces, `The reviewed interface packet has no entry for ${id}.`);
  writeInterfacePacket(this, { ...packet, interfaces });
});

// Ticket I3: check 7 gives one problem. It names the entry and its interface, and shows the signature of the packet and the
// signature of the inventory. The step also reads the inventory, so that the signature that it names is one of the member.
Then("the check refuses and shows that signature and the signature {string} of the inventory", function (this: InterfacePassWorld,
  inventory: string) {
  const signed = (this.interfacePacket?.interfaces ?? []).flatMap(({ component, entries }) =>
    entries.filter(({ signature }) => signature !== undefined).map((entry) => ({ component, ...entry })));
  assert.equal(signed.length, 1, "The interface packet must have one entry with a signature.");
  const { component = "", member = "", signature = "" } = signed[0] ?? {};
  const declared = (this.surface?.components ?? []).flatMap((item) => item.members).find((item) => item.id === member)
    ?.declarations.map((declaration) => declaration.signature);
  assert.ok(declared?.includes(inventory), `The surface inventory has the signatures ${JSON.stringify(declared)} for ${member}.`);
  assertProblems(this, [`The entry of ${member} in the interface of ${component} has the signature "${signature}". ` +
    `The inventory has "${inventory}".`]);
});

// Ticket I4: the reviewed packet whose public entry of one member does not cite the read record of the declaration of that member.
Given("a reviewed interface packet that marks {word} public and cites no read record of its declaration",
  function (this: InterfacePassWorld, symbol: string) {
    const { id } = topLevel(this, symbol);
    const packet = seededInterfacePacket(this);
    const read = this.interfaceReads?.[id];
    const classification = packet.classification.map((entry) => (entry.class === "public" && entry.members.includes(id)
      ? { ...entry, readRefs: (entry.readRefs ?? []).filter((ref) => ref !== read) } : entry));
    assert.notDeepEqual(classification, packet.classification, `The reviewed interface packet does not cite the read record of ${id}.`);
    writeInterfacePacket(this, { ...packet, classification });
  });

// Ticket D2: the reviewed packet that marks the function public, with the type that the function returns in an internal entry of
// the same component, and without an entry for that type in the interface of the component.
Given("a reviewed interface packet that marks {word} public and its return type {word} internal", function (this: InterfacePassWorld,
  open: string, type: string) {
  const { id, declarations } = topLevel(this, open);
  const returned = topLevel(this, type).id;
  assert.ok(declarations.some(({ signature }) => signature?.endsWith(`): ${type}`)), `The declaration of ${id} must return ${type}.`);
  const packet = seededInterfacePacket(this);
  assert.ok(packet.classification.some((entry) => entry.class === "public" && entry.members.includes(id)),
    `The reviewed interface packet must mark ${id} public.`);
  const internal = packet.classification.findIndex((entry) => entry.class === "internal" &&
    entry.members.some((member) => componentOf(this, member) === componentOf(this, returned)));
  assert.ok(internal >= 0, `The reviewed interface packet has no internal entry of the component of ${returned}.`);
  writeInterfacePacket(this, { ...packet, classification: packet.classification.map((entry, index) => ({ ...entry,
    members: [...entry.members.filter((member) => member !== returned), ...index === internal ? [returned] : []] })),
  interfaces: packet.interfaces.map((item) => ({ ...item, entries: item.entries.filter((entry) => entry.member !== returned) })) });
});

// Ticket D2: check 10 gives one problem. It names the type, its class in the packet, and the public member that names the type in
// its signature.
Then("the check refuses and names the type {word} and the member {word}", function (this: InterfacePassWorld, type: string,
  member: string) {
  const value = this.interfacePacket?.classification.find((entry) => entry.members.includes(type))?.class;
  assertProblems(this, [`The type ${type} has the class ${value}. The type rule makes it public: ${member} names it in its signature.`]);
});

// Ticket I4: check 9 gives one problem. It names the entry that marks the member public, the member, and the lines of its
// declaration in the surface inventory.
Then("the check refuses and names the member {word} and the lines of its declaration", function (this: InterfacePassWorld,
  member: string) {
  const entry = (this.interfacePacket?.classification ?? []).findIndex((item) => item.class === "public" && item.members.includes(member));
  const declared = (this.surface?.components ?? []).flatMap((item) => item.members).find((item) => item.id === member);
  assert.ok(entry >= 0 && declared?.declarations.length === 1, `The packet must mark ${member} public, and the inventory must have ` +
    "one declaration of it.");
  const [first, last] = declared.declarations[0]?.lines ?? [];
  assertProblems(this, [`The entry ${entry + 1} of classification marks ${member} public, and its read records do not hold the ` +
    `lines ${first} to ${last} of ${declared.path}.`]);
});

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");
// The bytes of a file of the attempt of the interface pass.
const attemptBytes = (world: InterfacePassWorld, name: string): Buffer =>
  readFileSync(join(passRun(world).work, "evidence", attemptId, name));
// Writes the review folder of interfaces finish with the reviewed interface packet, outside the run, and returns its path.
function writeInterfaceReview(world: InterfacePassWorld): string {
  world.interfacePacket = seededInterfacePacket(world);
  world.interfaceReviewFolder = writeComponentReview(join(world.componentScratch ?? "", "interface-review"),
    interfaceReview(world.interfacePacket));
  return world.interfaceReviewFolder;
}

Given("a review folder with the reviewed interface packet", function (this: InterfacePassWorld) {
  writeInterfaceReview(this);
});

When("the operator runs interfaces finish on the review folder", { timeout: 60_000 }, function (this: InterfacePassWorld) {
  assert.ok(this.interfaceReviewFolder, "Write the review folder first.");
  this.interfaceFinish = passCommand(passRun(this), attemptId, ["interfaces", "finish", this.interfaceReviewFolder]);
});

// The interface model that interfaces finish published. The action must end with the line of pass-records.md.
function publishedModel(world: InterfacePassWorld): InterfaceModel {
  const { status, stdout, stderr } = world.interfaceFinish ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stderr: "", stdout: `Published the interface pass of ${attemptId}: ` +
    "19 public, 5 internal and 0 unknown members, and 4 interfaces with 14 entries. The model is frozen. Run interfaces verify.\n" },
  `interfaces finish failed: ${stderr}`);
  return JSON.parse(attemptBytes(world, "interface-model.json").toString("utf8")) as InterfaceModel;
}

// Each member of the inventory has the class of the entry of the packet that names it, or else of the entry that names its
// top-level member. The interfaces are those of the components with a public member, in the order of the inventory.
Then("the published interface model gives each member its class and each component with a public member its interface",
  function (this: InterfacePassWorld) {
    const model = publishedModel(this);
    const classOf = (id: string): string | undefined => (this.interfacePacket?.classification ?? [])
      .find((entry) => entry.members.includes(id))?.class;
    const expected = (this.surface?.components ?? []).flatMap(({ id: component, members }) => members.map((member) =>
      ({ id: member.id, component, class: classOf(member.id) ?? classOf(`${member.path}#${member.symbol}`) })));
    assert.deepEqual(model.members.map(({ id, component, class: value }) => ({ id, component, class: value })), expected);
    const open = [...new Set(model.members.filter((member) => member.class === "public").map(({ component }) => component))];
    assert.deepEqual(model.interfaces.map(({ component }) => component), open);
  });

// The public members of a component are its members that an entry of classification with the class public names.
Then("the public access of the interface of {word} equals the public members of {word}", function (this: InterfacePassWorld,
  component: string, owner: string) {
  const model = publishedModel(this);
  const item = model.interfaces.find((entry) => entry.component === component);
  assert.ok(item, `The interface model has no interface of ${component}.`);
  const declared = model.members.filter((member) => member.component === owner && member.class === "public" && !member.inherited);
  assert.deepEqual([...item.publicAccess].sort(), declared.map(({ id }) => id).sort());
  assert.deepEqual(item.publicAccess, item.entries.map(({ member }) => member));
});

Then("the freeze record has the SHA-256 of the component model, of the surface inventory and of the interface model",
  function (this: InterfacePassWorld) {
    publishedModel(this);
    const freeze = JSON.parse(attemptBytes(this, "freeze.json").toString("utf8")) as ModelFreeze;
    const records: [kind: string, attempt: string, name: string][] = [["component-model", componentAttempt, "component-model.json"],
      ["surface-inventory", attemptId, "surface.json"], ["interface-model", attemptId, "interface-model.json"]];
    assert.deepEqual(freeze.records, records.map(([kind, attempt, name]) => ({ kind, ref: `${attempt}-file@${name}`,
      sha256: sha256(readFileSync(join(passRun(this).work, "evidence", attempt, name))) })));
  });

Then("the run manifest names the published interface model", function (this: InterfacePassWorld) {
  publishedModel(this);
  const recordRef = `${attemptId}-file@interface-model.json`;
  const manifest = parse(readFileSync(join(passRun(this).work, "run.yaml"), "utf8")) as Record<string, Record<string, unknown>>;
  assert.deepEqual({ progress: manifest.progress?.interfaces, passes: manifest.passes?.interfaces, record: manifest.artifacts?.[recordRef] },
    { progress: "complete", passes: { attemptRef: attemptId, recordRef },
      record: { path: `evidence/${attemptId}/interface-model.json`, sha256: sha256(attemptBytes(this, "interface-model.json")) } });
});

Given("a pass run with a published interface pass", { timeout: 300_000 }, function (this: InterfacePassWorld) {
  const run = collectedInterfaceRun(this);
  const result = passCommand(run, attemptId, ["interfaces", "finish", writeInterfaceReview(this)]);
  assert.equal(result.status, 0, `interfaces finish failed: ${result.stderr}`);
});

// The same component model as JSON without the indent: other bytes. run.yaml registers the SHA-256 of the new bytes, as a person
// who changes the record and the manifest after the freeze can do.
Given("the component model of the run has other bytes, with their SHA-256 in the run manifest", function (this: InterfacePassWorld) {
  const run = passRun(this);
  const saved = readFileSync(join(run.work, "evidence", componentAttempt, "component-model.json"), "utf8");
  const text = JSON.stringify(JSON.parse(saved)) + "\n";
  assert.notEqual(text, saved, "The new bytes of the component model must differ.");
  replaceArtifact(run, `${componentAttempt}-file@component-model.json`, text);
});

When("the operator runs interfaces verify", { timeout: 60_000 }, function (this: InterfacePassWorld) {
  const run = passRun(this);
  this.interfaceVerify = commandOutcome(run, () => passCommand(run, attemptId, ["interfaces", "verify"]));
});

Then("the command refuses and says that the component model changed after the freeze of the model", function (this: InterfacePassWorld) {
  assert.deepEqual(this.interfaceVerify, { status: 1, stdout: "", changedRun: false,
    stderr: `The component model ${componentAttempt}-file@component-model.json changed after the freeze of the model.\n` });
});
