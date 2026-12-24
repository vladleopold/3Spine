import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/spine-runtime-zip-check.yml', 'utf8');
const harness = fs.readFileSync('ci/spine-runtime-zip-check.mjs', 'utf8');

test('Spine Runtime ZIP acceptance uses public Ubuntu and manual ZIP URL input', () => {
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /zip_url:/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /runs-on: self-hosted|3Spine-core|SOURCE_REPO_TOKEN/);
});

test('workflow pins the official Spine 4.3 runtime and runs the ZIP importer', () => {
  assert.ok(workflow.includes('@esotericsoftware/spine-core@4.3.16'));
  assert.ok(workflow.includes('node ci/spine-runtime-zip-check.mjs'));
  assert.ok(workflow.includes('actions/upload-artifact@v4'));
});

test('runtime harness validates ZIP safety, atlas pages, skeleton data and animation poses', () => {
  assert.ok(harness.includes('isSafeArchivePath'));
  assert.ok(harness.includes('TextureAtlas'));
  assert.ok(harness.includes('SkeletonJson'));
  assert.ok(harness.includes('AnimationState'));
  assert.ok(harness.includes('movingAnimations'));
  assert.ok(harness.includes('runtime-report.json'));
});

const diagnostic = fs.readFileSync('.github/workflows/diagnose-studio-plan.yml', 'utf8');

test('Studio planner ZIP is safely extracted and validated by Spine Runtime', () => {
  assert.ok(diagnostic.includes('actions/checkout@v4'));
  assert.ok(diagnostic.includes('@esotericsoftware/spine-core@4.3.16'));
  assert.ok(diagnostic.includes("destination = '/tmp/qa-spine-package'"));
  assert.ok(diagnostic.includes('zf.extractall(destination)'));
  assert.ok(diagnostic.includes('node ci/spine-runtime-zip-check.mjs'));
});

test('installed official Spine Runtime exposes the import and animation APIs', async () => {
  const runtime = await import('@esotericsoftware/spine-core');
  for (const name of ['TextureAtlas', 'AtlasAttachmentLoader', 'SkeletonJson', 'Skeleton', 'AnimationState', 'AnimationStateData']) {
    assert.equal(typeof runtime[name], 'function', 'missing Spine Runtime API: ' + name);
  }
});

test('pose sampling uses Spine 4.3 Posed APIs instead of legacy direct slot methods', () => {
  assert.ok(harness.includes('bone.appliedPose.worldX'));
  assert.ok(harness.includes('slot.pose.attachment'));
  assert.ok(harness.includes('slot.pose.color'));
  assert.ok(harness.includes('skeleton.drawOrder.appliedPose'));
  assert.ok(!harness.includes('slot.getAttachment'));
});
