import { emptyState } from '../../ui.js';
import { esc, icon } from '../../util.js';

const EXPRESSION_LABELS = {
  blank: '无表情',
  smile: '微笑',
  happy: '开心',
  laugh: '大笑',
  surprised: '惊讶',
  confused: '疑惑',
  focused: '认真',
  worried: '担心',
};

const KIND_LABELS = {
  'hand-drawn': '手绘',
  'ppt-steps': '流程步骤',
  'ppt-compare-cards': '要点卡片/对比',
  'ppt-metrics': '关键数据',
  'ppt-quote': '金句观点',
  'ppt-matrix': '四象限矩阵',
  custom: '自定义',
};

export function illustrationPane(project) {
  const items = project.media?.illustrations || [];
  const toolbar = `<div class="toolbar">
    <span class="tiny faint">火柴人「小火」手绘图 · 按分镜自动匹配隐喻，视频里人物按场景做动作</span>
    <div class="toolbar__spacer"></div>
    <button class="btn btn--sm btn--ghost" data-gen-illus>${icon('refresh', 'icon--sm')} 重新生成</button>
  </div>`;
  if (!items.length) {
    return `<div class="tab-pane">${toolbar}
      ${emptyState('image', '还没有手绘图', '开启后每个镜头都会配一张火柴人手绘图；也可以现在单独生成，先看效果。', '<button class="btn btn--primary btn--sm" data-gen-illus>生成手绘图</button>')}
    </div>`;
  }
  return `<div class="tab-pane">${toolbar}
    <div class="illus-grid">
      ${items.map((item) => `<figure class="illus-card" data-illus="${esc(item.shotId)}">
        <a href="${esc(item.url)}" target="_blank" rel="noreferrer"><img src="${esc(item.url)}" alt="${esc(item.sceneName)}" loading="lazy"></a>
        <figcaption>
          <div class="illus-card__title"><b>${esc(item.sceneName)}</b>${item.kind && item.kind !== 'hand-drawn' ? ` <span class="tiny faint">${esc(KIND_LABELS[item.kind] || item.kind)}</span>` : ''}<span class="tiny faint mono">${(item.start || 0).toFixed(1)}–${(item.end || 0).toFixed(1)}s</span></div>
          <div class="tiny faint">${esc((item.labels || []).join(' · '))}${item.expression && item.expression !== 'blank' ? ` · ${EXPRESSION_LABELS[item.expression] || ''}` : ''}</div>
        </figcaption>
      </figure>`).join('')}
    </div>
    <p class="tiny faint" style="margin-top:14px;line-height:1.7">
      每个镜头开头先给主播约 0.9 秒满屏，然后切到这一段的手绘图，主播缩成右上角画中画继续露脸。分镜脚本里可以逐段换场景；「重新生成」会按当前脚本重新规划全部配图，要让新图进入成片还需要重新生成一次成片。
    </p>
  </div>`;
}
