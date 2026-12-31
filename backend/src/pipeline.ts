import fs from 'node:fs';
import path from 'node:path';
import { MEDIA_DIR, TMP_DIR } from './config.ts';
import { mediaFontFiles } from './fonts.ts';
import { estimateCost, runQc } from './content.ts';
import { bgmFilePath } from './bgm.ts';
import { avatarEngineStatus, renderAvatarFrames } from './avatar.ts';
import { lipSyncStatus, renderLipSync } from './lip-sync.ts';
import { resolvePptRenderer, resolveRenderEnhancements } from './enhancements.ts';
import { renderWithDriver } from './driver.ts';
import { applySavedIllustrations, buildIllustrations, illustrationSize, planIllustrations } from './illustration.ts';
import { ensureMotionCache, MOTION_FRAMES } from './motion.ts';
import { buildPptPreviewPng } from './ppt-storyboard.ts';
import { motionRenderConcurrency, planMotionTimeline, renderStoryboardMotion } from './storyboard-motion.ts';
import type { MotionTimeline } from './motion-spec.ts';
import { validateTimeline } from './motion-spec.ts';
import { emit } from './events.ts';
import { ffmpegReady, buildVoiceTrack, mixBgm, normalizeAudio, pickPosterTime, prepareWorkDir, probeDuration, renderDriverVideo, renderVideo, renderVideoSegmented, writeAssFile, writeSrtFile, subtitleWrapMetrics } from './media.ts';
import { getAvatar, getJob, getProject, getVoice, listVoices, saveJob, updateProject } from './store.ts';
import type { Job, JobLogLine, Project, ProjectIllustration, Shot } from './types.ts';
import { getSettings } from './settings.ts';
import { selectVoiceForLanguage, synthesize } from './tts.ts';
import { mediaFilePath, round1, withMediaVersion } from './utils.ts';
import { formatTimingBreakdown, logJson, roundMs } from './observability.ts';
import type { TimingBreakdown } from './observability.ts';

const canceled = new Set<string>();
const cancelControllers = new Map<string, AbortController>();

export function cancelJob(jobId: string): void {
  canceled.add(jobId);
  cancelControllers.get(jobId)?.abort();
}

function pushLog(job: Job, level: JobLogLine['level'], message: string): void {
  job.logs.push({ at: new Date().toISOString(), level, message });
  if (job.logs.length > 200) job.logs = job.logs.slice(-200);
  saveJob(job);
  emit('job', job);
}

function setStage(job: Job, stage: string, progress: number): void {
  job.stage = stage;
  job.progress = Math.max(job.progress, Math.round(progress));
  saveJob(job);
  emit('job', job);
}

function assertNotCanceled(job: Job): void {
  if (canceled.has(job.id)) {
    job.status = 'canceled';
    job.stage = '已取消';
    job.finishedAt = new Date().toISOString();
    saveJob(job);
    emit('job', job);
    throw new Error('CANCELED');
  }
}

function publicUrl(relative: string): string {
  return `/media/${relative.split(path.sep).join('/')}`;
}

export async function executeJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job) return;
  const project = getProject(job.projectId);
  if (!project) {
    job.status = 'failed';
    job.error = '项目不存在';
    job.finishedAt = new Date().toISOString();
    saveJob(job);
    emit('job', job);
    return;
  }
  const settings = getSettings();
  const renderVersion = job.id.replace(/^job_/, '') || String(Date.now());
  const startedMs = Date.now();
  let boundaryMs = startedMs;
  const abortController = new AbortController();
  cancelControllers.set(job.id, abortController);
  const timings: TimingBreakdown = {
    ttsMs: 0,
    illustrationMs: 0,
    motionMs: 0,
    lipSyncMs: 0,
    storyboardMotionMs: 0,
    renderMs: 0,
    totalMs: 0,
  };
  job.status = 'running';
  job.startedAt = new Date().toISOString();
  setStage(job, '准备中', 2);
  updateProject(project.id, { status: 'rendering', error: null });
  emit('project', getProject(project.id));
  logJson('job', {
    event: 'started',
    jobId: job.id,
    projectId: job.projectId,
    shots: project.script.shots.length,
  });

  try {
    if (!project.script.shots.length) throw new Error('脚本为空，请先生成分镜脚本');
    const avatar = getAvatar(project.avatarId);
    const voice = getVoice(project.voiceId);
    if (!avatar) throw new Error('数字人形象不存在');
    if (!voice) throw new Error('音色不存在');
    const language = project.recipe?.language === 'en' ? 'en' : 'zh';
    const ttsVoice = selectVoiceForLanguage(voice, language, listVoices());

    const work = prepareWorkDir(project.id, job.id);
    const mediaDir = path.join(MEDIA_DIR, 'projects', project.id);
    fs.mkdirSync(mediaDir, { recursive: true });
    const avatarSource = path.join(MEDIA_DIR, avatar.image.replace(/^\/media\//, ''));
    if (!fs.existsSync(avatarSource)) throw new Error(`形象素材缺失：${avatar.image}`);

    const bgSource = path.join(MEDIA_DIR, 'backgrounds', `bg-${project.subtitleStyle}.png`);
    if (!fs.existsSync(bgSource)) throw new Error('画面模板素材缺失');

    // copy visual assets into the work dir so ffmpeg can use relative paths
    fs.copyFileSync(avatarSource, path.join(work, 'avatar.png'));
    fs.copyFileSync(bgSource, path.join(work, 'background.png'));
    for (const source of mediaFontFiles()) {
      fs.copyFileSync(source, path.join(work, 'fonts', path.basename(source)));
    }

    pushLog(job, 'info', `开始处理《${project.title}》，共 ${project.script.shots.length} 个镜头`);
    if (ttsVoice.voiceKey !== voice.voiceKey) {
      pushLog(job, 'info', `英文项目自动切换英文音色：${ttsVoice.name || ttsVoice.voiceKey}`);
    }
    assertNotCanceled(job);

    // 1. voice synthesis
    setStage(job, '配音合成', 5);
    const segments: { shotId: string; file: string; duration: number }[] = [];
    let synthEngine = '';
    const ttsTelemetry = { provider: 'none', attempts: 0, retries: 0, degraded: false, reason: '' };
    for (let index = 0; index < project.script.shots.length; index++) {
      assertNotCanceled(job);
      const shot = project.script.shots[index];
      const rawBase = path.join(work, `tts-${index}`);
      const outFile = `${rawBase}.mp3`;
      const outcome = await synthesize({
        text: shot.text,
        voiceKey: ttsVoice.voiceKey,
        engine: ttsVoice.engine,
        speed: project.speed || 1,
        volume: settings.tts.volume || 1,
        outFile,
        tmpDir: work,
        allowFallback: settings.tts.fallback !== false,
      });
      const { engine, provider, attempts, retries, degraded, fallbackReason } = outcome;
      synthEngine = engine;
      ttsTelemetry.provider = provider;
      ttsTelemetry.attempts = Math.max(ttsTelemetry.attempts, attempts);
      ttsTelemetry.retries = Math.max(ttsTelemetry.retries, retries);
      if (degraded) {
        ttsTelemetry.degraded = true;
        ttsTelemetry.reason = fallbackReason || ttsTelemetry.reason;
      }
      if (fallbackReason) {
        pushLog(
          job,
          'warn',
          `第 ${index + 1} 段云端配音失败，已降级到本地离线 TTS（provider=${provider}，尝试 ${attempts} 次，重试 ${retries} 次）：${fallbackReason}`,
        );
      }
      const wav = path.join(work, `voice-${index}.wav`);
      await normalizeAudio(outFile, wav);
      const duration = await probeDuration(wav);
      segments.push({ shotId: shot.id, file: wav, duration: Math.max(0.6, duration) });
      pushLog(
        job,
        'info',
        `镜头 ${index + 1} 配音完成 · ${round1(duration)}s · provider=${provider} · 尝试 ${attempts} 次${degraded ? ' · 已降级' : retries > 0 ? ' · 重试后成功' : ''}`,
      );
      setStage(job, '配音合成', 5 + ((index + 1) / project.script.shots.length) * 45);
    }
    pushLog(
      job,
      ttsTelemetry.degraded ? 'warn' : 'info',
      `配音引擎状态：provider=${ttsTelemetry.provider} · 重试 ${ttsTelemetry.retries} 次 · 降级=${ttsTelemetry.degraded ? '是' : '否'}${ttsTelemetry.reason ? ` · 原因：${ttsTelemetry.reason}` : ''}`,
    );

    // 2. build full voice track
    setStage(job, '音频拼接', 54);
    const track = await buildVoiceTrack(segments, {
      workDir: work,
      gap: settings.render.gapSec,
      outBase: path.join(work, 'voice'),
    });
    const timingMap = new Map(track.segments.map((segment) => [segment.shotId, segment]));
    const updatedShots: Shot[] = project.script.shots.map((shot) => {
      const timing = timingMap.get(shot.id);
      return { ...shot, seconds: timing ? round1(timing.end - timing.start) : shot.seconds };
    });
    const totalDuration = round1(track.duration);
    pushLog(job, 'success', `整轨配音完成，成片时长约 ${totalDuration}s`);
    timings.ttsMs = Date.now() - boundaryMs;
    boundaryMs = Date.now();

    // 2.5 optional background music
    let renderAudio = track.wav;
    const bgmFile = project.bgm && project.bgm !== 'none' ? bgmFilePath(project.bgm) : null;
    if (bgmFile) {
      setStage(job, '背景音乐', 57);
      const mixed = path.join(work, 'voice-mixed.wav');
      await mixBgm(track.wav, bgmFile, mixed, totalDuration, settings.render.bgmVolume || 0.22);
      renderAudio = mixed;
      pushLog(job, 'success', `已混入背景音乐（音量 ${Math.round((settings.render.bgmVolume || 0.22) * 100)}%，带自动闪避）`);
    }
    timings.ttsMs += Date.now() - boundaryMs;
    boundaryMs = Date.now();

    // 2.6 digital human provider: external driver > uploaded-photo lip sync > builtin 2D
    const enhancements = resolveRenderEnhancements(settings.render, project.renderOverrides).effective;
    const pptRenderer = resolvePptRenderer(settings.render as unknown as Record<string, unknown>, project.renderOverrides).renderer;
    let driverVideo: string | null = null;
    let driverLabel = '';
    let avatarFramesDir = '';
    if (settings.digitalHuman.provider !== 'local') {
      setStage(job, '数字人驱动', 58);
      const started = Date.now();
      try {
        driverVideo = await renderWithDriver({
          imagePath: path.join(work, 'avatar.png'),
          audioPath: track.wav,
          duration: totalDuration,
          ratio: project.ratio,
          workDir: work,
          onProgress: (message) => pushLog(job, 'info', message),
        });
        if (driverVideo) {
          driverLabel = settings.digitalHuman.provider === 'http' ? 'HTTP 数字人驱动' : '本地命令驱动';
          pushLog(job, 'success', `数字人驱动完成（${driverLabel}）`);
        }
      } catch (error) {
        pushLog(job, 'warn', `数字人驱动失败，回退内置合成：${(error as Error).message}`);
      } finally {
        timings.lipSyncMs = Date.now() - started;
      }
    } else if (avatar.kind === 'upload' && enhancements.lipSync !== 'off') {
      let proceed = true;
      if (enhancements.lipSync === 'auto') {
        try {
          const status = await lipSyncStatus();
          if (!status.ready) {
            pushLog(job, 'info', `口型同步未就绪，自动跳过并回退静态角色：${status.message}`);
            proceed = false;
          }
        } catch (error) {
          pushLog(job, 'info', `口型同步未就绪，自动跳过并回退静态角色：${(error as Error).message}`);
          proceed = false;
        }
      }
      if (proceed) {
        setStage(job, '口型同步', 58);
        const started = Date.now();
        try {
          pushLog(job, 'info', '口型同步开始：Wav2Lip 照片口型（CPU）');
          const result = await renderLipSync({
            imagePath: path.join(work, 'avatar.png'),
            audioPath: track.wav,
            outPath: path.join(work, 'photo-lipsync.mp4'),
            workDir: path.join(work, 'lipsync'),
            duration: totalDuration,
            projectId: project.id,
            jobId: job.id,
            onProgress: (message) => pushLog(job, 'info', `口型同步进度：${message}`),
            signal: abortController.signal,
          });
          driverVideo = result.path;
          driverLabel = 'Wav2Lip 照片口型';
          if (result.cached) {
            pushLog(job, 'info', `口型同步缓存命中（${result.cacheKey.slice(0, 8)}）`);
          } else {
            pushLog(job, 'success', '照片级口型合成完成（Wav2Lip，CPU）');
          }
        } catch (error) {
          const code = (error as { code?: string }).code || 'runner_failed';
          if (code === 'canceled' || canceled.has(job.id)) {
            assertNotCanceled(job);
          }
          pushLog(job, 'warn', `口型同步失败，回退静态角色（code=${code}）：${(error as Error).message}`);
        } finally {
          timings.lipSyncMs = Date.now() - started;
        }
      }
    } else if (avatar.kind === 'builtin' && enhancements.lipSync !== 'off') {
      let proceed = true;
      if (enhancements.lipSync === 'auto') {
        try {
          const status = await avatarEngineStatus();
          if (!status.ready) {
            pushLog(job, 'info', `口型同步未就绪，自动跳过并回退静态角色：${status.message}`);
            proceed = false;
          }
        } catch (error) {
          pushLog(job, 'info', `口型同步未就绪，自动跳过并回退静态角色：${(error as Error).message}`);
          proceed = false;
        }
      }
      if (proceed) {
        setStage(job, '数字人动画', 58);
        const started = Date.now();
        try {
          if (enhancements.lipSync === 'on') {
            const status = await avatarEngineStatus();
            if (!status.ready) {
              throw Object.assign(new Error(status.message), { code: 'not_ready' });
            }
          }
          const speechFile = path.join(work, 'speech.json');
          fs.writeFileSync(
            speechFile,
            JSON.stringify({
              shots: track.segments.map((segment) => ({
                start: segment.start,
                end: segment.end,
                text: updatedShots.find((shot) => shot.id === segment.shotId)?.text || '',
              })),
            }),
            'utf8',
          );
          const animation = await renderAvatarFrames({
            avatarPath: path.join(work, 'avatar.png'),
            voiceWav: track.wav,
            duration: totalDuration,
            fps: 25,
            outDir: path.join(work, 'avatar-frames'),
            scriptPath: speechFile,
            noBlink: avatar.id === 'av_stick',
            inkMouth: avatar.id === 'av_stick',
          });
          avatarFramesDir = animation.framesDir;
          pushLog(job, 'success', `2D 口型动画已生成（${animation.frames} 帧，含眨眼、呼吸与头部动作）`);
        } catch (error) {
          const code = (error as { code?: string }).code || 'runner_failed';
          pushLog(job, 'warn', `口型同步失败，回退静态角色（code=${code}）：${(error as Error).message}`);
        } finally {
          timings.avatarMs = Date.now() - started;
        }
      }
    } else if (enhancements.lipSync === 'off') {
      pushLog(job, 'warn', '口型同步已关闭（lipSync=off），跳过并回退静态角色');
    }

    // 2.7 optional hand-drawn explainer illustrations + storyboard motion (T-48/T-51)
    boundaryMs = Date.now();
    let illustrationInputs: {
      file: string;
      start: number;
      end: number;
      motion?: { dir: string; x: number; y: number };
      animated?: { dir: string; frames: number; fps: number; bakedTransition: boolean };
    }[] = [];
    let illustrationMedia: ProjectIllustration[] = [];
    let illustrationFiles: string[] = [];
    let motionRenderedWith = '';
    let posterAt: number | undefined;
    const pptPreviewCopies: { src: string; name: string }[] = [];
    const illustrationMode = settings.render.illustrationMode || 'per-shot';
    const outroEnabled = project.outroEnabled === true && Boolean((project.outroText || settings.brand.ctaText).trim());
    const outroStart = Math.max(0.4, totalDuration - (settings.render.outroSeconds || 3.2));
    if (settings.render.illustrations !== false && illustrationMode !== 'off') {
      setStage(job, '手绘插图', 59);
      try {
        const plannedIllustrations = await planIllustrations(
          project,
          track.segments.map((segment) => ({ shotId: segment.shotId, start: segment.start, end: segment.end })),
          {
            mode: illustrationMode,
            count: Math.max(1, Math.min(3, settings.render.illustrationCount || 2)),
            expressions: settings.render.illustrationExpression !== false,
            leadIn: illustrationMode === 'per-shot' ? 0.9 : 0.35,
            outroStart: outroEnabled ? outroStart : undefined,
            enhancements,
            resolution: settings.render.resolution,
          },
        );
        const plans = applySavedIllustrations(plannedIllustrations, project.media.illustrations);
        if (plans.length) {
          const customMap = new Map(
            (project.media.illustrations || [])
              .filter((item) => item.custom && item.url)
              .map((item) => [item.shotId, item]),
          );
          const warnings: string[] = [];
          const built = await buildIllustrations(
            project,
            plans,
            work,
            `/media/projects/${project.id}`,
            settings.render.resolution,
            plans.map((plan) => Math.max(1, updatedShots.findIndex((shot) => shot.id === plan.shotId) + 1)),
            {
              layers: enhancements.motion !== 'off',
              pptRenderer,
              warnings,
              urlVersion: renderVersion,
              renderPptPreview: async (planItem, outFile) => {
                if (!planItem.timeline) return;
                return buildPptPreviewPng(planItem.timeline, outFile, work, planItem.shotId, {
                  renderer: pptRenderer,
                  onFallback: (reason) => { warnings.push(reason); },
                });
              },
            },
          );
          for (const warning of warnings) pushLog(job, 'warn', warning);
          for (const entry of built) {
            if (String(entry.kind || '').startsWith('ppt-')) {
              pptPreviewCopies.push({ src: entry.file, name: path.basename(entry.file) });
            }
          }
          const revealEntries = built.filter((entry) => String(entry.kind || '').startsWith('ppt-') && (entry as any).renderer === 'reveal-js');
          const revealFallbackEntries = built.filter((entry) => String(entry.kind || '').startsWith('ppt-') && (entry as any).rendererRequested === 'reveal-js' && (entry as any).renderer !== 'reveal-js');
          if (revealEntries.length) {
            pushLog(
              job,
              'success',
              `reveal.js 已渲染 ${revealEntries.length} 个 PPT 分镜（本机 Chrome 无头截图，PNG 入成片）：${revealEntries.map((entry) => `${entry.shotId}:${entry.kind}`).join('、')}`,
            );
          }
          if (revealFallbackEntries.length) {
            pushLog(
              job,
              'warn',
              `reveal.js 请求了 ${revealFallbackEntries.length} 个 PPT 分镜但已显式降级为内置 Pillow：${revealFallbackEntries.map((entry) => `${entry.shotId}:${entry.kind}`).join('、')}`,
            );
          }
          const inserts = built.map((item) => {
            const custom = customMap.get(item.shotId);
            if (!custom?.url) return item;
            const file = path.join(MEDIA_DIR, mediaFilePath(custom.url));
            return fs.existsSync(file) ? { ...item, file, custom: true as const } : item;
          });
          illustrationFiles = inserts.map((item) => (
            ('custom' in item && item.custom)
            || String(item.kind || '').startsWith('ppt-')
              ? ''
              : item.file
          ));
          pushLog(
            job,
            'success',
            `已为 ${built.length} 个镜头配好手绘/PPT 分镜（成片插入 ${inserts.length} 张，其中自定义 ${inserts.filter((item) => 'custom' in item).length} 张）`,
          );
          timings.illustrationMs = Date.now() - boundaryMs;
          boundaryMs = Date.now();

          const storyboardTimings = new Map(
            track.segments.map((segment) => [segment.shotId, { shotId: segment.shotId, start: segment.start, end: segment.end }]),
          );
          const size = illustrationSize(project.ratio, settings.render.resolution);
          const animatedTimeline = new Map<string, MotionTimeline>();
          const kindByShot = new Map<string, string>();
          const animatedInfo = new Map<string, { dir: string; frames: number; fps: number }>();
          let animatedCount = 0;
          let cachedCount = 0;
          const revealCount = inserts.filter((item) => String(item.kind || '').startsWith('ppt-') && (item as any).renderer === 'reveal-js').length;

          const prepareTimeline = async (item: (typeof inserts)[number]): Promise<MotionTimeline | null> => {
            const isCustom = 'custom' in item && item.custom;
            // T-72: reveal.js PPT shots use the actual Chrome-screenshot PNG as a
            // static full-frame slide in the final video; do not re-render them
            // through motion-engine (that would hide the reveal.js artifact).
            if (!isCustom && String(item.kind || '').startsWith('ppt-') && (item as any).renderer === 'reveal-js') return null;
            if (isCustom) {
              const custom = customMap.get(item.shotId);
              const customIllustration = {
                ...(custom || item),
                shotId: item.shotId,
                start: item.start,
                end: item.end,
                custom: true,
                kind: 'custom' as const,
              };
              return planMotionTimeline({
                project,
                illustration: customIllustration as any,
                timing: storyboardTimings.get(item.shotId) || { shotId: item.shotId, start: item.start, end: item.end },
                effective: enhancements,
                sourceFile: item.file,
                resolution: settings.render.resolution,
                width: size.width,
                height: size.height,
              });
            }
            if (item.timeline) {
              if (validateTimeline(item.timeline).ok) return item.timeline;
              pushLog(job, 'warn', `分镜时间轴校验失败，回退静态插图（${item.shotId}）`);
              return null;
            }
            if (!item.layers || !item.layersDir) return null;
            let manifest = item.layers;
            try {
              const shotIndex = Math.max(0, updatedShots.findIndex((shot) => shot.id === item.shotId));
              const motionTile = await ensureMotionCache({
                scene: item.scene,
                seed: (shotIndex + 1) * 17 + item.scene.length,
                width: size.width,
                height: size.height,
                labels: item.labels,
                expression: item.expression || 'blank',
                frames: MOTION_FRAMES,
              });
              const tileMetaPath = path.join(motionTile.motion.dir, 'tile.json');
              const tileMeta = fs.existsSync(tileMetaPath)
                ? JSON.parse(fs.readFileSync(tileMetaPath, 'utf8')) as Record<string, any>
                : {};
              const charDir = path.join(item.layersDir, 'character');
              fs.rmSync(charDir, { recursive: true, force: true });
              fs.cpSync(motionTile.motion.dir, charDir, { recursive: true });
              manifest = {
                ...manifest,
                characterFrames: {
                  dir: 'character',
                  frames: Number(tileMeta.frames) || motionTile.motion.frames || MOTION_FRAMES,
                  fps: 12,
                  x: Number(motionTile.motion.x) || 0,
                  y: Number(motionTile.motion.y) || 0,
                  w: Number(tileMeta.w) || Math.max(1, Math.round((Number(tileMeta.h) || 1) * 0.72)),
                  h: Number(tileMeta.h) || 1,
                },
              };
            } catch (error) {
              pushLog(job, 'warn', `角色动作条生成失败，使用静态角色层：${(error as Error).message}`);
            }
            return planMotionTimeline({
              project,
              illustration: item as any,
              timing: storyboardTimings.get(item.shotId) || { shotId: item.shotId, start: item.start, end: item.end },
              effective: enhancements,
              layers: manifest,
              layersDir: item.layersDir,
              resolution: settings.render.resolution,
              width: size.width,
              height: size.height,
            });
          };

          if (enhancements.motion === 'off') {
            for (const item of inserts) {
              const isCustom = 'custom' in item && item.custom;
              kindByShot.set(item.shotId, isCustom ? 'custom' : (item.kind || 'hand-drawn'));
            }
            illustrationInputs = inserts.map((item) => ({ file: item.file, start: item.start, end: item.end }));
            motionRenderedWith = revealCount > 0 ? `reveal.js 分镜（${revealCount} 镜）` : '手绘图';
            pushLog(job, 'info', '分镜动效已关闭（motion=off），使用静态插图');
          } else {
            setStage(job, '分镜动画', 60.5);
            const motionStarted = Date.now();
            const concurrency = motionRenderConcurrency();
            pushLog(job, 'info', `分镜动效并发 ${concurrency}（默认按 CPU 自适应，可用 DEVFLOW_MOTION_CONCURRENCY=1-6 覆盖）`);
            try {
              // Render shots concurrently (bounded 1-6, adaptive by CPU) to use
              // spare CPU cores; per-shot timelines are independent and cache keys unique.
              const tasks = inserts.map((item) => async () => {
                const isCustom = 'custom' in item && item.custom;
                try {
                  const timeline = await prepareTimeline(item);
                  if (!timeline) {
                    return { item, isCustom, timeline: null as MotionTimeline | null, result: null, error: '' };
                  }
                  const result = await renderStoryboardMotion({
                    projectId: project.id,
                    shotId: item.shotId,
                    timeline,
                    layersDir: isCustom ? path.dirname(item.file) : item.layersDir,
                    width: size.width,
                    height: size.height,
                    fps: 25,
                  });
                  return { item, isCustom, timeline, result, error: '' };
                } catch (error) {
                  return { item, isCustom, timeline: null as MotionTimeline | null, result: null, error: (error as Error).message };
                }
              });
              const rendered = new Array<Awaited<ReturnType<(typeof tasks)[number]>>>(inserts.length);
              let cursor = 0;
              const worker = async () => {
                for (;;) {
                  const index = cursor++;
                  if (index >= tasks.length) return;
                  rendered[index] = await tasks[index]();
                }
              };
              await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
              for (const entry of rendered) {
                const { item, isCustom, timeline, result, error } = entry;
                if (error) {
                  pushLog(job, 'warn', `分镜动效生成失败，回退静态插图（${item.shotId}）：${error}`);
                  kindByShot.set(item.shotId, isCustom ? 'custom' : (item.kind || 'hand-drawn'));
                  continue;
                }
                if (!timeline || !result) {
                  kindByShot.set(item.shotId, isCustom ? 'custom' : (item.kind || 'hand-drawn'));
                  continue;
                }
                animatedTimeline.set(item.shotId, timeline);
                kindByShot.set(item.shotId, timeline.kind);
                animatedInfo.set(item.shotId, { dir: result.dir, frames: result.frames, fps: result.fps });
                animatedCount += 1;
                if (result.cached) cachedCount += 1;
              }
              illustrationInputs = inserts.map((item) => {
                const info = animatedInfo.get(item.shotId);
                return info
                  ? {
                    file: item.file,
                    start: item.start,
                    end: item.end,
                    animated: { dir: info.dir, frames: info.frames, fps: info.fps, bakedTransition: true },
                  }
                  : { file: item.file, start: item.start, end: item.end };
              });
              const kinds = new Set([...kindByShot.values()]);
              const tags: string[] = [];
              if (revealCount > 0) tags.push(`reveal.js 分镜（${revealCount} 镜）`);
              if (animatedCount > 0) {
                if ([...kinds].some((kind) => String(kind || '').startsWith('ppt-'))) tags.push('PPT 风分镜');
                if (kinds.has('hand-drawn')) tags.push('分镜动效');
                if (kinds.has('custom')) tags.push('自定义图动效');
              }
              motionRenderedWith = tags.length ? tags.join(' + ') : '手绘图';
              pushLog(
                job,
                animatedCount > 0 || revealCount > 0 ? 'success' : 'warn',
                `分镜动效已生成（${animatedCount} 镜，缓存命中 ${cachedCount} 镜，风格 ${enhancements.motionStyle}）${revealCount > 0 ? `；reveal.js PPT 分镜 ${revealCount} 镜使用截图 PNG 静态入片` : ''}`,
              );
            } finally {
              timings.storyboardMotionMs = Date.now() - motionStarted;
            }
          }

          posterAt = pickPosterTime({
            duration: totalDuration,
            outroStart: outroEnabled ? outroStart : undefined,
            illustrations: illustrationInputs.map((item) => ({
              start: item.start,
              end: item.end,
              animated: Boolean(item.animated),
              timeline: animatedTimeline.get(item.shotId) || null,
            })),
          });

          illustrationMedia = inserts.map((item) => {
            const isCustom = 'custom' in item && item.custom;
            const custom = isCustom ? customMap.get(item.shotId) : undefined;
            const raw = custom ? { ...custom! } : (({ file: _file, ...rest }) => rest)(item as any);
            const timeline = animatedTimeline.get(item.shotId) || item.timeline;
            if (timeline) raw.timeline = timeline;
            const kind = kindByShot.get(item.shotId);
            if (kind) raw.kind = kind as any;
            return raw as ProjectIllustration;
          });
        }
      } catch (error) {
        pushLog(job, 'warn', `手绘图生成失败，已跳过：${(error as Error).message}`);
      }
    }

    // 3. subtitles
    boundaryMs = Date.now();
    setStage(job, '字幕排版', 60);
    const assFile = path.join(work, 'subs.ass');
    const subtitleWrap = subtitleWrapMetrics(project.ratio, settings.render.resolution);
    const subtitleOutro = {
      enabled: project.outroEnabled === true,
      text: project.outroText || settings.brand.ctaText,
      brand: settings.brand.name,
      seconds: settings.render.outroSeconds || 3.2,
    };
    writeAssFile(updatedShots, track.segments, {
      ratio: project.ratio,
      title: project.title,
      watermark: settings.brand.watermarkEnabled ? settings.brand.watermark : '',
      outFile: assFile,
      subtitleStyle: project.subtitleStyle,
      resolution: settings.render.resolution,
      language,
      outro: subtitleOutro,
    });
    const srtFile = path.join(work, 'subtitles.srt');
    writeSrtFile(updatedShots, track.segments, srtFile, subtitleWrap.maxChars, language, subtitleOutro);
    pushLog(job, 'success', '字幕已按真实配音时长重新对齐');
    timings.subtitleMs = Date.now() - boundaryMs;
    boundaryMs = Date.now();

    // 4. render
    const ready = await ffmpegReady();
    if (!ready.ok) throw new Error(ready.message || 'ffmpeg 不可用');
    setStage(job, '画面渲染', 63);
    const videoFile = path.join(work, 'video.mp4');
    const posterFile = path.join(work, 'poster.jpg');
    const outro = {
      enabled: outroEnabled,
      start: outroStart,
    };
    pushLog(job, 'info', `开始合成 ${project.ratio} 成片（${updatedShots.length} 个镜头 / ${totalDuration}s）`);
    if (driverVideo) {
      await renderDriverVideo({
        video: driverVideo,
        audio: renderAudio,
        assFile,
        fontsDir: path.join(work, 'fonts'),
        output: videoFile,
        poster: posterFile,
        posterAt,
        duration: totalDuration,
        ratio: project.ratio,
        resolution: settings.render.resolution,
        outro,
        illustrations: illustrationInputs,
      });
    } else {
      const renderInput = {
        project: { ...project, script: { ...project.script, shots: updatedShots } },
        background: path.join(work, 'background.png'),
        avatar: path.join(work, 'avatar.png'),
        avatarFramesDir: avatarFramesDir || undefined,
        audio: renderAudio,
        assFile,
        fontsDir: path.join(work, 'fonts'),
        output: videoFile,
        poster: posterFile,
        posterAt,
        duration: totalDuration,
        watermark: settings.brand.watermarkEnabled ? settings.brand.watermark : '',
        resolution: settings.render.resolution,
        outro,
        illustrations: illustrationInputs,
        onProgress: (ratio: number) => setStage(job, '画面渲染', 63 + ratio * 30),
      };
      if (illustrationInputs.length > 12) {
        pushLog(job, 'info', `插画较多（${illustrationInputs.length} 段），改用分段合成`);
        await renderVideoSegmented(renderInput);
      } else {
        await renderVideo(renderInput);
      }
    }
    assertNotCanceled(job);
    timings.renderMs = Date.now() - boundaryMs;
    boundaryMs = Date.now();

    // 5. publish artifacts
    setStage(job, '整理产物', 95);
    const videoTarget = path.join(mediaDir, 'video.mp4');
    const audioTarget = path.join(mediaDir, 'voice.m4a');
    const srtTarget = path.join(mediaDir, 'subtitles.srt');
    const assTarget = path.join(mediaDir, 'subtitles.ass');
    const posterTarget = path.join(mediaDir, 'poster.jpg');
    fs.copyFileSync(videoFile, videoTarget);
    fs.copyFileSync(track.m4a, audioTarget);
    fs.copyFileSync(srtFile, srtTarget);
    fs.copyFileSync(assFile, assTarget);
    fs.copyFileSync(posterFile, posterTarget);
    illustrationFiles.forEach((file, index) => {
      if (file) fs.copyFileSync(file, path.join(mediaDir, `illustration-${index + 1}.png`));
    });
    for (const preview of pptPreviewCopies) {
      if (fs.existsSync(preview.src)) fs.copyFileSync(preview.src, path.join(mediaDir, preview.name));
    }
    for (const entry of illustrationMedia) {
      if (!entry.timeline) continue;
      fs.writeFileSync(path.join(mediaDir, `motion-${entry.shotId}.json`), `${JSON.stringify(entry.timeline, null, 2)}\n`, 'utf8');
    }

    const media = {
      // keep derived artifacts the render does not own (图文版 carousel, future fields)
      ...project.media,
      videoUrl: withMediaVersion(publicUrl(path.relative(MEDIA_DIR, videoTarget)), renderVersion),
      audioUrl: withMediaVersion(publicUrl(path.relative(MEDIA_DIR, audioTarget)), renderVersion),
      srtUrl: withMediaVersion(publicUrl(path.relative(MEDIA_DIR, srtTarget)), renderVersion),
      assUrl: withMediaVersion(publicUrl(path.relative(MEDIA_DIR, assTarget)), renderVersion),
      posterUrl: withMediaVersion(publicUrl(path.relative(MEDIA_DIR, posterTarget)), renderVersion),
      durationSec: totalDuration,
      illustrations: illustrationMedia.map((entry) => (
        entry.url ? { ...entry, url: withMediaVersion(entry.url, renderVersion) } : entry
      )),
      renderedWith: [
        synthEngine === 'edge' ? 'Edge TTS' : '本地 TTS',
        driverVideo ? driverLabel : avatarFramesDir ? '2D 口型动画' : null,
        illustrationMedia.length ? (motionRenderedWith || '手绘图') : null,
        'FFmpeg',
      ].filter(Boolean).join(' + '),
    };

    const updatedProject: Project = {
      ...project,
      script: { ...project.script, shots: updatedShots },
      media,
      status: 'done',
      error: null,
    };
    updatedProject.qc = runQc(updatedProject);
    updatedProject.cost = estimateCost(updatedProject, settings.costs);
    updateProject(project.id, {
      script: updatedProject.script,
      media,
      status: 'done',
      error: null,
      qc: updatedProject.qc,
      cost: updatedProject.cost,
    });
    emit('project', getProject(project.id));

    timings.publishMs = Date.now() - boundaryMs;
    timings.totalMs = Date.now() - startedMs;
    const roundedTimings = {
      ttsMs: roundMs(timings.ttsMs),
      illustrationMs: roundMs(timings.illustrationMs),
      motionMs: roundMs(timings.motionMs),
      lipSyncMs: roundMs(timings.lipSyncMs || 0),
      storyboardMotionMs: roundMs(timings.storyboardMotionMs || 0),
      renderMs: roundMs(timings.renderMs),
      avatarMs: roundMs(timings.avatarMs || 0),
      subtitleMs: roundMs(timings.subtitleMs || 0),
      publishMs: roundMs(timings.publishMs || 0),
    };
    pushLog(job, 'info', formatTimingBreakdown(timings));
    job.status = 'done';
    job.stage = '已完成';
    job.progress = 100;
    job.finishedAt = new Date().toISOString();
    pushLog(job, 'success', `成片已生成：${project.title}（${totalDuration}s）`);
    saveJob(job);
    emit('job', job);
    logJson('job', {
      event: 'done',
      jobId: job.id,
      projectId: job.projectId,
      durationMs: roundMs(timings.totalMs),
      timings: roundedTimings,
      tts: ttsTelemetry,
    });
  } catch (error) {
    const message = (error as Error).message;
    const aborted = message === 'CANCELED';
    timings.totalMs = Date.now() - startedMs;
    job.status = aborted ? 'canceled' : 'failed';
    job.stage = aborted ? '已取消' : '生成失败';
    job.error = aborted ? null : message;
    job.finishedAt = new Date().toISOString();
    saveJob(job);
    pushLog(job, aborted ? 'warn' : 'error', aborted ? '任务已取消' : `任务失败：${message}`);
    logJson('job', {
      event: aborted ? 'canceled' : 'failed',
      jobId: job.id,
      projectId: job.projectId,
      durationMs: roundMs(timings.totalMs),
      error: aborted ? null : message,
    });
    updateProject(project.id, {
      status: aborted ? 'draft' : 'failed',
      error: aborted ? null : message,
    });
    emit('project', getProject(project.id));
    emit('job', job);
  } finally {
    canceled.delete(job.id);
    cancelControllers.delete(job.id);
    const work = path.join(TMP_DIR, `${project.id}-${job.id}`);
    fs.rm(work, { recursive: true, force: true }, () => undefined);
  }
}
