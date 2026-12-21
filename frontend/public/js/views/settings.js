import { api } from '../api.js';
import { toast } from '../ui.js';
import { esc, icon } from '../util.js';
import {
  DEFAULT_EFFECTIVE_ENHANCEMENTS,
  enhancementFieldsHtml,
  enhancementHealthHtml,
  readGlobalEnhancementPayload,
} from './enhancements-ui.js';

export async function settingsView(ctx) {
  const boot = ctx.state.boot;
  const settings = boot.settings;
  const health = boot.health || {};
  const llm = settings.llm;
  const content = settings.content || { tone: '干货', sentenceStyle: 'balanced', goldenLineDensity: 'medium', language: 'zh' };
  const contentOptions = boot.meta?.contentOptions || {
    languages: [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }],
    sentenceStyles: [
      { id: 'balanced', label: '均衡', note: '原句长短结合' },
      { id: 'short', label: '短句', note: '拆短句子、去掉赘词' },
      { id: 'story', label: '叙事', note: '第一人称叙事铺垫' },
    ],
    goldenDensities: [
      { id: 'low', label: '少', note: '几乎不放金句' },
      { id: 'medium', label: '适中', note: '每个结构段一句' },
      { id: 'high', label: '高', note: '每段多给一句' },
    ],
  };

  const healthCard = (name, ok, note) => `<div class="health-card">
    <div class="health-card__name">
      <span class="dot ${ok ? 'dot--ok' : 'dot--off'}"></span>${name}
      <span class="badge ${ok ? 'badge--green' : 'badge--muted'}" style="margin-left:auto">${ok ? '可用' : '未就绪'}</span>
    </div>
    <div class="health-card__note">${esc(note)}</div>
  </div>`;

  const html = `<div>
    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">设置</div>
        <h1>引擎、模型与品牌</h1>
        <p>所有配置保存在本机数据库，不会上传到第三方。</p>
      </div>
      <div class="page-actions">
        <button class="btn btn--ghost" data-action="recheck">${icon('refresh', 'icon--sm')} 重新检测引擎</button>
        <button class="btn btn--primary" data-action="save">${icon('check', 'icon--sm')} 保存设置</button>
      </div>
    </div>

    <div class="settings-grid">
      <section class="setting-card">
        <div class="setting-card__head">
          <div><h3>本地引擎</h3><p>渲染、配音与脚本生成分别由哪些引擎承担</p></div>
          <span class="badge badge--green">${icon('bolt', 'icon--sm')} 本地优先</span>
        </div>
        <div class="setting-card__body">
          <div class="health-grid">
            ${healthCard('FFmpeg 渲染', health.ffmpeg?.ok, health.ffmpeg?.ok ? health.ffmpeg.version || health.ffmpeg.path : health.ffmpeg?.message || '未找到可执行文件')}
            ${healthCard('Edge 神经音色', health.tts?.edge, health.tts?.edge ? '已安装 edge-tts，可合成自然中文人声' : '未安装，将回退到系统语音')}
            ${healthCard('Windows 本地语音', health.tts?.sapi, health.tts?.sapi ? '离线可用，无需网络' : '当前系统不支持')}
            ${healthCard('火柴人手绘图', health.illustration?.ready, health.illustration?.ready ? '本地程序化绘制，20 个隐喻场景' : health.illustration?.message || '缺少绘制引擎')}
          </div>
          <p class="tiny faint" style="line-height:1.7">FFmpeg 与 edge-tts 已随项目准备好，放在 <code>tools/</code> 目录。若更换电脑，可参考 README 重新安装；缺失时平台仍可生成脚本与配音。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head">
          <div><h3>AI 脚本引擎</h3><p>接入任意 OpenAI 兼容接口（DeepSeek / 通义 / Ollama 等）</p></div>
          <button class="switch ${llm.enabled ? 'is-on' : ''}" data-toggle="llm-enabled" aria-label="启用 AI 引擎"></button>
        </div>
        <div class="setting-card__body">
          <div class="setting-row">
            <div class="setting-row__label">接口地址<small>Base URL，需兼容 /chat/completions</small></div>
            <div class="setting-row__control"><input class="input" id="set-llm-base" value="${esc(llm.baseUrl)}" placeholder="https://api.deepseek.com/v1" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">模型<small>例如 deepseek-chat</small></div>
            <div class="setting-row__control"><input class="input" id="set-llm-model" value="${esc(llm.model)}" placeholder="deepseek-chat" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">API Key<small>仅存本机</small></div>
            <div class="setting-row__control">
              <input class="input" id="set-llm-key" type="password" value="${esc(llm.apiKey)}" placeholder="sk-..." />
              <button class="btn btn--sm btn--ghost" data-action="test-llm" style="align-self:flex-start">${icon('bolt', 'icon--sm')} 测试连接</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">温度<small>0 更稳定，1 更发散</small></div>
            <div class="setting-row__control"><input class="input" id="set-llm-temperature" type="number" min="0" max="1.5" step="0.1" value="${llm.temperature}" /></div>
          </div>
          <p class="tiny faint">未启用时，选题与脚本由内置的本地规则引擎生成，无需联网、不产生费用。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head">
          <div><h3>数字人驱动</h3><p>默认使用内置合成；可接入真实口播驱动服务或本地模型</p></div>
          <span class="badge ${boot.health.driver?.provider === 'local' ? 'badge--muted' : 'badge--accent'}">${boot.health.driver?.provider === 'local' ? '内置合成' : esc(boot.health.driver?.provider === 'http' ? 'HTTP 服务' : '本地命令')}</span>
        </div>
        <div class="setting-card__body">
          <div class="setting-row">
            <div class="setting-row__label">驱动方式<small>本地合成 / HTTP 服务 / 本地命令</small></div>
            <div class="setting-row__control">
              <select class="select" id="dh-provider">
                <option value="local" ${settings.digitalHuman.provider === 'local' ? 'selected' : ''}>内置合成（默认，无需外部服务）</option>
                <option value="http" ${settings.digitalHuman.provider === 'http' ? 'selected' : ''}>HTTP 驱动服务（MuseTalk / HeyGem / 即梦 等）</option>
                <option value="command" ${settings.digitalHuman.provider === 'command' ? 'selected' : ''}>本地命令（任意本地模型脚本）</option>
              </select>
            </div>
          </div>
          <div id="dh-local-fields" style="display:${settings.digitalHuman.provider === 'local' ? 'flex' : 'none'};flex-direction:column;gap:16px">
            <div class="setting-row">
              <div class="setting-row__label">演绎方式<small>内置形象的口型与动作</small></div>
              <div class="setting-row__control">
                <select class="select" id="dh-animation">
                  <option value="2d" ${(settings.digitalHuman.animation || '2d') === '2d' ? 'selected' : ''}>2D 口型动画（推荐）</option>
                  <option value="static" ${settings.digitalHuman.animation === 'static' ? 'selected' : ''}>静态合成（更快）</option>
                </select>
                <span class="tiny ${boot.health.animation?.ready ? 'faint' : 'accent'}">${esc(boot.health.animation?.message || '')}</span>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-row__label">照片数字人<small>上传的真人照片怎么出片</small></div>
              <div class="setting-row__control">
                <select class="select" id="dh-photo-mode">
                  <option value="wav2lip" ${(settings.digitalHuman.photoMode || 'wav2lip') === 'wav2lip' ? 'selected' : ''}>Wav2Lip 照片口型（照片级，较慢）</option>
                  <option value="static" ${settings.digitalHuman.photoMode === 'static' ? 'selected' : ''}>静态合成（快）</option>
                </select>
                <span class="tiny ${boot.health.wav2lip?.ready ? 'faint' : 'accent'}">${esc(boot.health.wav2lip?.message || '')}</span>
              </div>
            </div>
          </div>
          <div id="dh-http-fields" style="display:${settings.digitalHuman.provider === 'http' ? 'flex' : 'none'};flex-direction:column;gap:16px">            <div class="setting-row">
              <div class="setting-row__label">服务地址<small>实现 /render 与 /render/:id 契约</small></div>
              <div class="setting-row__control"><input class="input" id="dh-endpoint" value="${esc(settings.digitalHuman.endpoint || '')}" placeholder="http://127.0.0.1:9911" /></div>
            </div>
            <div class="setting-row">
              <div class="setting-row__label">API Key<small>可选，Bearer 认证</small></div>
              <div class="setting-row__control"><input class="input" id="dh-key" type="password" value="${esc(settings.digitalHuman.apiKey || '')}" placeholder="可选" /></div>
            </div>
            <div class="setting-row">
              <div class="setting-row__label">模型标识<small>透传给驱动服务</small></div>
              <div class="setting-row__control">
                <input class="input" id="dh-model" value="${esc(settings.digitalHuman.model || 'default')}" />
                <button class="btn btn--sm btn--ghost" data-action="test-driver" style="align-self:flex-start">${icon('bolt', 'icon--sm')} 测试驱动服务</button>
              </div>
            </div>
          </div>
          <div id="dh-command-fields" style="display:${settings.digitalHuman.provider === 'command' ? 'flex' : 'none'};flex-direction:column;gap:16px">
            <div class="setting-row">
              <div class="setting-row__label">驱动命令<small>支持占位符 {image} {audio} {out} {duration} {ratio}</small></div>
              <div class="setting-row__control">
                <input class="input" id="dh-command" value="${esc(settings.digitalHuman.command || '')}" placeholder="python musetalk.py --image {image} --audio {audio} --out {out}" />
              </div>
            </div>
          </div>
          <p class="tiny faint" style="line-height:1.7">接入真实驱动后，出片流水线会把形象图与配音交给驱动生成口播视频，再叠加字幕、BGM 与片尾；驱动失败会自动回退内置合成，不影响出片。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>内容配方</h3><p>新建项目默认的语气、句式与金句密度；可在账号矩阵里为单个账号覆盖</p></div></div>
        <div class="setting-card__body">
          <div class="setting-row">
            <div class="setting-row__label">脚本语言<small>英文项目会自动匹配英文配音音色与英文断行</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-content-language">
                ${(contentOptions.languages || [{ id: 'zh', label: '中文' }, { id: 'en', label: 'English' }]).map((item) => `<option value="${esc(item.id)}" ${(content.language || 'zh') === item.id ? 'selected' : ''}>${esc(item.label)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">默认语气<small>影响开场、连接词与收尾</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-content-tone">
                ${boot.meta.tones.map((item) => `<option value="${esc(item)}" ${content.tone === item ? 'selected' : ''}>${esc(item)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">句式<small>脚本句子的长短与叙述方式</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-content-sentence">
                ${contentOptions.sentenceStyles.map((item) => `<option value="${esc(item.id)}" ${content.sentenceStyle === item.id ? 'selected' : ''}>${esc(item.label)} · ${esc(item.note)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">金句密度<small>每个脚本保留多少可截图的金句</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-content-golden">
                ${contentOptions.goldenDensities.map((item) => `<option value="${esc(item.id)}" ${content.goldenLineDensity === item.id ? 'selected' : ''}>${esc(item.label)} · ${esc(item.note)}</option>`).join('')}
              </select>
            </div>
          </div>
          <p class="tiny faint">发布台的账号可以在「账号矩阵」里单独设置风格；批量排产会优先使用所选账号的配方。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>品牌与水印</h3><p>用于成片右上角与发布文案</p></div></div>
        <div class="setting-card__body">
          <div class="setting-row">
            <div class="setting-row__label">品牌名称</div>
            <div class="setting-row__control"><input class="input" id="set-brand-name" value="${esc(settings.brand.name)}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">品牌主张</div>
            <div class="setting-row__control"><input class="input" id="set-brand-tagline" value="${esc(settings.brand.tagline)}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">成片水印<small>显示在画面右下角</small></div>
            <div class="setting-row__control"><input class="input" id="set-brand-watermark" value="${esc(settings.brand.watermark)}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">默认片尾 CTA<small>新建项目时自动带入</small></div>
            <div class="setting-row__control"><input class="input" id="set-brand-cta" value="${esc(settings.brand.ctaText || '')}" placeholder="关注我，每周拆一个能上手的实战方法" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">显示水印</div>
            <div class="setting-row__control"><button class="switch ${settings.brand.watermarkEnabled ? 'is-on' : ''}" data-toggle="watermark" aria-label="显示水印"></button></div>
          </div>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>口型同步与分镜动效</h3><p>照片口型、元素级分镜动效、PPT 风结构化分镜；项目级可单独覆盖</p></div><span class="badge ${health.lipSync?.ready && health.motionEngine?.ready ? 'badge--green' : 'badge--muted'}">${health.lipSync?.ready && health.motionEngine?.ready ? '增强引擎就绪' : '部分降级'}</span></div>
        <div class="setting-card__body">
          ${enhancementHealthHtml(health)}
          <div data-global-enhancements>
            ${enhancementFieldsHtml({
              idPrefix: 'set',
              boot,
              effective: {
                lipSync: settings.render.lipSync || DEFAULT_EFFECTIVE_ENHANCEMENTS.lipSync,
                motion: settings.render.motion || DEFAULT_EFFECTIVE_ENHANCEMENTS.motion,
                motionStyle: settings.render.motionStyle || DEFAULT_EFFECTIVE_ENHANCEMENTS.motionStyle,
                pptStoryboard: settings.render.pptStoryboard !== false,
              },
            })}
          </div>
          <p class="tiny faint">全局默认值；项目页可显式覆盖或继承全局。关闭/失败/超时会回退静态插图，不阻断出片。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>渲染与配音</h3><p>影响每条成片的节奏与音画同步</p></div></div>
        <div class="setting-card__body">
          <div class="setting-row">
            <div class="setting-row__label">镜头间隔<small>配音之间的停顿，单位秒</small></div>
            <div class="setting-row__control"><input class="input" id="set-gap" type="number" min="0" max="1.2" step="0.02" value="${settings.render.gapSec}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">BGM 音量<small>0 - 0.5，人声自动闪避</small></div>
            <div class="setting-row__control"><input class="input" id="set-bgm-volume" type="number" min="0" max="0.5" step="0.01" value="${settings.render.bgmVolume}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">片尾时长<small>CTA 卡片显示秒数</small></div>
            <div class="setting-row__control"><input class="input" id="set-outro-seconds" type="number" min="1.5" max="8" step="0.2" value="${settings.render.outroSeconds}" /></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">默认画质<small>成片输出分辨率</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-resolution">
                <option value="1080p" ${settings.render.resolution === '1080p' ? 'selected' : ''}>1080p · 推荐</option>
                <option value="720p" ${settings.render.resolution === '720p' ? 'selected' : ''}>720p · 更快</option>
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">火柴人手绘图<small>给口播的每一段配一张手绘解释图，纯本地绘制</small></div>
            <div class="setting-row__control"><button class="switch ${settings.render.illustrations !== false ? 'is-on' : ''}" data-toggle="illustrations" aria-label="启用手绘图"></button></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">配图方式<small>每个镜头都配 / 只配关键镜头</small></div>
            <div class="setting-row__control">
              <select class="select" id="set-illus-mode">
                <option value="per-shot" ${(settings.render.illustrationMode || 'per-shot') === 'per-shot' ? 'selected' : ''}>每个镜头都配一张</option>
                <option value="key" ${settings.render.illustrationMode === 'key' ? 'selected' : ''}>只配关键镜头</option>
              </select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">人物动起来<small>手绘图里的火柴人按场景做动作循环（行走 / 爬梯 / 推 / 指…）</small></div>
            <div class="setting-row__control"><button class="switch ${settings.render.illustrationMotion !== false ? 'is-on' : ''}" data-toggle="illustrationMotion" aria-label="启用手绘人物动画"></button></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">人物表情<small>按台词给火柴人加极简的眉/眼/嘴（平铺直叙的句子保持空白脸）</small></div>
            <div class="setting-row__control"><button class="switch ${settings.render.illustrationExpression !== false ? 'is-on' : ''}" data-toggle="illustrationExpression" aria-label="启用手绘人物表情"></button></div>
          </div>
          <div class="setting-row">
            <div class="setting-row__label">关键镜头张数<small>仅在「只配关键镜头」时生效（1-3）</small></div>
            <div class="setting-row__control"><input class="input" id="set-illus-count" type="number" min="1" max="3" step="1" value="${settings.render.illustrationCount || 2}" /></div>
          </div>
          <p class="tiny faint">画幅比例在创作向导中选择，竖屏 9:16 为默认。</p>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>云端费用参考</h3><p>仅用于生成费用预估，本地渲染始终为 0 元</p></div></div>
        <div class="setting-card__body">
          <div class="inline-fields">
            <div class="field"><label class="field__label">数字人驱动（元/秒）</label><input class="input" id="set-cost-avatar" type="number" step="0.01" value="${settings.costs.cloudAvatarPerSecond}" /></div>
            <div class="field"><label class="field__label">语音合成（元/千字）</label><input class="input" id="set-cost-tts" type="number" step="0.01" value="${settings.costs.ttsPerThousandChars}" /></div>
            <div class="field"><label class="field__label">AI 脚本（元/次）</label><input class="input" id="set-cost-llm" type="number" step="0.01" value="${settings.costs.llmPerCall}" /></div>
            <div class="field"><label class="field__label">剪辑包装（元/条）</label><input class="input" id="set-cost-edit" type="number" step="0.01" value="${settings.costs.editingPerVideo}" /></div>
          </div>
        </div>
      </section>

      <section class="setting-card">
        <div class="setting-card__head"><div><h3>数据与存储</h3><p>项目、成片与素材全部保存在项目根目录的 data/ 下</p></div></div>
        <div class="setting-card__body">
          <div class="health-grid">
            ${healthCard('项目数据', true, `SQLite · ${boot.stats.projects} 个项目`)}
            ${healthCard('成片文件', true, `data/media/projects · ${boot.stats.done} 条成片`)}
            ${healthCard('素材资源', true, `data/media/avatars · ${boot.avatars.length} 个形象`)}
          </div>
          <p class="tiny faint">备份时复制整个 data/ 目录即可；删除项目时对应的成片与字幕会同步清理。</p>
        </div>
      </section>
    </div>
  </div>`;

  const toggles = {
    'llm-enabled': Boolean(llm.enabled),
    watermark: Boolean(settings.brand.watermarkEnabled),
    illustrations: settings.render.illustrations !== false,
    illustrationMotion: (settings.render.motion || (settings.render.illustrationMotion === false ? 'off' : 'rich')) !== 'off',
    illustrationExpression: settings.render.illustrationExpression !== false,
  };

  return {
    html,
    mount(root) {
      root.querySelectorAll('[data-toggle]').forEach((button) => {
        button.addEventListener('click', () => {
          const key = button.dataset.toggle;
          toggles[key] = !toggles[key];
          button.classList.toggle('is-on', toggles[key]);
          // Bidirectional legacy compatibility: old "人物动起来" switch stays
          // in sync with the new motion select (off vs rich).
          if (key === 'illustrationMotion') {
            const motionSelect = root.querySelector('#set-motion');
            if (motionSelect) {
              if (!toggles.illustrationMotion) motionSelect.value = 'off';
              else if (motionSelect.value === 'off') motionSelect.value = 'rich';
            }
          }
        });
      });
      root.querySelector('#set-motion')?.addEventListener('change', (event) => {
        const on = event.currentTarget.value !== 'off';
        toggles.illustrationMotion = on;
        root.querySelector('[data-toggle="illustrationMotion"]')?.classList.toggle('is-on', on);
      });
      root.querySelector('#set-lip-sync')?.addEventListener('change', (event) => {
        const lip = event.currentTarget.value;
        const animation = root.querySelector('#dh-animation');
        const photoMode = root.querySelector('#dh-photo-mode');
        if (lip === 'off') {
          if (animation) animation.value = 'static';
          if (photoMode) photoMode.value = 'static';
        } else {
          if (animation && animation.value === 'static') animation.value = '2d';
          if (photoMode && photoMode.value === 'static') photoMode.value = 'wav2lip';
        }
      });
      root.querySelector('[data-action="recheck"]')?.addEventListener('click', async () => {
        try {
          const healthData = await api.health();
          ctx.state.boot.health = healthData;
          await ctx.reloadBoot();
          toast('引擎状态已刷新', 'success');
          ctx.refresh();
        } catch (error) {
          toast(error.message, 'error');
        }
      });
      const providerSelect = root.querySelector('#dh-provider');
      providerSelect?.addEventListener('change', () => {
        const httpFields = root.querySelector('#dh-http-fields');
        const commandFields = root.querySelector('#dh-command-fields');
        const localFields = root.querySelector('#dh-local-fields');
        if (httpFields) httpFields.style.display = providerSelect.value === 'http' ? 'flex' : 'none';
        if (commandFields) commandFields.style.display = providerSelect.value === 'command' ? 'flex' : 'none';
        if (localFields) localFields.style.display = providerSelect.value === 'local' ? 'flex' : 'none';
      });
      root.querySelector('[data-action="test-driver"]')?.addEventListener('click', async () => {
        const button = root.querySelector('[data-action="test-driver"]');
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> 测试中…';
        try {
          await api.saveSettings({
            digitalHuman: {
              provider: root.querySelector('#dh-provider').value,
              animation: root.querySelector('#dh-animation')?.value || '2d',
              photoMode: root.querySelector('#dh-photo-mode')?.value || 'wav2lip',
              endpoint: root.querySelector('#dh-endpoint')?.value || '',
              model: root.querySelector('#dh-model')?.value || 'default',
              command: root.querySelector('#dh-command')?.value || '',
              ...(root.querySelector('#dh-key')?.value && root.querySelector('#dh-key').value !== '••••••••'
                ? { apiKey: root.querySelector('#dh-key').value }
                : {}),
            },
          });
          const result = await api.testDriver();
          toast(result.message || (result.reachable ? '驱动服务连接成功' : '驱动服务不可用'), result.reachable ? 'success' : 'error');
        } catch (error) {
          toast(error.message, 'error');
        } finally {
          button.disabled = false;
          button.innerHTML = `${icon('bolt', 'icon--sm')} 测试驱动服务`;
        }
      });
      root.querySelector('[data-action="test-llm"]')?.addEventListener('click', async () => {        const button = root.querySelector('[data-action="test-llm"]');
        button.disabled = true;
        button.innerHTML = '<span class="spinner"></span> 测试中…';
        try {
          const result = await api.testLlm();
          toast(result.message || (result.reachable ? '连接成功' : '连接失败'), result.reachable ? 'success' : 'error');
        } catch (error) {
          toast(error.message, 'error');
        } finally {
          button.disabled = false;
          button.innerHTML = `${icon('bolt', 'icon--sm')} 测试连接`;
        }
      });
      root.querySelector('[data-action="save"]')?.addEventListener('click', async () => {
        const value = (id) => root.querySelector(`#${id}`)?.value;
        const keyInput = value('set-llm-key');
        const enhancementPayload = readGlobalEnhancementPayload(root);
        const payload = {
          content: {
            tone: value('set-content-tone') || '干货',
            sentenceStyle: value('set-content-sentence') || 'balanced',
            goldenLineDensity: value('set-content-golden') || 'medium',
            language: value('set-content-language') || 'zh',
          },
          llm: {
            enabled: toggles['llm-enabled'],
            baseUrl: value('set-llm-base'),
            model: value('set-llm-model'),
            temperature: Number(value('set-llm-temperature')) || 0.7,
            ...(keyInput && keyInput !== '••••••••' ? { apiKey: keyInput } : {}),
          },
          brand: {
            name: value('set-brand-name'),
            tagline: value('set-brand-tagline'),
            watermark: value('set-brand-watermark'),
            ctaText: value('set-brand-cta'),
            watermarkEnabled: toggles.watermark,
          },
          render: {
            gapSec: Number(value('set-gap')) || 0.32,
            resolution: value('set-resolution'),
            bgmVolume: Number(value('set-bgm-volume')) || 0.22,
            outroSeconds: Number(value('set-outro-seconds')) || 3.2,
            illustrations: toggles.illustrations,
            illustrationMode: value('set-illus-mode') || 'per-shot',
            illustrationCount: Math.max(1, Math.min(3, Number(value('set-illus-count')) || 2)),
            illustrationExpression: toggles.illustrationExpression,
            ...enhancementPayload,
          },
          costs: {
            cloudAvatarPerSecond: Number(value('set-cost-avatar')) || 0,
            ttsPerThousandChars: Number(value('set-cost-tts')) || 0,
            llmPerCall: Number(value('set-cost-llm')) || 0,
            editingPerVideo: Number(value('set-cost-edit')) || 0,
          },
          digitalHuman: {
            provider: root.querySelector('#dh-provider').value,
            animation: enhancementPayload.lipSync === 'off' ? 'static' : (root.querySelector('#dh-animation')?.value || '2d'),
            photoMode: enhancementPayload.lipSync === 'off' ? 'static' : (root.querySelector('#dh-photo-mode')?.value || 'wav2lip'),
            endpoint: root.querySelector('#dh-endpoint')?.value || '',
            model: root.querySelector('#dh-model')?.value || 'default',
            command: root.querySelector('#dh-command')?.value || '',
            ...(root.querySelector('#dh-key')?.value && root.querySelector('#dh-key').value !== '••••••••'
              ? { apiKey: root.querySelector('#dh-key').value }
              : {}),
          },
        };
        try {
          await api.saveSettings(payload);
          await ctx.reloadBoot();
          toast('设置已保存', 'success');
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    },
  };
}
