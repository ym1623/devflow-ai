/**
 * T-51 integration: PPT storyboard catalogue, project creation timeline
 * generation, project-level pptStoryboard/motion overrides and custom upload
 * priority through the real server API.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { motionTimelineKey, validateTimeline } from '../../backend/src/motion-spec.ts';
import { planMotionTimeline } from '../../backend/src/storyboard-motion.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_PPT_STORYBOARD_PORT || 8908);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ppt-storyboard-it-'));
const base = `http://127.0.0.1:${PORT}`;
let child;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
};

const prepareData = (dir) => {
  const repoDb = path.join(root, 'data', 'voicestage.db');
  if (fs.existsSync(repoDb)) {
    for (const suffix of ['', '-wal', '-shm']) {
      const source = repoDb + suffix;
      if (!fs.existsSync(source)) continue;
      fs.writeFileSync(path.join(dir, `voicestage.db${suffix}`), fs.readFileSync(source));
    }
  }
  fs.mkdirSync(path.join(dir, 'media', 'avatars'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'bgm'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'media', 'projects'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'media', 'avatars', 'placeholder.png'), '');
  fs.writeFileSync(path.join(dir, 'media', 'bgm', 'placeholder.wav'), '');
  const repoBackgrounds = path.join(root, 'data', 'media', 'backgrounds');
  if (fs.existsSync(repoBackgrounds)) {
    fs.cpSync(repoBackgrounds, path.join(dir, 'media', 'backgrounds'), { recursive: true });
  }
  const fallbackBg = path.join(dir, 'media', 'backgrounds', 'bg-impact.png');
  const ffmpeg = fs.existsSync(path.join(root, '.tools', 'ffmpeg', 'bin', 'ffmpeg.exe'))
    ? path.join(root, '.tools', 'ffmpeg', 'bin', 'ffmpeg.exe')
    : 'ffmpeg';
  const ensureBg = (file, color) => {
    if (fs.existsSync(file)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const result = spawnSync(ffmpeg, [
      '-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=720x1280`, '-frames:v', '1', file,
    ], { windowsHide: true, encoding: 'utf8', timeout: 30000 });
    assert.equal(result.status, 0, result.stderr);
  };
  ensureBg(fallbackBg, '0x14161a');
  const secondBg = path.join(dir, 'media', 'backgrounds', 'bg-paper.png');
  const hasSecondBg = fs.readdirSync(path.join(dir, 'media', 'backgrounds'))
    .some((name) => /\.png$/i.test(name) && path.join(dir, 'media', 'backgrounds', name) !== fallbackBg);
  if (!hasSecondBg) ensureBg(secondBg, '0xf3ead8');
};

const stopChild = async (proc) => {
  if (proc && proc.exitCode === null) {
    proc.kill();
    await Promise.race([
      new Promise((resolve) => proc.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
};

before(async () => {
  prepareData(DATA);
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(PORT),
      VOICESTAGE_DATA: DATA,
      DEVFLOW_AUTH_MODE: 'off',
      DEVFLOW_PROBE_TTL_MS: '60000',
    },
    stdio: 'ignore',
  });
  for (let attempt = 0; attempt < 240; attempt++) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.status > 0) break;
    } catch { /* wait */ }
    await sleep(250);
  }
  const saved = await call('PUT', '/api/settings', {
    render: {
      resolution: '720p',
      illustrations: true,
      illustrationMotion: false,
      motion: 'rich',
      pptStoryboard: true,
    },
    digitalHuman: { animation: 'static' },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
});

after(async () => {
  await stopChild(child);
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const shots = [
  {
    id: 'shot_steps',
    purpose: '方法',
    text: '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。',
    visual: '',
    seconds: 8,
  },
  {
    id: 'shot_compare',
    purpose: '案例',
    text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出，一边是每次重来。',
    visual: '',
    seconds: 8,
  },
];

let projectId = '';

test('health and illustration catalogue expose motionEngine and PPT templates', async () => {
  const health = await call('GET', '/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.ok, true);
  assert.ok(health.data.motionEngine, 'health includes motionEngine');
  assert.equal(typeof health.data.motionEngine.ready, 'boolean');
  assert.match(health.data.motionEngine.script, /motion-engine\.py$/);
  assert.ok(health.data.storyboard, 'health includes storyboard');
  assert.deepEqual(health.data.storyboard.templates, ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix']);

  const catalogue = await call('GET', '/api/illustrations');
  assert.equal(catalogue.status, 200);
  assert.equal(catalogue.data.scenes.length, 20);
  assert.deepEqual(catalogue.data.templates.map((item) => item.id), ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix']);
  assert.ok(catalogue.data.templates.every((item) => item.name && item.id));
});

test('creating a project generates PPT storyboards with valid timelines and motion JSON files', { timeout: 180_000 }, async () => {
  const created = await call('POST', '/api/projects', {
    topic: 'PPT 分镜自动生成测试',
    title: 'PPT 分镜自动生成测试',
    platform: '抖音',
    duration: 30,
    ratio: '9:16',
    avatarId: 'av_linlan',
    voiceId: 'vo_xiaoxiao',
    outroEnabled: false,
    script: { title: 'PPT 分镜自动生成测试', tone: '干货', persona: '主理人', hook: shots[0].text, shots },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  projectId = created.data.project.id;
  const illustrations = created.data.project.media.illustrations;
  assert.equal(illustrations.length, 2);
  const kinds = illustrations.map((item) => item.kind);
  assert.ok(kinds.includes('ppt-steps'), `expected ppt-steps, got ${JSON.stringify(kinds)}`);
  assert.ok(kinds.includes('ppt-compare-cards'), `expected ppt-compare-cards, got ${JSON.stringify(kinds)}`);
  for (const item of illustrations) {
    assert.ok(item.timeline, `${item.shotId} carries timeline`);
    assert.ok(['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix'].includes(item.kind));
    assert.equal(item.timeline.kind, item.kind);
    assert.equal(item.timeline.width, 720, 'timeline canvas follows the effective 720p project resolution');
    assert.equal(item.timeline.height, 1280);
    const validation = validateTimeline(item.timeline);
    assert.equal(validation.ok, true, `${item.shotId}: ${JSON.stringify(validation.issues)}`);
    assert.ok(item.url?.startsWith(`/media/projects/${projectId}/`));
    assert.ok(fs.existsSync(path.join(DATA, item.url.split('?')[0])), `${item.shotId} preview PNG exists`);
    const timelineFile = path.join(DATA, 'media', 'projects', projectId, `motion-${item.shotId}.json`);
    assert.ok(fs.existsSync(timelineFile), `${item.shotId} motion JSON is exported`);
    const exported = JSON.parse(fs.readFileSync(timelineFile, 'utf8'));
    assert.equal(exported.kind, item.kind);
    assert.equal(exported.version, 1);
  }
});

test('toggling only pptStoryboard off then on restores PPT; explicit manual hand-drawn override is preserved', { timeout: 240_000 }, async () => {
  // Baseline: both shots are PPT under default project overrides.
  let patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: null, motion: null } });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  let regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  let illustrations = regenerated.data.illustrations;
  assert.equal(illustrations.length, 2);
  assert.ok(illustrations.every((item) => String(item.kind || '').startsWith('ppt-')), 'both shots are PPT at baseline');
  assert.ok(illustrations.every((item) => !item.savedOverride), 'auto PPT entries are not saved overrides');

  // Turn off only pptStoryboard (motion stays rich), then turn it back on; PPT must return.
  patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: false } });
  assert.equal(patched.status, 200);
  regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  illustrations = regenerated.data.illustrations;
  assert.ok(illustrations.every((item) => !String(item.kind || '').startsWith('ppt-')), 'pptStoryboard=false falls back to hand-drawn');
  assert.ok(illustrations.every((item) => !item.savedOverride), 'auto hand-drawn fallback is not marked savedOverride');

  patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: null } });
  assert.equal(patched.status, 200);
  regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  illustrations = regenerated.data.illustrations;
  assert.ok(illustrations.every((item) => String(item.kind || '').startsWith('ppt-')), 'turning pptStoryboard back on restores PPT without touching motion');

  // Explicit manual single-shot re-roll is marked savedOverride and stays hand-drawn across batch regenerate + toggle.
  const manual = await call('POST', `/api/projects/${projectId}/illustrations`, { shotId: shots[0].id, scene: 'bulb' });
  assert.equal(manual.status, 200, JSON.stringify(manual.data));
  const manualEntry = manual.data.illustrations.find((item) => item.shotId === shots[0].id);
  assert.ok(manualEntry);
  assert.equal(manualEntry.savedOverride, true);
  assert.ok(!String(manualEntry.kind || '').startsWith('ppt-'), 'manual re-roll is hand-drawn');
  regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  illustrations = regenerated.data.illustrations;
  const keptManual = illustrations.find((item) => item.shotId === shots[0].id);
  assert.equal(keptManual.savedOverride, true, 'batch regenerate preserves savedOverride');
  assert.equal(keptManual.kind, 'hand-drawn');
  assert.ok(String(illustrations.find((item) => item.shotId === shots[1].id).kind || '').startsWith('ppt-'), 'other shot remains PPT');

  // Reset for later tests.
  await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: null, motion: null } });
});

test('project renderOverrides pptStoryboard=false/motion=off fall back to hand-drawn; clearing restores PPT', { timeout: 240_000 }, async () => {
  let patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: false } });
  assert.equal(patched.status, 200, JSON.stringify(patched.data));
  let regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  let illustrations = regenerated.data.illustrations;
  assert.equal(illustrations.length, 2);
  assert.ok(illustrations.every((item) => !String(item.kind || '').startsWith('ppt-')), 'pptStoryboard=false falls back to hand-drawn');

  patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: null, motion: 'off' } });
  assert.equal(patched.status, 200);
  regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  illustrations = regenerated.data.illustrations;
  assert.ok(illustrations.every((item) => !String(item.kind || '').startsWith('ppt-')), 'motion=off falls back to hand-drawn');

  patched = await call('PATCH', `/api/projects/${projectId}`, { renderOverrides: { pptStoryboard: null, motion: null } });
  assert.equal(patched.status, 200);
  regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  illustrations = regenerated.data.illustrations;
  assert.ok(illustrations.some((item) => String(item.kind || '').startsWith('ppt-')), 'clearing overrides restores PPT generation');
});

test('custom uploaded image stays custom:true and is never replaced by PPT', { timeout: 180_000 }, async () => {
  const customShot = shots[0].id;
  const imageFile = path.join(DATA, 'media', 'backgrounds', 'bg-impact.png');
  const boundary = '----devflow-ppt-custom-boundary';
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="custom.png"\r\nContent-Type: image/png\r\n\r\n`),
    fs.readFileSync(imageFile),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const upload = await fetch(`${base}/api/projects/${projectId}/shots/${customShot}/illustration`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: payload,
  });
  const uploadText = await upload.text();
  assert.equal(upload.status, 200, uploadText);
  const uploadData = JSON.parse(uploadText);
  const uploaded = uploadData.illustrations.find((item) => item.shotId === customShot);
  assert.equal(uploaded.custom, true);
  assert.match(uploaded.url, /\/custom-shot_steps\.png(\?v=[a-z0-9]+)?$/);

  const regenerated = await call('POST', `/api/projects/${projectId}/illustrations`, {});
  assert.equal(regenerated.status, 200, JSON.stringify(regenerated.data));
  const illustrations = regenerated.data.illustrations;
  const kept = illustrations.find((item) => item.shotId === customShot);
  assert.ok(kept, 'custom shot remains in illustrations');
  assert.equal(kept.custom, true, 'batch regenerate keeps custom upload priority');
  assert.match(kept.url, /\/custom-shot_steps\.png(\?v=[a-z0-9]+)?$/);
  const other = illustrations.find((item) => item.shotId !== customShot);
  assert.ok(other);
  assert.ok(!String(kept.kind || '').startsWith('ppt-'), 'custom entry is not converted into PPT');

  // Re-uploading a different image over the same custom URL must change the
  // planned timeline sourceHash and cache key (no stale frame reuse).
  const detail = await call('GET', `/api/projects/${projectId}`);
  const project = detail.data.project;
  const effective = detail.data.effectiveEnhancements?.effective || {
    lipSync: 'auto', motion: 'rich', motionStyle: 'auto', pptStoryboard: true,
  };
  const sourceFile = path.join(DATA, kept.url.split('?')[0].replace(/^\//, ''));
  const timing = { shotId: kept.shotId, start: kept.start, end: kept.end };
  const planCustom = async () => {
    const timeline = await planMotionTimeline({
      project,
      illustration: { ...kept, custom: true, kind: 'custom', scene: 'custom' },
      timing,
      effective,
      sourceFile,
      resolution: '720p',
    });
    assert.ok(timeline);
    assert.equal(validateTimeline(timeline).ok, true);
    assert.equal(timeline.elements[0].asset, path.basename(sourceFile));
    assert.match(timeline.meta.sourceHash, /^[0-9a-f]{64}$/);
    return timeline;
  };
  const firstTimeline = await planCustom();
  const otherImageName = fs.readdirSync(path.join(DATA, 'media', 'backgrounds'))
    .find((name) => /\.png$/i.test(name) && path.join(DATA, 'media', 'backgrounds', name) !== imageFile);
  assert.ok(otherImageName, 'need a second background image for replacement upload');
  const secondPayload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="custom.png"\r\nContent-Type: image/png\r\n\r\n`),
    fs.readFileSync(path.join(DATA, 'media', 'backgrounds', otherImageName)),
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const secondUpload = await fetch(`${base}/api/projects/${projectId}/shots/${customShot}/illustration`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body: secondPayload,
  });
  const secondText = await secondUpload.text();
  assert.equal(secondUpload.status, 200, secondText);
  const secondData = JSON.parse(secondText);
  const replaced = secondData.illustrations.find((item) => item.shotId === customShot);
  const secondTimeline = await planMotionTimeline({
    project: { ...project, media: secondData.project.media },
    illustration: { ...replaced, custom: true, kind: 'custom', scene: 'custom' },
    timing,
    effective,
    sourceFile,
    resolution: '720p',
  });
  assert.ok(secondTimeline);
  assert.notEqual(secondTimeline.meta.sourceHash, firstTimeline.meta.sourceHash);
  assert.notEqual(motionTimelineKey(secondTimeline, 'engine-v1'), motionTimelineKey(firstTimeline, 'engine-v1'));
});
