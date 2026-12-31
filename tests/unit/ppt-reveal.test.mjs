/**
 * T-72: reveal.js PPT renderer — config precedence/validation, reveal.js HTML
 * generation, explicit Chrome-unavailable fallback and real headless Chrome
 * screenshots over a local HTTP server.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import {
  DEFAULT_PPT_RENDERER,
  PPT_RENDERER_OPTIONS,
  mergeRenderOverrides,
  normalizeRenderOverrides,
  resolvePptRenderer,
  resolveRenderEnhancements,
  validateRenderEnhancementsPatch,
} from '../../backend/src/enhancements.ts';
import { planPptStoryboard } from '../../backend/src/ppt-storyboard.ts';
import { buildPptPreviewPng } from '../../backend/src/ppt-storyboard.ts';
import {
  REVEAL_COMMIT,
  REVEAL_VERSION,
  RevealRenderError,
  buildRevealPptHtml,
  findChrome,
  renderRevealPpt,
  revealRendererHealth,
  supportsRevealTemplate,
} from '../../backend/src/ppt-reveal.ts';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-reveal-unit-'));
after(() => fs.rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const shots = {
  steps: {
    id: 'shot_steps',
    purpose: '方法',
    text: '第一步，先把目标写清楚。第二步，再做一个小样。第三步，复盘再放大。第四步，形成固定流程。',
    visual: '',
    seconds: 8,
  },
  quote: {
    id: 'shot_quote',
    purpose: '金句',
    text: '记住：“好内容不是灵感，是流程”，把每一步都写下来。',
    visual: '',
    seconds: 8,
  },
  compare: {
    id: 'shot_compare',
    purpose: '案例',
    text: '以前做内容全靠灵感，每条都要从零开始写文案、找素材、改标题，效率低还不稳定；现在用固定流程，把选题拆成脚本模板，再按清单拍摄和剪辑，每周稳定产出五条。',
    visual: '',
    seconds: 8,
  },
  metrics: {
    id: 'shot_metrics',
    purpose: '复盘',
    text: '做内容三个月后，前五秒留存达到 38%，完播率提升到 45%，每周稳定产出 5 条，单条制作时间从 180 分钟降到 40 分钟。',
    visual: '',
    seconds: 8,
  },
  matrix: {
    id: 'shot_matrix',
    purpose: '框架',
    text: '用两个维度看内容：高流量高信任是品牌资产，高流量低信任是标题党，低流量高信任是深度内容，低流量低信任是无效更新。',
    visual: '',
    seconds: 8,
  },
};

const projectFor = (allShots, ratio = '9:16') => ({
  id: 'prj_reveal_unit',
  title: '好内容不是灵感，是流程',
  ratio,
  subtitleStyle: 'impact',
  script: { title: 't', tone: '干货', persona: '主理人', hook: '', shots: allShots },
  media: {},
  renderOverrides: {},
});

const planFor = (shot, options = {}) => {
  const project = projectFor([shot], options.ratio || '9:16');
  const plan = planPptStoryboard(project, shot, { shotId: shot.id, start: 0, end: 8 }, {
    style: options.style || 'business',
    motionLevel: 'rich',
    seed: 42,
    resolution: options.resolution || '1080p',
  });
  assert.ok(plan, `plan exists for ${shot.id}`);
  return plan;
};

function detectPython() {
  const candidates = [
    process.env.VOICESTAGE_PYTHON,
    path.join(process.cwd(), '.tools', 'pyenv', 'Scripts', 'python.exe'),
    'python3',
    'python',
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy; print("ok")'], {
      encoding: 'utf8',
      timeout: 15000,
      windowsHide: true,
    });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
}
const detectedPython = detectPython();
// storyboard-motion's findPython() prefers the bare 'python3' command on PATH;
// point it at the probed interpreter so the fallback test exercises Pillow.
if (detectedPython) process.env.VOICESTAGE_PYTHON = detectedPython;
const pythonAvailable = () => Boolean(detectedPython);

function decodePng(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idats = [];
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idats.push(data);
    else if (type === 'IEND') break;
  }
  assert.equal(bitDepth, 8, '8-bit PNG');
  assert.equal(interlace, 0, 'non-interlaced PNG');
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 0 ? 1 : colorType === 4 ? 2 : 0;
  assert.ok(bpp > 0, `supported PNG color type ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idats));
  const stride = width * bpp;
  const out = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride);
    pos += stride;
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0;
      const b = prev ? prev[x] : 0;
      const c = x >= bpp && prev ? prev[x - bpp] : 0;
      let value = row[x];
      if (filter === 1) value = (value + a) & 255;
      else if (filter === 2) value = (value + b) & 255;
      else if (filter === 3) value = (value + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value = (value + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      } else assert.equal(filter, 0, `valid PNG filter ${filter}`);
      cur[x] = value;
    }
  }
  let sum = 0;
  let count = 0;
  let minL = 255;
  let maxL = 0;
  const colors = new Set();
  for (let y = 0; y < height; y += 23) {
    for (let x = 0; x < width; x += 23) {
      const idx = y * stride + x * bpp;
      const r = out[idx];
      const g = out[idx + 1] ?? r;
      const b = out[idx + 2] ?? r;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      minL = Math.min(minL, l);
      maxL = Math.max(maxL, l);
      sum += l;
      count += 1;
      colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
    }
  }
  return { width, height, meanL: sum / count, minL, maxL, colors: colors.size };
}

test('pptRenderer defaults to builtin, resolves project > global > default and validates strictly', () => {
  assert.equal(DEFAULT_PPT_RENDERER, 'builtin');
  assert.deepEqual(PPT_RENDERER_OPTIONS.map((item) => item.id), ['builtin', 'reveal-js']);
  assert.equal(resolvePptRenderer({}, {}).renderer, 'builtin');
  assert.equal(resolvePptRenderer({}, {}).source, 'default');
  assert.equal(resolvePptRenderer({ pptRenderer: 'reveal-js' }, {}).source, 'global');
  assert.equal(resolvePptRenderer({ pptRenderer: 'reveal-js' }, {}).renderer, 'reveal-js');
  assert.deepEqual(resolvePptRenderer({ pptRenderer: 'reveal-js' }, { pptRenderer: 'builtin' }), {
    renderer: 'builtin',
    source: 'project',
  });
  assert.deepEqual(resolvePptRenderer({ pptRenderer: 'reveal-js' }, { pptRenderer: null }), {
    renderer: 'reveal-js',
    source: 'global',
  });
  // Existing enhancement resolution shape/defaults stay unchanged (v3.2 regression guard).
  assert.deepEqual(resolveRenderEnhancements({}, {}).effective, {
    lipSync: 'auto',
    motion: 'rich',
    motionStyle: 'auto',
    pptStoryboard: true,
  });
  assert.deepEqual(
    validateRenderEnhancementsPatch({ lipSync: 'on', pptRenderer: 'reveal-js' }),
    { lipSync: 'on', pptRenderer: 'reveal-js' },
  );
  assert.throws(() => validateRenderEnhancementsPatch({ pptRenderer: 'puppeteer' }), /pptRenderer/);
  assert.deepEqual(normalizeRenderOverrides({ pptRenderer: 'reveal-js' }), { pptRenderer: 'reveal-js' });
  assert.throws(() => normalizeRenderOverrides({ pptRenderer: 'web' }), /pptRenderer/);
  assert.deepEqual(mergeRenderOverrides({ pptRenderer: 'reveal-js', motion: 'rich' }, { pptRenderer: null }), {
    motion: 'rich',
  });
  assert.deepEqual(mergeRenderOverrides({}, { pptRenderer: 'reveal-js' }), { pptRenderer: 'reveal-js' });
  // normalizeRenderEnhancements ignores the extra field and keeps old behavior.
  assert.equal(normalizeRenderOverrides({ motion: 'basic' }).motion, 'basic');
});

test('buildRevealPptHtml emits reveal.js structure/assets and template content for all five templates', () => {
  const expectations = [
    ['steps', 'ppt-steps', ['4 步流程', '先把目标写清楚', '再做一个小样', '复盘', '形成固定流程']],
    ['quote', 'ppt-quote', ['核心观点', '好内容不是', '灵感，是流程', '—— 好内容不是灵感，是流程 · 金句']],
    ['compare', 'ppt-compare-cards', ['做内容全靠灵感', '用固定流程', '以前', '现在', 'VS']],
    ['metrics', 'ppt-metrics', ['关键数据一览', '38', '45', '40']],
    ['matrix', 'ppt-matrix', ['四象限矩阵', '品牌资产', '标题党', '深度内容', '无效更新']],
  ];
  for (const [key, template, texts] of expectations) {
    const plan = planFor(shots[key]);
    assert.equal(plan.template, template);
    assert.equal(supportsRevealTemplate(template), true);
    const html = buildRevealPptHtml(plan.timeline);
    assert.match(html, /<div class="reveal"/, 'reveal.js root');
    assert.match(html, /<div class="slides">/, 'reveal.js slides');
    assert.match(html, new RegExp(`<section class="ppt-slide ppt-${template} business"`), 'template slide class');
    assert.match(html, /data-renderer="reveal-js"/);
    assert.match(html, /href="\/vendor\/reveal\/reveal\.css"/);
    assert.match(html, /href="\/vendor\/reveal\/reset\.css"/);
    assert.match(html, /src="\/vendor\/reveal\/reveal\.js"/);
    assert.match(html, /Reveal\.initialize\(/);
    assert.match(html, /window\.__PPT_REVEAL_READY__/);
    assert.match(html, /width: 1080/);
    assert.match(html, /height: 1920/);
    assert.ok(!/file:\/\//.test(html), 'no file:// dependency');
    assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(html), 'no external CDN dependency');
    for (const text of texts) assert.ok(html.includes(text), `${key} html includes ${text}`);
    assert.equal((html.match(/class="ppt-el /g) || []).length, plan.timeline.elements.length - 0, `${key} renders every timeline element`);
  }
  const quoteHtml = buildRevealPptHtml(planFor(shots.quote).timeline);
  const supportIndex = quoteHtml.indexOf('把每一步都写下来');
  const attributionIndex = quoteHtml.indexOf('—— 好内容不是灵感，是流程 · 金句');
  const quoteIndex = quoteHtml.indexOf('灵感，是流程');
  assert.ok(quoteIndex >= 0 && supportIndex > quoteIndex && attributionIndex > supportIndex, 'quote → support → attribution order');
  assert.ok(!/好内容不是灵感，是流程 · 金句<\/div>[\s\S]*好内容不是灵感，是流程 · 金句/.test(quoteHtml.slice(quoteHtml.indexOf('ppt-quote-attribution'))));
  // Sketch style still builds and selects its class.
  const sketchHtml = buildRevealPptHtml(planFor(shots.steps, { style: 'sketch', ratio: '16:9' }).timeline);
  assert.match(sketchHtml, /ppt-slide ppt-ppt-steps sketch/);
  assert.match(sketchHtml, /width: 1920/);
  assert.match(sketchHtml, /height: 1080/);
});

test('unsupported reveal template is rejected explicitly', () => {
  assert.equal(supportsRevealTemplate('ppt-unknown'), false);
  const plan = planFor(shots.steps);
  const timeline = { ...plan.timeline, kind: 'ppt-unknown', meta: { ...plan.timeline.meta, template: 'ppt-unknown' } };
  assert.throws(() => buildRevealPptHtml(timeline), (error) => error instanceof RevealRenderError && error.code === 'REVEAL_UNSUPPORTED_TEMPLATE');
});

test('Chrome unavailable fails with explicit code in strict mode', async () => {
  const plan = planFor(shots.steps, { resolution: '720p' });
  const outFile = path.join(tmpRoot, 'missing-chrome.png');
  const missing = path.join(tmpRoot, 'definitely-no-chrome.exe');
  await assert.rejects(
    () => buildPptPreviewPng(plan.timeline, outFile, undefined, undefined, {
      renderer: 'reveal-js',
      chromePath: missing,
      strictReveal: true,
      timeoutMs: 2000,
    }),
    (error) => error instanceof RevealRenderError && error.code === 'REVEAL_CHROME_UNAVAILABLE',
  );
  assert.equal(fs.existsSync(outFile), false, 'no fake screenshot on failure');
  await assert.rejects(
    () => renderRevealPpt(plan.timeline, outFile, { chromePath: missing }),
    (error) => error instanceof RevealRenderError && error.code === 'REVEAL_CHROME_UNAVAILABLE',
  );
});

const hasPython = pythonAvailable();
test('Chrome unavailable falls back to builtin Pillow with explicit reason and metadata', { skip: hasPython ? false : 'requires Python with Pillow and numpy', timeout: 120_000 }, async () => {
  const plan = planFor(shots.steps, { resolution: '720p' });
  const outFile = path.join(tmpRoot, 'fallback-builtin.png');
  const warnings = [];
  const result = await buildPptPreviewPng(plan.timeline, outFile, undefined, undefined, {
    renderer: 'reveal-js',
    chromePath: path.join(tmpRoot, 'no-chrome.exe'),
    timeoutMs: 2000,
    onFallback: (reason) => warnings.push(reason),
  });
  assert.equal(result.renderer, 'builtin');
  assert.equal(result.requested, 'reveal-js');
  assert.match(result.fallbackReason || '', /REVEAL_CHROME_UNAVAILABLE/);
  assert.match(result.fallbackReason || '', /回退内置 Pillow/);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /回退内置 Pillow/);
  assert.ok(fs.existsSync(outFile) && fs.statSync(outFile).size > 4096);
  const png = decodePng(fs.readFileSync(outFile));
  assert.equal(png.width, 720);
  assert.equal(png.height, 1280);
  // Default builtin path stays unchanged and reports no reveal metadata.
  const defaultOut = path.join(tmpRoot, 'default-builtin.png');
  const builtin = await buildPptPreviewPng(plan.timeline, defaultOut);
  assert.equal(builtin.renderer, 'builtin');
  assert.equal(builtin.requested, 'builtin');
  assert.equal(builtin.fallbackReason, undefined);
  const builtinPng = decodePng(fs.readFileSync(defaultOut));
  assert.equal(builtinPng.width, 720);
  assert.equal(builtinPng.height, 1280);
});

const chrome = findChrome();
test('real reveal.js headless Chrome screenshots all five templates with non-blank PNG diagnostics', { skip: chrome ? false : 'requires local Chrome/Edge', timeout: 180_000 }, async () => {
  const health = revealRendererHealth();
  assert.equal(health.ready, true);
  assert.equal(health.version, REVEAL_VERSION);
  assert.equal(health.commit, REVEAL_COMMIT);
  assert.ok(health.vendor, 'vendored reveal.js files present');
  assert.deepEqual(health.supportedTemplates, ['ppt-steps', 'ppt-compare-cards', 'ppt-metrics', 'ppt-quote', 'ppt-matrix']);
  const keys = ['steps', 'quote', 'compare', 'metrics', 'matrix'];
  for (const key of keys) {
    const plan = planFor(shots[key]);
    const outFile = path.join(tmpRoot, `reveal-${key}.png`);
    const result = await renderRevealPpt(plan.timeline, outFile, { timeoutMs: 30000 });
    assert.equal(result.renderer, 'reveal-js');
    assert.equal(result.template, plan.template);
    assert.equal(result.width, 1080);
    assert.equal(result.height, 1920);
    assert.match(result.chromeVersion, /Chrome|Chromium|Edge/i);
    assert.ok(result.bytes > 50_000, `${key} screenshot has real content bytes (${result.bytes})`);
    assert.equal(result.htmlSha256.length, 64);
    assert.equal(result.sha256.length, 64);
    assert.equal(result.diagnostics.ready, true);
    assert.equal(result.diagnostics.revealVersion, REVEAL_VERSION);
    assert.equal(result.diagnostics.slideCount, 1);
    assert.equal(result.diagnostics.activeSlide, true);
    assert.equal(result.diagnostics.missing.length, 0);
    assert.equal(result.diagnostics.overflowCount, 0);
    assert.equal(result.diagnostics.elements, plan.timeline.elements.length);
    assert.equal(result.diagnostics.renderedElements, plan.timeline.elements.length);
    assert.deepEqual(result.diagnostics.viewport, { width: 1080, height: 1920 });
    const png = decodePng(fs.readFileSync(outFile));
    assert.equal(png.width, 1080);
    assert.equal(png.height, 1920);
    assert.ok(png.colors >= 6, `${key} has multiple colors (${png.colors})`);
    assert.ok(png.meanL < 220, `${key} is not a white screen (mean=${png.meanL.toFixed(1)})`);
    assert.ok(png.maxL > 150, `${key} has visible foreground text/elements (max=${png.maxL.toFixed(1)})`);
  }
});
