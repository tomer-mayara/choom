import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { After, Given, Then, When, type World } from "@cucumber/cucumber";
import { parse, stringify } from "yaml";
import { type CommandResult, makeScratch, removeScratch } from "../../packages/producer/test/support/commands.ts";
import { commandOutcome } from "../../packages/producer/test/support/pass-run.ts";
import { emptyReference } from "../../packages/producer/test/support/reference-baseline.ts";
import { capturedStageOneRun, newStageOneRun, reviewPacket, type ReviewPacket, settingsTarget, stageOne, type StageOneRun,
  writeReview } from "../../packages/producer/test/support/stage-1-run.ts";

interface RoleWorld extends World {
  scratch: string;
  run: StageOneRun;
  packet: ReviewPacket;
  useRef: string;
}

After({ tags: "@s1-1" }, function (this: RoleWorld) {
  if (this.scratch) removeScratch(this.scratch);
});

Given("a test runner uses a helper and its production use has not been checked", function (this: RoleWorld) {
  this.scratch = makeScratch();
  const { run, excerpt } = capturedStageOneRun(this.scratch, { ...settingsTarget,
    "test/helper.test.ts": "import { test } from 'node:test';\nimport { value } from '../app';\ntest('reads value', () => value);\n" });
  this.run = run;
  const read = stageOne(run, "excerpt", "test/helper.test.ts", "1", "3", "Check which test uses app.ts.");
  assert.equal(read.status, 0, read.stderr);
  const site = JSON.parse(read.stdout) as typeof excerpt;
  this.useRef = site.id;
  this.packet = reviewPacket(excerpt);
  (this.packet.review.reviewedFiles as unknown[]).push({ id: site.id, snapshotRef: site.snapshotRef, path: site.path,
    sha256: site.sha256, lines: site.lines });
  (this.packet.scope.suppliedArtifactRefs as string[]).push(site.artifactRef);
  this.packet.review.roles = [{ selector: "app.ts", roles: ["source"], basis: "observed", evidenceRefs: ["inventory-001"],
    useReview: { unitScope: "unknown", basis: "partial-review", uses: [{ role: "test", evidenceRefs: [site.id] }],
      evidenceRefs: [site.id], limits: ["Production use was not checked."] } }];
});

When("stage-1 finish accepts the role review", function (this: RoleWorld) {
  const finish = stageOne(this.run, "finish", writeReview(this.run, this.packet));
  assert.equal(finish.status, 0, finish.stderr);
});

Then("the saved review cites the test use and leaves the helper's overall role unknown", function (this: RoleWorld) {
  const cookbook = readFileSync(join(this.run.work, "evidence/cookbook.md"), "utf8");
  assert.match(cookbook, /A single test registration establishes a test use/);
  assert.match(cookbook, /Include evidence used for each observed use and declaration/);
  // run.yaml registers the saved review as review-001, the role review that the component pass reads.
  const run = parse(readFileSync(join(this.run.work, "run.yaml"), "utf8"));
  const saved = parse(readFileSync(join(this.run.work, run.artifacts["review-001"].path), "utf8"));
  assert.deepEqual(saved.roles[0].useReview, { unitScope: "unknown", basis: "partial-review",
    uses: [{ role: "test", evidenceRefs: [this.useRef] }], evidenceRefs: [this.useRef], limits: ["Production use was not checked."] });
});

interface ProjectWorld extends World {
  scratch: string;
  run: StageOneRun;
  original: Buffer;
}

After({ tags: "@s1-2" }, function (this: ProjectWorld) {
  if (this.scratch) removeScratch(this.scratch);
});

Given("a saved v6 reference for project TraceRelic", function (this: ProjectWorld) {
  this.scratch = makeScratch();
  this.original = Buffer.from("# frozen input with CRLF\r\n" + stringify(emptyReference("TraceRelic")).replaceAll("\n", "\r\n"));
  const reference = join(this.scratch, "prior.yaml");
  writeFileSync(reference, this.original);
  this.run = newStageOneRun(this.scratch);
  this.run.env.CHOOM_REFERENCE_BASELINE = reference;
});

When("I start a new run with that reference", function (this: ProjectWorld) {
  const result = stageOne(this.run, "start");
  assert.equal(result.status, 0, result.stderr);
});

Then("the run keeps the same project key and records the reference file's exact digest", function (this: ProjectWorld) {
  const inputs = JSON.parse(readFileSync(join(this.run.work, "evidence/stage1-inputs.json"), "utf8"));
  assert.equal(inputs.projectKey, "TraceRelic");
  assert.deepEqual(inputs.referenceBaseline, { artifactRef: "reference-baseline-001",
    sha256: createHash("sha256").update(this.original).digest("hex") });
  assert.deepEqual(readFileSync(join(this.run.work, "evidence/reference-baseline.yaml")), this.original);
});

// CR-006, ticket D2: stage-1 finish refuses a role record whose selector selects no file of the inventory. The target has the
// folder lib with a test file, so the selector lib or lib/ selects that file, and the pattern lib/** selects no file.
interface SelectorWorld extends World {
  selectorScratch?: string;
  selectorRun?: StageOneRun;
  selectorPacket?: ReviewPacket;
  selectorFinish?: CommandResult & { changedRun: boolean };
}

After({ tags: "@cr005 and @cr006" }, function (this: SelectorWorld) {
  if (this.selectorScratch) removeScratch(this.selectorScratch);
});

// The review of the test support has one role record, for package.json. This step adds the second role record.
Given("a Stage 1 role review that gives the role {word} to the selector {word}", { timeout: 120_000 },
  function (this: SelectorWorld, role: string, selector: string) {
    this.selectorScratch = makeScratch();
    const { run, excerpt } = capturedStageOneRun(this.selectorScratch, { ...settingsTarget,
      "lib/format.test.ts": "import { test } from 'node:test';\ntest('formats a value', () => {});\n" });
    this.selectorRun = run;
    this.selectorPacket = reviewPacket(excerpt);
    const [first] = this.selectorPacket.review.roles as Record<string, unknown>[];
    this.selectorPacket.review.roles = [first, { ...first, selector, roles: [role] }];
  });

When("the operator runs stage-1 finish", { timeout: 60_000 }, function (this: SelectorWorld) {
  const { selectorRun: run, selectorPacket: packet } = this;
  assert.ok(run && packet, "Write the Stage 1 role review first.");
  this.selectorFinish = commandOutcome(run, () => stageOne(run, "finish", writeReview(run, packet)));
});

// The sentence names the selector and its role record, and then gives the form of a selector. The refusal changes no file.
Then("the command refuses and names the selector {word} and the form of a selector", function (this: SelectorWorld, selector: string) {
  const number = (this.selectorPacket?.review.roles as Record<string, unknown>[]).findIndex((item) => item.selector === selector) + 1;
  assert.ok(number > 0, `The review has no role record with the selector ${selector}.`);
  assert.deepEqual(this.selectorFinish, { status: 1, stdout: "", changedRun: false, stderr: `The selector ${selector} of the role ` +
    `record ${number} selects no file of the inventory. A selector is the exact path of a file or of a folder, such as lib/ or ` +
    "lib. It is text, not a pattern.\n" });
});
