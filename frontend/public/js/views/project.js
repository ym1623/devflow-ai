import { api } from '../api.js';
import { costTable, progressMarkup } from '../components.js';
import { confirmDialog, copyText, emptyState, modal, speak, stopSpeaking, toast } from '../ui.js';
import { debounce, esc, estimateSeconds, fmtDuration, fmtRelative, icon, statusMeta, uid } from '../util.js';

let ui = {
  tab: 'shots',
  dirty: false,
  project: null,
  jobs: [],
  playing: false,
  playIndex: -1,
};

function templateBackground(style) {
  return `/media/backgrounds/bg-${style || 'impact'}.png`;
}

function tabsHtml(active) {
  const tabs = [
    { id: 'shots', label: '分镜脚本' },
    { id: 'illus', label: '手绘图' },
    { id: 'carousel', label: '图文版' },
    { id: 'qc', label: '质检报告' },
    { id: 'publish', label: '发布包' },
    { id: 'jobs', label: '任务记录' },
  ];
  return `<div class="tabs">${tabs.map((tab) => `<button class="tab ${active === tab.id ? 'is-active' : ''}" data-tab="${tab.id}">${tab.label}</button>`).join('')}</div>`;
}

function carouselPane(project) {
  const carousel = project.media?.carousel;
  const pages = carousel?.pages || [];
  const kindLabel = { cover: '封面', content: '内容页', closing: '结尾' };
  const toolbar = `<div class="toolbar">
    <span class="tiny faint">1080×1440 图文 · 封面 + 每段一页 + 结尾，可直接发小红书 / 公众号</span>
    <div class="toolbar__spacer"></div>
    ${pages.length ? `<a class="btn btn--sm btn--ghost" href="/api/projects/${project.id}/carousel.zip" download>${icon('download', 'icon--sm')} 下载图文包</a>` : ''}
    <button class="btn btn--sm ${pages.length ? 'btn--ghost' : 'btn--primary'}" data-gen-carousel>${icon('refresh', 'icon--sm')} ${pages.length ? '重新生成' : '生成图文版'}</button>
  </div>`;
  if (!pages.length) {
    return `<div class="tab-pane">${toolbar}
      ${emptyState('layers', '还没有图文版', '把这条口播的分镜和手绘图排成 1080×1440 的图文：封面用标题，正文每段一页，结尾是行动号召。', '<button class="btn btn--primary btn--sm" data-gen-carousel>生成图文版</button>')}
    </div>`;
  }
  return `<div class="tab-pane">${toolbar}
    <div class="carousel-grid">
      ${pages.map((page) => `<figure class="carousel-card">
        <a href="${esc(page.url)}" target="_blank" rel="noreferrer"><img src="${esc(page.url)}" alt="第 ${page.index} 页" loading="lazy"></a>
        <figcaption>
          <span class="badge badge--sm">${kindLabel[page.kind] || '页面'}</span>
          <span class="tiny faint mono">${page.index} / ${pages.length}</span>
        </figcaption>
      </figure>`).join('')}
    </div>
    <p class="tiny faint" style="margin-top:14px;line-height:1.7">
      下载包内含全部页面与一段可直接粘贴的文案（caption.txt）。想换画面就回「手绘图」逐段换场景，再点这里的「重新生成」。
    </p>
  </div>`;
}

const EXPRESSION_LABELS = {
  blank: '无表情', smile: '微笑', happy: '开心', laugh: '大笑', surprised: '惊讶', confused: '疑惑', focused: '认真', worried: '担心',
};

function illustrationPane(project) {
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
          <div class="illus-card__title"><b>${esc(item.sceneName)}</b><span class="tiny faint mono">${(item.start || 0).toFixed(1)}–${(item.end || 0).toFixed(1)}s</span></div>
          <div class="tiny faint">${esc((item.labels || []).join(' · '))}${item.expression && item.expression !== 'blank' ? ` · ${EXPRESSION_LABELS[item.expression] || ''}` : ''}</div>
        </figcaption>
      </figure>`).join('')}
    </div>
    <p class="tiny faint" style="margin-top:14px;line-height:1.7">
      每个镜头开头先给主播约 0.9 秒满屏，然后切到这一段的手绘图，主播缩成右上角画中画继续露脸。分镜脚本里可以逐段换场景；「重新生成」会按当前脚本重新规划全部配图，要让新图进入成片还需要重新生成一次成片。
    </p>
  </div>`;
}

function shotsPane(project, boot) {
  const script = ui.project?.script || project.script;
  const arts = new Map((project.media?.illustrations || []).map((item) => [item.shotId, item]));
  const scenes = boot?.meta?.illustrationScenes || [];
  return `<div class="tab-pane">
    <div class="toolbar">
      <span class="tiny faint">${script.shots.length} 个镜头 · 约 ${fmtDuration(script.shots.reduce((sum, shot) => sum + (shot.seconds || 0), 0))}</span>
      <div class="toolbar__spacer"></div>
      <button class="btn btn--sm btn--ghost" data-edit="add">${icon('plus', 'icon--sm')} 加镜头</button>
      <button class="btn btn--sm btn--primary" data-edit="save" ${ui.dirty ? '' : 'disabled'}>${icon('check', 'icon--sm')} 保存脚本</button>
    </div>
    <div class="shot-list" id="edit-shots">
      ${script.shots.map((shot, index) => {
        const art = arts.get(shot.id);
        return `<div class="shot" data-shot="${shot.id}">
        <div class="shot__index">
          <span class="shot__num mono">${String(index + 1).padStart(2, '0')}</span>
          <span class="shot__purpose">${esc(shot.purpose)}</span>
        </div>
        <div class="shot__art">
          ${art
            ? `<img src="${esc(art.url)}" alt="${esc(art.sceneName)}" loading="lazy" title="${esc((art.labels || []).join(' · '))}" />`
            : '<span class="shot__art-empty tiny faint">未配图</span>'}
          ${art?.custom ? '<span class="badge badge--sm badge--blue">自定义</span>' : ''}
          <select class="select select--mini" data-illus-scene="${shot.id}" title="换一张手绘图">
            ${scenes.map((item) => `<option value="${item.id}" ${art?.scene === item.id ? 'selected' : ''}>${esc(item.name)}</option>`).join('')}
          </select>
          <div class="shot__art-ops">
            <button class="btn btn--icon btn--sm btn--ghost" data-upload-illus="${shot.id}" title="上传自己的图片替换这一段的配图">${icon('image', 'icon--sm')}</button>
            ${art?.custom ? `<button class="btn btn--icon btn--sm btn--ghost" data-reset-illus="${shot.id}" title="恢复自动生成">${icon('refresh', 'icon--sm')}</button>` : ''}
          </div>
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-illus-file="${shot.id}" />
        </div>
        <textarea data-edit-text="${shot.id}" spellcheck="false">${esc(shot.text)}</textarea>
        <div class="shot__side">
          <span class="shot__secs mono">${(shot.seconds || 0).toFixed(1)}s</span>
          <div class="shot__ops">
            <button class="btn btn--icon btn--sm btn--ghost" data-move="-1" data-id="${shot.id}" ${index === 0 ? 'disabled' : ''}>${icon('arrow-left', 'icon--sm')}</button>
            <button class="btn btn--icon btn--sm btn--ghost" data-move="1" data-id="${shot.id}" ${index === script.shots.length - 1 ? 'disabled' : ''}>${icon('arrow-right', 'icon--sm')}</button>
            <button class="btn btn--icon btn--sm btn--ghost" data-del="${shot.id}">${icon('trash', 'icon--sm')}</button>
          </div>
        </div>
      </div>`;
      }).join('')}
    </div>
  </div>`;
}

function qcPane(project) {
  const qc = project.qc;
  if (!qc) {
    return `<div class="tab-pane">${emptyState('target', '还没有质检报告', '保存脚本后运行一次质检，系统会检查钩子、时长、风险词与口播节奏。', '<button class="btn btn--primary btn--sm" data-action="run-qc">运行质检</button>')}</div>`;
  }
  const iconMap = { pass: 'check', warn: 'alert', fail: 'x' };
  return `<div class="tab-pane">
    <div class="panel" style="margin-bottom:14px">
      <div class="score">
        ${scoreRing(qc.score)}
        <div>
          <div class="h3">质检得分 ${qc.score}</div>
          <div class="small muted" style="margin-top:3px">${qc.checks.filter((item) => item.status === 'pass').length} 项通过 · ${qc.checks.filter((item) => item.status === 'warn').length} 项建议 · ${qc.checks.filter((item) => item.status === 'fail').length} 项风险</div>
        </div>
        <div style="margin-left:auto;display:flex;gap:8px">
          <button class="btn btn--ghost btn--sm" data-action="run-qc">${icon('refresh', 'icon--sm')} 重新质检</button>
        </div>
      </div>
    </div>
    <div class="qc-list">
      ${qc.checks.map((check) => `<div class="qc-item qc-item--${check.status}">
        <div class="qc-item__icon">${icon(iconMap[check.status], 'icon--sm')}</div>
        <div style="min-width:0">
          <div class="qc-item__title">${esc(check.label)}
            <span class="badge ${check.status === 'pass' ? 'badge--green' : check.status === 'warn' ? 'badge--gold' : 'badge--red'}">${check.status === 'pass' ? '通过' : check.status === 'warn' ? '建议' : '风险'}</span>
          </div>
          <div class="qc-item__detail">${esc(check.detail)}</div>
          ${check.fix ? `<div class="qc-item__fix"><button class="btn btn--sm btn--soft" data-fix="${esc(check.id)}">${icon('wand', 'icon--sm')} ${esc(check.fix)}</button></div>` : ''}
        </div>
      </div>`).join('')}
    </div>
  </div>`;
}

function scoreRing(score) {
  const size = 74;
  const radius = (size - 8) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  const color = score >= 85 ? 'var(--green)' : score >= 70 ? 'var(--gold)' : 'var(--danger)';
  return `<div class="score__ring" style="width:${size}px;height:${size}px">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="6"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${radius}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"/>
    </svg>
    <div class="score__ring-value" style="color:${color}">${Math.round(score)}</div>
  </div>`;
}

function publishPane(project) {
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

function jobsPane(project, jobs) {
  const list = jobs.filter((job) => job.projectId === project.id);
  if (!list.length) {
    return `<div class="tab-pane">${emptyState('list', '还没有生成记录', '点击右上角「生成成片」，这里会记录每个阶段与耗时。')}</div>`;
  }
  return `<div class="tab-pane">${list.map((job) => `<div class="panel" style="margin-bottom:12px">
    <div class="panel__head">
      <div style="display:flex;align-items:center;gap:9px">
        ${statusMeta(job.status).label === '已完成' ? `<span class="badge badge--green">${icon('check', 'icon--sm')} 已完成</span>` : job.status === 'failed' ? `<span class="badge badge--red">${icon('alert', 'icon--sm')} 失败</span>` : job.status === 'interrupted' ? `<span class="badge badge--gold">${icon('alert', 'icon--sm')} 已中断</span>` : `<span class="badge badge--accent">${icon('bolt', 'icon--sm')} ${esc(job.stage)}</span>`}
        <span class="small muted">${esc(job.stage)}</span>
      </div>
      <div style="display:flex;gap:8px;align-items:center">
        ${job.status === 'running' || job.status === 'queued' ? `<button class="btn btn--sm btn--ghost" data-cancel-job="${job.id}">取消</button>` : ''}
        ${job.status === 'failed' || job.status === 'interrupted' ? `<button class="btn btn--sm btn--ghost" data-retry-job="${job.id}">重试</button>` : ''}
        <span class="tiny faint">${job.progress}%</span>
      </div>
    </div>
    <div class="panel__body">
      ${progressMarkup(job)}
      <div class="timeline" style="margin-top:12px">
        ${(job.logs || []).slice(-10).map((log) => `<div class="timeline__item timeline__item--${log.level === 'success' ? 'success' : log.level === 'error' ? 'error' : log.level === 'warn' ? 'warn' : 'info'}">
          <span class="timeline__time">${new Date(log.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
          <span class="timeline__dot"></span>
          <span class="timeline__text">${esc(log.message)}</span>
        </div>`).join('')}
      </div>
      ${job.error ? `<div class="badge badge--red" style="margin-top:8px">${esc(job.error)}</div>` : ''}
    </div>
  </div>`).join('')}</div>`;
}

function playerPane(project, boot, avatar) {
  if (project.media?.videoUrl) {
    return `<div class="player-card">
      <video src="${esc(project.media.videoUrl)}" poster="${esc(project.media.posterUrl || '')}" controls playsinline></video>
      <div class="player-bar">
        <span class="badge badge--green">${icon('check', 'icon--sm')} 成片已就绪</span>
        <span class="player-bar__time mono">${fmtDuration(project.media.durationSec)} · ${esc(project.ratio)}</span>
        <div class="player-bar__spacer"></div>
        <a class="btn btn--sm btn--ghost" href="${esc(project.media.videoUrl)}" download>${icon('download', 'icon--sm')} 下载</a>
        ${project.media.srtUrl ? `<a class="btn btn--sm btn--ghost" href="${esc(project.media.srtUrl)}" download>${icon('file', 'icon--sm')} 字幕</a>` : ''}
      </div>
    </div>`;
  }
  const shot = project.script.shots[ui.playIndex] || project.script.shots[0];
  return `<div class="player-card">
    <div class="player-card__empty" style="background-image:url('${templateBackground(project.subtitleStyle)}');background-size:cover;background-position:center">
      ${avatar ? `<img class="avatar-lg" src="${esc(avatar.image)}" alt="" />` : ''}
      <div style="position:relative;z-index:2;text-align:center;padding:0 24px">
        <div class="h3" style="text-shadow:0 2px 12px rgba(0,0,0,.6)">${esc(project.title)}</div>
        <p style="margin-top:6px">${project.status === 'rendering' || project.status === 'queued' ? '正在合成，请稍候…' : '分镜试听：用系统语音预演节奏，成片请点击生成。'}</p>
        <button class="btn btn--primary btn--sm" data-action="preview-play" style="margin-top:12px">
          ${icon(ui.playing ? 'pause' : 'play', 'icon--sm')} ${ui.playing ? '停止预演' : '试听分镜'}
        </button>
        ${shot ? `<div class="phone__sub" id="preview-subtitle" style="position:static;margin-top:14px;max-width:420px">${esc(shot.text)}</div>` : ''}
      </div>
    </div>
    <div class="player-bar">
      <span class="badge badge--muted">${icon('clock', 'icon--sm')} 草稿</span>
      <span class="player-bar__time mono">${fmtDuration(project.script.shots.reduce((sum, item) => sum + (item.seconds || 0), 0))} · ${esc(project.ratio)}</span>
      <div class="player-bar__spacer"></div>
      <span class="tiny faint">语音预览由浏览器合成，最终音色以出片为准</span>
    </div>
  </div>`;
}

export async function projectView(ctx) {
  const projectId = ctx.params[0];
  const boot = ctx.state.boot;
  const data = await api.project(projectId);
  const project = data.project;
  const jobs = data.jobs || [];
  const plans = (await api.plans(`?projectId=${projectId}`)).items;
  ui.project = ui.project?.id === project.id ? ui.project : structuredClone(project);
  if (!ui.dirty) ui.project = structuredClone(project);
  ui.project.id = project.id;
  ui.jobs = jobs;
  const avatar = boot.avatars.find((item) => item.id === project.avatarId);
  const voice = boot.voices.find((item) => item.id === project.voiceId);
  const bgmLabel = (boot.meta.bgm || []).find((item) => item.id === project.bgm)?.name || '无音乐';
  const meta = statusMeta(project.status);
  const running = project.status === 'rendering' || project.status === 'queued';
  const totalSeconds = project.script.shots.reduce((sum, shot) => sum + (shot.seconds || 0), 0);

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow"><a href="/projects" data-link style="color:inherit">作品库</a> / ${esc(project.platform)}</div>
        <h1>${esc(project.title)}</h1>
        <p>${esc(project.angle || project.topic)} · ${fmtDuration(totalSeconds)} · 更新于 ${fmtRelative(project.updatedAt)}</p>
      </div>
      <div class="page-actions">
        <span class="badge ${meta.cls}">${icon(meta.icon, 'icon--sm')}${meta.label}</span>
        <a class="btn btn--ghost btn--sm" href="/publish?project=${project.id}" data-link ${project.status === 'done' ? '' : 'style="opacity:.45;pointer-events:none"'}>${icon('send', 'icon--sm')} 安排发布</a>
        <button class="btn btn--ghost btn--sm" data-action="duplicate">${icon('copy', 'icon--sm')} 复制</button>
        <button class="btn btn--ghost btn--sm" data-action="delete">${icon('trash', 'icon--sm')} 删除</button>
        <button class="btn btn--primary" data-action="render" ${running ? 'disabled' : ''}>
          ${running ? `<span class="spinner"></span> 生成中 ${project.status === 'queued' ? '' : ''}` : `${icon('film', 'icon--sm')} ${project.status === 'done' ? '重新生成' : '生成成片'}`}
        </button>
      </div>
    </div>
    ${project.error ? `<div class="panel" style="border-color:rgba(255,93,93,.35);margin-bottom:16px"><div class="panel__body" style="display:flex;align-items:center;gap:10px"><span class="badge badge--red">${icon('alert', 'icon--sm')} 上次生成失败</span><span class="small muted">${esc(project.error)}</span></div></div>` : ''}
    <div class="detail">
      <div>
        ${playerPane(project, boot, avatar)}
        ${tabsHtml(ui.tab)}
        <div id="tab-content">
          ${ui.tab === 'shots' ? shotsPane(project, boot) : ui.tab === 'illus' ? illustrationPane(project) : ui.tab === 'carousel' ? carouselPane(project) : ui.tab === 'qc' ? qcPane(project) : ui.tab === 'publish' ? publishPane(project) : jobsPane(project, jobs)}
        </div>
      </div>
      <div class="side-stack">
        <div class="panel">
          <div class="panel__head">
            <div class="h3">项目信息</div>
            <div style="display:flex;align-items:center;gap:8px">
              <span class="tiny faint">${esc(project.id)}</span>
              <button class="btn btn--icon btn--sm btn--ghost" data-action="project-settings" title="编辑成片设置">${icon('edit', 'icon--sm')}</button>
            </div>
          </div>
          <div class="panel__body" style="padding-top:4px;padding-bottom:8px">
            <div class="meta-list">
              <div class="meta-row"><span>平台</span><b>${esc(project.platform)}</b></div>
              <div class="meta-row"><span>画幅</span><b>${esc(project.ratio)}</b></div>
              <div class="meta-row"><span>画面模板</span><b>${esc(boot.meta.templates.find((item) => item.id === project.subtitleStyle)?.name || project.subtitleStyle)}</b></div>
              <div class="meta-row"><span>数字人</span><b>${esc(avatar?.name || '未选择')}</b></div>
              <div class="meta-row"><span>音色</span><b>${esc(voice?.name || '未选择')}</b></div>
              <div class="meta-row"><span>背景音乐</span><b>${esc(bgmLabel)}</b></div>
              <div class="meta-row"><span>片尾 CTA</span><b>${project.outroEnabled ? esc((project.outroText || '默认文案').slice(0, 16)) : '关闭'}</b></div>
              <div class="meta-row"><span>镜头</span><b>${project.script.shots.length} 个 · ${fmtDuration(totalSeconds)}</b></div>
              <div class="meta-row"><span>发布排期</span><b>${plans.length ? `${plans.filter((plan) => plan.status === 'published').length} 已发 / ${plans.filter((plan) => plan.status === 'scheduled').length} 待发` : '未安排'}</b></div>
            </div>
          </div>
        </div>
        <div class="panel">
          <div class="panel__head"><div class="h3">成本预估</div><span class="badge badge--green">本地 ¥0</span></div>
          <div class="panel__body">
            ${costTable(project.cost)}
            <button class="btn btn--primary btn--block" data-action="render" style="margin-top:12px" ${running ? 'disabled' : ''}>${running ? '生成中…' : project.status === 'done' ? '重新生成成片' : '生成成片'}</button>
            <p class="tiny faint" style="margin-top:8px;line-height:1.6">本地引擎不扣额度；所有画面与音频在本机合成，不上传素材。</p>
          </div>
        </div>
        ${project.qc ? `<div class="panel">
          <div class="panel__head"><div class="h3">质检摘要</div><a class="link-btn" data-tab-link="qc">详情 ${icon('arrow-right', 'icon--sm')}</a></div>
          <div class="score" style="padding:12px 16px">
            ${scoreRing(project.qc.score, 58)}
            <div>
              <div class="small">${project.qc.score >= 85 ? '可以直接发布' : project.qc.score >= 70 ? '建议微调后再发' : '需要先修问题'}</div>
              <div class="tiny faint">${project.qc.checks.filter((item) => item.status !== 'pass').length} 项待优化</div>
            </div>
          </div>
        </div>` : ''}
      </div>
    </div>
  </div>`;

  const rootEl = document.getElementById('view');

  function patchShotText(id, value) {
    const shot = ui.project.script.shots.find((item) => item.id === id);
    if (!shot) return;
    shot.text = value;
    shot.seconds = estimateSeconds(value, project.speed || 1);
    ui.dirty = true;
    const saveBtn = rootEl.querySelector('[data-edit="save"]');
    if (saveBtn) saveBtn.disabled = false;
    const secs = rootEl.querySelector(`[data-shot="${id}"] .shot__secs`);
    if (secs) secs.textContent = `${shot.seconds.toFixed(1)}s`;
  }

  function rerenderTabs() {
    const content = rootEl.querySelector('#tab-content');
    if (!content) return;
    const scrollY = window.scrollY;
    content.innerHTML = ui.tab === 'shots'
      ? shotsPane(project, boot)
      : ui.tab === 'illus'
        ? illustrationPane(project)
        : ui.tab === 'carousel'
          ? carouselPane(project)
          : ui.tab === 'qc'
            ? qcPane(project)
            : ui.tab === 'publish'
              ? publishPane(project)
              : jobsPane(project, ui.jobs);
    bindTab(content);
    window.scrollTo(0, scrollY);
  }

  async function generateIllustrations(button) {
    const label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> 绘制中…';
    try {
      const result = await api.illustrations(project.id);
      project.media = result.project?.media || project.media;
      ui.tab = 'illus';
      rerenderTabs();
      toast(`已为 ${result.illustrations.length} 个镜头配好手绘图`, 'success');
    } catch (error) {
      button.disabled = false;
      button.innerHTML = label;
      toast(error.message, 'error');
    }
  }

  async function generateCarousel(button) {
    const label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = '<span class="spinner"></span> 排版中…';
    try {
      const result = await api.carousel(project.id);
      project.media = result.project?.media || project.media;
      ui.tab = 'carousel';
      rerenderTabs();
      toast(`已生成 ${result.carousel.pages.length} 页图文`, 'success');
    } catch (error) {
      button.disabled = false;
      button.innerHTML = label;
      toast(error.message, 'error');
    }
  }

  async function uploadShotIllustration(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const shotId = input.dataset.illusFile;
    const form = new FormData();
    form.append('file', file);
    try {
      const result = await api.uploadShotIllustration(project.id, shotId, form);
      project.media = result.project?.media || project.media;
      rerenderTabs();
      toast('这一段的配图已替换成你的图片', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
    input.value = '';
  }

  async function resetShotIllustration(button) {
    const shotId = button.dataset.resetIllus;
    const art = (project.media?.illustrations || []).find((item) => item.shotId === shotId);
    button.disabled = true;
    try {
      const result = await api.illustrations(project.id, { shotId, scene: art?.scene || 'bulb' });
      project.media = result.project?.media || project.media;
      rerenderTabs();
      toast('已恢复自动生成的配图', 'success');
    } catch (error) {
      button.disabled = false;
      toast(error.message, 'error');
    }
  }

  async function regenerateShotIllustration(select) {    const shotId = select.dataset.illusScene;
    select.disabled = true;
    try {
      const result = await api.illustrations(project.id, { shotId, scene: select.value });
      project.media = result.project?.media || project.media;
      rerenderTabs();
      toast('这一段的插图已换成「' + select.options[select.selectedIndex].text + '」', 'success');
    } catch (error) {
      select.disabled = false;
      toast(error.message, 'error');
    }
  }

  async function saveScript() {
    try {
      const result = await api.updateProject(project.id, { script: ui.project.script });
      ui.dirty = false;
      ui.project = structuredClone(result.project);
      const qc = await api.runQc(project.id);
      toast('脚本已保存并重新质检', 'success');
      ctx.refresh();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function runFix(checkId) {
    const current = ui.project.script;
    const map = {
      hook: 'hook',
      spoken: 'spoken',
      cta: 'cta',
    };
    if (checkId === 'compliance') {
      const replacements = { 最好: '更好', 最佳: '不错', 最强: '更稳', 最高: '很高', 国家级: '行业级', 绝对: '相对', 顶级: '靠前', 第一品牌: '靠前品牌', 稳赚: '有风险', 包赚: '需评估', 零风险: '存在风险', 无风险: '需评估', 包治: '改善' };
      current.shots = current.shots.map((shot) => {
        let text = shot.text;
        for (const [from, to] of Object.entries(replacements)) text = text.split(from).join(to);
        return { ...shot, text };
      });
      await api.updateProject(project.id, { script: current });
      await api.runQc(project.id);
      ui.dirty = false;
      toast('风险词已替换', 'success');
      return ctx.refresh();
    }
    if (checkId === 'shot-length') {
      current.shots = current.shots.flatMap((shot) => {
        if (shot.seconds <= 12) return [shot];
        const sentences = shot.text.split(/(?<=[。！？])/).filter(Boolean);
        if (sentences.length < 2) return [shot];
        const middle = Math.ceil(sentences.length / 2);
        const first = { ...shot, id: `${shot.id}a`, text: sentences.slice(0, middle).join('') };
        const second = { ...shot, id: `${shot.id}b`, purpose: '补充', text: sentences.slice(middle).join('') };
        first.seconds = estimateSeconds(first.text);
        second.seconds = estimateSeconds(second.text);
        return [first, second];
      });
      await api.updateProject(project.id, { script: current });
      await api.runQc(project.id);
      ui.dirty = false;
      toast('已拆分长镜头', 'success');
      return ctx.refresh();
    }
    const op = map[checkId];
    if (!op) {
      await api.runQc(project.id);
      return ctx.refresh();
    }
    const result = await api.rewrite({ script: current, op });
    ui.project.script = result.script;
    await api.updateProject(project.id, { script: result.script });
    await api.runQc(project.id);
    ui.dirty = false;
    toast('已优化并保存', 'success');
    ctx.refresh();
  }

  async function playPreview() {
    if (ui.playing) {
      ui.playing = false;
      stopSpeaking();
      ui.playIndex = -1;
      const btn = rootEl.querySelector('[data-action="preview-play"]');
      if (btn) btn.innerHTML = `${icon('play', 'icon--sm')} 试听分镜`;
      return;
    }
    ui.playing = true;
    const btn = rootEl.querySelector('[data-action="preview-play"]');
    if (btn) btn.innerHTML = `${icon('pause', 'icon--sm')} 停止预演`;
    for (let index = 0; index < project.script.shots.length; index++) {
      if (!ui.playing) break;
      ui.playIndex = index;
      const sub = rootEl.querySelector('#preview-subtitle');
      if (sub) sub.textContent = project.script.shots[index].text;
      await speak(project.script.shots[index].text, { rate: project.speed || 1 });
    }
    ui.playing = false;
    ui.playIndex = -1;
    const current = rootEl.querySelector('[data-action="preview-play"]');
    if (current) current.innerHTML = `${icon('play', 'icon--sm')} 试听分镜`;
  }

  function bindTab(scope) {
    scope.querySelectorAll('[data-edit-text]').forEach((area) => {
      area.addEventListener('input', () => patchShotText(area.dataset.editText, area.value));
    });
    scope.querySelectorAll('[data-move]').forEach((button) => {
      button.addEventListener('click', () => {
        const shots = ui.project.script.shots;
        const index = shots.findIndex((shot) => shot.id === button.dataset.id);
        const target = index + Number(button.dataset.move);
        if (index >= 0 && target >= 0 && target < shots.length) {
          const [item] = shots.splice(index, 1);
          shots.splice(target, 0, item);
          ui.dirty = true;
          rerenderTabs();
        }
      });
    });
    scope.querySelectorAll('[data-del]').forEach((button) => {
      button.addEventListener('click', () => {
        ui.project.script.shots = ui.project.script.shots.filter((shot) => shot.id !== button.dataset.del);
        ui.dirty = true;
        rerenderTabs();
      });
    });
    scope.querySelector('[data-edit="add"]')?.addEventListener('click', () => {
      ui.project.script.shots.push({ id: uid('shot'), purpose: '补充', text: '补充一个新的镜头。', visual: '正面半身', seconds: 5 });
      ui.dirty = true;
      rerenderTabs();
    });
    scope.querySelector('[data-edit="save"]')?.addEventListener('click', () => void saveScript());
    scope.querySelectorAll('[data-fix]').forEach((button) => {
      button.addEventListener('click', () => {
        button.disabled = true;
        runFix(button.dataset.fix).catch((error) => toast(error.message, 'error'));
      });
    });
    scope.querySelectorAll('[data-gen-illus]').forEach((button) => {
      button.addEventListener('click', () => void generateIllustrations(button));
    });
    scope.querySelectorAll('[data-illus-scene]').forEach((select) => {
      select.addEventListener('change', () => void regenerateShotIllustration(select));
    });
    scope.querySelectorAll('[data-upload-illus]').forEach((button) => {
      button.addEventListener('click', () => {
        scope.querySelector(`[data-illus-file="${button.dataset.uploadIllus}"]`)?.click();
      });
    });
    scope.querySelectorAll('[data-illus-file]').forEach((input) => {
      input.addEventListener('change', () => void uploadShotIllustration(input));
    });
    scope.querySelectorAll('[data-reset-illus]').forEach((button) => {
      button.addEventListener('click', () => void resetShotIllustration(button));
    });
    scope.querySelectorAll('[data-gen-carousel]').forEach((button) => {
      button.addEventListener('click', () => void generateCarousel(button));
    });
    scope.querySelector('[data-action="run-qc"]')?.addEventListener('click', async () => {      try {
        await api.runQc(project.id);
        toast('质检已更新', 'success');
        ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    scope.querySelector('[data-action="regen-publish"]')?.addEventListener('click', async () => {
      try {
        await api.publish({ projectId: project.id });
        toast('发布包已更新', 'success');
        ctx.refresh();
      } catch (error) {
        toast(error.message, 'error');
      }
    });
    scope.querySelectorAll('[data-copy]').forEach((button) => {
      button.addEventListener('click', () => copyText(button.dataset.copy));
    });
    scope.querySelectorAll('[data-cancel-job]').forEach((button) => {
      button.addEventListener('click', async () => {
        await api.cancelJob(button.dataset.cancelJob);
        toast('已请求取消', 'info');
      });
    });
    scope.querySelectorAll('[data-retry-job]').forEach((button) => {
      button.addEventListener('click', async () => {
        await api.retryJob(button.dataset.retryJob);
        toast('已重新排队', 'success');
        ctx.refresh();
      });
    });
  }

  function openProjectSettings() {
    const tracks = boot.meta.bgm || [];
    const body = `<div style="display:flex;flex-direction:column;gap:14px">
      <div class="field">
        <label class="field__label">背景音乐 <span>重新生成后生效</span></label>
        <select class="select" id="ps-bgm">
          <option value="none" ${project.bgm === 'none' ? 'selected' : ''}>无音乐（纯人声）</option>
          ${tracks.map((track) => `<option value="${track.id}" ${project.bgm === track.id ? 'selected' : ''}>${esc(track.name)} · ${esc(track.note)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label class="field__label">片尾 CTA</label>
        <div class="outro-row">
          <input type="checkbox" id="ps-outro" ${project.outroEnabled ? 'checked' : ''} />
          <input class="input" id="ps-outro-text" value="${esc(project.outroText || boot.settings.brand.ctaText)}" />
        </div>
      </div>
      <div class="inline-fields">
        <div class="field">
          <label class="field__label">画幅</label>
          <select class="select" id="ps-ratio">
            ${boot.meta.ratios.map((ratio) => `<option value="${ratio.id}" ${project.ratio === ratio.id ? 'selected' : ''}>${ratio.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label class="field__label">语速</label>
          <input class="input" id="ps-speed" type="number" min="0.8" max="1.2" step="0.05" value="${project.speed}" />
        </div>
      </div>
      <p class="tiny faint">修改后点击「重新生成成片」即可应用；只改视频无需重写脚本。</p>
    </div>`;
    void modal({
      title: '成片设置',
      desc: '背景音乐、片尾引导与画幅都可以单独调整。',
      body,
      width: 520,
      actions: [
        { label: '取消', value: null, variant: 'ghost' },
        { label: '保存设置', value: 'submit', variant: 'primary' },
      ],
      onMount(overlay, close) {
        const submit = overlay.querySelector('[data-modal-action="1"]');
        submit.addEventListener('click', async (event) => {
          event.stopPropagation();
          submit.disabled = true;
          try {
            await api.updateProject(project.id, {
              bgm: overlay.querySelector('#ps-bgm').value,
              outroEnabled: overlay.querySelector('#ps-outro').checked,
              outroText: overlay.querySelector('#ps-outro-text').value,
              ratio: overlay.querySelector('#ps-ratio').value,
              speed: Number(overlay.querySelector('#ps-speed').value) || 1,
            });
            close('saved');
            toast('成片设置已保存，重新生成后生效', 'success');
            ctx.refresh();
          } catch (error) {
            toast(error.message, 'error');
            submit.disabled = false;
          }
        });
      },
    });
  }

  const result = {
    html,
    onEvent(payload) {
      if (payload.event === 'job' && payload.payload.projectId === project.id) {
        const job = payload.payload;
        const index = ui.jobs.findIndex((item) => item.id === job.id);
        if (index >= 0) ui.jobs[index] = job;
        else ui.jobs.unshift(job);
        if (ui.tab === 'jobs' && !ui.dirty) rerenderTabs();
        if (job.status === 'done' || job.status === 'failed' || job.status === 'interrupted') {
          if (!ui.dirty) setTimeout(() => ctx.refresh(), 500);
        }
      }
      if (payload.event === 'project' && payload.payload.id === project.id) {
        if (!ui.dirty && payload.payload.status === 'done') setTimeout(() => ctx.refresh(), 300);
      }
    },
    mount(root) {
      root.querySelectorAll('[data-tab]').forEach((tab) => {
        tab.addEventListener('click', () => {
          if (ui.dirty) {
            toast('有未保存的脚本修改，先保存再切换', 'info');
            return;
          }
          ui.tab = tab.dataset.tab;
          root.querySelectorAll('[data-tab]').forEach((item) => item.classList.toggle('is-active', item === tab));
          rerenderTabs();
        });
      });
      root.querySelectorAll('[data-tab-link]').forEach((link) => {
        link.addEventListener('click', () => {
          ui.tab = link.dataset.tabLink;
          root.querySelectorAll('[data-tab]').forEach((item) => item.classList.toggle('is-active', item.dataset.tab === ui.tab));
          rerenderTabs();
        });
      });
      root.querySelector('[data-action="preview-play"]')?.addEventListener('click', () => void playPreview());
      root.querySelector('[data-action="project-settings"]')?.addEventListener('click', () => openProjectSettings());
      root.querySelectorAll('[data-action="render"]').forEach((button) => {
        button.addEventListener('click', async () => {
          if (ui.dirty) {
            toast('请先保存脚本修改', 'error');
            return;
          }
          try {
            button.disabled = true;
            await api.renderProject(project.id);
            toast('任务已开始，成片将自动刷新', 'success');
            ui.tab = 'jobs';
            setTimeout(() => ctx.refresh(), 700);
          } catch (error) {
            toast(error.message, 'error');
            button.disabled = false;
          }
        });
      });
      root.querySelector('[data-action="duplicate"]')?.addEventListener('click', async () => {        const { project: copy } = await api.duplicateProject(project.id);
        toast('已创建副本', 'success');
        ctx.navigate(`/projects/${copy.id}`);
      });
      root.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: '删除项目', message: '删除后本地的成片与字幕也会一并移除，且不可恢复。', confirmText: '删除', danger: true });
        if (!ok) return;
        await api.deleteProject(project.id);
        toast('项目已删除', 'success');
        ctx.navigate('/projects');
      });
      bindTab(root);
    },
    softRefresh: debounce(() => {
      if (!ui.dirty) ctx.refresh();
    }, 900),
  };
  return result;
}
