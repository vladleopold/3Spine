#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const root = path.resolve(process.env.SPINE_ZIP_DIR || 'spine-package');
const out = path.resolve('artifacts/render-evidence');
const assets = path.join(out, 'assets');
fs.mkdirSync(assets, { recursive: true });
for (const name of ['skeleton.json', 'skeleton.atlas']) {
  if (!fs.existsSync(path.join(root, name))) throw new Error('Missing Spine asset: ' + name);
  fs.copyFileSync(path.join(root, name), path.join(assets, name));
}
const atlas = fs.readFileSync(path.join(assets, 'skeleton.atlas'), 'utf8');
const pages = [...atlas.matchAll(/^([^\r\n]+\.png)\s*$/gm)].map(match => match[1]);
if (!pages.length) throw new Error('Atlas has no PNG page');
for (const page of new Set(pages)) {
  const source = path.join(root, page);
  if (!fs.existsSync(source)) throw new Error('Missing atlas page: ' + page);
  const target = path.join(assets, page);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
}

const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  let file;
  if (pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/player.css"></head><body style="margin:0;background:#222"><div id="player-container" style="width:960px;height:720px"></div><script src="/player.js"></script></body></html>');
    return;
  }
  if (pathname.startsWith('/assets/')) {
    file = path.resolve(assets, '.' + pathname.slice('/assets'.length));
    if (!file.startsWith(assets + path.sep)) file = null;
  }
  else if (pathname === '/player.js') file = path.resolve('node_modules/@esotericsoftware/spine-player/dist/iife/spine-player.js');
  else if (pathname === '/player.css') file = path.resolve('node_modules/@esotericsoftware/spine-player/dist/spine-player.css');
  if (!file || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.json') ? 'application/json' : file.endsWith('.atlas') ? 'text/plain' : 'image/png');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('http://127.0.0.1:' + address.port + '/', { waitUntil: 'load' });
  await page.evaluate(() => {
    window.__spineReady = false;
    window.__spineFailure = null;
    new spine.SpinePlayer('player-container', {
      skeleton: '/assets/skeleton.json',
      atlas: '/assets/skeleton.atlas',
      animation: 'main-anim',
      showControls: false,
      backgroundColor: '#222222',
      success: () => { window.__spineReady = true; },
      error: error => { window.__spineFailure = String(error); },
    });
  });
  await page.waitForFunction(() => window.__spineReady || window.__spineFailure, { timeout: 30000 });
  const failure = await page.evaluate(() => window.__spineFailure);
  if (failure) throw new Error('Spine Web Player failed: ' + failure);
  await page.waitForTimeout(1200);
  const canvas = page.locator('#player-container canvas').first();
  await canvas.waitFor({ state: 'visible', timeout: 10000 });
  const dimensions = await canvas.evaluate(el => ({ width: el.width, height: el.height, webgl: !!(el.getContext('webgl2') || el.getContext('webgl')) }));
  if (!dimensions.webgl || dimensions.width < 2 || dimensions.height < 2) throw new Error('Spine Player canvas has no active WebGL context: ' + JSON.stringify(dimensions));
  const frames = [];
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(350);
    const target = path.join(out, 'frame-' + i + '.png');
    await page.screenshot({ path: target });
    const bytes = fs.readFileSync(target);
    if (bytes.length < 1000) throw new Error('Rendered screenshot is unexpectedly small');
    frames.push({ file: path.basename(target), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  if (new Set(frames.map(frame => frame.sha256)).size < 2) throw new Error('Rendered frames did not change during playback');
  if (errors.length) throw new Error('Browser reported errors: ' + errors.join(' | '));
  const report = {
    status: 'passed',
    renderer: '@esotericsoftware/spine-player@4.3.16',
    browser: 'Chromium headless',
    graphics: 'WebGL',
    animation: 'main-anim',
    canvas: dimensions,
    renderedFrameCount: frames.length,
    frames,
    note: 'Headless WebGL rendering evidence; not a Spine Editor GUI session or native .spine project proof.',
  };
  fs.writeFileSync(path.join(out, 'render-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
