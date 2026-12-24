import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSourceLayerMapping } from '../source-layer-mapping.mjs';

function fixture() {
  const layers = [
    {id:'source-layer-0',sourceName:'Background',sourceIndex:0,sourceRecordId:null,kind:'raster',visible:true,opacity:255,depth:0,groupPath:[],selected:false,exported:true,exportId:'source-layer-0',excludedReason:null,bounds:[0,0,4,4]},
    {id:'source-layer-1',sourceName:'Empty',sourceIndex:1,sourceRecordId:null,kind:'raster',visible:true,opacity:255,depth:1,groupPath:[],selected:false,exported:false,exportId:null,excludedReason:'empty-layer',bounds:null},
  ];
  return {
    inventory: {schemaVersion:1,layerCount:2,exportedLayerCount:1,excludedLayerCount:1,layers},
    sourceMap: {version:1,sourceLayers:[{...layers[0],opacity:1,bounds:{x:0,y:0,width:4,height:4}}]},
    skeleton: {skins:[{name:'default',attachments:{slot0:{slot0:{type:'region',path:'source-layer-0'}}}}]},
    atlasText: 'images/source-layer-0.png\nsize: 4, 4\nformat: RGBA8888\nfilter: Linear, Linear\nrepeat: none\npma: false\nsource-layer-0\n  bounds: 0, 0, 4, 4\n',
    files: new Set(['images/source-layer-0.png']),
  };
}

test('accepts exact inventory-to-map-to-attachment-to-atlas-to-PNG correspondence', () => {
  const f = fixture();
  const result = validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)});
  assert.deepEqual(result, {sourceLayerCount:2,exportedLayerCount:1,excludedLayerCount:1,mappedAttachmentCount:1,atlasRegionCount:1,pngCount:1});
});

test('rejects an exported source layer without a Spine region attachment', () => {
  const f = fixture();
  f.skeleton.skins[0].attachments.slot0 = {};
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /no Spine region attachment/);
});

test('rejects an exported source layer without its atlas region', () => {
  const f = fixture();
  f.atlasText = '';
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /missing atlas region/);
});

test('rejects an exported source layer without its PNG page', () => {
  const f = fixture();
  f.files.clear();
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /missing PNG page/);
});

test('rejects excluded layers that leak into generated Spine attachments', () => {
  const f = fixture();
  f.skeleton.skins[0].attachments.slot1 = {slot1:{type:'region',path:'source-layer-1'}};
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /excluded source layer/);
});

test('rejects inventory and source map drift', () => {
  const f = fixture();
  f.sourceMap.sourceLayers[0] = {...f.sourceMap.sourceLayers[0], sourceName:'Renamed'};
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /inventory and source-layer-map differ/);
});


test('accepts flattened PNG opacity and equivalent normalized bounds without losing raw inventory values', () => {
  const f = fixture();
  assert.equal(f.inventory.layers[0].opacity, 255);
  assert.equal(f.sourceMap.sourceLayers[0].opacity, 1);
  const result = validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)});
  assert.equal(result.mappedAttachmentCount, 1);
});

test('rejects source-map bounds that do not match the source inventory', () => {
  const f = fixture();
  f.sourceMap.sourceLayers[0].bounds = {x:0,y:0,width:3,height:4};
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /inventory and source-layer-map differ/);
});

test('rejects non-neutral source-map opacity when source alpha is already flattened', () => {
  const f = fixture();
  f.sourceMap.sourceLayers[0].opacity = 255;
  assert.throws(() => validateSourceLayerMapping({...f, fileExists: name => f.files.has(name)}), /inventory and source-layer-map differ/);
});

test('Studio canary retries transient Planner and Generator failures', async () => {
  const fs = await import('node:fs');
  const workflow = fs.readFileSync('.github/workflows/diagnose-studio-plan.yml', 'utf8');
  assert.match(workflow, /for \(let attempt = 0; attempt < 4; attempt\+\+\)/);
  assert.match(workflow, /status === 429 \|\| \(status >= 500 && status <= 599\)/);
  assert.match(workflow, /AbortSignal\.timeout\(25000\)/);
  assert.match(workflow, /await new Promise\(resolve => setTimeout\(resolve, delay\)\)/);
  assert.match(workflow, /api\/plan-async/);
  assert.match(workflow, /api\/plan-status/);
  assert.match(workflow, /status === 'complete'/);
  assert.match(workflow, /Date\.now\(\) \+ 590000/);
});
