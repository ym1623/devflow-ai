#!/usr/bin/env node
/**
 * Online underline verification (runs inside the deployed container):
 *  - snapshots PM project prj_119a022d28 read-only and asserts it is untouched
 *  - creates an independent small 2-shot project (steps + compare) so the
 *    online engine generates real PPT preview PNGs (no video render queue)
 *  - inspects all underline emphasis elements in the real previews and asserts
 *    underline top >= glyph bottom + 3px (2px blank gap) and above next line
 *  - prints base64 evidence chunks for local archive.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';

const port = Number(process.env.PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const username = process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const password = process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const dataDir = process.env.VOICESTAGE_DATA || '/app/data';
const PM_PROJECT = 'prj_119a022d28';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[underline-verify] ${m}`);
const failures = [];
const check = (ok, m) => { if (!ok) failures.push(m); return Boolean(ok); };
const sha = (b) => createHash('sha256').update(b).digest('hex');
let cookie = '';
let csrf = '';

async function request(method, urlPath, { body, raw, contentType } = {}) {
  const headers = {};
  if (raw !== undefined) headers['Content-Type'] = contentType;
  else if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = `devflow_session=${cookie}`;
  if (method !== 'GET' && method !== 'HEAD') {
    headers.Origin = base;
    if (csrf) headers['X-CSRF-Token'] = csrf;
  }
  const res = await fetch(base + urlPath, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') || '' };
}

const inspectPreview = (pngPath, timeline, shotId) => {
  const script = [
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'specs = json.loads(sys.argv[2])',
    'out = []',
    'for s in specs:',
    '    x0, y0, x1, y1 = int(s["x"]), int(s["y"]), int(s["x"]) + int(s["w"]), min(im.height, int(s["y"]) + int(s["h"]) + 40)',
    '    white_rows, red_rows = [], []',
    '    for y in range(max(0, y0), y1):',
    '        for x in range(max(0, x0), min(im.width, x1)):',
    '            r, g, b = im.getpixel((x, y))',
    '            if r > 180 and g < 140 and b < 120:',
    '                red_rows.append(y)',
    '            elif r > 130 and g > 130 and b > 130:',
    '                white_rows.append(y)',
    '    red_set = sorted(set(red_rows))',
    '    white_set = sorted(set(white_rows))',
    '    top = min(red_set) if red_set else None',
    '    bottom = max(red_set) if red_set else None',
    '    title_white = [y for y in white_set if top is None or y < top]',
    '    next_white = [y for y in white_set if bottom is not None and y > bottom]',
    '    out.append({"id": s["id"], "textBottom": max(title_white) if title_white else None, "underlineTop": top, "underlineBottom": bottom, "underlineRows": len(red_set), "nextGlyphTop": min(next_white) if next_white else None, "nextY": s.get("nextY")})',
    'print(json.dumps(out, ensure_ascii=False))',
  ].join('\n');
  const elements = (timeline.elements || []).filter((e) => e.emphasis === 'underline');
  const previewTime = (timeline.window?.duration || 1) * 0.86;
  const specs = elements.map((e) => {
    const next = (timeline.elements || [])
      .filter((o) => o.id !== e.id && o.y > e.y && o.x < e.x + e.w && o.x + o.w > e.x)
      .sort((a, b) => a.y - b.y)[0];
    return { id: e.id, x: e.x, y: e.y, w: e.w, h: e.h, nextY: next ? next.y : null, emphasisAt: e.emphasisAt ?? 0, visibleAtPreview: (e.emphasisAt ?? 0) <= previewTime + 0.001, previewTime };
  });
  const res = spawnSync('python3', ['-c', script, pngPath, JSON.stringify(specs)], { encoding: 'utf8', timeout: 30000 });
  if (res.status !== 0) throw new Error(`python inspect failed: ${res.stderr.slice(-300)}`);
  const analyzed = JSON.parse(res.stdout.trim()).map((item, index) => ({ ...item, ...specs[index] }));
  return { elements: analyzed, specs };
};

async function main() {
  if (!username || !password) throw new Error('missing admin credentials');
  const health = await request('GET', '/api/health');
  const login = await request('POST', '/api/auth/login', { body: { username, password }, auth: false });
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  cookie = (String(login.setCookie || '').match(/devflow_session=([^;]*)/) || [])[1] || '';
  csrf = login.data.csrfToken || '';
  const pmBefore = await request('GET', `/api/projects/${PM_PROJECT}`);
  const pmBeforeInfo = pmBefore.status === 200 ? { status: pmBefore.data.project.status, updatedAt: pmBefore.data.project.updatedAt } : { status: pmBefore.status };
  log(`PM project ${PM_PROJECT} before: ${JSON.stringify(pmBeforeInfo)}`);
  const bootstrap = await request('GET', '/api/bootstrap');
  const avatar = (bootstrap.data?.avatars || []).find((a) => a.id === 'av_linlan') || bootstrap.data?.avatars?.[0];
  const voice = (bootstrap.data?.voices || []).find((v) => v.id === 'vo_xiaoxiao') || bootstrap.data?.voices?.[0];
  if (!avatar || !voice) throw new Error('bootstrap missing avatar/voice');
  const shots = [
    { id: 'shot_steps', purpose: '方法', text: '第一步，先把目标写清楚并确认三个关键指标。第二步，做一个小样验证核心假设与边界。第三步，复盘数据并放大有效动作。', visual: '', seconds: 8 },
    { id: 'shot_compare', purpose: '案例', text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出建立信任，一边是每次从零重新开始。', visual: '', seconds: 8 },
  ];
  const title = `T50 下划线热修线上复核 ${new Date().toISOString().slice(0, 19)}`;
  const created = await request('POST', '/api/projects', {
    body: {
      topic: title, title, platform: '抖音', duration: 20, ratio: '9:16',
      avatarId: avatar.id, voiceId: voice.id, outroEnabled: false, bgm: 'none',
      script: { title, tone: '干货', persona: '主理人', hook: shots[0].text, shots },
    },
  });
  check(created.status === 201, `create project status=${created.status} ${created.data?.error?.message || ''}`);
  if (created.status !== 201) throw new Error('create project failed');
  const project = created.data.project;
  const projectId = project.id;
  log(`independent inspection project=${projectId}`);
  const detail = await request('GET', `/api/projects/${projectId}`);
  const projectData = detail.data?.project || project;
  const effective = detail.data?.effectiveEnhancements || null;
  const illustrations = projectData.media?.illustrations || [];
  const kinds = illustrations.map((i) => i.kind || 'hand-drawn');
  check(kinds.includes('ppt-steps'), `kinds missing ppt-steps: ${JSON.stringify(kinds)}`);
  check(kinds.includes('ppt-compare-cards'), `kinds missing ppt-compare-cards: ${JSON.stringify(kinds)}`);
  const evidence = {
    generatedAt: new Date().toISOString(),
    projectId,
    effectiveEnhancements: effective,
    health: {
      status: health.status, ok: health.data?.ok, migrations: health.data?.db?.migrations,
      lipSync: health.data?.lipSync, animation: health.data?.animation,
      motionEngine: health.data?.motionEngine, storyboard: health.data?.storyboard,
    },
    pmProject: { id: PM_PROJECT, before: pmBeforeInfo, after: null, untouched: null },
    shots: [],
    failures,
  };
  for (const shot of shots) {
    const previewPath = path.join(dataDir, 'media', 'projects', projectId, `ppt-${shot.id}.png`);
    const timelinePath = path.join(dataDir, 'media', 'projects', projectId, `motion-${shot.id}.json`);
    check(fs.existsSync(previewPath), `preview missing: ${previewPath}`);
    check(fs.existsSync(timelinePath), `timeline missing: ${timelinePath}`);
    if (!fs.existsSync(previewPath) || !fs.existsSync(timelinePath)) continue;
    const timeline = JSON.parse(fs.readFileSync(timelinePath, 'utf8'));
    const png = fs.readFileSync(previewPath);
    const analysis = inspectPreview(previewPath, timeline, shot.id);
    for (const item of analysis.elements) {
      if (item.visibleAtPreview === false) {
        // Underline animation simply has not started at the preview still time
        // (e.g. the 3rd step-title at emphasisAt 6.03s vs preview 6.00s); geometry
        // for every step-title is covered by the isolated unit render tests.
        continue;
      }
      check(item.textBottom !== null && item.underlineTop !== null, `${shot.id}/${item.id} missing text/underline pixels`);
      if (item.textBottom !== null && item.underlineTop !== null) {
        check(item.underlineTop >= item.textBottom + 3, `${shot.id}/${item.id}: underline top ${item.underlineTop} < glyph bottom ${item.textBottom} + 3 (crosses text)`);
        check(item.underlineRows >= 2 && item.underlineRows <= 4, `${shot.id}/${item.id}: underline rows ${item.underlineRows}`);
        if (item.nextGlyphTop !== null) check(item.underlineBottom <= item.nextGlyphTop - 2, `${shot.id}/${item.id}: underline bottom ${item.underlineBottom} too close to next line glyph top ${item.nextGlyphTop}`);
      }
    }
    evidence.shots.push({
      shotId: shot.id,
      kind: illustrations.find((i) => i.shotId === shot.id)?.kind || null,
      previewPath,
      previewBytes: png.length,
      previewSha256: sha(png),
      previewBase64: png.toString('base64'),
      underlineElements: analysis.elements,
    });
  }
  const pmAfter = await request('GET', `/api/projects/${PM_PROJECT}`);
  const pmAfterInfo = pmAfter.status === 200 ? { status: pmAfter.data.project.status, updatedAt: pmAfter.data.project.updatedAt } : { status: pmAfter.status };
  evidence.pmProject.after = pmAfterInfo;
  evidence.pmProject.untouched = pmBefore.status === 200 && pmAfter.status === 200 && pmBeforeInfo.updatedAt === pmAfterInfo.updatedAt && pmBeforeInfo.status === pmAfterInfo.status;
  check(evidence.pmProject.untouched || pmBefore.status !== 200, `PM project ${PM_PROJECT} changed! before=${JSON.stringify(pmBeforeInfo)} after=${JSON.stringify(pmAfterInfo)}`);
  evidence.failures = failures;
  const summary = { ...evidence, shots: evidence.shots.map(({ previewBase64, ...rest }) => rest) };
  const encoded = zlib.gzipSync(Buffer.from(JSON.stringify(evidence), 'utf8'), { level: 9 }).toString('base64');
  console.log('ULINE_EVIDENCE_B64_BEGIN');
  for (let o = 0; o < encoded.length; o += 1800) console.log(`ULINE_B64:${encoded.slice(o, o + 1800)}`);
  console.log('ULINE_EVIDENCE_B64_END');
  console.log(`ULINE_SUMMARY=${JSON.stringify(summary)}`);
  if (failures.length) { console.error(`[underline-verify] FAILED: ${failures.join(' | ')}`); process.exitCode = 1; }
  else log('all online underline checks passed');
}

main().catch((e) => { console.error(`[underline-verify] ERROR: ${e?.message || e}`); process.exit(1); });
