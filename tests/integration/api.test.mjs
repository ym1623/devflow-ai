import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = Number(process.env.IT_PORT || 8891);
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-it-'));
const base = `http://127.0.0.1:${PORT}`;

let child;
let projectId = '';

const call = async (method, url, body) => {
  const response = await fetch(base + url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: response.status, data };
};

const waitForServer = async () => {
  // Fresh data seeds demo assets/illustrations on boot; allow for parallel
  // suite CPU contention on busy Windows hosts.
  for (let attempt = 0; attempt < 360; attempt++) {
    try {
      const response = await fetch(base + '/api/health');
      if (response.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become healthy');
};

before(async () => {
  child = spawn(process.execPath, ['backend/src/server.ts'], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), VOICESTAGE_DATA: DATA },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => undefined);
  await waitForServer();
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('health reports a usable media toolchain', async () => {
  const { status, data } = await call('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(data.ok, true);
  assert.ok(data.ffmpeg.path, 'ffmpeg path is resolved from .tools/ or PATH');
  assert.equal(data.db.ok, true, 'database check passes');
  assert.ok(data.db.migrations >= 2, 'migrations are recorded');
  assert.equal(data.fonts.ok, true, 'a CJK subtitle font is resolved');
  assert.ok(data.fonts.family, 'font family is reported');
  assert.equal(data.illustration.ok, true, 'illustration engine is ready');
  assert.equal(data.illustration.ready, true);
  assert.equal(data.disk.ok, true, 'enough disk space is available');
  assert.ok(data.disk.freeBytes > 0);
});

test('bootstrap seeds avatars and voices from database/seeds', async () => {
  const { status, data } = await call('GET', '/api/bootstrap');
  assert.equal(status, 200);
  assert.ok(data.avatars.length >= 5, `expected seeded avatars, got ${data.avatars.length}`);
  assert.ok(data.voices.length >= 3, `expected seeded voices, got ${data.voices.length}`);
  assert.ok(Array.isArray(data.meta?.illustrationScenes));
  assert.equal(data.health?.db?.ok, true);
  assert.equal(data.health?.fonts?.ok, true);
  assert.equal(data.health?.disk?.ok, true);
  assert.equal(data.health?.illustration?.ok, true);
});

test('creating a project plans a script and one illustration per shot', async () => {
  const { status, data } = await call('POST', '/api/projects', {
    topic: '集成测试：口播流水线',
    platform: '抖音',
    duration: 60,
    tone: '干货',
    title: '集成测试项目',
  });
  assert.equal(status, 201);
  const project = data.project;
  projectId = project.id;
  assert.ok(projectId.startsWith('prj_'));
  assert.ok(project.script.shots.length >= 3);
  assert.equal(
    project.media.illustrations.length,
    project.script.shots.length,
    'every shot gets an illustration at creation time',
  );
  assert.ok(project.media.illustrations.every((item) => /\?v=[a-z0-9]+/.test(item.url)), 'illustration URLs carry a cache-busting version');
  assert.ok(project.qc.score > 0);
});

test('the project is listable and readable by id', async () => {
  const list = await call('GET', '/api/projects');
  assert.equal(list.status, 200);
  assert.ok(list.data.items.some((item) => item.id === projectId));

  const one = await call('GET', `/api/projects/${projectId}`);
  assert.equal(one.status, 200);
  assert.equal(one.data.project.id, projectId);
});

test('a project field can be edited', async () => {
  const { status, data } = await call('PATCH', `/api/projects/${projectId}`, { title: '集成测试项目（已改名）' });
  assert.equal(status, 200);
  assert.equal(data.project.title, '集成测试项目（已改名）');
});

test('a single illustration can be re-rolled without touching the others', async () => {
  const before_ = await call('GET', `/api/projects/${projectId}`);
  const shot = before_.data.project.script.shots[1];
  const previous = before_.data.project.media.illustrations.find((item) => item.shotId === shot.id);

  const { status, data } = await call('POST', `/api/projects/${projectId}/illustrations`, {
    shotId: shot.id,
    scene: previous.scene === 'clock' ? 'bulb' : 'clock',
  });
  assert.equal(status, 200);
  const updated = data.illustrations.find((item) => item.shotId === shot.id);
  assert.ok(updated.url?.startsWith(`/media/projects/${projectId}/`));
  assert.match(updated.url, /\?v=[a-z0-9]+/);
  const served = await fetch(base + updated.url);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type') || '', /^image\/png/);
  assert.equal(data.illustrations.length, before_.data.project.media.illustrations.length);
});

test('the illustration catalogue exposes every scene', async () => {
  const { status, data } = await call('GET', '/api/illustrations');
  assert.equal(status, 200);
  assert.equal(data.scenes.length, 20);
  assert.ok(data.scenes.every((scene) => scene.id && scene.name));
});

test('jobs start empty for a fresh database', async () => {
  const { status, data } = await call('GET', '/api/jobs');
  assert.equal(status, 200);
  assert.equal(data.items.length, 0);
});

test('content recipe settings and account styles persist into generated projects', async () => {
  const saved = await call('PUT', '/api/settings', {
    content: { tone: '犀利', sentenceStyle: 'short', goldenLineDensity: 'high', language: 'zh' },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.settings.content, { tone: '犀利', sentenceStyle: 'short', goldenLineDensity: 'high', language: 'zh' });

  const boot = await call('GET', '/api/bootstrap');
  assert.equal(boot.data.settings.content.sentenceStyle, 'short');
  assert.ok(Array.isArray(boot.data.meta.contentOptions?.recipes) && boot.data.meta.contentOptions.recipes.length >= 4);
  assert.ok(Array.isArray(boot.data.accounts));

  const createdAccount = await call('POST', '/api/accounts', {
    platform: '抖音',
    name: '配方测试账号',
    style: { tone: '温柔', sentenceStyle: 'story', goldenLineDensity: 'low', language: 'zh' },
  });
  assert.equal(createdAccount.status, 201);
  assert.deepEqual(createdAccount.data.account.style, { tone: '温柔', sentenceStyle: 'story', goldenLineDensity: 'low', language: 'zh' });

  const patched = await call('PATCH', `/api/accounts/${createdAccount.data.account.id}`, { sentenceStyle: 'short' });
  assert.equal(patched.status, 200);
  assert.deepEqual(patched.data.account.style, { tone: '温柔', sentenceStyle: 'short', goldenLineDensity: 'low', language: 'zh' });

  const accounts = await call('GET', '/api/accounts');
  assert.ok(accounts.data.items.some((item) => item.id === createdAccount.data.account.id && item.style.sentenceStyle === 'short'));

  const project = await call('POST', '/api/projects', {
    topic: '账号配方测试',
    platform: '抖音',
    duration: 60,
    accountId: createdAccount.data.account.id,
  });
  assert.equal(project.status, 201);
  assert.deepEqual(project.data.project.recipe, { tone: '温柔', sentenceStyle: 'short', goldenLineDensity: 'low', language: 'zh' });
  const goldenShots = project.data.project.script.shots.filter((shot) => shot.purpose === '金句');
  assert.equal(goldenShots.length, 0, 'low golden-line density removes golden shots');
});

test('ai/script applies an explicit recipe override', async () => {
  const result = await call('POST', '/api/ai/script', {
    theme: '配方脚本',
    platform: '抖音',
    duration: 60,
    recipe: { tone: '幽默', sentenceStyle: 'short', goldenLineDensity: 'high' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.recipe.tone, '幽默');
  assert.equal(result.data.script.tone, '幽默');
  const goldenShots = result.data.script.shots.filter((shot) => shot.purpose === '金句');
  assert.ok(goldenShots.length >= 2, 'high density adds golden lines');
  assert.ok(result.data.script.shots.some((shot) => /最笨但最有效/.test(shot.text)), 'humorous tone is applied');
});
test('English projects select an English voice and generate English scripts', async () => {
  const scriptRes = await call('POST', '/api/ai/script', {
    theme: 'how to build an AI avatar',
    platform: '抖音',
    duration: 60,
    language: 'en',
    recipe: { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'en' },
  });
  assert.equal(scriptRes.status, 200);
  assert.equal(scriptRes.data.recipe.language, 'en');
  assert.ok(scriptRes.data.script.shots.length >= 3);
  for (const shot of scriptRes.data.script.shots) {
    assert.ok(!/[\u4e00-\u9fa5]/.test(shot.text), `English script should not contain CJK: ${shot.text}`);
  }

  const anglesRes = await call('POST', '/api/ai/angles', {
    theme: 'AI avatar',
    platform: '抖音',
    duration: 60,
    language: 'en',
  });
  assert.equal(anglesRes.status, 200);
  assert.ok(anglesRes.data.angles.every((angle) => !/[\u4e00-\u9fa5]/.test(angle.title)));

  const projectRes = await call('POST', '/api/projects', {
    topic: 'AI digital humans',
    platform: '抖音',
    duration: 60,
    language: 'en',
    recipe: { tone: '干货', sentenceStyle: 'short', goldenLineDensity: 'medium', language: 'en' },
    script: {
      title: 'AI digital humans',
      tone: '干货',
      persona: 'Creator',
      hook: 'Most people get AI digital humans wrong on the first step.',
      shots: [
        { id: 'shot_en_1', purpose: '钩子', text: 'Most people get AI digital humans wrong on the first step.', visual: 'front', seconds: 4 },
        { id: 'shot_en_2', purpose: '行动', text: 'Follow for more and put your question in the comments.', visual: 'front', seconds: 4 },
      ],
    },
  });
  assert.equal(projectRes.status, 201);
  const project = projectRes.data.project;
  assert.equal(project.recipe.language, 'en');
  assert.equal(project.recipe.sentenceStyle, 'short');
  const boot = await call('GET', '/api/bootstrap');
  const voice = boot.data.voices.find((item) => item.id === project.voiceId);
  assert.ok(voice, 'project has a voice');
  assert.ok(
    /^en/i.test(voice.lang || '') || /^en-/i.test(voice.voiceKey),
    `English project should default to an English voice, got ${voice.name} (${voice.lang})`,
  );
});