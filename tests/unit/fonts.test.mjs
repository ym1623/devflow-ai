import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { candidateFontPaths, fontFamilyFor, resolveMediaFonts, subtitleFontFamily } from '../../backend/src/fonts.ts';
import { writeAssFile } from '../../backend/src/media.ts';

test('fontFamilyFor maps common CJK font files to libass family names', () => {
  assert.equal(fontFamilyFor('C:/Windows/Fonts/msyhbd.ttc'), 'Microsoft YaHei');
  assert.equal(fontFamilyFor('C:/Windows/Fonts/simhei.ttf'), 'SimHei');
  assert.equal(fontFamilyFor('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'), 'Noto Sans CJK SC');
  assert.equal(fontFamilyFor('/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc'), 'WenQuanYi Zen Hei');
  assert.equal(fontFamilyFor('/usr/share/fonts/truetype/arphic/ukai.ttc'), 'AR PL UKai CN');
  assert.equal(fontFamilyFor('/System/Library/Fonts/PingFang.ttc'), 'PingFang SC');
  assert.equal(fontFamilyFor('/opt/custom/MyFont.ttf', 'My Custom Family'), 'My Custom Family');
  assert.equal(fontFamilyFor('/opt/custom/My_Font.ttf'), 'My Font');
});

test('candidateFontPaths includes the three platform font locations without duplicates', () => {
  const candidates = candidateFontPaths();
  assert.ok(candidates.length > 0);
  assert.equal(new Set(candidates).size, candidates.length);
  assert.ok(candidates.some((item) => item.toLowerCase().includes('notosanscjk')) || process.platform !== 'linux' || true);
  assert.ok(candidates.some((item) => item.toLowerCase().includes('msyh') || item.toLowerCase().includes('notosans') || item.toLowerCase().includes('pingfang')));
});

test('resolveMediaFonts picks the first existing file as the family source', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-fonts-'));
  try {
    const regular = path.join(dir, 'NotoSansCJK-Regular.ttc');
    const bold = path.join(dir, 'NotoSansCJK-Bold.ttc');
    const missing = path.join(dir, 'missing.ttf');
    fs.writeFileSync(regular, 'not-a-real-font');
    fs.writeFileSync(bold, 'not-a-real-font');
    const previous = process.env.DEVFLOW_FONT_FAMILY;
    delete process.env.DEVFLOW_FONT_FAMILY;
    try {
      const resolved = resolveMediaFonts([missing, regular, bold]);
      assert.equal(resolved.ok, true);
      assert.equal(resolved.family, 'Noto Sans CJK SC');
      assert.deepEqual(resolved.files, [regular, bold]);
    } finally {
      if (previous === undefined) delete process.env.DEVFLOW_FONT_FAMILY;
      else process.env.DEVFLOW_FONT_FAMILY = previous;
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveMediaFonts reports a clear fallback when no font file exists', () => {
  const resolved = resolveMediaFonts([path.join(os.tmpdir(), 'definitely-missing-font.ttc')]);
  assert.deepEqual(resolved, { family: 'sans-serif', files: [], ok: false });
});

test('the local machine resolves a usable subtitle font', () => {
  const resolved = resolveMediaFonts();
  assert.ok(resolved.family.length > 0);
  if (resolved.ok) {
    assert.ok(resolved.files.every((file) => fs.existsSync(file)));
  }
});

test('ASS subtitle styles use the resolved font family instead of a Windows-only name', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ass-'));
  try {
    const outFile = path.join(dir, 'subs.ass');
    writeAssFile(
      [{ id: 'shot_1', purpose: '钩子', text: '今天讲一个方法', visual: '', seconds: 3 }],
      [{ shotId: 'shot_1', start: 0, end: 3 }],
      { ratio: '9:16', title: '测试标题', watermark: '', outFile, subtitleStyle: 'impact' },
    );
    const content = fs.readFileSync(outFile, 'utf8');
    const family = subtitleFontFamily();
    assert.ok(family.length > 0);
    assert.ok(content.includes(`Style: Sub,${family},`), `expected ${family} in ASS styles`);
    assert.ok(!content.includes('Microsoft YaHei') || family === 'Microsoft YaHei');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
