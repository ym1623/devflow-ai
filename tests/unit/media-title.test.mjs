import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { titleLayout, writeAssFile } from '../../backend/src/media.ts';

const tempDirs = [];
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const sizeOf = (ratio, resolution) => {
  const scale = resolution === '720p' ? 2 / 3 : 1;
  const base = ratio === '16:9' ? [1920, 1080] : ratio === '1:1' ? [1080, 1080] : [1080, 1920];
  return { width: Math.round((base[0] * scale) / 2) * 2, height: Math.round((base[1] * scale) / 2) * 2 };
};

const writeAss = (ratio, resolution, title) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devflow-ass-title-'));
  const file = path.join(dir, 'subs.ass');
  tempDirs.push(dir);
  writeAssFile(
    [{ id: 's1', purpose: '钩子', text: '测试字幕不会受影响。', visual: '', seconds: 2 }],
    [{ shotId: 's1', start: 0, end: 2 }],
    {
      ratio,
      title,
      watermark: '@测试',
      outFile: file,
      subtitleStyle: 'impact',
      resolution,
    },
  );
  return fs.readFileSync(file, 'utf8');
};

for (const ratio of ['9:16', '16:9', '1:1']) {
  for (const resolution of ['1080p', '720p']) {
    test(`title stays left of the PiP safe area (${ratio} ${resolution})`, () => {
      const layout = titleLayout(ratio, resolution);
      const size = sizeOf(ratio, resolution);
      const margin = Math.round(size.width * 0.028);
      // Mirror the PiP geometry in renderVideo/renderVideoSegmented and renderDriverVideo.
      const normalPipW = Math.round(size.width * (ratio === '16:9' ? 0.115 : ratio === '1:1' ? 0.17 : 0.20));
      const driverPipW = Math.round(size.width * (ratio === '16:9' ? 0.15 : 0.20));
      const pipLefts = [size.width - normalPipW - margin, size.width - driverPipW - margin];
      const tightestPipLeft = Math.min(...pipLefts);

      assert.ok(layout.right < layout.pipLeft, 'title safe right edge stays shy of the PiP left edge');
      assert.ok(layout.pipLeft <= tightestPipLeft, 'the reserved PiP box covers every render path');
      assert.ok(layout.gap >= 8, 'a visible gap is kept between title and PiP');

      const title = '这是一个很长的口播视频标题用来验证标题安全区域不会压到右上角画中画';
      const ass = writeAss(ratio, resolution, title);

      const styleLine = ass.split('\n').find((line) => line.startsWith('Style: Title,'));
      assert.ok(styleLine, 'Title style exists');
      const style = styleLine.split(',');
      const styleFontSize = Number(style[2]);
      assert.equal(styleFontSize, layout.fontSize);
      assert.equal(style[18], '8', 'style keeps the top-centre alignment');
      assert.equal(Number(style[19]), layout.left, 'MarginL matches the safe area');
      assert.equal(Number(style[20]), size.width - layout.right, 'MarginR reserves the PiP column');
      assert.equal(Number(style[21]), layout.top, 'MarginV keeps the original top offset');

      const event = ass.split('\n').find((line) => line.startsWith('Dialogue: 1,'));
      assert.ok(event, 'Title dialogue exists');
      const pos = event.match(/\\pos\((\d+),(\d+)\)/);
      const clip = event.match(/\\clip\((\d+),0,(\d+),(\d+)\)/);
      assert.ok(pos, 'Title uses explicit positioning');
      assert.ok(clip, 'Title is clipped to the safe area');
      assert.match(event, /\\an8/);
      assert.equal(Number(pos[1]), layout.centerX);
      assert.equal(Number(pos[2]), layout.top);
      assert.equal(Number(clip[1]), layout.left);
      assert.equal(Number(clip[2]), layout.right);
      assert.equal(Number(clip[3]), size.height);
      assert.ok(Number(clip[2]) <= tightestPipLeft - layout.gap, 'title clip never enters the PiP column');

      const text = event.slice(event.indexOf('}') + 1);
      const lines = text.split('\\N');
      assert.ok(lines.length >= 1 && lines.length <= 3, `title wraps into at most three lines (got ${lines.length})`);
      for (const line of lines) {
        assert.ok(line.length > 0);
        assert.ok(!/^[，。！？、；：,.!?;:…]/.test(line), `line does not start with punctuation: "${line}"`);
        // CJK glyph advance is ~1.0em plus the 1px letter spacing in the Title style.
        const renderedWidth = line.length * styleFontSize + Math.max(0, line.length - 1);
        assert.ok(
          renderedWidth <= Number(clip[2]) - Number(clip[1]) + 2,
          `title line "${line}" fits inside the safe area (${renderedWidth}px <= ${Number(clip[2]) - Number(clip[1])}px)`,
        );
      }
      assert.ok(!/[\u4e00-\u9fa5]\\N[，。！？、；：]/.test(text), 'no wrapped line starts with punctuation');
    });
  }
}

test('a short title stays on one line and keeps the same safe clip', () => {
  const ass = writeAss('9:16', '1080p', '短标题');
  const event = ass.split('\n').find((line) => line.startsWith('Dialogue: 1,'));
  const text = event.slice(event.indexOf('}') + 1);
  assert.equal(text, '短标题');
  assert.ok(!text.includes('\\N'));
});
