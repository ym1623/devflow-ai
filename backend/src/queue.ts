import { cancelJob, executeJob } from './pipeline.ts';

const pending: string[] = [];
let running = false;
let activeJobId: string | null = null;
const idleWaiters: (() => void)[] = [];

export function enqueueJob(jobId: string): void {
  pending.push(jobId);
  void drain();
}

export function queueSnapshot(): { pending: number; running: boolean; activeJobId: string | null } {
  return { pending: pending.length, running, activeJobId };
}

/** Signal the currently running job to stop at its next checkpoint. */
export function cancelActiveJob(): string | null {
  if (!activeJobId) return null;
  cancelJob(activeJobId);
  return activeJobId;
}

/** Resolve true once the queue has drained, false if it did not drain in time. */
export function waitForQueueIdle(timeoutMs = 5000): Promise<boolean> {
  if (!running && !activeJobId) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const waiter = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const index = idleWaiters.indexOf(waiter);
      if (index >= 0) idleWaiters.splice(index, 1);
      resolve(false);
    }, Math.max(0, timeoutMs));
    idleWaiters.push(waiter);
  });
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
    while (idleWaiters.length) idleWaiters.shift()!();
  }
}
