#!/usr/bin/env node
/**
 * Independent browser-review fixture creator.
 *
 * Logs in through the real users-mode API (cookie + CSRF), then POSTs:
 *   1. one 5-shot project whose texts deterministically classify into the
 *      five PPT storyboard templates (steps / compare / metrics / quote /
 *      matrix). The product intentionally picks at most 2 PPT shots per
 *      project (selectPptShots max: 2), so the combined fixture verifies the
 *      selection + fallback behaviour;
 *   2. three single-shot projects (metrics / quote / matrix) so each of the
 *      three newer templates is materialised as a PPT illustration and its
 *      kind label (关键数据 / 金句观点 / 四象限矩阵) can be seen in the
 *      project detail -> 手绘图 panel.
 *
 * The server's own POST /api/projects handler attaches illustrations. This
 * script is read-only against product code and writes only into the isolated
 * VOICESTAGE_DATA dir through the API.
 *
 *   node docs/review/independent-browser-2026-12-28/scripts/create-fixture.mjs \
 *     --base http://127.0.0.1:8895 \
 *     --user qa_review --pass <local-temp-password> \
 *     --out docs/review/independent-browser-2026-12-28/logs/fixture.json
 *
 * Credentials fall back to DEVFLOW_BOOTSTRAP_ADMIN_USER / DEVFLOW_BOOTSTRAP_ADMIN_PASS
 * or DEVFLOW_AUTH_USER / DEVFLOW_AUTH_PASS. Secrets are never printed.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] || '' : '';
};
const BASE = String(argValue('--base') || process.env.BASE_URL || 'http://127.0.0.1:8895').replace(/\/$/, '');
const USER = argValue('--user') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_USER || process.env.DEVFLOW_AUTH_USER || '';
const PASS = argValue('--pass') || process.env.DEVFLOW_BOOTSTRAP_ADMIN_PASS || process.env.DEVFLOW_AUTH_PASS || '';
const OUT = argValue('--out') || '';

if (!USER || !PASS) {
  console.error('missing credentials: pass --user/--pass or DEVFLOW_BOOTSTRAP_ADMIN_USER/PASS');
  process.exit(2);
}

export const FIXTURE_SHOTS = [
  {
    id: 'shot-ppt-steps',
    purpose: '方法',
    text: '第一步，锁定人群：明确一个具体人群的真实问题。第二步，拆解脚本：用钩子、三点论证和行动结尾组织内容。第三步，匹配分镜：按台词节奏选择流程步骤和对比卡片。第四步，渲染发布：检查画面字幕后导出竖屏成片。',
    visual: '四步流程',
    seconds: 8,
  },
  {
    id: 'shot-ppt-compare',
    purpose: '案例',
    text: '以前做内容，选题靠灵感，制作靠熬夜，发布看心情；现在做内容，选题有模板，制作有流水线，发布有排期。',
    visual: '前后对比',
    seconds: 7,
  },
  {
    id: 'shot-ppt-metrics',
    purpose: '数据',
    text: '这组数据很关键：30 天留存率从 20% 提升到 45%，播放量增长 3 倍。',
    visual: '关键数据',
    seconds: 7,
  },
  {
    id: 'shot-ppt-quote',
    purpose: '金句',
    text: '记住这句金句：“真正的增长，来自持续做对一件小事。”',
    visual: '金句观点',
    seconds: 6,
  },
  {
    id: 'shot-ppt-matrix',
    purpose: '框架',
    text: '四象限矩阵：高价值高难度是攻坚区，高价值低难度是提效区，低价值高难度是维持区，低价值低难度是舍弃区。',
    visual: '四象限矩阵',
    seconds: 7,
  },
];

const EXPECTED_COMBINED = {
  'shot-ppt-steps': 'ppt-steps',
  'shot-ppt-compare': 'ppt-compare-cards',
  'shot-ppt-metrics': 'ppt-metrics',
  'shot-ppt-quote': 'ppt-quote',
  'shot-ppt-matrix': 'ppt-matrix',
};

const NEW_TEMPLATE_PROJECTS = [
  { slug: 'metrics', title: '独立复核：关键数据模板', shot: FIXTURE_SHOTS.find((s) => s.id === 'shot-ppt-metrics'), expectedKind: 'ppt-metrics', expectedLabel: '关键数据' },
  { slug: 'quote', title: '独立复核：金句观点模板', shot: FIXTURE_SHOTS.find((s) => s.id === 'shot-ppt-quote'), expectedKind: 'ppt-quote', expectedLabel: '金句观点' },
  { slug: 'matrix', title: '独立复核：四象限矩阵模板', shot: FIXTURE_SHOTS.find((s) => s.id === 'shot-ppt-matrix'), expectedKind: 'ppt-matrix', expectedLabel: '四象限矩阵' },
];

const origin = BASE;
const headersBase = { Origin: origin, Referer: `${origin}/` };

const loginRes = await fetch(`${BASE}/api/auth/login`, {
  method: 'POST',
  headers: { ...headersBase, 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: USER, password: PASS }),
});
const loginBody = await loginRes.json().catch(() => ({}));
if (!loginRes.ok) {
  console.error(`login failed: HTTP ${loginRes.status} ${loginBody?.message || loginBody?.error?.message || ''}`);
  process.exit(1);
}
const setCookies = typeof loginRes.headers.getSetCookie === 'function' ? loginRes.headers.getSetCookie() : [loginRes.headers.get('set-cookie') || ''];
const cookie = setCookies.map((item) => String(item).split(';')[0]).filter(Boolean).join('; ');
const csrfToken = loginBody.csrfToken || '';
const authHeaders = { ...headersBase, Cookie: cookie, ...(csrfToken ? { 'x-csrf-token': csrfToken } : {}) };

async function createProject(title, topic, shots, hook = '独立浏览器复核样本') {
  const body = {
    title,
    topic,
    platform: '抖音',
    ratio: '9:16',
    duration: Math.max(15, shots.reduce((sum, s) => sum + (s.seconds || 5), 0) + 5),
    subtitleStyle: 'impact',
    renderOverrides: { pptStoryboard: true, motion: 'rich', motionStyle: 'business' },
    script: { title, tone: '干货', persona: '独立复核员', hook, shots },
  };
  const res = await fetch(`${BASE}/api/projects`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`create project failed: HTTP ${res.status} ${data?.message || data?.error?.message || ''}`);
  return data.project;
}

function summarize(project) {
  return {
    projectId: project.id,
    title: project.title,
    shotCount: project.script?.shots?.length || 0,
    illustrations: (project.media?.illustrations || []).map((item) => ({
      shotId: item.shotId,
      kind: item.kind || null,
      scene: item.scene,
      sceneName: item.sceneName,
      url: item.url,
      custom: Boolean(item.custom),
      timelineVersion: item.timeline?.version ?? null,
      hasTimeline: Boolean(item.timeline),
      start: item.start,
      end: item.end,
    })),
  };
}

const combinedRaw = await createProject(
  '独立复核：PPT 五模板浏览器样本',
  '独立浏览器复核样本：五种 PPT 分镜模板',
  FIXTURE_SHOTS,
  '五种 PPT 分镜模板，一次在真实浏览器里看全。',
);
const combined = summarize(combinedRaw);
const combinedByShot = new Map(combined.illustrations.map((item) => [item.shotId, item]));
const combinedPpt = combined.illustrations.filter((item) => String(item.kind || '').startsWith('ppt-'));
const combinedMismatches = Object.entries(EXPECTED_COMBINED)
  .filter(([shotId, kind]) => {
    const item = combinedByShot.get(shotId);
    if (!item) return true;
    // The product intentionally assigns at most 2 PPT templates per project;
    // non-selected shots stay hand-drawn.
    return item.kind === kind ? false : item.kind !== 'hand-drawn';
  })
  .map(([shotId, kind]) => ({ shotId, expected: kind, actual: combinedByShot.get(shotId)?.kind ?? null }));
const combinedSelectedKinds = combinedPpt.map((item) => item.kind);
const combinedOk = combined.illustrations.length === FIXTURE_SHOTS.length
  && combinedPpt.length >= 1 && combinedPpt.length <= 2
  && combinedMismatches.length === 0;

const dedicated = [];
for (const spec of NEW_TEMPLATE_PROJECTS) {
  const raw = await createProject(spec.title, spec.title, [spec.shot]);
  const summary = summarize(raw);
  const item = summary.illustrations[0] || null;
  dedicated.push({
    ...spec,
    ...summary,
    actualKind: item?.kind ?? null,
    actualSceneName: item?.sceneName ?? null,
    ok: Boolean(item && item.kind === spec.expectedKind && item.sceneName === spec.expectedLabel),
  });
}
const dedicatedOk = dedicated.every((item) => item.ok);

const result = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  authMode: loginBody.mode || null,
  selectionRuleObserved: `combined 5-shot project -> ${combinedPpt.length} PPT template(s): ${combinedSelectedKinds.join(', ') || 'none'} (product selectPptShots max = 2)`,
  combined: { ...combined, expectedKinds: EXPECTED_COMBINED, pptCount: combinedPpt.length, pptKinds: combinedSelectedKinds, mismatches: combinedMismatches, ok: combinedOk },
  dedicated: dedicated.map(({ shot, ...rest }) => rest),
  newTemplateLabels: {
    metrics: dedicated[0].ok ? dedicated[0].actualSceneName : null,
    quote: dedicated[1].ok ? dedicated[1].actualSceneName : null,
    matrix: dedicated[2].ok ? dedicated[2].actualSceneName : null,
    allVisibleViaDedicatedProjects: dedicatedOk,
  },
  ok: combinedOk && dedicatedOk,
};
console.log(JSON.stringify(result, null, 2));
if (OUT) {
  fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
  fs.writeFileSync(path.resolve(OUT), JSON.stringify(result, null, 2) + '\n', 'utf8');
}
if (!result.ok) process.exitCode = 1;
