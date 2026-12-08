import { api } from '../api.js';
import { projectCard } from '../components.js';
import { confirmDialog, emptyState, toast } from '../ui.js';
import { esc, icon } from '../util.js';

let filter = 'all';
let keyword = '';

export async function projectsView(ctx) {
  const boot = ctx.state.boot;
  const avatars = boot.avatars || [];
  let items = [];
  try {
    items = (await api.projects()).items;
    ctx.state.projects = items;
  } catch (error) {
    toast(error.message, 'error');
  }

  const filters = [
    { id: 'all', label: '全部' },
    { id: 'draft', label: '草稿' },
    { id: 'rendering', label: '生成中' },
    { id: 'done', label: '已完成' },
    { id: 'failed', label: '失败' },
  ];

  function matches(project) {
    const statusOk = filter === 'all' || project.status === filter || (filter === 'rendering' && project.status === 'queued');
    const text = `${project.title} ${project.topic} ${project.platform}`.toLowerCase();
    const keywordOk = !keyword || text.includes(keyword.toLowerCase());
    return statusOk && keywordOk;
  }

  const visible = items.filter(matches);

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">作品库</div>
        <h1>所有口播项目</h1>
        <p>共 ${items.length} 个项目，其中 ${items.filter((item) => item.status === 'done').length} 条已出片。</p>
      </div>
      <div class="page-actions">
        ${items.filter((item) => item.status === 'draft').length ? `<button class="btn btn--ghost" data-action="render-drafts">${icon('film', 'icon--sm')} 渲染全部草稿（${items.filter((item) => item.status === 'draft').length}）</button>` : ''}
        <a class="btn btn--primary" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>
      </div>
    </div>
    <div class="toolbar">
      ${filters.map((item) => `<button class="chip ${filter === item.id ? 'is-active' : ''}" data-filter="${item.id}">
        ${esc(item.label)}<span class="tiny faint">${item.id === 'all' ? items.length : items.filter((project) => project.status === item.id || (item.id === 'rendering' && project.status === 'queued')).length}</span>
      </button>`).join('')}
      <div class="toolbar__spacer"></div>
      <div style="position:relative">
        ${icon('search', 'icon--sm')}
        <input class="input" id="project-search" placeholder="搜索标题 / 选题" style="padding-left:32px;height:34px;width:220px" value="${esc(keyword)}" />
      </div>
    </div>
    <div id="project-grid">
      ${visible.length
        ? `<div class="grid-3">${visible.map((project) => projectCard(project, avatars)).join('')}</div>`
        : emptyState('film', '没有匹配的项目', '换一个筛选条件，或者直接开一条新的口播。', `<a class="btn btn--primary btn--sm" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>`)}
    </div>
  </div>`;

  return {
    html,
    mount(root) {
      root.querySelector('[data-action="render-drafts"]')?.addEventListener('click', async () => {
        const drafts = items.filter((project) => project.status === 'draft');
        if (!drafts.length) return;
        const ok = await confirmDialog({
          title: '渲染全部草稿',
          message: `将把 ${drafts.length} 条草稿依次排入渲染队列，每条都会带数字人口型动画、字幕与片尾。可以在任务中心查看进度。`,
          confirmText: '开始渲染',
        });
        if (!ok) return;
        let queued = 0;
        for (const project of drafts) {
          try {
            await api.renderProject(project.id);
            queued += 1;
          } catch {
            /* skip */
          }
        }
        toast(queued ? `已排队 ${queued} 条渲染任务` : '排队失败', queued ? 'success' : 'error');
        ctx.navigate('/jobs');
      });
      root.querySelectorAll('[data-filter]').forEach((button) => {        button.addEventListener('click', () => {
          filter = button.dataset.filter;
          ctx.refresh();
        });
      });
      const search = root.querySelector('#project-search');      search?.addEventListener('input', () => {
        keyword = search.value;
        const grid = root.querySelector('#project-grid');
        const list = items.filter(matches);
        grid.innerHTML = list.length
          ? `<div class="grid-3">${list.map((project) => projectCard(project, avatars)).join('')}</div>`
          : emptyState('film', '没有匹配的项目', '换一个筛选条件，或者直接开一条新的口播。');
      });
    },
  };
}
