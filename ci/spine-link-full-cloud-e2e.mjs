#!/usr/bin/env node
// Disposable live E2E against the real Spine-Link production upload API.
// Uploads an official Spine 4.3 project, asks the public licensed exporter to
// convert it, verifies source integrity and live desktop/mobile canvas playback,
// then removes the temporary library entry and all of its files.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const site = 'https://spine-link.vercel.app';
const storageApi = 'https://api.github.com/repos/vladleopold/spine';
const id = 'licensed-e2e-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(4).toString('hex');
const settings = { owner: 'vladleopold', repo: 'spine', branch: 'main' };
const anonymousAccount = {
  id: 'anon_licensed_e2e_' + crypto.randomBytes(7).toString('hex'),
  fingerprint: 'licensed-e2e',
};
const sourceRoot = 'official/examples/spineboy';
const sourceFile = 'spineboy-ess.spine';
const imageFiles = fs.readdirSync(path.join(sourceRoot, 'images'))
  .filter(name => /\.(png|jpe?g|webp)$/i.test(name));
const input = [
  { name: sourceFile, src: path.join(sourceRoot, sourceFile) },
  { name: 'license.txt', src: path.join(sourceRoot, 'license.txt') },
  ...imageFiles.map(name => ({ name: 'images/' + name, src: path.join(sourceRoot, 'images', name) })),
];
assert.ok(imageFiles.length >= 30, 'expected the complete official Spineboy image folder');

let collectionBase = '';
let uploadPath = '';
let indexed = false;
let deleted = false;

// Honor upstream GitHub Retry-After values while keeping the live E2E bounded.
const maxRateLimitWaitMs = 30 * 60 * 1000;
const retryDeadline = Date.now() + maxRateLimitWaitMs;

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function encodedPath(value) {
  return String(value).split('/').map(encodeURIComponent).join('/');
}

async function listLibraryCollections() {
  const response = await fetch(storageApi + '/contents?ref=main', {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, 'cannot list public Spine storage collections');
  const items = await response.json();
  const collections = items
    .filter(item => item.type === 'dir' && /^library(?:_\d+)?$/.test(item.name))
    .map(item => ({
      name: item.name,
      index: Number(item.name.match(/^library(?:_(\d+))?$/)?.[1] || 0),
    }))
    .sort((a, b) => a.index - b.index);
  assert.ok(collections.length, 'no public library collection found');
  return collections.at(-1).name;
}

async function call(action, body = {}) {
  const requestBody = JSON.stringify({
    action,
    anonymousAccount,
    settings: { ...settings, basePath: collectionBase },
    ...body,
  });
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(site + '/api/github-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: requestBody,
      signal: AbortSignal.timeout(110000),
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); }
    catch { data = { error: text.slice(0, 300) }; }

    const rateLimited = response.status === 429 ||
      (response.status === 503 && data.code === 'GITHUB_API_RATE_LIMIT');
    if (rateLimited) {
      if (attempt >= 4) {
        throw new Error('MAX_RATE_LIMIT_WAIT_EXHAUSTED: storage API retry attempts exhausted');
      }
      const retryAfter = Math.ceil(Number(
        data.retryAfter ?? response.headers.get('Retry-After') ?? (2 ** (attempt + 1)),
      ));
      if (Number.isFinite(retryAfter) && retryAfter > 0 &&
          retryAfter * 1000 <= retryDeadline - Date.now()) {
        console.warn('Spine-Link API rate limited; retrying ' + action + ' after ' + retryAfter + 's');
        await delay(retryAfter * 1000);
        continue;
      }
      throw new Error('MAX_RATE_LIMIT_WAIT_EXHAUSTED: server Retry-After exceeds the remaining 30-minute E2E retry budget');
    }
    if (!response.ok || data.ok !== true) {
      throw new Error(action + ' HTTP ' + response.status + ' ' + JSON.stringify(data).slice(0, 500));
    }
    return data;
  }
  throw new Error('MAX_RATE_LIMIT_WAIT_EXHAUSTED: storage API retry attempts exhausted');
}

async function uploadFile(file) {
  const bytes = fs.readFileSync(file.src);
  const base64 = bytes.toString('base64');
  const filePath = uploadPath + '/' + file.name;
  const message = 'Licensed Spine-Link E2E ' + id + ': ' + file.name;
  const directBody = {
    action: 'put-file',
    anonymousAccount,
    settings: { ...settings, basePath: collectionBase },
    file: { path: filePath, contentBase64: base64 },
    message,
  };

  // Keep each JSON request well below Vercel's body limit. Reassemble large
  // files through the production multipart actions used by the frontend.
  if (JSON.stringify(directBody).length <= 3_800_000) {
    const result = await call('put-file', {
      file: { path: filePath, contentBase64: base64 },
      message,
    });
    assert.equal(result.bytes, bytes.length, 'uploaded byte count differs for ' + file.name);
    assert.equal(result.sha256, sha256(bytes), 'uploaded SHA-256 differs for ' + file.name);
    return { name: file.name, path: filePath, bytes: result.bytes, sha256: result.sha256 };
  }

  const chunkSize = 2_800_000;
  const chunkCount = Math.ceil(base64.length / chunkSize);
  for (let index = 0; index < chunkCount; index++) {
    const chunk = base64.slice(index * chunkSize, (index + 1) * chunkSize);
    await call('multipart-upload-chunk', {
      path: filePath,
      chunkIndex: index,
      contentBase64: chunk,
      message,
    });
  }
  const assembled = await call('reassemble-file', {
    path: filePath,
    chunkCount,
    message,
  });
  assert.equal(assembled.bytes, bytes.length, 'reassembled byte count differs for ' + file.name);
  assert.equal(assembled.sha256, sha256(bytes), 'reassembled SHA-256 differs for ' + file.name);
  return { name: file.name, path: filePath, bytes: assembled.bytes, sha256: assembled.sha256 };
}

async function assertHttpAsset(asset) {
  assert.ok(typeof asset === 'string' && asset.length, 'empty exported asset path');
  assert.ok(!asset.split('/').includes('..'), 'unsafe exported asset path: ' + asset);
  const response = await fetch(site + '/assets/' + encodedPath(uploadPath + '/' + asset), {
    headers: { 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(60000),
  });
  assert.equal(response.status, 200, 'missing exported asset ' + asset);
  return response;
}

try {
  collectionBase = await listLibraryCollections();
  uploadPath = collectionBase + '/' + id;
  console.log('Start production API E2E:', id, 'collection:', collectionBase, 'images:', imageFiles.length);

  const uploadedAt = new Date().toISOString();
  const entry = {
    id,
    title: 'Temporary licensed Spine-Link cloud E2E',
    uploadedAt,
    previewPath: uploadPath,
    sourceKind: 'spine-project',
    projectFile: sourceFile,
    conversionStatus: 'uploading',
    hiddenFromPublicLibrary: true,
    files: input.map(file => file.name),
    skeleton: '',
    atlas: '',
    textures: [],
    animations: [],
    defaultAnimation: '',
  };

  // Index first with an uploading state so cleanup can delete any partial upload.
  // The licensed queue only selects conversionStatus=pending.
  await call('update-index', {
    entry,
    dataScience: { enabled: false },
    commitPrefix: 'Licensed Spine-Link E2E',
  });
  indexed = true;

  for (const file of input) {
    const receipt = await uploadFile(file);
    assert.equal(receipt.sha256, sha256(fs.readFileSync(file.src)));
    console.log('Uploaded', file.name, receipt.bytes, 'bytes');
  }

  entry.conversionStatus = 'pending';
  entry.uploadedFilesCount = input.length;
  const registered = await call('update-index', {
    entry,
    dataScience: { enabled: false },
    commitPrefix: 'Licensed Spine-Link E2E',
  });
  assert.equal(registered.dispatch?.status, 'dispatched',
    'production API did not dispatch the public licensed project exporter');
  console.log('Dispatched public licensed project export:', registered.dispatch.workflow);

  const deadline = Date.now() + 20 * 60 * 1000;
  let exported;
  while (Date.now() < deadline) {
    const current = await call('get-entry', { entryId: id });
    exported = current.entry;
    const status = String(exported?.conversionStatus || 'missing');
    console.log('Licensed conversion status:', status);
    if (status === 'ready') break;
    if (status === 'failed') {
      throw new Error('Licensed editor failed: ' + String(exported?.conversionError || 'unknown'));
    }
    if (status === 'needs-editor') {
      throw new Error('Licensed editor is not configured; exporter recorded needs-editor');
    }
    await delay(15000);
  }
  assert.equal(exported?.conversionStatus, 'ready', 'timed out waiting for licensed Spine Editor conversion');
  assert.match(exported.skeleton, /^export\/.+\.json$/i);
  assert.match(exported.atlas, /^export\/.+\.atlas(?:\.txt)?$/i);
  assert.ok(Array.isArray(exported.textures) && exported.textures.length, 'missing exported texture pages');
  assert.ok(Array.isArray(exported.animations) && exported.animations.length, 'missing exported animation names');

  const skeletonResponse = await assertHttpAsset(exported.skeleton);
  const skeleton = await skeletonResponse.json();
  assert.match(String(skeleton?.skeleton?.spine || ''), /^4\.3\./, 'expected Spine 4.3 JSON export');
  assert.ok(Object.keys(skeleton.animations || {}).length, 'exported JSON has no animations');
  const atlas = await (await assertHttpAsset(exported.atlas)).text();
  assert.match(atlas, /\.(png|jpe?g|webp)/i, 'exported atlas does not name a texture page');
  for (const texture of exported.textures) await assertHttpAsset(texture);
  console.log('PASS: Spine JSON, atlas and', exported.textures.length, 'texture page(s) are served');

  // Verify the uploaded original project and one original texture were not rewritten.
  const originals = [
    input[0],
    input.find(file => file.name.startsWith('images/')),
  ].filter(Boolean);
  for (const original of originals) {
    const published = Buffer.from(await (await assertHttpAsset(original.name)).arrayBuffer());
    const expected = fs.readFileSync(original.src);
    assert.equal(sha256(published), sha256(expected), 'original source bytes changed in storage: ' + original.name);
  }
  console.log('PASS: original .spine project and source texture preserved byte-for-byte');

  const playerResponse = await fetch(site + '/p/' + encodeURIComponent(id) + '?e2e=' + Date.now(), {
    headers: { 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(60000),
  });
  const html = await playerResponse.text();
  assert.equal(playerResponse.status, 200, 'permanent /p/:id link did not resolve the sharded library');
  const configMatch = html.match(/<script type="application\/json" id="spine-preview-config">([\s\S]*?)<\/script>/);
  assert.ok(configMatch, 'public page did not embed Spine player config');
  const config = JSON.parse(configMatch[1]);
  assert.ok(config.sets?.length, 'player configuration has no skeleton sets');
  assert.ok(config.sets.some(set => Array.isArray(set.animations) && set.animations.length),
    'player configuration has no exported animations');

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  try {
    const animation = exported.animations.find(name => /^run$/i.test(name)) ||
      exported.animations.find(name => /walk|run|idle/i.test(name)) ||
      exported.animations[0];
    for (const viewport of [
      { width: 1280, height: 800 },
      { width: 390, height: 844 },
    ]) {
      const page = await browser.newPage({
        viewport,
        isMobile: viewport.width < 500,
        hasTouch: viewport.width < 500,
      });
      try {
        const errors = [];
        page.on('pageerror', error => errors.push(String(error.message || error)));
        await page.goto(site + '/p/' + encodeURIComponent(id) + '?animation=' + encodeURIComponent(animation), {
          waitUntil: 'domcontentloaded',
          timeout: 90000,
        });
        const canvas = page.locator('#player canvas').first();
        await canvas.waitFor({ state: 'visible', timeout: 90000 });
        await page.waitForFunction(() => {
          const current = document.querySelector('#player canvas');
          return current && current.width > 50 && current.height > 50;
        }, null, { timeout: 90000 });
        await page.waitForTimeout(1200);
        let previous = sha256(await canvas.screenshot({ timeout: 30000 }));
        let moving = false;
        for (let frame = 0; frame < 8; frame++) {
          await page.waitForTimeout(650);
          const current = sha256(await canvas.screenshot({ timeout: 30000 }));
          if (current !== previous) {
            moving = true;
            break;
          }
          previous = current;
        }
        assert.ok(moving,
          'Chromium Spine canvas did not change frames at ' + viewport.width + 'px. Browser errors: ' +
          errors.slice(0, 4).join(' | '));
        console.log('PASS: actual Chromium canvas moves at', viewport.width + 'px');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log('PASS: licensed export and real desktop/mobile Chromium playback completed');
} finally {
  if (indexed && !deleted) {
    try {
      const result = await call('delete-entry', { entryId: id });
      assert.equal(result.deleted, id);
      deleted = true;
      console.log('PASS: temporary E2E entry and all uploaded/exported files deleted');
    } catch (error) {
      console.error('Cleanup failed; entry remains hidden for recovery:', String(error));
      try {
        await call('update-entry-visibility', { entryId: id, hiddenFromPublicLibrary: true });
      } catch {}
      throw error;
    }
  }
}
