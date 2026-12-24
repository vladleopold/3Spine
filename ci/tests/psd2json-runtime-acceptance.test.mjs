import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/psd2json-runtime-acceptance.yml', 'utf8');
const converter = fs.readFileSync('ci/psd2json-to-spine.mjs', 'utf8');

test('PSD2JSON acceptance downloads a public archive and runs the converter on Ubuntu', () => {
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.match(workflow, /psd2json_url:/);
  assert.match(workflow, /node ci\/psd2json-to-spine\.mjs/);
  assert.match(workflow, /node ci\/spine-runtime-zip-check\.mjs/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /runs-on: self-hosted|3Spine-core|SOURCE_REPO_TOKEN/);
});

test('PSD2JSON converter validates source layers and builds through the public services', () => {
  assert.match(converter, /psd2json\.json/);
  assert.match(converter, /layers_manifest\.json/);
  assert.match(converter, /spine-studio\.spine-animator-f8692224\.workers\.dev\/api\/plan/);
  assert.match(converter, /spine-generator\.spine-animator-f8692224\.workers\.dev\/api\/build/);
  assert.match(converter, /AbortSignal\.timeout/);
  assert.match(converter, /SPINE_ZIP_DIR/);
});
