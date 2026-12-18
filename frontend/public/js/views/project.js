import { api } from '../api.js';
import { costTable } from '../components.js';
import { confirmDialog, copyText, speak, stopSpeaking, toast } from '../ui.js';
import { debounce, esc, estimateSeconds, fmtDuration, fmtRelative, icon, statusMeta, uid } from '../util.js';
import { scoreRing, tabsHtml } from './project/common.js';
import { playerPane } from './project/player.js';
import { shotsPane } from './project/shots.js';
import { illustrationPane } from './project/illustrations.js';
import { carouselPane } from './project/carousel.js';
import { qcPane } from './project/qc.js';
import { publishPane } from './project/publish.js';
import { jobsPane } from './project/jobs.js';
import { openProjectSettings } from './project/settings-modal.js';
let ui = {
  tab: 'shots',
  dirty: false,
  project: null,
  jobs: [],
  playing: false,
  playIndex: -1,
};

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
        ${playerPane(project, boot, avatar, ui)}
        ${tabsHtml(ui.tab)}
        <div id="tab-content">
          ${ui.tab === 'shots' ? shotsPane(project, boot, ui) : ui.tab === 'illus' ? illustrationPane(project) : ui.tab === 'carousel' ? carouselPane(project) : ui.tab === 'qc' ? qcPane(project) : ui.tab === 'publish' ? publishPane(project) : jobsPane(project, jobs)}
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
      ? shotsPane(project, boot, ui)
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
      root.querySelector('[data-action="project-settings"]')?.addEventListener('click', () => openProjectSettings(project, boot, ctx));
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
