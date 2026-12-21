/**
 * Underline emphasis regression: the accent underline must sit below the
 * rendered glyph/alpha bbox with a 2px blank gap, never cross the glyphs,
 * and stay above the next text line / inside the safe canvas.
 * Covers synthetic PPT title, real PPT step-title/card-title plans, and a real
 * hand-drawn label layer from stick_illustration.py.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { planPptStoryboard } from '../../backend/src/ppt-storyboard.ts';
import { planMotionTimeline } from '../../backend/src/storyboard-motion.ts';
import { illustrationEngine, illustrationSize, renderIllustrationLayers } from '../../backend/src/illustration.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const engine = path.join(root, 'backend', 'engines', 'motion-engine.py');
const tmpRoots = [];
const makeTmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
};
after(() => {
  for (const dir of tmpRoots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const findPython = () => {
  const candidates = [
    process.env.VOICESTAGE_PYTHON,
    path.join(root, '.tools', 'pyenv', 'Scripts', 'python.exe'),
    path.join(root, '.tools', 'pyenv', 'bin', 'python'),
    'python3',
    'python',
  ].filter(Boolean);
  for (const candidate of [...new Set(candidates)]) {
    if ((candidate.includes(path.sep) || candidate.includes('/')) && !fs.existsSync(candidate)) continue;
    const probe = spawnSync(candidate, ['-c', 'import PIL, numpy; print("ok")'], { cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (probe.status === 0 && probe.stdout.includes('ok')) return candidate;
  }
  return null;
};
const python = findPython();
const skip = python ? false : 'requires Python with Pillow and numpy';

const makeFontFile = (dir) => {
  for (const candidate of [
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const fallback = path.join(dir, 'font.ttf');
  fs.writeFileSync(fallback, Buffer.from('not-a-real-font'));
  return fallback;
};

const runPreview = (timeline, outFile, fontFile, layersDir) => {
  const dir = path.dirname(outFile);
  const timelineFile = path.join(dir, `${path.basename(outFile)}-timeline.json`);
  fs.writeFileSync(timelineFile, JSON.stringify(timeline), 'utf8');
  return spawnSync(python, [
    engine, '--timeline', timelineFile, '--preview', outFile,
    ...(layersDir ? ['--layers-dir', layersDir] : []),
    '--width', String(timeline.width || 360),
    '--height', String(timeline.height || 640),
    '--fps', String(timeline.fps || 25),
    '--font-file', fontFile,
  ], { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
};

const inspectUnderlinePixels = (pngFile, box, background = [16, 18, 22]) => {
  const outJson = `${pngFile}.inspect.json`;
  const res = spawnSync(python, ['-c', [
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGB")',
    'x0, y0, x1, y1 = map(int, sys.argv[2:6])',
    'bg = tuple(map(int, sys.argv[6:9]))',
    'text_rows = []',
    'green_rows = []',
    'for y in range(max(0, y0), min(im.height, y1)):',
    '    for x in range(max(0, x0), min(im.width, x1)):',
    '        r, g, b = im.getpixel((x, y))',
    '        if g > 170 and r < 100 and b < 100:',
    '            green_rows.append(y)',
    '        elif (r, g, b) != bg and (r > 150 or g > 150 or b > 150):',
    '            text_rows.append(y)',
    'green_set = sorted(set(green_rows))',
    'text_set = sorted(set(text_rows))',
    'top = min(green_set) if green_set else None',
    'bottom = max(green_set) if green_set else None',
    'before = [y for y in text_set if top is None or y < top]',
    'after = [y for y in text_set if bottom is not None and y > bottom]',
    'open(sys.argv[9], "w", encoding="utf-8").write(json.dumps({"textBottom": max(before) if before else None, "nextGlyphTop": min(after) if after else None, "underlineTop": top, "underlineBottom": bottom, "underlineRows": len(green_set)}))',
  ].join('\n'), pngFile, String(box.x0), String(box.y0), String(box.x1), String(box.y1), ...background.map(String), outJson], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(res.status, 0, `${res.stderr}\n${res.stdout}`);
  assert.ok(fs.existsSync(outJson), `inspect output missing: ${res.stderr}\n${res.stdout}`);
  return JSON.parse(fs.readFileSync(outJson, 'utf8'));
};

const syntheticUnderlineTimeline = (element) => ({
  version: 1, projectId: 'prj_underline', shotId: 'shot_underline', kind: 'ppt-steps', style: 'business',
  motionLevel: 'rich', width: 360, height: 640, fps: 25, seed: 9,
  window: { start: 0, end: 1, duration: 1 }, background: { color: '#101216' },
  meta: { template: 'ppt-steps' },
  elements: [
    { id: 'bg', kind: 'background', layer: 0, x: 0, y: 0, w: 360, h: 640, at: 0, duration: 0.1, hold: 1, animation: 'none', safe: false, style: { fill: '#101216' } },
    element,
  ],
});

test('underline emphasis sits 2px below glyph bbox without crossing text (PPT title text)', { skip, timeout: 60_000 }, () => {
  const dir = makeTmp('devflow-underline-text-');
  const fontFile = makeFontFile(dir);
  const element = {
    id: 'title', kind: 'text', layer: 5, x: 20, y: 30, w: 300, h: 41,
    at: 0, duration: 0.1, hold: 1, animation: 'none', emphasis: 'underline', emphasisAt: 0, emphasisDuration: 0.1,
    text: '选题定方向', textLines: ['选题定方向'],
    style: { fontSize: 29, color: '#ffffff', bold: true, accent: '#00ff00' },
  };
  const out = path.join(dir, 'underline-title.png');
  const res = runPreview(syntheticUnderlineTimeline(element), out, fontFile);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  const pixels = inspectUnderlinePixels(out, { x0: 20, y0: 20, x1: 320, y1: 90 });
  assert.ok(pixels.textBottom !== null, 'text pixels exist');
  assert.ok(pixels.underlineTop !== null, 'underline pixels exist');
  assert.ok(pixels.underlineTop >= pixels.textBottom + 3,
    `underline top (${pixels.underlineTop}) must be >= glyph bottom (${pixels.textBottom}) + 3px (bbox bottom + 2px gap)`);
  assert.ok(pixels.underlineRows >= 2 && pixels.underlineRows <= 4, `underline thickness should be ~3px, got ${pixels.underlineRows}`);
  assert.ok(pixels.underlineBottom <= element.y + element.h, `underline bottom ${pixels.underlineBottom} should stay inside title element bottom ${element.y + element.h}`);
});

test('hand-drawn label underline stays below label glyph bbox and inside the canvas', { skip: skip || (illustrationEngine().ready ? false : 'requires stick illustration engine'), timeout: 120_000 }, async () => {
  const dir = makeTmp('devflow-underline-hand-');
  const fontFile = makeFontFile(dir);
  const size = illustrationSize('9:16', '720p');
  const layersOut = path.join(dir, 'bridge.png');
  const rendered = await renderIllustrationLayers([{ scene: 'bridge', out: layersOut, width: size.width, height: size.height, labels: ['先做', '再做'], expression: 'smile', seed: 7 }]);
  const manifest = rendered[0].manifest;
  const project = {
    id: 'prj_underline_hand', title: '手绘下划线', ratio: '9:16', subtitleStyle: 'impact',
    script: { title: '手绘下划线', shots: [{ id: 'shot_1', purpose: '方法', text: '第一步，先写目标。第二步，再做小样。', visual: '', seconds: 6 }] },
    media: {}, renderOverrides: {},
  };
  const timeline = await planMotionTimeline({
    project,
    illustration: { shotId: 'shot_1', scene: 'bridge', sceneName: '桥', labels: ['先做', '再做'], expression: 'smile', start: 0.9, end: 5.5, url: '/media/x.png' },
    timing: { shotId: 'shot_1', start: 0, end: 6 },
    effective: { lipSync: 'auto', motion: 'rich', motionStyle: 'business', pptStoryboard: true },
    layers: manifest,
    layersDir: `${layersOut}.layers`,
    resolution: '720p',
    width: size.width,
    height: size.height,
  });
  assert.ok(timeline, 'hand-drawn timeline exists');
  const label = timeline.elements.find((item) => item.emphasis === 'underline');
  assert.ok(label, 'hand-drawn label uses underline emphasis');
  const labelPath = path.isAbsolute(label.asset) ? label.asset : path.join(`${layersOut}.layers`, label.asset);
  const bboxRes = spawnSync(python, ['-c', [
    'import sys, json',
    'from PIL import Image',
    'im = Image.open(sys.argv[1]).convert("RGBA")',
    'if im.size != (int(sys.argv[2]), int(sys.argv[3])): im = im.resize((int(sys.argv[2]), int(sys.argv[3])), Image.LANCZOS)',
    'print(json.dumps(im.getchannel("A").getbbox()))',
  ].join('\n'), labelPath, String(label.w), String(label.h)], { cwd: root, encoding: 'utf8', timeout: 30000, windowsHide: true });
  assert.equal(bboxRes.status, 0, bboxRes.stderr);
  const alphaBox = JSON.parse(bboxRes.stdout.trim());
  assert.ok(Array.isArray(alphaBox), 'label alpha bbox exists');
  const glyphBottomFrame = label.y + alphaBox[3];
  const isolated = {
    ...timeline,
    elements: [
      ...timeline.elements.filter((item) => item.kind === 'background'),
      { ...label, animation: 'none', exitAnimation: undefined, style: { ...(label.style || {}), accent: '#00ff00' } },
    ],
  };
  const out = path.join(dir, 'hand-label.png');
  const res = runPreview(isolated, out, fontFile, `${layersOut}.layers`);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  const pixels = inspectUnderlinePixels(out, { x0: label.x, y0: label.y - 4, x1: label.x + label.w, y1: Math.min(timeline.height, label.y + label.h + 12) }, [255, 255, 255]);
  assert.ok(pixels.underlineTop !== null, 'hand-drawn underline pixels exist');
  assert.ok(pixels.underlineTop >= glyphBottomFrame + 2, `hand-drawn underline top ${pixels.underlineTop} >= label glyph bbox bottom ${glyphBottomFrame} + 2px`);
  assert.ok(pixels.underlineBottom < timeline.height, 'underline stays inside canvas');
});

test('PPT step-title and card-title underlines stay below glyphs and above the next line', { skip, timeout: 120_000 }, () => {
  const dir = makeTmp('devflow-underline-ppt-');
  const fontFile = makeFontFile(dir);
  const shots = [
    { id: 'shot_steps', purpose: '方法', text: '第一步，先把目标写清楚并确认三个关键指标。第二步，做一个小样验证核心假设与边界。第三步，复盘数据并放大有效动作。', visual: '', seconds: 8 },
    { id: 'shot_compare', purpose: '案例', text: '有人靠日更涨粉，但多数人输在没复盘；一边是持续产出建立信任，一边是每次从零重新开始。', visual: '', seconds: 8 },
  ];
  const project = { id: 'prj_underline_ppt', title: '下划线测试', ratio: '9:16', subtitleStyle: 'impact', script: { title: '下划线测试', shots }, media: {}, renderOverrides: {} };
  const checks = [];
  for (const shot of shots) {
    const plan = planPptStoryboard(project, shot, { shotId: shot.id, start: 0, end: 8 }, { style: 'business', motionLevel: 'rich', seed: 11, resolution: '720p' });
    assert.ok(plan, `plan exists for ${shot.id}`);
    const title = plan.timeline.elements.find((item) => item.emphasis === 'underline');
    assert.ok(title, `underline title exists for ${shot.id}`);
    const next = plan.timeline.elements
      .filter((item) => item.id !== title.id && item.y > title.y && item.x < title.x + title.w && item.x + item.w > title.x)
      .sort((a, b) => a.y - b.y)[0];
    assert.ok(next, `next line exists after ${title.id}`);
    const background = plan.timeline.elements.find((item) => item.kind === 'background') || { id: 'bg', kind: 'background', layer: 0, x: 0, y: 0, w: plan.timeline.width, h: plan.timeline.height, at: 0, duration: 0.1, hold: 8, animation: 'none', safe: false, style: { fill: '#101216' } };
    const isolated = {
      ...plan.timeline,
      elements: [
        background,
        { ...title, animation: 'none', exitAnimation: undefined, style: { ...title.style, accent: '#00ff00' } },
      ],
    };
    const out = path.join(dir, `${title.id}.png`);
    const res = runPreview(isolated, out, fontFile);
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    const pixels = inspectUnderlinePixels(out, { x0: title.x, y0: title.y - 4, x1: title.x + title.w, y1: next.y + 30 }, [16, 18, 22]);
    assert.ok(pixels.textBottom !== null, `${title.id} text pixels exist`);
    assert.ok(pixels.underlineTop !== null, `${title.id} underline pixels exist`);
    assert.ok(pixels.underlineTop >= pixels.textBottom + 3, `${title.id}: underline top ${pixels.underlineTop} >= glyph bottom ${pixels.textBottom} + 3px`);
    assert.ok(pixels.underlineRows >= 2 && pixels.underlineRows <= 4, `${title.id}: underline rows ${pixels.underlineRows}`);
    if (pixels.nextGlyphTop !== null) {
      assert.ok(pixels.underlineBottom <= pixels.nextGlyphTop - 2, `${title.id}: underline bottom ${pixels.underlineBottom} must keep >=2px gap to next line glyph top ${pixels.nextGlyphTop} (${next.id})`);
    }
    checks.push({ id: title.id, textBottom: pixels.textBottom, underlineTop: pixels.underlineTop, underlineBottom: pixels.underlineBottom, nextGlyphTop: pixels.nextGlyphTop, nextY: next.y });
  }
  assert.equal(checks.length, 2);
});
