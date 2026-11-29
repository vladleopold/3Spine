import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/spine-link-licensed-e2e.yml', 'utf8');
const harness = fs.readFileSync('ci/spine-link-full-cloud-e2e.mjs', 'utf8');
const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));

test('licensed acceptance runs on standard public Ubuntu runners', () => {
  assert.match(workflow, /runs-on: ubuntu-24\\.04/);
  assert.match(workflow, /^  pull_request:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /^  schedule:/m);
  assert.match(workflow, /branches: \\[main\\]/);
  assert.doesNotMatch(workflow, /runs-on: self-hosted/);
});

test('runner is secretless and never checks out private source', () => {
  assert.doesNotMatch(workflow, /SOURCE_REPO_TOKEN|secrets\\.|private-source|repository: vladleopold\\/3Spine-core/);
  assert.match(workflow, /permissions:\\n  contents: read/);
  assert.doesNotMatch(workflow, /permissions:\\n  contents: write/);
});

test('public harness dependencies are pinned and installed from this repository', () => {
  assert.equal(manifest.private, true);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.devDependencies?.playwright, '1.48.0');
  assert.match(workflow, /npm ci/);
  assert.match(workflow, /npm exec playwright install --with-deps chromium/);
});

test('official Spine 4.3 fixture is downloaded with its license at runtime', () => {
  assert.match(workflow, /EsotericSoftware\\/spine-runtimes\\.git/);
  assert.match(workflow, /--branch 4\\.3/);
  assert.match(workflow, /spineboy-ess\\.spine/);
  assert.match(workflow, /license\\.txt/);
  assert.match(workflow, /official\\/examples\\/spineboy/);
});

test('runner executes the public E2E harness and uploads only its diagnostic log', () => {
  assert.match(workflow, /node ci\\/spine-link-full-cloud-e2e\\.mjs/);
  assert.match(workflow, /path: artifacts\\/spine-link-licensed-e2e\\.log/);
  const uploadStep = workflow.split('- name: Upload diagnostics only')[1] || '';
  assert.doesNotMatch(uploadStep, /private-source|official\\/examples/);
});

test('harness proves licensed export, source-byte integrity, browser rendering and cleanup', () => {
  assert.match(harness, /conversionStatus,'ready'/);
  assert.match(harness, /entry\\.skeleton/);
  assert.match(harness, /entry\\.atlas/);
  assert.match(harness, /entry\\.textures/);
  assert.match(harness, /Source bytes changed in storage/);
  assert.match(harness, /Chromium Spine canvas did not change frames/);
  assert.match(harness, /width:1280,height:800/);
  assert.match(harness, /width:390,height:844/);
  assert.match(harness, /delete-entry/);
});
