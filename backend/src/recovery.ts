import { all } from './db.ts';
import { emit } from './events.ts';
import { logJson } from './observability.ts';
import { getJob, getProject, saveJob, updateProject } from './store.ts';

export interface RecoverySummary {
  /** number of jobs marked interrupted */
  jobs: number;
  /** number of projects whose stuck rendering/queued status was repaired */
  projects: number;
  jobIds: string[];
}

/**
 * Startup recovery: the queue lives in memory, so any job still marked
 * `running` or `queued` in SQLite belongs to a previous process that stopped
 * (crash, redeploy or kill). Mark it `interrupted` so the task center can retry
 * it, and release its project from `rendering` / `queued`.
 */
export function recoverInterruptedJobs(now: () => string = () => new Date().toISOString()): RecoverySummary {
  const timestamp = now();
  const staleJobs = all<{ id: string }>(
    "SELECT id FROM jobs WHERE status IN ('running', 'queued') ORDER BY created_at ASC",
  );
  const jobIds: string[] = [];
  for (const row of staleJobs) {
    const job = getJob(row.id);
    if (!job) continue;
    job.status = 'interrupted';
    job.stage = '已中断';
    job.error = '服务重启导致任务中断，可在任务中心重试';
    job.finishedAt = timestamp;
    job.logs.push({
      at: timestamp,
      level: 'warn',
      message: '服务重启导致任务中断；可在任务中心点击重试',
    });
    saveJob(job);
    emit('job', job);
    jobIds.push(job.id);
  }

  const stuckProjects = all<{ id: string }>(
    "SELECT id FROM projects WHERE status IN ('rendering', 'queued') ORDER BY updated_at ASC",
  );
  for (const row of stuckProjects) {
    updateProject(row.id, {
      status: 'failed',
      error: '任务因服务重启中断，请重试',
    });
    emit('project', getProject(row.id));
  }

  const summary: RecoverySummary = {
    jobs: jobIds.length,
    projects: stuckProjects.length,
    jobIds,
  };
  if (summary.jobs || summary.projects) {
    logJson('recovery', { ...summary });
  }
  return summary;
}
