import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/spine-link-licensed-e2e.yml', 'utf8');
const harness = fs.readFileSync('ci/spine-link-full-cloud-e2e.mjs', 'utf8');
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));

test('licensed acceptance runs on standard public Ubuntu runners', () => {
  assert.ok(workflow.includes('runs-on: ubuntu-24.04'));
  assert.match(workflow, /^  pull_request:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /^  schedule:/m);
  assert.ok(workflow.includes('branches: [main]'));
  assert.doesNotMatch(workflow, /runs-on: self-hosted/);
});

test('runner is secretless and never checks out private source', () => {
  assert.doesNotMatch(workflow, /SOURCE_REPO_TOKEN|secrets|private-source|3Spine-core/);
  assert.ok(workflow.includes('permissions:') && workflow.includes('contents: read'));
  assert.doesNotMatch(workflow, /contents: write/);
});

test('public harness dependencies are pinned and installed with npm ci', () => {
  assert.equal(manifest.private, true);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.dependencies?.playwright, '1.63.0');
  assert.ok(workflow.includes('run: npm ci'));
  assert.ok(workflow.includes('npx playwright install --with-deps chromium'));
});

test('official Spine 4.3 fixture is downloaded with its license at runtime', () => {
  assert.ok(workflow.includes('EsotericSoftware/spine-runtimes.git'));
  assert.ok(workflow.includes('--branch 4.3'));
  assert.ok(workflow.includes('spineboy-ess.spine'));
  assert.ok(workflow.includes('license.txt'));
  assert.ok(workflow.includes('official/examples/spineboy'));
});

test('runner executes the public E2E harness and uploads only its diagnostic log', () => {
  assert.ok(workflow.includes('node ci/spine-link-full-cloud-e2e.mjs'));
  assert.ok(workflow.includes('path: artifacts/spine-link-licensed-e2e.log'));
  const uploadStep = workflow.split('- name: Upload diagnostics only')[1] || '';
  assert.doesNotMatch(uploadStep, /private-source|official\/examples/);
});

test('harness proves licensed export, source-byte integrity, browser rendering and cleanup', () => {
  assert.ok(harness.includes("conversionStatus,'ready'"));
  assert.ok(harness.includes('entry.skeleton'));
  assert.ok(harness.includes('entry.atlas'));
  assert.ok(harness.includes('entry.textures'));
  assert.match(harness, /source bytes changed in storage/i);
  assert.ok(harness.includes('Chromium Spine canvas did not change frames'));
  assert.ok(harness.includes('width:1280,height:800'));
  assert.ok(harness.includes('width:390,height:844'));
  assert.ok(harness.includes('delete-entry'));
});

test('harness retries transient backend GitHub API rate limits', () => {
  assert.match(harness, /response.status === 429 \\|\\| response.status === 503/);
  assert.match(harness, /data.retryAfter \\?\\? response.headers.get\\('Retry-After'\\)/);
  assert.ok(harness.includes('await delay(retryAfter * 1000)'));
});


test('harness uses the real Spine-Link upload API and never calls staging-only pseudo actions', () => {
  assert.match(harness, /action:\s*'put-file'/);
  assert.match(harness, /action:\s*'multipart-upload-chunk'/);
  assert.match(harness, /action:\s*'reassemble-file'/);
  assert.match(harness, /action:\s*'update-index'/);
  assert.match(harness, /action:\s*'get-entry'/);
  assert.match(harness, /action:\s*'delete-entry'/);
  assert.match(harness, /sourceKind:\s*'spine-project'/);
  assert.match(harness, /conversionStatus:\s*'pending'/);
  assert.match(harness, /dataScience:\s*\{\s*enabled:\s*false\s*\}/);
  assert.doesNotMatch(harness, /stage-blob|background-finalize-fast/);
});

test('harness registers in a discovered sharded library collection', () => {
  assert.match(harness, /library(?:_\\d+)?/);
  assert.match(harness, /listLibraryCollections/);
  assert.match(harness, /entry\.previewPath/);
  assert.match(harness, /settings:\s*\{[^}]*basePath/);
});

test('rate-limit retry fits inside the hosted job timeout', () => {
  assert.ok(workflow.includes('timeout --signal=TERM --kill-after=30s 40m node ci/spine-link-full-cloud-e2e.mjs'));
  assert.ok(workflow.includes('timeout-minutes: 45'));
});
