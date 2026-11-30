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
  assert.match(harness, /conversionStatus,\s*'ready'/);
  assert.ok(harness.includes('exported.skeleton'));
  assert.ok(harness.includes('exported.atlas'));
  assert.ok(harness.includes('exported.textures'));
  assert.match(harness, /source bytes changed in storage/i);
  assert.ok(harness.includes('Chromium Spine canvas did not change frames'));
  assert.match(harness, /width:\s*1280,\s*height:\s*800/);
  assert.match(harness, /width:\s*390,\s*height:\s*844/);
  assert.ok(harness.includes('delete-entry'));
});

test('harness retries transient backend GitHub API rate limits', () => {
  assert.ok(harness.includes('response.status === 429 ||'));
  assert.ok(harness.includes("data.retryAfter ?? response.headers.get('Retry-After')"));
  assert.ok(harness.includes('await delay(retryAfter * 1000)'));
});


test('harness uses the real Spine-Link upload API and never calls staging-only pseudo actions', () => {
  assert.match(harness, /action:\s*'put-file'/);
  assert.ok(harness.includes("call('multipart-upload-chunk'"));
  assert.ok(harness.includes("call('reassemble-file'"));
  assert.ok(harness.includes("call('update-index'"));
  assert.ok(harness.includes("call('get-entry'"));
  assert.ok(harness.includes("call('delete-entry'"));
  assert.match(harness, /sourceKind:\s*'spine-project'/);
  assert.match(harness, /entry\.conversionStatus = 'pending'/);
  assert.match(harness, /dataScience:\s*\{\s*enabled:\s*false\s*\}/);
  assert.doesNotMatch(harness, /stage-blob|background-finalize-fast/);
});

test('harness registers in a discovered sharded library collection', () => {
  assert.match(harness, /library(?:_\d+)?/);
  assert.match(harness, /listLibraryCollections/);
  assert.ok(harness.includes('previewPath: uploadPath'));
  assert.match(harness, /settings:\s*\{[^}]*basePath/);
});

test('honours long GitHub Retry-After windows within a bounded E2E retry budget', () => {
  assert.ok(harness.includes('const maxRateLimitWaitMs = 30 * 60 * 1000'));
  assert.ok(harness.includes('retryAfter * 1000 <= retryDeadline - Date.now()'));
  assert.ok(harness.includes('MAX_RATE_LIMIT_WAIT_EXHAUSTED'));
});

test('rate-limit retry fits inside the hosted job timeout', () => {
  assert.ok(workflow.includes('timeout --signal=TERM --kill-after=30s 40m node ci/spine-link-full-cloud-e2e.mjs'));
  assert.ok(workflow.includes('timeout-minutes: 45'));
});


test('public repository links to the private core Actions catalogue without importing privileged workflows', () => {
  const readme = fs.readFileSync('README.md', 'utf8');
  const catalogue = fs.readFileSync('docs/CORE-ACTIONS.md', 'utf8');
  assert.ok(readme.includes('docs/CORE-ACTIONS.md'));
  assert.ok(readme.includes('https://github.com/vladleopold/3Spine-core/actions'));
  assert.ok(catalogue.includes('https://github.com/vladleopold/3Spine-core/tree/main/.github/workflows'));
  const expectedWorkflows = [
    'archive-3spine-branches-and-audit.yml',
    'check-site-migration-permissions.yml',
    'configure-public-pages-mode.yml',
    'consolidate-redundant-branches.yml',
    'credential-readiness-preflight.yml',
    'deploy-2spine-private-archive.yml',
    'deploy-worker.yml',
    'diagnose-studio-plan.yml',
    'download-assets.yml',
    'enable-public-source-pages.yml',
    'migrate-3spine-public.yml',
    'migrate-safe-spine-pages.yml',
    'pages.yml',
    'probe-capture.yml',
    'probe-d4mmri-ai-preview.yml',
    'probe-glm-canary-2spine.yml',
    'probe-production-studio-plan-2spine.yml',
    'probe-production-studio-source-matrix.yml',
    'prune-actions-artifacts.yml',
    'publish-isolated-web-source.yml',
    'recover-yanshi-spine-export.yml',
    'repair-mvgu41je.yml',
    'repoint-private-2spine-ci.yml',
    'restore-personal-pages.yml',
    'restore-private-3spine.yml',
    'selected-native-frame-sha256.yml',
    'sync-public-pages.yml'
  ];
  for (const filename of expectedWorkflows) assert.ok(catalogue.includes(filename), `Missing core workflow: ${filename}`);
  assert.match(catalogue, /27 root-level GitHub workflow files/);
  assert.match(catalogue, /not copied as executable workflows/i);
});
