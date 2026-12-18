#!/usr/bin/env node
/**
 * Ops monitor for /api/health, disk space, recent failed jobs and TTS
 * degradation (T-39). Runs inside the app container via cron:
 *   docker exec devflow-ai-app node /app/scripts/ops/monitor.mjs
 * Flags: --no-send (dry run), --json.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { sendAlert } from './alert.mjs';

const GB = 1024 ** 3;

export function evaluateChecks(snapshot, state = {}, now = Date.now(), options = {}) {
  const cooldown = {
    health: (options.healthCooldownMinutes ?? 15) * 60000,
    disk: (options.diskCooldownMinutes ?? 360) * 60000,
    tts: (options.ttsCooldownMinutes ?? 120) * 60000,
  };
  const diskFreeGb = Number(options.diskFreeGb ?? 5);
  const diskFreePercent = Number(options.diskFreePercent ?? 3);
  const ttsLookbackMs = (options.ttsLookbackMinutes ?? 30) * 60000;
  const jobRetentionMs = (options.jobRetentionDays ?? 7) * 86400000;
  const nextState = {
    healthAlertAt: state.healthAlertAt || 0,
    diskAlertAt: state.diskAlertAt || 0,
    ttsAlertAt: state.ttsAlertAt || 0,
    ttsUnavailableAlertAt: state.ttsUnavailableAlertAt || 0,
    failedJobsAlerted: { ...(state.failedJobsAlerted || {}) },
  };
  const alerts = [];
  const recently = (key, minutes) => !nextState[key] || now - nextState[key] >= minutes * 60000;

  const healthOk = Boolean(snapshot.health?.ok);
  if (!healthOk && recently('healthAlertAt', options.healthCooldownMinutes ?? 15)) {
    alerts.push({
      key: 'health',
      severity: 'critical',
      title: 'VoiceStage 健康检查异常',
      message: `GET /api/health 失败：${snapshot.health?.error || `HTTP ${snapshot.health?.status ?? '无响应'}`}`,
    });
    nextState.healthAlertAt = now;
  }

  const freeGb = Number(snapshot.disk?.freeBytes || 0) / GB;
  const freePercent = Number(snapshot.disk?.freePercent || 0);
  if ((freeGb < diskFreeGb || freePercent < diskFreePercent) && recently('diskAlertAt', options.diskCooldownMinutes ?? 360)) {
    alerts.push({
      key: 'disk',
      severity: 'warning',
      title: 'VoiceStage 磁盘剩余空间偏低',
      message: `数据盘剩余 ${freeGb.toFixed(2)} GB（${freePercent.toFixed(1)}%），阈值 ${diskFreeGb} GB / ${diskFreePercent}%。请清理旧备份或扩容。`,
    });
    nextState.diskAlertAt = now;
  }

  for (const job of snapshot.failedJobs || []) {
    if (nextState.failedJobsAlerted[job.id]) continue;
    alerts.push({
      key: `job:${job.id}`,
      severity: 'warning',
      title: 'VoiceStage 渲染任务失败',
      message: `任务 ${job.id}（项目 ${job.projectId || '未知'}，阶段 ${job.stage || '未知'}）失败：${String(job.error || '无错误信息').slice(0, 240)}`,
    });
    nextState.failedJobsAlerted[job.id] = now;
  }
  for (const [jobId, at] of Object.entries(nextState.failedJobsAlerted)) {
    if (typeof at === 'number' && now - at > jobRetentionMs) delete nextState.failedJobsAlerted[jobId];
  }

  const tts = snapshot.tts || snapshot.health?.body?.tts || {};
  const runtime = tts.runtime || {};
  const runtimeAt = runtime.at ? Date.parse(runtime.at) : 0;
  if (runtime.degraded && runtimeAt && now - runtimeAt <= ttsLookbackMs && recently('ttsAlertAt', options.ttsCooldownMinutes ?? 120)) {
    alerts.push({
      key: 'tts-degraded',
      severity: 'warning',
      title: 'VoiceStage TTS 已降级到本地离线引擎',
      message: `provider=${runtime.provider || 'unknown'}，尝试 ${runtime.attempts ?? 0} 次，重试 ${runtime.retries ?? 0} 次，原因：${String(runtime.reason || '未知').slice(0, 220)}`,
    });
    nextState.ttsAlertAt = now;
  }
  if (tts.edge === false && tts.local?.available === false && recently('ttsUnavailableAlertAt', options.ttsCooldownMinutes ?? 120)) {
    alerts.push({
      key: 'tts-unavailable',
      severity: 'critical',
      title: 'VoiceStage 无可用 TTS 引擎',
      message: 'Edge TTS 不可用且本地离线 TTS（SAPI / espeak-ng）也未就绪，渲染任务会失败。',
    });
    nextState.ttsUnavailableAlertAt = now;
  }

  const checks = {
    health: healthOk,
    disk: { ok: !(freeGb < diskFreeGb || freePercent < diskFreePercent), freeGb: Number(freeGb.toFixed(2)), freePercent: Number(freePercent.toFixed(1)) },
    failedJobs: (snapshot.failedJobs || []).length,
    tts: {
      edge: tts.edge ?? null,
      localAvailable: tts.local?.available ?? null,
      localProvider: tts.local?.provider ?? null,
      degraded: Boolean(runtime.degraded),
      reason: runtime.reason || '',
    },
  };
  return { alerts, checks, nextState };
}

export function collectSnapshot(options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const now = options.now ?? Date.now();
  const dataDir = options.dataDir || env.VOICESTAGE_DATA || '/app/data';
  const dbPath = options.dbPath || path.join(dataDir, 'voicestage.db');
  const port = Number(options.port || env.PORT || 8787);
  const lookbackMinutes = Number(options.jobLookbackMinutes ?? env.DEVFLOW_ALERT_JOB_LOOKBACK_MINUTES ?? 30);
  return (async () => {
    let health = { ok: false, status: 0, body: null, error: '' };
    try {
      const response = await fetchImpl(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(10000) });
      let body = null;
      try { body = await response.json(); } catch { /* non-json */ }
      health = {
        ok: response.ok && body?.ok === true,
        status: response.status,
        body,
        error: response.ok && body?.ok === true ? '' : `HTTP ${response.status}${body?.disk?.message ? ` · ${body.disk.message}` : ''}`,
      };
    } catch (error) {
      health = { ok: false, status: 0, body: null, error: String(error?.message || error) };
    }
    let disk = { freeBytes: 0, totalBytes: 0, freePercent: 0 };
    try {
      const stat = options.statfs ? options.statfs(dataDir) : fs.statfsSync(dataDir);
      const freeBytes = Number(stat.bavail ?? stat.bfree ?? 0) * Number(stat.bsize || 4096);
      const totalBytes = Number(stat.blocks ?? 0) * Number(stat.bsize || 4096);
      disk = { freeBytes, totalBytes, freePercent: totalBytes ? (freeBytes / totalBytes) * 100 : 0 };
    } catch (error) {
      health = { ...health, ok: false, error: health.error || `statfs 失败：${error?.message || error}` };
    }
    let failedJobs = [];
    try {
      if (fs.existsSync(dbPath)) {
        const db = new DatabaseSync(dbPath, { readOnly: true });
        try {
          const cutoff = new Date(now - lookbackMinutes * 60000).toISOString();
          failedJobs = db
            .prepare("SELECT id, project_id, stage, error, finished_at FROM jobs WHERE status = 'failed' AND finished_at >= ? ORDER BY finished_at DESC LIMIT 50")
            .all(cutoff)
            .map((row) => ({ id: row.id, projectId: row.project_id, stage: row.stage, error: row.error, finishedAt: row.finished_at }));
        } finally {
          db.close();
        }
      }
    } catch (error) {
      failedJobs = [];
      if (health.ok) health = { ...health, ok: false, error: `读取任务失败记录异常：${error?.message || error}` };
    }
    return { health, disk, failedJobs, tts: health.body?.tts || {}, generatedAt: new Date(now).toISOString() };
  })();
}

export async function runMonitor(options = {}) {
  const env = options.env || process.env;
  const now = options.now ?? Date.now();
  const dataDir = options.dataDir || env.VOICESTAGE_DATA || '/app/data';
  const stateFile = options.stateFile || path.join(dataDir, 'ops-monitor-state.json');
  let state = {};
  try {
    if (fs.existsSync(stateFile)) state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch { state = {}; }
  const snapshot = options.snapshot || (await collectSnapshot(options));
  const thresholds = {
    diskFreeGb: Number(env.DEVFLOW_ALERT_DISK_FREE_GB ?? 5),
    diskFreePercent: Number(env.DEVFLOW_ALERT_DISK_FREE_PERCENT ?? 3),
    ttsLookbackMinutes: Number(env.DEVFLOW_ALERT_TTS_LOOKBACK_MINUTES ?? 30),
    jobLookbackMinutes: Number(env.DEVFLOW_ALERT_JOB_LOOKBACK_MINUTES ?? 30),
    ...(options.thresholds || {}),
  };
  const evaluation = evaluateChecks(snapshot, state, now, thresholds);
  const deliver = options.send !== false && !process.argv.includes('--no-send');
  const deliveries = [];
  let allOk = true;
  if (evaluation.alerts.length) {
    if (!deliver) {
      for (const alert of evaluation.alerts) deliveries.push({ key: alert.key, delivered: false, dryRun: true });
    } else {
      const message = evaluation.alerts.map((alert) => `[${alert.key}] ${alert.title}\n${alert.message}`).join('\n\n');
      const result = await sendAlert({
        title: evaluation.alerts.length > 1 ? 'VoiceStage 运维告警' : evaluation.alerts[0].title,
        message,
        severity: evaluation.alerts.some((alert) => alert.severity === 'critical') ? 'critical' : 'warning',
      }, env);
      allOk = result.ok;
      for (const alert of evaluation.alerts) {
        deliveries.push({ key: alert.key, delivered: result.ok, channels: result.results });
      }
      if (!result.ok) {
        allOk = false;
        evaluation.nextState = state;
      }
    }
  }
  try {
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(deliver ? evaluation.nextState : state, null, 2), 'utf8');
  } catch { /* state file is best-effort */ }
  return {
    ok: allOk,
    at: new Date(now).toISOString(),
    checks: evaluation.checks,
    alerts: evaluation.alerts.map((alert) => ({ key: alert.key, title: alert.title })),
    deliveries,
    dryRun: !deliver,
  };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const result = await runMonitor();
  console.log(JSON.stringify(result));
  process.exit(result.ok ? 0 : 1);
}
