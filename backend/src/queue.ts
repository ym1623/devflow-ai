import { executeJob } from './pipeline.ts';

const pending: string[] = [];
let running = false;
let activeJobId: string | null = null;

export function enqueueJob(jobId: string): void {
  pending.push(jobId);
  void drain();
}

async function drain(): Promise<void> {
  if (running) return;
  running = true;
  try {
    while (pending.length) {
      const jobId = pending.shift()!;
      activeJobId = jobId;
      try {
        await executeJob(jobId);
      } catch (error) {
        console.error('[queue] job failed', jobId, error);
      }
    }
  } finally {
    running = false;
    activeJobId = null;
  }
}

export function queueSnapshot(): { pending: number; running: boolean; activeJobId: string | null } {
  return { pending: pending.length, running, activeJobId };
}
