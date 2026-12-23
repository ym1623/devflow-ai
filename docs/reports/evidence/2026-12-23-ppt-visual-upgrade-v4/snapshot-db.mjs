import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('/app/data/voicestage.db', { readOnly: true });
const projects = db.prepare(
  'SELECT id, title, status, updated_at, ratio, target_duration FROM projects ORDER BY id',
).all();
const jobRows = db.prepare(
  'SELECT j.id, j.project_id, p.title AS project_title, j.type, j.status, j.stage, j.progress, j.logs_json, j.error, j.created_at, j.started_at, j.finished_at FROM jobs j LEFT JOIN projects p ON p.id = j.project_id ORDER BY j.created_at DESC LIMIT 30',
).all();
const parseLogs = (value) => {
  try {
    const logs = JSON.parse(String(value || '[]'));
    return Array.isArray(logs) ? logs.map((line) => (typeof line === 'string' ? { message: line } : line)) : [];
  } catch {
    return [];
  }
};
const jobs = jobRows.map((row) => {
  const logs = parseLogs(row.logs_json);
  const messages = logs.map((line) => String(line.message || ''));
  return {
    id: row.id,
    project_id: row.project_id,
    project_title: row.project_title,
    type: row.type,
    status: row.status,
    stage: row.stage,
    progress: row.progress,
    error: row.error,
    created_at: row.created_at,
    started_at: row.started_at,
    finished_at: row.finished_at,
    timingLine: messages.find((message) => message.startsWith('耗时分解：')) || '',
    motionSummary: messages.find((message) => /分镜动效已生成（\d+ 镜/.test(message)) || '',
    concurrencyLine: messages.find((message) => /分镜动效并发 \d+/.test(message)) || '',
    recentLogLines: messages.filter((message) => /分镜动效已生成|耗时分解|分镜动效并发|回退|失败/.test(message)).slice(-6),
  };
});
console.log(JSON.stringify({
  snapshotAt: new Date().toISOString(),
  projects,
  jobs,
}, null, 2));
