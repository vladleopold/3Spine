import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/psd2json-runtime-acceptance.yml', 'utf8');
const converter = fs.readFileSync('ci/psd2json-to-spine.py', 'utf8');

test('PSD2JSON acceptance downloads a public archive and runs the converter on Ubuntu', () => {
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  assert.match(workflow, /psd2json_url:/);
  assert.match(workflow, /--proto-redir =https/);
  assert.match(workflow, /--max-redirs 5/);
  assert.match(workflow, /url_effective/);
  assert.match(workflow, /Final redirected URL must remain on an approved GitHub host/);
  assert.match(workflow, /raw\.githubusercontent\.com/);
  assert.match(workflow, /release-assets\.githubusercontent\.com/);
  assert.match(workflow, /github\.com.*raw\.githubusercontent\.com.*objects\.githubusercontent\.com.*release-assets\.githubusercontent\.com.*githubusercontent\.com/s);
  assert.match(workflow, /python3 ci\/psd2json-to-spine\.py/);
  assert.match(workflow, /node ci\/spine-runtime-zip-check\.mjs/);
  assert.match(workflow, /name: Prepare committed sample PSD2JSON fixture\n        if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.sample_fixture == true\)/);
  assert.match(workflow, /name: Convert PSD2JSON with live public Planner and Generator\n        if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /name: Import converted ZIP and evaluate animation poses in Spine Runtime\n        if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /name: Download public PSD2JSON archive\n        if: github\.event_name == 'workflow_dispatch' && inputs\.sample_fixture != true/);
  assert.doesNotMatch(workflow, /name: Prepare committed PSD2JSON sample fixture/);
  assert.match(workflow, /contents: write/);
  assert.doesNotMatch(workflow, /runs-on: self-hosted|3Spine-core|SOURCE_REPO_TOKEN/);
});

test('PSD2JSON converter validates layers and calls the live Planner and Generator', () => {
  assert.match(converter, /psd2json_names/);
  assert.match(converter, /layers_manifest\.json/);
  assert.match(converter, /sourceLayers/);
  assert.match(converter, /sourceFileName/);
  assert.match(converter, /sourceName/);
  assert.match(converter, /sourceIndex/);
  assert.match(converter, /spine-plan-api\.spine-animator-f8692224\.workers\.dev\/api\/plan-async/);
  assert.match(converter, /spine-plan-api\.spine-animator-f8692224\.workers\.dev\/api\/plan-status/);
  assert.match(converter, /def request_plan\(/);
  assert.match(converter, /status == "complete"/);
  assert.match(converter, /status == "failed"/);
  assert.match(converter, /Do not create any animation tracks with property opacity/i);
  assert.match(converter, /animate visible non-background layers using x, y, rotation, scaleX, and scaleY/i);
  assert.match(converter, /time\.monotonic\(\) \+ 590/);
  assert.doesNotMatch(converter, /spine-studio\.spine-animator-f8692224\.workers\.dev\/api\/plan/);
  assert.match(converter, /spine-generator\.spine-animator-f8692224\.workers\.dev\/api\/build/);
  assert.match(converter, /timeout=45/);
  assert.match(converter, /timeout=60/);
  assert.match(converter, /retryable = \{429, 500, 502, 503, 504\}/);
  assert.match(converter, /range\(4\)/);
  assert.match(converter, /startswith\(b"PK\\x03\\x04"\)/);
  assert.match(workflow, /SPINE_ZIP_DIR/);
  assert.match(workflow, /generated-spine\.zip/);
});

test('Spine Runtime samples intermediate animation poses instead of only the returned-to-rest endpoint', () => {
  const runtimeChecker = fs.readFileSync('ci/spine-runtime-zip-check.mjs', 'utf8');
  assert.match(runtimeChecker, /\[0\.25,\s*0\.5,\s*0\.75,\s*0\.9\]/);
  assert.match(runtimeChecker, /evaluatePose\(R, data, animation\.name, duration \* fraction\)/);
  assert.match(runtimeChecker, /sampledPoses\.some\(pose => pose !== start\)/);
});


test('Spine Runtime acceptance validates the complete source-layer inventory embedded in the ZIP', () => {
  const runtimeChecker = fs.readFileSync('ci/spine-runtime-zip-check.mjs', 'utf8');
  assert.match(runtimeChecker, /source-layer-inventory\.json/);
  assert.match(runtimeChecker, /sourceInventory\.layerCount/);
  assert.match(runtimeChecker, /sourceIndex/);
  assert.match(runtimeChecker, /excludedReason/);
  assert.match(runtimeChecker, /exportId/);
  assert.match(runtimeChecker, /sourceLayerInventory/);
  assert.doesNotMatch(runtimeChecker, /\\n\\s+layerCount/, 'runtime report must contain real line breaks, not escaped literal sequences');
});

test('flattened PSD opacity stays in source inventory but Planner receives neutral opacity', () => {
  assert.match(converter, /source_layer_inventory = build_source_layer_inventory\(metadata\.get\("layers"\)\)/);
  assert.match(converter, /"opacity": layer\.get\("opacity", 255\)/);
  assert.match(converter, /"opacity": 1\.0/);
  assert.match(converter, /flattenOpacity=true/);
});

test('Planner prompt explicitly requires a playable animation clip with transform motion', () => {
  assert.match(converter, /Create at least one playable animation clip named main-anim/i);
  assert.match(converter, /duration of 3 seconds/i);
  assert.match(converter, /animate visible non-background layers using x, y, rotation, scaleX, and scaleY/i);
});


test('sample PSD fixture can be selected for manual acceptance without original-source guards', () => {
  assert.match(workflow, /sample_fixture:/);
  assert.match(workflow, /Prepare committed sample PSD2JSON fixture/);
    assert.ok(workflow.includes('fixtures/psd2json-sample-package.zip.b64'));
  assert.match(workflow, /base64 --decode/);
  assert.doesNotMatch(workflow, /--expected-source-file total\\.psd/);
  assert.doesNotMatch(workflow, /--expected-canvas 1050x677/);
  assert.match(converter, /--expected-source-file/);
  assert.match(converter, /--expected-canvas/);
  assert.match(converter, /Source PSD filename mismatch/);
  assert.match(converter, /Source PSD canvas mismatch/);
});


test('manual dispatch can download the validated ZIP directly from the public source Release', () => {
  assert.match(workflow, /release_tag:/);
  assert.match(workflow, /gh release download/);
  assert.match(workflow, /SpineAnimator\/spine-web-source/);
  assert.match(workflow, /total_win_layers\.zip/);
  assert.match(workflow, /RELEASE_TAG/);
});


test('Spine 4.3 WebGL player acceptance captures rendered frames in headless Chromium', () => {
  assert.match(workflow, /@esotericsoftware\/spine-player@4\.3\.16/);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.match(workflow, /node ci\/spine-webgl-render-check\.mjs/);
  assert.match(workflow, /render-evidence/);
  assert.match(workflow, /pull_request:[\s\S]*?'ci\/spine-webgl-render-check\.mjs'/);
  const renderer = fs.readFileSync('ci/spine-webgl-render-check.mjs', 'utf8');
  assert.match(renderer, /@esotericsoftware\/spine-player/);
  assert.match(renderer, /chromium\.launch/);
  assert.match(renderer, /page\.screenshot/);
  assert.match(renderer, /main-anim/);
  assert.match(renderer, /renderedFrameCount/);
  assert.match(renderer, /path\.join\(assets, page\)/);
  assert.match(renderer, /WebGL/);
  assert.ok(renderer.includes("pathname === '/'"));
  assert.ok(!renderer.includes('page.setContent('), 'the browser must load a served page instead of navigating to a missing root');
});


test('public Run #138 fixture publishes a pinned release asset for cross-repository native handoff', () => {
  assert.match(workflow, /contents: write/);
  assert.match(workflow, /name: Publish pinned native handoff package/);
  assert.match(workflow, /softprops\/action-gh-release@v2/);
  assert.match(workflow, /psd2json-run138-native-input/);
  assert.match(workflow, /generated-spine\.zip/);
  assert.match(workflow, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/feat\/isolated-psd2json-runtime-main-20261224/);
});


test('push on the trusted source branch runs conversion and publishes the native package', () => {
  assert.match(workflow, /name: Prepare committed sample PSD2JSON fixture\n        if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| \(github\.event_name == 'workflow_dispatch' && inputs\.sample_fixture == true\)/);
  assert.match(workflow, /name: Convert PSD2JSON with live public Planner and Generator\n        if: github\.event_name == 'push' \|\| github\.event_name == 'pull_request' \|\| github\.event_name == 'workflow_dispatch'/);
  assert.match(workflow, /name: Publish pinned native handoff package\n        if: github\.event_name == 'push'/);
});
