import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreRing, tabsHtml } from '../../frontend/public/js/views/project/common.js';
import { playerPane } from '../../frontend/public/js/views/project/player.js';
import { shotsPane } from '../../frontend/public/js/views/project/shots.js';
import { illustrationPane } from '../../frontend/public/js/views/project/illustrations.js';
import { carouselPane } from '../../frontend/public/js/views/project/carousel.js';
import { qcPane } from '../../frontend/public/js/views/project/qc.js';
import { publishPane } from '../../frontend/public/js/views/project/publish.js';
import { jobsPane } from '../../frontend/public/js/views/project/jobs.js';

const project = {
  id: 'prj_split',
  title: '拆分测试',
  status: 'draft',
  platform: '抖音',
  ratio: '9:16',
  topic: '测试',
  angle: '角度',
  subtitleStyle: 'impact',
  outroEnabled: true,
  outroText: '关注我',
  speed: 1,
  avatarId: 'av_stick',
  voiceId: 'vo_xiaoxiao',
  bgm: 'none',
  targetDuration: 30,
  script: {
    title: '拆分测试',
    tone: '干货',
    persona: '主理人',
    hook: '开场',
    shots: [
      { id: 'shot_1', purpose: '钩子', text: '第一句口播文案', visual: '正面', seconds: 5 },
      { id: 'shot_2', purpose: '行动', text: '关注我', visual: '正面', seconds: 5 },
    ],
  },
  publish: {
    titles: ['标题一'],
    description: '描述',
    tags: ['干货'],
    coverText: '封面',
    bestTime: '晚上八点',
    platformTips: ['提示一'],
  },
  qc: {
    score: 88,
    generatedAt: '2026-12-18T00:00:00.000Z',
    checks: [
      { id: 'hook', label: '前 3 秒钩子', status: 'pass', detail: '不错' },
      { id: 'duration', label: '总时长匹配', status: 'warn', detail: '略短', fix: '补充内容' },
    ],
  },
  cost: { currency: 'CNY', engine: 'local', total: 0, cloudTotal: 0, lines: [] },
  media: {
    illustrations: [{ shotId: 'shot_1', scene: 'bulb', sceneName: '灯泡', labels: ['想法'], start: 0.9, end: 4.2, url: '/media/x.png' }],
    carousel: { pages: [{ index: 1, kind: 'cover', url: '/media/c1.png' }] },
  },
};

test('project panes render independently from the split modules', () => {
  assert.match(tabsHtml('shots'), /data-tab="shots"/);
  assert.match(tabsHtml('jobs'), /data-tab="jobs"/);
  assert.match(scoreRing(88), /88/);

  const player = playerPane(project, {}, { image: '/media/a.png' }, { playing: false, playIndex: -1 });
  assert.match(player, /试听分镜/);
  assert.match(player, /bg-impact\.png/);
  const renderedPlayer = playerPane(
    { ...project, media: { videoUrl: '/media/projects/p/video.mp4?v=abc', posterUrl: '/media/projects/p/poster.jpg?v=abc', srtUrl: '/media/projects/p/subtitles.srt?v=abc', assUrl: '/media/projects/p/subtitles.ass?v=abc', durationSec: 10 } },
    {},
    null,
    { playing: false, playIndex: -1 },
  );
  assert.match(renderedPlayer, /subtitles\.ass\?v=abc/);
  assert.match(renderedPlayer, /字幕 ASS/);

  const shots = shotsPane(project, { meta: { illustrationScenes: [{ id: 'bulb', name: '灯泡' }] } }, { dirty: false });
  assert.match(shots, /data-shot="shot_1"/);
  assert.match(shots, /第一句口播文案/);
  assert.match(shots, /保存脚本/);

  const illus = illustrationPane(project);
  assert.match(illus, /illus-card/);
  assert.match(illus, /灯泡/);

  const carousel = carouselPane(project);
  assert.match(carousel, /carousel-card/);
  assert.match(carousel, /下载图文包/);

  const qc = qcPane(project);
  assert.match(qc, /质检得分 88/);
  assert.match(qc, /data-fix="duration"/);

  const publish = publishPane(project);
  assert.match(publish, /标题一/);
  assert.match(publish, /#干货/);

  const jobs = jobsPane(project, [
    { id: 'job_1', projectId: 'prj_split', status: 'failed', stage: '生成失败', progress: 40, logs: [], error: 'boom', createdAt: new Date().toISOString() },
    { id: 'job_2', projectId: 'prj_split', status: 'done', stage: '已完成', progress: 100, logs: [{ level: 'success', message: '耗时分解：配音 1.0s · 口型同步 2.0s · 分镜动画 3.0s · 合成 1.0s · 总耗时 7.0s' }], error: null, createdAt: new Date().toISOString() },
  ]);
  assert.match(jobs, /data-retry-job="job_1"/);
  assert.match(jobs, /boom/);
  assert.match(jobs, /data-job-timing/);
  assert.match(jobs, /口型同步 2\.0s/);
  assert.match(jobs, /分镜动画 3\.0s/);
});
