import { api } from '../api.js';
import { esc, fmtDuration, fmtRelative, greeting, icon, todayLabel } from '../util.js';
import { jobMini, projectCard } from '../components.js';
import { debounce } from '../util.js';

const PIPELINE = [
  { name: '选题', note: '3 个差异化角度' },
  { name: '脚本分镜', note: '钩子 / 方法 / CTA' },
  { name: '数字人', note: '形象与画面模板' },
  { name: '配音', note: '神经音色 / 本地兜底' },
  { name: '成片渲染', note: '字幕 · 竖屏 · 封面' },
  { name: '发布文案', note: '标题 / 标签 / 时间' },
];

export async function dashboardView(ctx) {
  const { state } = ctx;
  const boot = state.boot;
  const projects = state.projects || [];
  const avatars = boot.avatars || [];
  const recent = projects.slice(0, 3);
  const activeJobs = (state.jobs || []).filter((job) => ['running', 'queued'].includes(job.status)).slice(0, 3);
  const doneProjects = projects.filter((project) => project.status === 'done');
  const totalSeconds = doneProjects.reduce((sum, project) => sum + (project.media?.durationSec || 0), 0);
  const health = boot.health || {};
  let scheduledPlans = state.scheduledPlans;
  if (!Array.isArray(scheduledPlans)) {
    try {
      scheduledPlans = (await api.plans('?status=scheduled')).items;
    } catch {
      scheduledPlans = [];
    }
    state.scheduledPlans = scheduledPlans;
  }
  const nextPlan = scheduledPlans[0];
  const planStats = boot.stats.plans || { scheduled: 0, published: 0 };

  const html = `
    <section class="hero">
      <div class="eyebrow">今日工作台 · ${esc(todayLabel())}</div>
      <div class="hero__title">
        <h1 class="h1">${greeting()}，主理人。<br /><span class="display" style="color:var(--gold)">今天，想说什么？</span></h1>
        <p class="hero__sub">把一句选题交给工场，选题、脚本、数字人、配音、字幕与成片一次走完。本地渲染，不上传素材。</p>
      </div>
      <form class="composer" id="composer" autocomplete="off">
        <span class="composer__icon">${icon('spark')}</span>
        <input id="composer-topic" placeholder="输入一个选题，例如：AI 数字人探店怎么接第一单商单" aria-label="选题" />
        <select class="select" id="composer-platform" aria-label="平台">
          ${boot.meta.platforms.map((item) => `<option value="${esc(item)}">${esc(item)}</option>`).join('')}
        </select>
        <select class="select" id="composer-duration" aria-label="时长">
          ${[30, 45, 60, 90].map((item) => `<option value="${item}" ${item === 60 ? 'selected' : ''}>${item} 秒</option>`).join('')}
        </select>
        <button class="btn btn--primary" type="submit">${icon('wand', 'icon--sm')} 生成选题</button>
      </form>
      <div class="composer__hint">
        <span>${icon('bolt', 'icon--sm')} 3 个角度 · 20 秒生成</span>
        <span>${icon('target', 'icon--sm')} 按平台匹配钩子</span>
        <span>${icon('film', 'icon--sm')} 竖屏 9:16 成片</span>
      </div>
    </section>

    <div class="grid-4" style="margin-top:24px">
      <div class="stat">
        <div class="stat__label">本周新建</div>
        <div class="stat__value mono">${boot.stats.weekNew}<small>条</small></div>
        <div class="stat__foot">累计 ${boot.stats.projects} 个项目</div>
      </div>
      <div class="stat">
        <div class="stat__label">已出片</div>
        <div class="stat__value mono">${doneProjects.length}<small>条</small></div>
        <div class="stat__foot">${doneProjects.length ? `最近 ${fmtRelative(doneProjects[0].updatedAt)}` : '还没有成片，先开一条'}</div>
      </div>
      <div class="stat">
        <div class="stat__label">成片总时长</div>
        <div class="stat__value mono">${fmtDuration(totalSeconds)}</div>
        <div class="stat__foot">${totalSeconds ? '可直接用于矩阵分发' : '本地合成，无时长限制'}</div>
      </div>
      <div class="stat">
        <div class="stat__label">本地成本</div>
        <div class="stat__value mono">¥0.00</div>
        <div class="stat__foot">${health.ffmpeg?.ok ? 'FFmpeg + 神经音色已就绪' : 'FFmpeg 未就绪，仍可生成脚本'}</div>
      </div>
    </div>

    <div class="section-title">
      <h2>一条口播的六个环节</h2>
      <span class="link">全部在本机完成 ${icon('arrow-right', 'icon--sm')}</span>
    </div>
    <div class="pipeline">
      ${PIPELINE.map((step, index) => `<div class="pipeline__step">
        <span class="pipeline__num mono">0${index + 1}</span>
        <div>
          <div class="pipeline__name">${step.name}</div>
          <div class="pipeline__note">${step.note}</div>
        </div>
      </div>`).join('')}
    </div>

    <div class="section-title">
      <h2>最近作品</h2>
      <a class="link" href="/projects" data-link>查看全部 ${icon('arrow-right', 'icon--sm')}</a>
    </div>
    <div class="detail">
      <div>
        ${recent.length
          ? `<div class="recent">${recent.map((project) => projectCard(project, avatars)).join('')}</div>`
          : `<div class="empty">
              <div class="empty__icon">${icon('film', 'icon--lg')}</div>
              <h3>还没有作品</h3>
              <p>在上面输入一个选题，或从示例项目开始体验完整的口播流水线。</p>
              <a class="btn btn--primary btn--sm" href="/create" data-link>${icon('plus', 'icon--sm')} 新建口播</a>
            </div>`}
      </div>
      <div class="side-stack">
        ${activeJobs.length
          ? `<div class="panel"><div class="panel__head"><div class="h3">正在生成</div><span class="badge badge--accent">${icon('bolt', 'icon--sm')} 实时</span></div>
              <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
                ${activeJobs.map((job) => jobMini(job, projects.find((p) => p.id === job.projectId)?.title)).join('')}
                <a class="link-btn" href="/jobs" data-link>打开任务中心 ${icon('arrow-right', 'icon--sm')}</a>
              </div></div>`
          : `<div class="tip-card">
              <div class="tip-card__title">${icon('spark', 'icon--sm')} 提示</div>
              <p>先写钩子，再写方法。前 3 秒决定观众是否留下，最后一句决定他们是否互动。</p>
              <div style="margin-top:12px"><a class="btn btn--ghost btn--sm" href="/library" data-link>${icon('library', 'icon--sm')} 看看素材库</a></div>
            </div>`}
        <div class="panel">
          <div class="panel__head"><div class="h3">发布台</div><a class="link-btn" href="/publish" data-link>去排期 ${icon('arrow-right', 'icon--sm')}</a></div>
          <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
            ${nextPlan
              ? `<div class="job-mini">
                  <div class="job-mini__top">
                    <span class="job-mini__title">${esc(nextPlan.title)}</span>
                    <span class="badge badge--gold">待发布</span>
                  </div>
                  <div class="tiny faint">${new Date(nextPlan.scheduledAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · ${esc(nextPlan.platform)} · ${esc(nextPlan.accountName || '未指定账号')}</div>
                </div>`
              : '<p class="small muted" style="margin:0">还没有待发布的计划。选一条成片排进日历，让账号保持更新节奏。</p>'}
            <div class="tiny faint">累计已发布 ${planStats.published || 0} 条 · 待发布 ${planStats.scheduled || 0} 条</div>
          </div>
        </div>
        <div class="panel">
          <div class="panel__head"><div class="h3">引擎状态</div><a class="link-btn" href="/settings" data-link>设置</a></div>
          <div class="panel__body" style="display:flex;flex-direction:column;gap:10px">
            ${[
              ['FFmpeg 渲染', health.ffmpeg?.ok, health.ffmpeg?.ok ? '本地合成可用' : '需要安装 FFmpeg'],
              ['Edge 神经音色', health.tts?.edge, health.tts?.edge ? '自然中文人声' : '将回退到系统音色'],
              ['本地语音兜底', health.tts?.sapi, health.tts?.sapi ? '离线可用' : '不可用'],
              ['AI 脚本引擎', Boolean(health.llm?.configured), health.llm?.configured ? health.llm.model : '本地规则引擎'],
            ].map(([label, ok, note]) => `<div style="display:flex;align-items:center;gap:9px;font-size:12.5px">
              <span class="dot ${ok ? 'dot--ok' : 'dot--warn'}"></span>
              <span>${label}</span>
              <span class="faint" style="margin-left:auto;font-size:11px">${esc(note)}</span>
            </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;

  const softRefresh = debounce(() => {
    void ctx.reloadBoot();
    ctx.refresh();
  }, 900);

  return {
    html,
    softRefresh,
    mount(root) {
      const form = root.querySelector('#composer');
      const input = root.querySelector('#composer-topic');
      form?.addEventListener('submit', (event) => {
        event.preventDefault();
        const topic = input.value.trim();
        if (!topic) {
          input.focus();
          input.placeholder = '先写一个选题，比如：口播开头怎么写';
          return;
        }
        const platform = root.querySelector('#composer-platform').value;
        const duration = root.querySelector('#composer-duration').value;
        ctx.navigate(`/create?topic=${encodeURIComponent(topic)}&platform=${encodeURIComponent(platform)}&duration=${duration}`);
      });
      root.querySelectorAll('[data-example]').forEach((chip) => {
        chip.addEventListener('click', () => {
          input.value = chip.dataset.example;
          input.focus();
        });
      });
    },
  };
}
