import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse, stringify } from "yaml";
import type { ComponentModel, ComponentPacket, ComponentScope, Outline, OutlineFile, PassAttemptStart, PassRead, PassSearch }
  from "../../packages/producer/src/generated/contracts.ts";
import { reviewedPacket, type SeededReads, seededSources } from "../../packages/producer/test/fixtures/passes/component-packet.ts";
import { componentDeclarations, seededRepository } from "../../packages/producer/test/fixtures/passes/seeded-repository.ts";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { PromptParts } from "../../packages/producer/test/support/component-prompt-parts.ts";
import { componentReview, writeComponentReview } from "../../packages/producer/test/support/component-review.ts";
import { completeStageOne, newPassRun, passCommand, readWholeFiles, seededPassRun }
  from "../../packages/producer/test/support/pass-run.ts";
import type { StageOneRun } from "../../packages/producer/test/support/stage-1-run.ts";

// The scenarios make a pass run of the seeded repository through the command line
// (CR-006) and run the components command in a new attempt. Ticket C1 reads the
// outline entry of src/orders/orders.ts in the saved outline.json. Ticket C1b reads
// the read record and the search record that the attempt saved. Ticket C2 reads the
// saved review-prompt.md. Ticket C3 reads the saved scope.json, and checks a changed
// copy of the reviewed packet of the seeded repository. Ticket C5 checks a part of a
// split candidate, and publishes the reviewed packet with components finish. Ticket C6
// starts an attempt with CHOOM_HIDE_PATHS and reads a hidden file. Ticket C8 reads the
// output of a read, a range that ends after the last line, the problem of a note text
// that is too long, and the refusal of a hidden path. Ticket C9 checks the limit of 500
// characters of a hides text, the option --all of components check, and the new text of
// the prompt on the limits and on the state of a file. Ticket I5 reads the lines that a
// search prints: the ID of the record and each match of the record. Ticket D2 reads the
// rule of the rows that a file writes through another file in the rule of the state.
// Ticket C10 reads the rule of a format in the second method step, and the finest
// division in the fourth.
interface ComponentPassWorld extends World {
  componentScratch?: string;
  componentRun?: StageOneRun;
  // True when a Given step started the attempt.
  attemptStarted?: boolean;
  ordersOutline?: OutlineFile;
  // The path and the output of the last components read, and the text and the output of the last components search.
  readPath?: string;
  readOutput?: string;
  searchText?: string;
  searchOutput?: string;
  // The read records of the source files, the path of the packet file and the result of components check.
  sourceReads?: SeededReads;
  packetPath?: string;
  checkResult?: CommandResult;
  // The component of the split candidate that a Given step changed or names.
  splitComponent?: string;
  // The text that a Given step added to a list of a note: the path of the note, the field and the number of the text.
  longText?: { path: string; field: string; number: number };
  // The paths of the notes that a Given step added for files that the snapshot does not have.
  missingNotes?: string[];
  // The packet of the review folder, the folder, and the result of components finish.
  reviewPacket?: ComponentPacket;
  reviewFolder?: string;
  finishResult?: CommandResult;
  // The pattern of CHOOM_HIDE_PATHS at components start, and a read of a hidden file with its result.
  hidePattern?: string;
  hiddenRead?: { path: string; result: CommandResult };
}

const attemptId = "components-001";
const ordersPath = "src/orders/orders.ts";
// The modules that the file imports, the names that it imports, and the names that it calls or makes.
const usageNames = ["billing", "reporting", "createInvoice", "formatLine", "InvoiceStore", "loadStore", "renderPdf"];
// The words of each method step of the prompt. The steps ask for a note for each file,
// the groups, the owner of each file and the division of two behaviors.
const methodStepWords = ["Write a note for each file", "Group the files", "Give each file one owner", "Mark a split candidate"];
// The finest division of the fourth method step (ticket C10): two behaviors with different reasons to change get two
// components, and a split candidate marks only two behaviors that share a hidden decision.
const finestDivision = ["give each its own component", "Mark a split candidate instead when the two share a hidden decision"];
// The rule of a format in the second method step (ticket C10).
const formatRule = "The component of a format holds the files that define or repeat its rule, and not the files that only call its code.";
const deniedEvidence = "You cannot use this evidence: an import graph, a reference list, a call graph or the output of another analyzer.";
// The rules of the packet part of the prompt on the limits of a text and on the state of a file (tickets C8 and C9). Ticket D2
// adds the rows that a file writes through another file: they are the state of the component that defines their table.
const textLimits = "A text has 1 to 2,000 characters. `hides` and `words` have at most 100 texts each: 1 to 500 characters in " +
  "`hides`, 1 to 200 in `words`.";
const stateRule = "The state of a file is the data that its code keeps and changes between two calls: a variable of the module or " +
  "of an object (such as a cache or an open connection), the state of a view, and a file that the code writes. These are not " +
  "state: a constant, a fixed table, a value that is set one time or lives during one call, a memoized value, a file that the " +
  "code only reads, an object that another file makes, and rows that the code writes through another file. Such rows are the " +
  "state of the component that defines their table. Write `state: null`, not a text, for a file that keeps none.";
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
// The most characters of a text in each list of texts of a note (ticket C9): a text of hides has at most 500, a text of words 200.
const noteTextLimits: Record<string, number> = { hides: 500, words: 200 };

function ordersOutline(world: ComponentPassWorld): OutlineFile {
  assert.ok(world.ordersOutline, `Run components collect first. The outline must have an entry for ${ordersPath}.`);
  return world.ordersOutline;
}

function componentRun(world: ComponentPassWorld): StageOneRun {
  assert.ok(world.componentRun, "Make the pass run first.");
  return world.componentRun;
}

// Runs one action of the components command in the attempt, expects it to succeed, and returns what it printed.
function components(world: ComponentPassWorld, args: string[]): string {
  const result = passCommand(componentRun(world), attemptId, ["components", ...args]);
  assert.equal(result.status, 0, `components ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout;
}

// The one record of the kind that the attempt saved, such as read-001.json.
function savedRecord<Saved>(world: ComponentPassWorld, kind: "read" | "search"): Saved {
  const folder = join(componentRun(world).work, "evidence", attemptId);
  const names = readdirSync(folder).filter((name) => name.startsWith(kind + "-"));
  assert.deepEqual(names, [`${kind}-001.json`], `The attempt must have one ${kind} record.`);
  return JSON.parse(readFileSync(join(folder, `${kind}-001.json`), "utf8")) as Saved;
}

// The one read record of the attempt, with the path and the text of the seeded file of the last components read.
function savedRead(world: ComponentPassWorld): { path: string; source: string; record: PassRead } {
  const path = world.readPath ?? "";
  const source = seededRepository[path];
  assert.ok(source !== undefined, `The seeded repository has no file ${path}.`);
  return { path, source, record: savedRecord<PassRead>(world, "read") };
}

// The lines first to last of a text with line feeds, each as "<number>: <text>", joined with line feeds.
const numberedLines = (source: string, first: number, last: number): string =>
  source.split("\n").slice(first - 1, last).map((line, index) => `${first + index}: ${line}`).join("\n");

// The bytes of the prompt that components collect saved in the attempt.
const savedPrompt = (world: ComponentPassWorld): Buffer =>
  readFileSync(join(componentRun(world).work, "evidence", attemptId, "review-prompt.md"));

// The method step with the number in the saved prompt, with its lines joined, or an empty text when the prompt has no such step.
const methodStep = (world: ComponentPassWorld, number: number): string =>
  new PromptParts(savedPrompt(world).toString("utf8")).methodSteps()[number - 1] ?? "";

// The entry of a file in the scope list that components collect saved in the attempt.
function scopeEntry(world: ComponentPassWorld, path: string): ComponentScope["files"][number] {
  const scope = JSON.parse(readFileSync(join(componentRun(world).work, "evidence", attemptId, "scope.json"), "utf8")) as ComponentScope;
  const entry = scope.files.find((file) => file.path === path);
  assert.ok(entry, `The scope list has no entry for ${path}.`);
  return entry;
}

// True when a path selector of a packet selects the file: the exact path, or a folder with /**.
const selects = (selector: string, path: string): boolean =>
  selector.endsWith("/**") ? path.startsWith(selector.slice(0, -2)) : path === selector;

// A new copy of the reviewed packet of the seeded repository, which cites the read records of the attempt.
function seededPacket(world: ComponentPassWorld): ComponentPacket {
  assert.ok(world.sourceReads, "Save the read records of the source files first.");
  return reviewedPacket({ attemptId, snapshotRef: "snapshot-check" }, world.sourceReads);
}

// The text of a file of the attempt.
const attemptText = (world: ComponentPassWorld, name: string): string =>
  readFileSync(join(componentRun(world).work, "evidence", attemptId, name), "utf8");

// The component model that components finish published. The action must end without a problem.
function publishedModel(world: ComponentPassWorld): ComponentModel {
  const { status, stdout, stderr } = world.finishResult ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 0, stderr: "", stdout: `Published the component pass of ${attemptId}: ` +
    "4 components, 8 files with an owner, 1 file with an unknown owner and 1 split candidate. Run components verify.\n" },
  `components finish failed: ${stderr}`);
  return JSON.parse(attemptText(world, "component-model.json")) as ComponentModel;
}

After({ tags: "@producer" }, function (this: ComponentPassWorld) {
  if (this.componentScratch) removeScratch(this.componentScratch);
});

Given("a pass run on a snapshot file that imports two modules and exports a class with two methods", { timeout: 120_000 },
  function (this: ComponentPassWorld) {
    const imports = (seededRepository[ordersPath] ?? "").split("\n").filter((line) => line.startsWith("import "));
    assert.equal(imports.length, 2, `The seeded ${ordersPath} must import two modules.`);
    this.componentScratch = makeScratch();
    this.componentRun = seededPassRun(this.componentScratch);
  });

When("the operator runs components collect", { timeout: 60_000 }, function (this: ComponentPassWorld) {
  if (!this.attemptStarted) components(this, ["start"]);
  components(this, ["collect"]);
  const outline = JSON.parse(readFileSync(join(componentRun(this).work, "evidence", attemptId, "outline.json"), "utf8")) as Outline;
  this.ordersOutline = outline.files.find((file) => file.path === ordersPath);
});

Then("the outline names the class, its methods, their lines and the export", function (this: ComponentPassWorld) {
  const { declarations, lineCount, reExports, syntaxErrors } = ordersOutline(this);
  assert.deepEqual(declarations, [{ name: "OrderService", kind: "class", exportNames: ["OrderService"], lines: [5, 19],
    members: [{ name: "place", kind: "method", visibility: "public", static: false, lines: [6, 14] },
      { name: "receipt", kind: "method", visibility: "public", static: false, lines: [16, 18] }] }]);
  assert.deepEqual({ lineCount, reExports, syntaxErrors }, { lineCount: 19, reExports: 0, syntaxErrors: 0 });
});

Then("it lists no import, no caller and no reference", function (this: ComponentPassWorld) {
  const entry = JSON.stringify(ordersOutline(this));
  for (const name of usageNames) assert.ok(!entry.includes(name), `The outline entry of ${ordersPath} names ${name}: ${entry}`);
});

Given("a pass run with a component pass attempt", { timeout: 120_000 }, function (this: ComponentPassWorld) {
  this.componentScratch = makeScratch();
  this.componentRun = seededPassRun(this.componentScratch);
  components(this, ["start"]);
  this.attemptStarted = true;
});

Then("the attempt has a prompt that defines a component, gives the four method steps and lists the evidence that the pass cannot use",
  function (this: ComponentPassWorld) {
    const parts = new PromptParts(savedPrompt(this).toString("utf8"));
    assert.match(parts.part("What a component is"),
      /^A component is a unit of code that owns one behavior and the implementation decisions behind it\./);
    const steps = parts.methodSteps();
    assert.deepEqual(steps.map((step) => step.slice(0, 3)), ["1. ", "2. ", "3. ", "4. "], `The method steps differ: ${steps.join(" | ")}`);
    for (const [index, words] of methodStepWords.entries())
      assert.ok(steps[index]?.includes(words), `Method step ${index + 1} does not say "${words}": ${steps[index]}`);
    assert.ok(parts.part("Evidence").includes(deniedEvidence), `The evidence part does not say: ${deniedEvidence}`);
  });

Then("the method gives each behavior its own component, and a split candidate only to two behaviors that share a hidden decision",
  function (this: ComponentPassWorld) {
    const step = methodStep(this, 4);
    for (const words of finestDivision) assert.ok(step.includes(words), `Method step 4 does not say "${words}": ${step}`);
  });

Then("the method puts a format with the files that define or repeat its rule, and not with the files that only call its code",
  function (this: ComponentPassWorld) {
    const step = methodStep(this, 2);
    assert.ok(step.includes(formatRule), `Method step 2 does not say "${formatRule}": ${step}`);
  });

Then("the prompt gives the limits of a note text and says what the state of a file is", function (this: ComponentPassWorld) {
  const packet = new PromptParts(savedPrompt(this).toString("utf8")).part("Packet");
  for (const rule of [textLimits, stateRule]) assert.ok(packet.includes(rule), `The packet part does not say: ${rule}`);
});

Then("the prompt is at most {int} KiB", function (this: ComponentPassWorld, kibibytes: number) {
  const size = savedPrompt(this).length;
  assert.ok(size > 0 && size <= kibibytes * 1024, `The prompt has ${size} bytes.`);
});

When("the operator runs components read {word} {int} {int}", { timeout: 60_000 },
  function (this: ComponentPassWorld, path: string, first: number, last: number) {
    this.readPath = path;
    this.readOutput = components(this, ["read", path, String(first), String(last)]);
  });

When("the operator runs components search {word}", { timeout: 60_000 }, function (this: ComponentPassWorld, text: string) {
  this.searchText = text;
  this.searchOutput = components(this, ["search", text]);
});

Then("the attempt has a source record with the path, the digest and the lines {int} to {int}",
  function (this: ComponentPassWorld, first: number, last: number) {
    const { path, source, record } = savedRead(this);
    assert.deepEqual({ path: record.path, sha256: record.sha256, lines: record.lines, totalLines: record.totalLines },
      { path, sha256: sha256(source), lines: [first, last], totalLines: source.split("\n").length - 1 });
    assert.equal(record.text.split("\n")[0], `${first}: ${source.split("\n")[first - 1]}`);
    assert.equal(record.text, numberedLines(source, first, last));
  });

// Ticket C8: a range that ends after the last line of the file ends at the last line. The record and the first line of
// the output have the lines that the action read.
Then("the attempt has a source record with the lines {int} to {int}", function (this: ComponentPassWorld, first: number,
  last: number) {
  const { path, source, record } = savedRead(this);
  assert.deepEqual({ path: record.path, lines: record.lines, totalLines: record.totalLines, text: record.text },
    { path, lines: [first, last], totalLines: source.split("\n").length - 1, text: numberedLines(source, first, last) });
  assert.equal(this.readOutput?.split("\n")[0], `Saved evidence/${attemptId}/read-001.json with lines ${first} to ${last} of ${path}.`);
});

// Ticket C8: the output has the line of the saved record, the line with the ID and the number of lines, and then the text.
Then("the read prints the ID of the record and the numbered lines", function (this: ComponentPassWorld) {
  const { path, source, record: { id, lines: [first = 0, last = 0], totalLines } } = savedRead(this);
  assert.equal(id, `${attemptId}-read-001`);
  assert.equal(this.readOutput, `Saved evidence/${attemptId}/read-001.json with lines ${first} to ${last} of ${path}.\n` +
    `The ID of the record is ${id}. The file has ${totalLines} lines.\n${numberedLines(source, first, last)}\n`);
});

Then("the attempt has a search record with the query, the matches and their files", function (this: ComponentPassWorld) {
  const record = savedRecord<PassSearch>(this, "search");
  assert.deepEqual({ query: record.query, outcome: record.outcome },
    { query: { text: this.searchText, kind: "fixed-string" }, outcome: "match" });
  const files = Object.keys(seededRepository).filter((path) => seededRepository[path]?.includes(this.searchText ?? "")).sort();
  assert.deepEqual(files, ["src/billing/invoice.ts", "src/legacy/exporter.ts", "src/orders/orders.ts"]);
  assert.deepEqual([...new Set(record.matches.map((match) => match.path))], files);
  for (const match of record.matches) {
    assert.equal(match.sha256, sha256(seededRepository[match.path] ?? ""), `The digest of ${match.path} differs.`);
    assert.ok(match.text.includes(this.searchText ?? ""), `The match in ${match.path} line ${match.line} has no query text.`);
  }
});

// Ticket I5: the line of the saved record and its outcome, the line with the ID and the number of matches, and then one
// line for each match of the record, in its order: the path, the line number and the line of the seeded file. Each
// matching line of the seeded repository is shorter than 240 characters, so the output has the full line.
Then("the command prints the ID of the record and each match of the record", function (this: ComponentPassWorld) {
  const record = savedRecord<PassSearch>(this, "search");
  const matches = record.matches.map(({ path, line }) => `${path}:${line}: ${seededRepository[path]?.split("\n")[line - 1] ?? ""}`);
  assert.equal(this.searchOutput, [`Saved evidence/${attemptId}/search-001.json. The outcome is match, and ripgrep searched ` +
    `${Object.keys(seededRepository).length} files.`, `The ID of the record is ${attemptId}-search-001. The record holds ` +
    `${matches.length} of ${record.matchedLines} matching lines.`, ...matches].join("\n") + "\n");
});

// The review of the test support has one role record, for package.json. This step adds a second role record, review-001#/roles/1.
Given("a pass run whose Stage 1 review gives the folder {word} the role {word}", { timeout: 120_000 },
  function (this: ComponentPassWorld, folder: string, role: string) {
    this.componentScratch = makeScratch();
    this.componentRun = seededPassRun(this.componentScratch, [[folder, [role]]]);
  });

Then("the scope list gives {word} the role {word} and needs no note for it", function (this: ComponentPassWorld, path: string,
  role: string) {
  assert.deepEqual(scopeEntry(this, path), { path, roles: [role], roleRefs: ["review-001#/roles/1"], noteRequired: false });
});

Then("the scope list needs a note for {word}", function (this: ComponentPassWorld, path: string) {
  assert.deepEqual(scopeEntry(this, path), { path, roles: [], roleRefs: [], noteRequired: true });
});

Given("a pass run with a collected component pass attempt", { timeout: 180_000 }, function (this: ComponentPassWorld) {
  this.componentScratch = makeScratch();
  this.componentRun = seededPassRun(this.componentScratch);
  components(this, ["start"]);
  components(this, ["collect"]);
  this.sourceReads = readWholeFiles(this.componentRun, attemptId, seededSources);
});

// The reviewed packet without each entry of unknownOwners that selects the file.
Given("a reviewed packet that leaves {word} without an owner and without a reason", function (this: ComponentPassWorld, path: string) {
  const packet = seededPacket(this);
  const kept = (packet.unknownOwners ?? []).filter((entry) => !entry.paths.some((selector) => selects(selector, path)));
  assert.ok(kept.length < (packet.unknownOwners ?? []).length, `The reviewed packet gives no reason for ${path}.`);
  assert.ok(!packet.components.some((item) => item.paths.some((selector) => selects(selector, path))),
    `A component of the reviewed packet owns ${path}.`);
  this.packetPath = join(this.componentScratch ?? "", "packet.yaml");
  writeFileSync(this.packetPath, stringify({ ...packet, unknownOwners: kept }));
});

// Runs components check on the packet file, with the options after its path.
function checkPacket(world: ComponentPassWorld, ...options: string[]): void {
  assert.ok(world.packetPath, "Write the packet first.");
  world.checkResult = passCommand(componentRun(world), attemptId, ["components", "check", world.packetPath, ...options]);
}

When("the operator runs components check on the packet", { timeout: 60_000 }, function (this: ComponentPassWorld) {
  checkPacket(this);
});

// Ticket C9: the option after the path of the packet.
When("the operator runs components check on the packet with the option {word}", { timeout: 60_000 },
  function (this: ComponentPassWorld, option: string) {
    checkPacket(this, option);
  });

Then("the check refuses and names the file {word}", function (this: ComponentPassWorld, path: string) {
  const { status, stdout, stderr } = this.checkResult ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "", stderr: `The file ${path} has no owner and no reason.\n` });
});

// Ticket C8: the reviewed packet with one more text of `length` characters at the end of a list of texts of a note. The
// note gets a new list: the lists of the notes of the fixture are shared by each copy of the reviewed packet.
Given("a reviewed packet whose note of {word} has a text of {int} characters in {word}", function (this: ComponentPassWorld,
  path: string, length: number, field: string) {
  const packet = seededPacket(this);
  const note = packet.fileNotes.find((item) => item.path === path) as Record<string, unknown> | undefined;
  const texts = note?.[field];
  assert.ok(note && Array.isArray(texts), `The note of ${path} in the reviewed packet has no list ${field}.`);
  note[field] = [...texts as unknown[], "x".repeat(length)];
  this.longText = { path, field, number: texts.length + 1 };
  this.packetPath = join(this.componentScratch ?? "", "packet.yaml");
  writeFileSync(this.packetPath, stringify(packet));
});

// Ticket C9: the check names the limit of the field. A text of hides has at most 500 characters, and a text of words has
// at most 200.
Then("the check refuses and names the field {word}, the number of the text and its {int} characters",
  function (this: ComponentPassWorld, field: string, length: number) {
    const changed = this.longText;
    assert.ok(changed?.field === field, `Add a text to the field ${field} of a note first.`);
    const longest = noteTextLimits[field];
    assert.ok(longest !== undefined, `The step does not know the longest text of the field ${field}.`);
    const { status, stdout, stderr } = this.checkResult ?? {};
    assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "", stderr: `The field ${field} of the note of ` +
      `${changed.path} must be a list of at most 100 texts of 1 to ${longest} characters. Text ${changed.number} has ${length} ` +
      "characters.\n" });
  });

// Ticket C9: the reviewed packet with `count` more notes of paths that the snapshot does not have. Check 2 gives one problem
// for each of these notes, and the reviewed packet has no other problem.
Given("a reviewed packet with {int} more notes of files that the snapshot does not have", function (this: ComponentPassWorld,
  count: number) {
  const packet = seededPacket(this);
  const paths = Array.from({ length: count }, (_, number) => `src/missing/file-${number + 1}.ts`);
  assert.deepEqual(paths.filter((path) => Object.hasOwn(seededRepository, path)), [], "The snapshot must not have these files.");
  this.missingNotes = paths;
  this.packetPath = join(this.componentScratch ?? "", "packet.yaml");
  writeFileSync(this.packetPath, stringify({ ...packet, fileNotes: [...packet.fileNotes,
    ...paths.map((path) => ({ path, notRead: "The worker found no such file." }))] }));
});

// Ticket C9: one line for each problem, and no line with the number of other problems.
Then("the check refuses and prints each of the {int} problems", function (this: ComponentPassWorld, count: number) {
  const paths = this.missingNotes ?? [];
  assert.equal(paths.length, count, `Add ${count} notes of missing files first. The packet has ${paths.length}.`);
  const { status, stdout, stderr } = this.checkResult ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "",
    stderr: paths.map((path) => `The note of ${path} names no file of the inventory.\n`).join("") });
});

// The reviewed packet with one more path selector in a part of the split candidate of the component.
Given("a reviewed packet whose part {string} of {word} names {word}", function (this: ComponentPassWorld, name: string,
  component: string, path: string) {
  const packet = seededPacket(this);
  const part = packet.splitCandidates?.find((candidate) => candidate.component === component)?.parts.find((item) => item.name === name);
  assert.ok(part, `The reviewed packet has no part ${name} of the split candidate of ${component}.`);
  assert.ok(!packet.components.some((item) => item.id === component && item.paths.some((selector) => selects(selector, path))),
    `The component ${component} of the reviewed packet owns ${path}.`);
  part.paths.push(path);
  this.splitComponent = component;
  this.packetPath = join(this.componentScratch ?? "", "packet.yaml");
  writeFileSync(this.packetPath, stringify(packet));
});

Then("the check refuses and names the part {string} and the file {word}", function (this: ComponentPassWorld, name: string,
  path: string) {
  const { status, stdout, stderr } = this.checkResult ?? {};
  assert.deepEqual({ status, stdout, stderr }, { status: 1, stdout: "", stderr: `The part ${name} of the split candidate of ` +
    `${this.splitComponent ?? ""} names ${path}, which the component does not own.\n` });
});

// The review folder is outside the run: the reviewed packet, a response that holds it and the call record.
Given("a review folder whose packet marks {word} with the parts {string} and {string}", function (this: ComponentPassWorld,
  component: string, first: string, second: string) {
  const packet = seededPacket(this);
  const candidates = (packet.splitCandidates ?? []).filter((candidate) => candidate.component === component);
  assert.deepEqual(candidates.map((candidate) => candidate.parts.map((part) => part.name)), [[first, second]],
    `The reviewed packet does not mark ${component} with the parts ${first} and ${second}.`);
  this.splitComponent = component;
  this.reviewPacket = packet;
  this.reviewFolder = writeComponentReview(join(this.componentScratch ?? "", "review"), componentReview(packet));
});

When("the operator runs components finish on the review folder", { timeout: 60_000 }, function (this: ComponentPassWorld) {
  assert.ok(this.reviewFolder, "Write the review folder first.");
  this.finishResult = passCommand(componentRun(this), attemptId, ["components", "finish", this.reviewFolder]);
});

Then("the published component model keeps the two parts, their files and the reason", function (this: ComponentPassWorld) {
  const model = publishedModel(this);
  const marked = (this.reviewPacket?.splitCandidates ?? []).filter((candidate) => candidate.component === this.splitComponent);
  assert.equal(marked.length, 1, "Write the review folder first.");
  assert.deepEqual(model.splitCandidates, marked);
});

Then("{word} stays one component of the published model", function (this: ComponentPassWorld, component: string) {
  const model = publishedModel(this);
  const packet = this.reviewPacket;
  assert.ok(packet, "Write the review folder first.");
  assert.deepEqual(model.components, packet.components);
  assert.equal(model.components.filter((item) => item.id === component).length, 1);
  const files = (model.splitCandidates.find((candidate) => candidate.component === component)?.parts ?? [])
    .flatMap((part) => part.paths);
  assert.deepEqual(model.files.filter((file) => files.includes(file.path)),
    files.sort().map((path) => ({ path, owner: component, reason: null })));
});

Then("the run manifest names the published component model", function (this: ComponentPassWorld) {
  publishedModel(this);
  const recordRef = `${attemptId}-file@component-model.json`;
  const manifest = parse(readFileSync(join(componentRun(this).work, "run.yaml"), "utf8")) as Record<string, Record<string, unknown>>;
  assert.deepEqual({ progress: manifest.progress?.components, passes: manifest.passes, record: manifest.artifacts?.[recordRef] },
    { progress: "complete", passes: { components: { attemptRef: attemptId, recordRef } },
      record: { path: `evidence/${attemptId}/component-model.json`, sha256: sha256(attemptText(this, "component-model.json")) } });
});

// The seeded repository with the component.yaml files of three folders of src.
Given("a pass run on a snapshot with three component.yaml files", { timeout: 120_000 }, function (this: ComponentPassWorld) {
  assert.equal(Object.keys(componentDeclarations).length, 3, "The target must have three component.yaml files.");
  this.componentScratch = makeScratch();
  this.componentRun = completeStageOne(newPassRun(this.componentScratch, { ...seededRepository, ...componentDeclarations }));
});

Given("a component pass attempt that hides the files with the pattern {word}", { timeout: 60_000 },
  function (this: ComponentPassWorld, pattern: string) {
    this.hidePattern = pattern;
    const result = passCommand(componentRun(this), attemptId, ["components", "start"],
      { CHOOM_HIDE_PATHS: JSON.stringify([pattern]) });
    assert.equal(result.status, 0, `components start failed: ${result.stderr}`);
    this.attemptStarted = true;
  });

When("the operator runs components read on a hidden component.yaml file", { timeout: 60_000 }, function (this: ComponentPassWorld) {
  const [path = ""] = Object.keys(componentDeclarations).sort();
  this.hiddenRead = { path, result: passCommand(componentRun(this), attemptId, ["components", "read", path]) };
});

// Ticket C8: a hidden path gets the sentence of a path that the inventory does not have, so that a refusal does not show
// that a hidden file exists. The step also reads src/plugins/component.yaml, which the target does not have.
Then("the read refuses with the sentence of a path that the inventory does not have", function (this: ComponentPassWorld) {
  assert.ok(this.hiddenRead, "Run components read on a hidden file first.");
  const missing = "src/plugins/component.yaml";
  assert.ok(!Object.hasOwn({ ...seededRepository, ...componentDeclarations }, missing), `The target must not have ${missing}.`);
  const reads = [this.hiddenRead, { path: missing, result: passCommand(componentRun(this), attemptId, ["components", "read", missing]) }];
  assert.deepEqual(reads.map(({ result: { status, stdout, stderr } }) => ({ status, stdout, stderr })), reads.map(({ path }) =>
    ({ status: 1, stdout: "", stderr: `The path ${path} is not a regular file of the inventory, or this attempt hides it.\n` })));
  const names = readdirSync(join(componentRun(this).work, "evidence", attemptId));
  assert.deepEqual(names.filter((name) => name.startsWith("read-")), [], "A refused read saved a read record.");
});

Then("the start record of the attempt lists the three hidden paths", function (this: ComponentPassWorld) {
  const start = JSON.parse(attemptText(this, "start.json")) as PassAttemptStart;
  assert.deepEqual(start.hidden, { patterns: [this.hidePattern], paths: Object.keys(componentDeclarations).sort() });
});
