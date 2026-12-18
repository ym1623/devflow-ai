import { esc, icon } from '../../util.js';

export function publishPane(project) {
  const publish = project.publish || { titles: [], tags: [], description: '', coverText: '', bestTime: '', platformTips: [] };
  return `<div class="tab-pane publish-block">
    <div class="publish-field">
      <div class="publish-field__head"><span>标题候选（${esc(project.platform)}）</span><button class="link-btn" data-action="regen-publish">${icon('refresh', 'icon--sm')} 重新生成</button></div>
      ${publish.titles.map((title) => `<div class="publish-value" style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">
        <span>${esc(title)}</span>
        <button class="btn btn--icon btn--sm btn--ghost" data-copy="${esc(title)}" title="复制">${icon('copy', 'icon--sm')}</button>
      </div>`).join('') || '<div class="publish-value muted">暂无标题</div>'}
    </div>
    <div class="publish-field">
      <div class="publish-field__head"><span>发布描述</span><button class="link-btn" data-copy="${esc(publish.description)}">${icon('copy', 'icon--sm')} 复制</button></div>
      <div class="publish-value">${esc(publish.description)}</div>
    </div>
    <div class="publish-field">
      <div class="publish-field__head"><span>话题标签</span><button class="link-btn" data-copy="${esc(publish.tags.map((tag) => '#' + tag).join(' '))}">${icon('copy', 'icon--sm')} 复制</button></div>
      <div class="tag-row">${publish.tags.map((tag) => `<span class="chip chip--static">#${esc(tag)}</span>`).join('')}</div>
    </div>
    <div class="grid-2">
      <div class="publish-field">
        <div class="publish-field__head"><span>封面文案</span><button class="link-btn" data-copy="${esc(publish.coverText)}">${icon('copy', 'icon--sm')} 复制</button></div>
        <div class="publish-value">${esc(publish.coverText)}</div>
      </div>
      <div class="publish-field">
        <div class="publish-field__head"><span>建议发布时间</span></div>
        <div class="publish-value">${esc(publish.bestTime)}</div>
      </div>
    </div>
    <div class="publish-field">
      <div class="publish-field__head"><span>平台适配提示</span></div>
      <ul style="display:flex;flex-direction:column;gap:6px">
        ${(publish.platformTips || []).map((tip) => `<li class="small muted" style="display:flex;gap:7px"><span class="accent">·</span>${esc(tip)}</li>`).join('')}
      </ul>
    </div>
  </div>`;
}
