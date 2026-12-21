/**
 * Structured logging and pipeline timing helpers.
 *
 * Human-facing progress lives in `jobs.logs` (shown in the task center); the
 * JSON lines written here are for operators and log collectors. Set
 * `VOICESTAGE_LOG=1` to enable them, matching the HTTP access log format.
 */

export interface TimingBreakdown {
  /** voice synthesis + track concat (+ optional bgm) */
  ttsMs: number;
  /** hand-drawn illustration rendering */
  illustrationMs: number;
  /** clean plate + motion strip rendering */
  motionMs: number;
  /** ffmpeg composition */
  renderMs: number;
  /** digital human / lipsync / avatar frames */
  avatarMs?: number;
  /** photo lip sync / external driver generation (口型同步) */
  lipSyncMs?: number;
  /** storyboard element/PPT/custom motion rendering (分镜动画) */
  storyboardMotionMs?: number;
  /** subtitle layout */
  subtitleMs?: number;
  /** copying artifacts + QC/cost updates */
  publishMs?: number;
  totalMs: number;
}

/** Emit one JSON line; disabled unless VOICESTAGE_LOG=1 (same switch as HTTP logs). */
export function logJson(kind: string, fields: Record<string, unknown> = {}): void {
  if (process.env.VOICESTAGE_LOG !== '1') return;
  console.log(JSON.stringify({ at: new Date().toISOString(), kind, ...fields }));
}

function seconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

/**
 * One-line stage breakdown appended to the job log. Keeps the four headline
 * stages (配音 / 插图 / 人物动画 / 合成) in a stable order so slow renders are
 * easy to compare across runs.
 */
export function formatTimingBreakdown(timings: TimingBreakdown): string {
  const parts = [
    `配音 ${seconds(timings.ttsMs)}`,
    `插图 ${seconds(timings.illustrationMs)}`,
    `人物动画 ${seconds(timings.motionMs)}`,
  ];
  if (timings.avatarMs && timings.avatarMs >= 100) parts.push(`数字人 ${seconds(timings.avatarMs)}`);
  if (timings.lipSyncMs && timings.lipSyncMs >= 100) parts.push(`口型同步 ${seconds(timings.lipSyncMs)}`);
  if (timings.storyboardMotionMs && timings.storyboardMotionMs >= 100) parts.push(`分镜动画 ${seconds(timings.storyboardMotionMs)}`);
  if (timings.subtitleMs && timings.subtitleMs >= 100) parts.push(`字幕 ${seconds(timings.subtitleMs)}`);
  parts.push(`合成 ${seconds(timings.renderMs)}`);
  if (timings.publishMs && timings.publishMs >= 100) parts.push(`整理 ${seconds(timings.publishMs)}`);
  parts.push(`总耗时 ${seconds(timings.totalMs)}`);
  return `耗时分解：${parts.join(' · ')}`;
}

/** Round a millisecond value for compact JSON logs. */
export function roundMs(ms: number): number {
  return Math.max(0, Math.round(ms));
}
