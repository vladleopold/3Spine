import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/spine-link-licensed-e2e.yml', 'utf8');

test('Spine-Link acceptance runs on standard public Ubuntu hosted runners', () => {
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.match(workflow, /^  pull_request:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /^  schedule:/m);
  assert.doesNotMatch(workflow, /runs-on: self-hosted/);
});

test('private source access is explicit and read-only', () => {
  assert.match(workflow, /SOURCE_REPO_TOKEN/);
  assert.match(workflow, /token: \$\{\{ secrets\.SOURCE_REPO_TOKEN \}\}/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.doesNotMatch(workflow, /permissions:\n  contents: write/);
});

test('runner resolves and checks out the immutable private PR HEAD SHA', () => {
  assert.match(workflow, /repos\/vladleopold\/3Spine-core\/pulls\//);
  assert.match(workflow, /head\.sha/);
  assert.match(workflow, /ref: \$\{\{ steps\.source\.outputs\.sha \}\}/);
  assert.match(workflow, /repository: vladleopold\/3Spine-core/);
});

test('runner executes the private repository test suite and existing licensed E2E', () => {
  assert.match(workflow, /run: npm ci/);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.match(workflow, /node scripts\/spine-link-full-cloud-e2e\.mjs/);
});

test('official Spine 4.3 fixture is used without committing it to the public repo', () => {
  assert.match(workflow, /EsotericSoftware\/spine-runtimes\.git/);
  assert.match(workflow, /--branch 4\.3/);
  assert.match(workflow, /spineboy-ess\.spine/);
  assert.match(workflow, /license\.txt/);
});

test('only the diagnostic log is uploaded; private source and assets are excluded', () => {
  const uploadStep = workflow.split('- name: Upload diagnostics only (never private source)')[1] || '';
  assert.match(uploadStep, /path: private-source\/artifacts\/spine-link-licensed-e2e\.log/);
  assert.doesNotMatch(uploadStep, /path: private-source(?:\s|$)/m);
  assert.doesNotMatch(uploadStep, /path: private-source\/\*\*/);
  assert.match(workflow, /persist-credentials: false/);
});
