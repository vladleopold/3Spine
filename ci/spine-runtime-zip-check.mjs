#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { validateSourceLayerMapping } from './source-layer-mapping.mjs';

const root = path.resolve(process.env.SPINE_ZIP_DIR || 'spine-package');
const runtimePath = path.resolve('node_modules/@esotericsoftware/spine-core/dist/index.js');
const reportPath = path.resolve('artifacts/runtime-report.json');

function isSafeArchivePath(name) {
  if (typeof name !== 'string' || !name || name.includes(String.fromCharCode(92)) || name.startsWith('/')) return false;
  const parts = name.split('/');
  return parts.every(part => part && part !== '.' && part !== '..');
}

function readRequired(name) {
  assert.ok(isSafeArchivePath(name), 'unsafe archive path: ' + name);
  const file = path.resolve(root, name);
  assert.ok(file.startsWith(root + path.sep), 'archive path escaped extraction root');
  assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), 'missing archive member: ' + name);
  return fs.readFileSync(file);
}

function poseSignature(skeleton) {
  return JSON.stringify({
    bones: skeleton.bones.map(bone => [
      bone.appliedPose.worldX, bone.appliedPose.worldY,
      bone.appliedPose.a, bone.appliedPose.b, bone.appliedPose.c, bone.appliedPose.d,
    ]),
    slots: skeleton.slots.map(slot => [
      slot.data.name,
      slot.pose.attachment?.name || null,
      slot.pose.color.r, slot.pose.color.g, slot.pose.color.b, slot.pose.color.a,
    ]),
    drawOrder: skeleton.drawOrder.appliedPose.map(slot => slot.data.name),
  });
}

function evaluatePose(R, data, animationName, time) {
  const skeleton = new R.Skeleton(data);
  const state = new R.AnimationState(new R.AnimationStateData(data));
  state.setAnimation(0, animationName, false);
  if (time > 0) state.update(time);
  state.apply(skeleton);
  skeleton.updateWorldTransform(R.Physics.update);
  return poseSignature(skeleton);
}

async function main() {
  assert.ok(fs.existsSync(runtimePath), 'pinned @esotericsoftware/spine-core runtime is not installed');
  const sourceInventory = JSON.parse(readRequired('source-layer-inventory.json').toString('utf8'));
  assert.equal(sourceInventory.schemaVersion, 1, 'unsupported source inventory schema');
  assert.ok(Array.isArray(sourceInventory.layers), 'source inventory layers must be an array');
  assert.equal(sourceInventory.layerCount, sourceInventory.layers.length, 'source inventory layer count mismatch');
  const sourceIds = new Set();
  const exportIds = new Set();
  let exportedLayerCount = 0;
  let excludedLayerCount = 0;
  sourceInventory.layers.forEach((layer, index) => {
    assert.equal(layer.sourceIndex, index, 'source layer indices must be contiguous and ordered');
    assert.equal(layer.id, 'source-layer-' + index, 'source layer IDs must be stable and unique');
    assert.ok(!sourceIds.has(layer.id), 'duplicate source layer ID: ' + layer.id);
    sourceIds.add(layer.id);
    assert.equal(typeof layer.sourceName, 'string', 'source layer name must be preserved');
    assert.equal(typeof layer.exported, 'boolean', 'source layer export state must be explicit');
    if (layer.exported) {
      exportedLayerCount += 1;
      assert.equal(typeof layer.exportId, 'string', 'exported source layer must have a generated export ID');
      assert.ok(layer.exportId.length > 0 && !exportIds.has(layer.exportId), 'generated export IDs must be unique and non-empty');
      exportIds.add(layer.exportId);
      assert.equal(layer.excludedReason, null, 'exported source layer cannot have an exclusion reason');
    } else {
      excludedLayerCount += 1;
      assert.equal(layer.exportId, null, 'excluded source layer cannot map to a generated layer');
      assert.equal(typeof layer.excludedReason, 'string', 'excluded source layer must explain why it was excluded');
    }
  });
  assert.equal(sourceInventory.exportedLayerCount, exportedLayerCount, 'exported source layer count mismatch');
  assert.equal(sourceInventory.excludedLayerCount, excludedLayerCount, 'excluded source layer count mismatch');

  const skeleton = JSON.parse(readRequired('skeleton.json').toString('utf8'));
  const atlasText = readRequired('skeleton.atlas').toString('utf8');
  const sourceMap = JSON.parse(readRequired('source-layer-map.json').toString('utf8'));
  const sourceLayerMapping = validateSourceLayerMapping({
    inventory: sourceInventory,
    sourceMap,
    skeleton,
    atlasText,
    fileExists: name => {
      if (!isSafeArchivePath(name)) return false;
      const file = path.resolve(root, name);
      return file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile();
    },
  });
  const R = await import(pathToFileURL(runtimePath).href);
  const atlas = new R.TextureAtlas(atlasText);

  assert.ok(atlas.pages.length > 0, 'atlas contains no texture pages');
  const texturePages = [];
  for (const page of atlas.pages) {
    assert.ok(isSafeArchivePath(page.name), 'unsafe atlas texture path: ' + page.name);
    const bytes = readRequired(page.name);
    assert.ok(bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])),
      'atlas page is not a PNG: ' + page.name);
    page.setTexture({
      setFilters() {},
      setWraps() {},
      getImage() { return { width: page.width || 4096, height: page.height || 4096 }; },
      dispose() {},
    });
    texturePages.push({ name: page.name, bytes: bytes.length });
  }

  assert.equal(skeleton.skeleton?.spine, '4.3.26', 'generated skeleton must target Spine 4.3.26');
  const data = new R.SkeletonJson(new R.AtlasAttachmentLoader(atlas)).readSkeletonData(skeleton);
  const animationNames = data.animations.map(animation => animation.name);
  assert.ok(animationNames.length > 0, 'skeleton has no animations');
  assert.ok(data.bones.length > 0, 'skeleton has no bones');
  assert.ok(data.slots.length > 0, 'skeleton has no slots');

  const movingAnimations = [];
  for (const animation of data.animations) {
    const duration = Number(animation.duration || 0);
    if (!(duration > 0)) continue;
    const start = evaluatePose(R, data, animation.name, 0);
    const sampleFractions = [0.25, 0.5, 0.75, 0.9];
    const sampledPoses = sampleFractions.map(fraction =>
      evaluatePose(R, data, animation.name, duration * fraction));
    if (sampledPoses.some(pose => pose !== start)) movingAnimations.push(animation.name);
  }
  assert.ok(movingAnimations.length > 0,
    'runtime loaded animation tracks but no animation changed the evaluated skeleton pose');

  let manifest = null;
  if (fs.existsSync(path.join(root, 'manifest.json'))) {
    manifest = JSON.parse(readRequired('manifest.json').toString('utf8'));
  }
  const report = {
    status: 'passed',
    runtime: '@esotericsoftware/spine-core@4.3.16',
    skeletonSpineVersion: skeleton.skeleton?.spine || null,
    bones: data.bones.length,
    slots: data.slots.length,
    animations: animationNames,
    movingAnimations,
    atlasPages: texturePages,
    sourceLayerInventory: {
      layerCount: sourceInventory.layerCount,
      exportedLayerCount,
      excludedLayerCount,
      sourceFileName: sourceInventory.sourceFileName || null,
    },
    sourceLayerMapping,
    manifestRenderEvidence: manifest?.renderEvidence?.status || null,
    note: 'Spine Runtime parse and pose validation only; this is not Spine Editor GUI rendering.',
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + String.fromCharCode(10));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
