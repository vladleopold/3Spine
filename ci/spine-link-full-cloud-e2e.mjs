#!/usr/bin/env node
// Disposable real cloud E2E. Runs from the trusted public runner's main branch.
// Stages an official public-domain project, waits for licensed conversion,
// checks that the SITE serves a playable runtime, and deletes test assets.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const site='https://spine-link.vercel.app';
const id='licensed-e2e-'+new Date().toISOString().replace(/[:.]/g,'-');
const settings={owner:'vladleopold',repo:'spine',branch:'main',basePath:''};
const anonymousAccount={id:'anon_licensed_e2e_'+crypto.randomBytes(7).toString('hex'),fingerprint:'licensed-e2e'};
const sourceRoot='official/examples/spineboy';
const sourceFile='spineboy-ess.spine';
const imageFiles=fs.readdirSync(path.join(sourceRoot,'images')).filter(s=>/\.(png|jpe?g|webp)$/i.test(s));
const input=[
  {name:sourceFile,src:path.join(sourceRoot,sourceFile)},
  // Official example images require this attribution file during redistribution.
  {name:'license.txt',src:path.join(sourceRoot,'license.txt')},
  ...imageFiles.map(name=>({name:'images/'+name,src:path.join(sourceRoot,'images',name)})),
];
assert.equal(imageFiles.length>=30,true,'expected authentic official image folder');
let collection='',published=false,deleted=false;

async function call(action,body, collectionOverride='') {
  const requestBody=JSON.stringify({action,anonymousAccount,settings:{
    ...settings,...(collectionOverride?{basePath:collectionOverride}:{})},...body});
  // GitHub's per-user API quota can temporarily block the storage backend.
  // Honour the server-provided retryAfter once instead of failing a valid E2E.
  for(let attempt=0;attempt<2;attempt++){
    const response=await fetch(site+'/api/github-upload',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:requestBody,
      signal:AbortSignal.timeout(110000),
    });
    const text=await response.text();
    let data;try{data=JSON.parse(text)}catch{data={error:text.slice(0,300)}}
    if(response.status === 429 && attempt === 0){
      const retryAfter=Math.ceil(Number(data.retryAfter ?? response.headers.get('Retry-After') ?? 30));
      if(Number.isFinite(retryAfter) && retryAfter>0 && retryAfter<=1800){
        console.warn('Spine-Link storage API rate limited; retrying '+action+' after '+retryAfter+'s');
        await delay(retryAfter * 1000);
        continue;
      }
    }
    if(!response.ok || !data.ok) throw Error(action+' HTTP '+response.status+' '+JSON.stringify(data).slice(0,500));
    return data;
  }
  throw Error(action+' exhausted its single rate-limit retry');
}

async function stage(file) {
  const bytes=fs.readFileSync(file.src);
  const receipt=await call('stage-blob',{
    uploadId:id, entryId:id, uploadPath:id,
    path:id+'/'+file.name, contentBase64:bytes.toString('base64'),
  });
  assert.equal(receipt.bytes,bytes.length);
  assert.equal(receipt.sha256,crypto.createHash('sha256').update(bytes).digest('hex'));
  return {...receipt,name:file.name};
}

async function stageAll(files, concurrency=4) {
  const out=new Array(files.length);
  let next=0;
  await Promise.all(Array.from({length:concurrency},async()=>{
    while(next<files.length){
      const i=next++;
      out[i]=await stage(files[i]);
    }
  }));
  return out;
}
async function assertHttpAsset(asset) {
  assert.ok(asset && !asset.includes('..'));
  const response=await fetch(site+'/assets/'+collection+'/'+asset,{
    headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(60000),
  });
  assert.equal(response.status,200,'Missing asset '+asset);
  return response;
}

try {
  console.log('Start real .spine cloud E2E:',id,'image count',imageFiles.length);
  const receipts=await stageAll(input);
  collection=receipts[0].path.slice(0,receipts[0].path.lastIndexOf('/'));
  const basePath=collection.split('/')[0];
  assert.match(collection,/^library(?:_\d+)?\/licensed-e2e-[\w.-]+$/);
  const finalized=await call('background-finalize-fast',{
    uploadId:id, uploadPath:collection, uploadedAt:new Date().toISOString(),
    entry:{id,title:'Temporary licensed Spine-Link cloud E2E',
      sourceKind:'spine-project',projectFile:sourceFile,imagesRoot:'images',
      conversionStatus:'pending',hiddenFromPublicLibrary:true,
      files:input.map(x=>x.name)},
    stagedBlobs:receipts,stagedAssemblies:[],commitPrefix:'Licensed E2E'
  },basePath);
  assert.equal(finalized.indexed,true);
  published=true;
  console.log('Uploaded project: '+collection);
  const deadline=Date.now()+11*60*1000;
  let entry;
  while(Date.now()<deadline){
    const current=await call('get-entry',{entryId:id},basePath);
    entry=current.entry;
    const status=String(entry?.conversionStatus || 'missing');
    console.log('Licensed conversion status:',status);
    if(status==='ready')break;
    if(status==='failed')throw Error('Licensed editor failed: '+String(entry?.conversionError||'unknown'));
    if(status==='needs-editor')throw Error('Licensed CI not connected; project returned needs-editor');
    await delay(15000);
  }
  assert.equal(entry?.conversionStatus,'ready','Timed out waiting for 3Spine-core editor export');
  assert.match(entry.skeleton,/^export\/.+\.json$/);
  assert.match(entry.atlas,/^export\/.+\.atlas$/);
  assert.ok(Array.isArray(entry.textures)&&entry.textures.length,'missing exported texture pages');
  const skeleton=await (await assertHttpAsset(entry.skeleton)).json();
  assert.match(skeleton.skeleton.spine,/^4\.3\./);
  assert.ok(Object.keys(skeleton.animations||{}).length>0,'no playable animations');
  assert.ok(Array.isArray(entry.animations)&&entry.animations.length>0);
  const atlas=await (await assertHttpAsset(entry.atlas)).text();
  assert.ok(atlas.includes('.png'));
  for(const texture of entry.textures)await assertHttpAsset(texture);
  const page=await fetch(site+'/p/'+id+'?e2e='+Date.now(),{
    headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(60000)});
  const html=await page.text();
  assert.equal(page.status,200);
  assert.ok(html.includes('/assets/'),'work page missing playable assets');
  assert.ok(html.includes('spine') && html.includes('atlas'),'work page lacks Spine runtime configuration');
  assert.ok(!html.includes('Waiting for Spine Editor 4.3.26 export'));
  const configMatch=html.match(/<script type="application\/json" id="spine-preview-config">([\s\S]*?)<\/script>/);
  assert.ok(configMatch,'Page did not embed a playable Spine player configuration');
  const config=JSON.parse(configMatch[1]);
  assert.ok(config.sets?.length>0,'Player has no skeleton sets');
  assert.ok(config.sets.some(set=>set.animations?.length>0),'Player did not receive animation names');

  // Provenance: published source files must be byte-for-byte identical to
  // the originals before native Editor conversion. Do not silently rewrite
  // the .spine project or images on the upload path.
  const originalInputs=[input[0], input.find(file=>file.name.startsWith('images/'))].filter(Boolean);
  for(const original of originalInputs){
    const response=await assertHttpAsset(original.name);
    const published=Buffer.from(await response.arrayBuffer());
    const expected=fs.readFileSync(original.src);
    assert.equal(crypto.createHash('sha256').update(published).digest('hex'),
      crypto.createHash('sha256').update(expected).digest('hex'),
      'Original source bytes changed in storage: '+original.name);
  }
  console.log('PASS: original .spine source and image preserved byte-for-byte');

  // End-to-end WebGL check; HTML/asset presence alone cannot prove playback.
  const {chromium}=await import('playwright');
  const browser=await chromium.launch({
    headless:true,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage'],
  });
  try {
    const animation=entry.animations.find(n=>/^run$/i.test(n)) ||
      entry.animations.find(n=>/walk|run|idle/i.test(n)) || entry.animations[0];
    for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
      const page=await browser.newPage({viewport,isMobile:viewport.width<500,hasTouch:viewport.width<500});
      try{
        const errors=[];
        page.on('pageerror',error=>errors.push(String(error.message||error)));
        await page.goto(site+'/p/'+id+'?animation='+encodeURIComponent(animation),
          {waitUntil:'domcontentloaded',timeout:90000});
        const canvas=page.locator('#player canvas').first();
        await canvas.waitFor({state:'visible',timeout:90000});
        await page.waitForFunction(()=>{
          const c=document.querySelector('#player canvas');
          return c && c.width>50 && c.height>50;
        },null,{timeout:90000});
        await page.waitForTimeout(1200);
        const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
        let previous=digest(await canvas.screenshot({timeout:30000}));
        let moving=false;
        for(let i=0;i<8;i++){
          await page.waitForTimeout(650);
          const current=digest(await canvas.screenshot({timeout:30000}));
          if(current!==previous){moving=true;break;}
          previous=current;
        }
        assert.ok(moving,'Chromium Spine canvas did not change frames at '+viewport.width+
          'px. Browser errors: '+errors.slice(0,4).join(' | '));
        console.log('PASS: actual Chromium WebGL player renders changing frames for',
          animation, 'at', viewport.width+'px');
      }finally{
        await page.close();
      }
    }
  }finally{await browser.close();}
  console.log('PASS: real .spine -> licensed Ubuntu CI -> JSON, atlas, PNG -> live page; animations',entry.animations.length);
}finally{
  if(published && collection && !deleted){
    const basePath=collection.split('/')[0];
    try{
      const result=await call('delete-entry',{entryId:id,collectionBasePath:basePath},basePath);
      assert.equal(result.deleted,id);
      assert.equal(result.filesDeleted,true);
      deleted=true;
      console.log('PASS: temporary E2E page, images and runtime export deleted');
    }catch(error){
      console.error('Cleanup issue:',String(error));
      try{await call('update-entry-visibility',{entryId:id,hiddenFromPublicLibrary:true},basePath)}
      catch{}
      throw error;
    }
  }
}
