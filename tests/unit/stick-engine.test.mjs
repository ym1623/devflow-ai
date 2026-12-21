/**
 * T-34: consistency between the stick-figure skill references, the Python
 * engine and the TypeScript planner rules. Real-engine cases run when a
 * Python with Pillow is available (local .tools venv or system python) and
 * skip cleanly in a bare CI runner.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXPRESSIONS, extractLabels, SCENE_DEFAULTS, SCENE_ELEMENT_ANIMATIONS, SCENES } from '../../backend/src/illustration.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engineDir = path.join(root, 'backend', 'engines');
const illustrationScript = path.join(engineDir, 'stick_illustration.py');
const animateScript = path.join(engineDir, 'stick_animate.py');
const skillDir = path.join(root, 'backend', 'skills', 'stick-illustrations');
const tmpRoots = [];

const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};

after(() => {
  for (const dir of tmpRoots) {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

const sha256 = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const pythonCandidates = () => {
  const list = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  return [...new Set(list)];
};

const findPython = () => {
  for (const candidate of pythonCandidates()) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL; print("ok")'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};

const python = findPython();
const skipPython = python ? false : 'needs Python + Pillow (run scripts/setup-tools)';

const parseEngineMeta = () => {
  const source = fs.readFileSync(illustrationScript, 'utf8');
  const block = source.match(/SCENE_META = \{[\s\S]*?\n\}/);
  assert.ok(block, 'SCENE_META exists in the engine');
  const meta = {};
  for (const match of block[0].matchAll(/"([a-z]+)": \("([^"]+)", (\[[^\]]*\])\)/g)) {
    meta[match[1]] = { name: match[2], defaults: JSON.parse(match[3]) };
  }
  return meta;
};

test('TS planner rules and Python scene metadata agree', () => {
  const meta = parseEngineMeta();
  assert.deepEqual(Object.keys(meta).sort(), SCENES.map((scene) => scene.id).sort());
  assert.equal(SCENES.length, 20);
  assert.deepEqual(SCENE_DEFAULTS, Object.fromEntries(Object.entries(meta).map(([id, item]) => [id, item.defaults])));
  for (const scene of SCENES) {
    assert.equal(scene.name, meta[scene.id].name, `${scene.id} name matches the engine`);
    for (const label of meta[scene.id].defaults) {
      assert.ok(label.length >= 2 && label.length <= 8, `${scene.id} default label "${label}" is 2-8 chars`);
    }
    // extractLabels with no source text falls back to the exact scene defaults
    assert.deepEqual(extractLabels('', scene.id), meta[scene.id].defaults, `${scene.id} defaults round-trip`);
  }
  const source = fs.readFileSync(illustrationScript, 'utf8');
  const engineExpressions = JSON.parse(source.match(/EXPRESSIONS = (\[[^\]]*\])/)[1]);
  assert.deepEqual([...EXPRESSIONS], engineExpressions);
});

test('skill references use real repository paths and the 36-frame cycle', () => {
  const docs = [
    path.join(skillDir, 'SKILL.md'),
    ...fs.readdirSync(path.join(skillDir, 'references')).map((name) => path.join(skillDir, 'references', name)),
  ];
  for (const file of docs) {
    const text = fs.readFileSync(file, 'utf8');
    const name = path.relative(root, file);
    assert.ok(!/(?<!\.)tools[\\/]stick_illustration\.py/.test(text), `${name} must not reference the old tools/ path`);
    assert.ok(!/(?<!\.)tools[\\/]stick_animate\.py/.test(text), `${name} must not reference the old tools/ path`);
    assert.ok(!/(?<!\.)tools[\\/]pyenv/.test(text), `${name} must not reference the old tools/pyenv path`);
    assert.ok(!/--frames 24\b/.test(text), `${name} must not advertise 24-frame strips`);
  }
  const engineDoc = fs.readFileSync(path.join(skillDir, 'references', 'engine.md'), 'utf8');
  assert.match(engineDoc, /backend\/engines\/stick_illustration\.py/);
  assert.match(engineDoc, /backend\/engines\/stick_animate\.py/);
  assert.match(engineDoc, /--frames 36/);
  assert.match(engineDoc, /36 张画、3 秒循环/);
  assert.match(engineDoc, /--check/);
  assert.ok(fs.existsSync(illustrationScript));
  assert.ok(fs.existsSync(animateScript));

  const metaphor = fs.readFileSync(path.join(skillDir, 'references', 'metaphor-library.md'), 'utf8');
  const meta = parseEngineMeta();
  for (const scene of SCENES) {
    const row = metaphor.split('\n').find((line) => line.startsWith(`| \`${scene.id}\` |`));
    assert.ok(row, `metaphor library documents ${scene.id}`);
    assert.ok(row.endsWith(`| ${meta[scene.id].defaults.join(' / ')} |`), `${scene.id} default labels match the engine`);
  }
  const sceneSection = engineDoc.slice(
    engineDoc.indexOf('## 场景 id'),
    engineDoc.indexOf('## 尺寸与版式'),
  );
  const engineTableIds = [...sceneSection.matchAll(/^\| `([a-z]+)` \|/gm)].map((match) => match[1]);
  assert.deepEqual(engineTableIds.sort(), SCENES.map((scene) => scene.id).sort());
});

test('stick_illustration.py --check returns ok:true with 20 valid scenes', { skip: skipPython, timeout: 120_000 }, () => {
  const result = spawnSync(python, [illustrationScript, '--check'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(result.status, 0, `check failed:\n${result.stdout}\n${result.stderr}`);
  const payload = JSON.parse(result.stdout.trim());
  assert.equal(payload.ok, true);
  assert.equal(payload.scenes, 20);
  assert.equal(payload.motionFrames, 36);
  assert.equal(Object.keys(payload.sceneMeta).length, 20);
  for (const [name, value] of Object.entries(payload.checks)) {
    assert.equal(value, true, `check ${name} is true`);
  }
  assert.equal(payload.checks.layers, true);
  assert.equal(payload.checks.elements, true);
  assert.deepEqual(payload.issues, []);
  assert.ok(payload.font.path, 'a CJK font is resolved for annotations');
});

test('TS scene element animation map covers all 20 scenes', () => {
  assert.deepEqual(Object.keys(SCENE_ELEMENT_ANIMATIONS).sort(), SCENES.map((scene) => scene.id).sort());
  const allowed = new Set([
    'none', 'fade', 'slide-up', 'slide-left', 'slide-right', 'scale-in', 'wipe',
    'typewriter', 'highlight', 'underline', 'pulse', 'count-up', 'progress',
    'arrow-draw', 'path-draw', 'stamp',
  ]);
  for (const scene of SCENES) {
    const entries = SCENE_ELEMENT_ANIMATIONS[scene.id];
    assert.ok(entries && Object.keys(entries).length >= 1, `${scene.id} maps at least one element animation`);
    for (const animation of Object.values(entries)) assert.ok(allowed.has(animation), `${scene.id} animation ${animation}`);
  }
});

test('every hand-drawn scene exposes at least two non-character element layers', { skip: skipPython, timeout: 240_000 }, () => {
  const dir = makeTmp('devflow-stick-layers-');
  const items = SCENES.map((scene, index) => ({
    scene: scene.id,
    out: path.join(dir, `layers-${String(index + 1).padStart(2, '0')}-${scene.id}.png`),
    width: 270,
    height: 480,
    seed: index + 1,
    labels: ['测试', '配图'],
    layers: true,
  }));
  const specFile = path.join(dir, 'layers-spec.json');
  fs.writeFileSync(specFile, JSON.stringify({ items }), 'utf8');
  const result = spawnSync(python, [illustrationScript, '--spec', specFile], {
    cwd: root,
    encoding: 'utf8',
    timeout: 200_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(result.status, 0, `layers render failed: ${result.stderr}`);
  for (const item of items) {
    assert.ok(fs.existsSync(item.out), `${item.scene} full composite exists`);
    const manifestFile = `${item.out}.elements.json`;
    assert.ok(fs.existsSync(manifestFile), `${item.scene} writes elements.json`);
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
    assert.equal(manifest.version, 1);
    assert.equal(manifest.scene, item.scene);
    const outDir = path.dirname(item.out);
    const layersDir = path.join(outDir, `${path.basename(item.out)}.layers`);
    assert.ok(fs.existsSync(path.join(layersDir, manifest.base.file)), `${item.scene} base layer exists`);
    const nonCharacter = manifest.elements.filter((element) => element.kind !== 'character');
    assert.ok(nonCharacter.length >= 2, `${item.scene} exposes >=2 non-character element layers`);
    assert.ok(manifest.elements.some((element) => element.kind === 'character'), `${item.scene} exposes character layer`);
    for (const element of manifest.elements) {
      const file = path.join(layersDir, element.file);
      assert.ok(fs.existsSync(file), `${item.scene} ${element.id} layer exists`);
      assert.ok(fs.statSync(file).size > 0, `${item.scene} ${element.id} layer is non-empty`);
      assert.ok(element.w > 0 && element.h > 0);
      assert.ok(element.x >= 0 && element.y >= 0 && element.x + element.w <= 270 && element.y + element.h <= 480,
        `${item.scene} ${element.id} bbox within canvas`);
    }
  }

  // Determinism: same scene/seed/labels/size renders identical layer manifests and pixel layers.
  const detDir = makeTmp('devflow-stick-layers-det-');
  const detItems = [
    { scene: 'bulb', out: path.join(detDir, 'a.png'), width: 180, height: 320, seed: 3, labels: ['想法', '一句话'], layers: true },
    { scene: 'bulb', out: path.join(detDir, 'b.png'), width: 180, height: 320, seed: 3, labels: ['想法', '一句话'], layers: true },
  ];
  const detSpec = path.join(detDir, 'spec.json');
  fs.writeFileSync(detSpec, JSON.stringify({ items: detItems }), 'utf8');
  const det = spawnSync(python, [illustrationScript, '--spec', detSpec], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(det.status, 0, det.stderr);
  assert.equal(sha256(detItems[0].out), sha256(detItems[1].out), 'composite is deterministic');
  assert.equal(
    sha256(path.join(detDir, 'a.png.layers', 'base.png')),
    sha256(path.join(detDir, 'b.png.layers', 'base.png')),
    'base layer is deterministic',
  );
  const manifestA = JSON.parse(fs.readFileSync(`${detItems[0].out}.elements.json`, 'utf8'));
  const manifestB = JSON.parse(fs.readFileSync(`${detItems[1].out}.elements.json`, 'utf8'));
  assert.deepEqual(manifestA, manifestB, 'layer manifests are deterministic');
});

test('all 20 scenes render through --spec and echo their scene id', { skip: skipPython, timeout: 180_000 }, () => {
  const dir = makeTmp('devflow-stick-scenes-');
  const items = SCENES.map((scene, index) => ({
    scene: scene.id,
    out: path.join(dir, `${String(index + 1).padStart(2, '0')}-${scene.id}.png`),
    width: 270,
    height: 480,
    seed: index + 1,
    labels: scene.id === 'pit' ? ['大坑', '绕开'] : ['测试', '配图'],
  }));
  const specFile = path.join(dir, 'spec.json');
  fs.writeFileSync(specFile, JSON.stringify({ items }), 'utf8');
  const result = spawnSync(python, [illustrationScript, '--spec', specFile], {
    cwd: root,
    encoding: 'utf8',
    timeout: 150_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(result.status, 0, `spec render failed: ${result.stderr}`);
  const payload = JSON.parse(result.stdout.trim());
  assert.equal(payload.ok, true);
  assert.equal(payload.items.length, 20);
  for (let index = 0; index < items.length; index++) {
    assert.equal(payload.items[index].scene, items[index].scene);
    const file = items[index].out;
    assert.ok(fs.existsSync(file), `${items[index].scene} output exists`);
    const bytes = fs.readFileSync(file);
    assert.ok(bytes.length > 2000, `${items[index].scene} png is not empty (${bytes.length} bytes)`);
    assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
    assert.ok(fs.existsSync(`${file}.rig.json`), `${items[index].scene} writes rig metadata`);
  }
});

test('the same scene/seed/size/labels renders pixel-identically; seed changes detail', { skip: skipPython, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-stick-det-');
  const a = path.join(dir, 'a.png');
  const b = path.join(dir, 'b.png');
  const c = path.join(dir, 'c.png');
  const base = { scene: 'bulb', width: 405, height: 720, labels: ['想法', '一句话'] };
  const specFile = path.join(dir, 'spec.json');
  fs.writeFileSync(specFile, JSON.stringify({
    items: [
      { ...base, seed: 5, out: a },
      { ...base, seed: 5, out: b },
      { ...base, seed: 6, out: c },
    ],
  }), 'utf8');
  const result = spawnSync(python, [illustrationScript, '--spec', specFile], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(sha256(a), sha256(b), 'same parameters produce identical pixels');
  assert.notEqual(sha256(a), sha256(c), 'a different seed changes the line boil');
});

test('hide_character removes the figure while keeping the rig geometry and props', { skip: skipPython, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-stick-hidden-');
  const full = path.join(dir, 'full.png');
  const hidden = path.join(dir, 'hidden.png');
  const base = { scene: 'ladder', width: 405, height: 720, seed: 4, labels: ['方法', '借力'], expression: 'focused' };
  const specFile = path.join(dir, 'spec.json');
  fs.writeFileSync(specFile, JSON.stringify({
    items: [{ ...base, out: full }, { ...base, out: hidden, hide_character: true }],
  }), 'utf8');
  const result = spawnSync(python, [illustrationScript, '--spec', specFile], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.notEqual(sha256(full), sha256(hidden), 'hidden plate differs from the full illustration');
  const fullRig = JSON.parse(fs.readFileSync(`${full}.rig.json`, 'utf8'));
  const hiddenRig = JSON.parse(fs.readFileSync(`${hidden}.rig.json`, 'utf8'));
  for (const key of ['cx', 'foot', 'height', 'pose', 'facing']) {
    assert.equal(hiddenRig[key], fullRig[key], `rig.${key} is preserved when the character is hidden`);
  }
  assert.ok(Array.isArray(hiddenRig.bbox) && hiddenRig.bbox.length === 4);
  assert.equal(hiddenRig.scene, 'ladder');
  assert.equal(hiddenRig.expression, 'focused');
});

test('stick_animate.py defaults to a 36-frame RGBA loop with a tile sidecar', { skip: skipPython, timeout: 180_000 }, () => {
  const dir = makeTmp('devflow-stick-anim-');
  const clean = path.join(dir, 'clean.png');
  const cleanSpec = path.join(dir, 'spec.json');
  fs.writeFileSync(cleanSpec, JSON.stringify({
    items: [{
      scene: 'pit',
      out: clean,
      width: 405,
      height: 720,
      seed: 9,
      labels: ['大坑', '绕开'],
      expression: 'surprised',
      hide_character: true,
    }],
  }), 'utf8');
  const rendered = spawnSync(python, [illustrationScript, '--spec', cleanSpec], {
    cwd: root,
    encoding: 'utf8',
    timeout: 90_000,
    windowsHide: true,
  });
  assert.equal(rendered.status, 0, rendered.stderr);

  const outDir = path.join(dir, 'motion');
  const anim = spawnSync(python, [animateScript, '--rig', `${clean}.rig.json`, '--out-dir', outDir], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  assert.equal(anim.status, 0, `animate failed: ${anim.stderr}`);
  const meta = JSON.parse(anim.stdout.trim());
  assert.equal(meta.ok, true);
  assert.equal(meta.frames, 36, 'engine default is 36 drawings');
  const frames = fs.readdirSync(outDir).filter((name) => /^frame-\d{5}\.png$/.test(name)).sort();
  assert.equal(frames.length, 36);
  const tile = JSON.parse(fs.readFileSync(path.join(outDir, 'tile.json'), 'utf8'));
  assert.equal(tile.frames, 36);
  assert.ok(tile.w > 8 && tile.h > 8);
  assert.equal(typeof tile.motion, 'string');
  const first = fs.readFileSync(path.join(outDir, frames[0]));
  // PNG IHDR: 8-byte signature + 4 length + 4 type, width/height at 16..23, colour type at 25
  assert.equal(first[25], 6, 'frames are RGBA so they overlay on the clean plate');
  assert.equal(first.readUInt32BE(16), tile.w, 'frame width matches tile w');
  assert.equal(first.readUInt32BE(20), tile.h, 'frame height matches tile h');
  assert.notEqual(sha256(path.join(outDir, frames[0])), sha256(path.join(outDir, frames[10])), 'poses actually animate');
});
