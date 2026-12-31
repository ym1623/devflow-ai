import type { ContentRecipe } from './recipe.ts';
import type { RenderOverrides } from './enhancements.ts';

export type ProjectStatus = 'draft' | 'queued' | 'rendering' | 'done' | 'failed';
export type Ratio = '9:16' | '16:9' | '1:1';
export type Platform = '抖音' | '视频号' | '小红书' | '快手' | 'B站';

export interface Shot {
  id: string;
  /** 镜头用途：钩子 / 痛点 / 方法 / 案例 / 金句 / 行动 */
  purpose: string;
  text: string;
  visual: string;
  /** seconds, recalculated after voice synthesis */
  seconds: number;
}

export interface ScriptPayload {
  title: string;
  tone: string;
  persona: string;
  hook: string;
  shots: Shot[];
}

export interface TopicAngle {
  id: string;
  title: string;
  hook: string;
  promise: string;
  format: string;
  reason: string;
  retention: number;
}

export interface PublishPack {
  titles: string[];
  description: string;
  tags: string[];
  coverText: string;
  bestTime: string;
  platformTips: string[];
}

export interface QcCheck {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
  fix?: string;
}

export interface QcReport {
  score: number;
  checks: QcCheck[];
  generatedAt: string;
}

export interface CostLine {
  label: string;
  qty: string;
  unit: string;
  amount: number;
  note?: string;
}

export interface CostEstimate {
  currency: 'CNY';
  engine: 'local' | 'cloud';
  total: number;
  cloudTotal: number;
  lines: CostLine[];
  confirmedAt?: string;
}

export interface ProjectIllustration {
  shotId: string;
  scene: string;
  sceneName: string;
  labels: string[];
  expression?: string;
  /** true when the user replaced the generated drawing with an upload */
  custom?: boolean;
  /** true when the user explicitly re-rolled this shot's hand-drawn artwork */
  savedOverride?: boolean;
  /** storyboard kind added by T-48/T-51; older projects omit it (treated as hand-drawn) */
  kind?: 'hand-drawn' | 'ppt-steps' | 'ppt-compare-cards' | 'ppt-metrics' | 'ppt-quote' | 'ppt-matrix' | 'custom';
  template?: string;
  /** T-72: renderer actually used for a PPT preview PNG (reveal-js or builtin) */
  renderer?: 'builtin' | 'reveal-js';
  /** T-72: requested renderer when it differs from renderer (e.g. explicit fallback) */
  rendererRequested?: 'builtin' | 'reveal-js';
  rendererFallbackReason?: string;
  /** versioned MotionTimeline payload (T-48/T-51) */
  timeline?: Record<string, unknown>;
  previewUrl?: string;
  previewStatus?: 'none' | 'pending' | 'ready' | 'error';
  previewDurationMs?: number;
  previewVersion?: string;
  start: number;
  end: number;
  url: string;
  reason?: string;
}

export interface ProjectCarouselPage {
  index: number;
  kind: 'cover' | 'content' | 'closing';
  url: string;
  text?: string;
  label?: string;
}

export interface ProjectCarousel {
  pages: ProjectCarouselPage[];
  width: number;
  height: number;
  createdAt: string;
}

export interface ProjectMedia {
  videoUrl?: string;
  audioUrl?: string;
  srtUrl?: string;
  /** persisted ASS subtitle script used for the final burn-in (audit/reproduction) */
  assUrl?: string;
  posterUrl?: string;
  durationSec?: number;
  renderedWith?: string;
  illustrations?: ProjectIllustration[];
  carousel?: ProjectCarousel;
}

export interface Project {
  id: string;
  title: string;
  status: ProjectStatus;
  topic: string;
  angle: string;
  platform: Platform;
  ratio: Ratio;
  targetDuration: number;
  avatarId: string;
  voiceId: string;
  subtitleStyle: string;
  bgm: string;
  speed: number;
  outroEnabled: boolean;
  outroText: string;
  script: ScriptPayload;
  recipe: ContentRecipe;
  publish: PublishPack;
  qc: QcReport | null;
  cost: CostEstimate | null;
  media: ProjectMedia;
  /** project-level overrides for global render enhancements (T-46) */
  renderOverrides: RenderOverrides;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Avatar {
  id: string;
  name: string;
  role: string;
  kind: 'builtin' | 'upload';
  image: string;
  accent: string;
  tags: string[];
  description: string;
  createdAt: string;
}

export interface Voice {
  id: string;
  name: string;
  engine: 'edge' | 'sapi' | 'openai';
  voiceKey: string;
  lang: string;
  gender: string;
  accent: string;
  description: string;
  tags: string[];
  sampleUrl?: string;
}

export interface JobLogLine {
  at: string;
  level: 'info' | 'success' | 'warn' | 'error';
  message: string;
}

export interface Job {
  id: string;
  projectId: string;
  type: 'render';
  status: 'queued' | 'running' | 'done' | 'failed' | 'canceled' | 'interrupted';
  stage: string;
  progress: number;
  logs: JobLogLine[];
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface Account {
  id: string;
  platform: Platform;
  handle: string;
  name: string;
  followers: number;
  note: string;
  status: 'active' | 'paused';
  style: ContentRecipe;
  createdAt: string;
}

export type PlanStatus = 'scheduled' | 'published' | 'canceled';

export interface Metric {
  planId: string;
  projectId: string;
  platform: Platform;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  followerGain: number;
  /** 0 - 1 */
  completionRate: number;
  avgWatchSeconds: number;
  collectedAt: string;
}

export interface PublishPlan {
  id: string;
  projectId: string;
  accountId: string;
  platform: Platform;
  title: string;
  body: string;
  tags: string[];
  scheduledAt: string;
  status: PlanStatus;
  publishedAt: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlanWithMeta extends PublishPlan {
  projectTitle: string;
  projectCover: string;
  projectDuration: number;
  accountName: string;
  accountHandle: string;
  metric: Metric | null;
}

