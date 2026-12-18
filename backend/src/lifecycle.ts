export interface ClosableServer {
  close(callback?: (error?: Error) => void): unknown;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
}

export interface ShutdownDeps {
  server: ClosableServer;
  /** Ask the active job to stop at its next checkpoint and return its id. */
  cancelActiveJob: () => string | null;
  /** Resolve true when the queue has drained, false on timeout. */
  waitForIdle: (timeoutMs: number) => Promise<boolean>;
  shutdownRealtime: () => void;
  checkpointDb: () => void;
  closeDb: () => void;
  log?: (event: string, fields?: Record<string, unknown>) => void;
  exit?: (code: number) => void;
  /** total budget for draining connections + the active job */
  timeoutMs?: number;
}

async function closeServer(server: ClosableServer, timeoutMs: number): Promise<void> {
  await new Promise<void>((resolve) => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      resolve();
    };
    try {
      server.close(() => done());
    } catch {
      done();
    }
    server.closeIdleConnections?.();
    if (!finished) {
      timer = setTimeout(() => {
        // SSE streams never end on their own; force them closed after the grace window.
        server.closeAllConnections?.();
        done();
      }, Math.max(100, Math.min(1500, timeoutMs)));
    }
  });
}

/**
 * Stop the HTTP server, cancel the active render at its next checkpoint, flush
 * WAL to the database, close SQLite and exit. Safe to call more than once.
 */
export function createShutdownController(deps: ShutdownDeps): (signal: string) => Promise<void> {
  let started: Promise<void> | null = null;
  return (signal: string) => {
    if (started) return started;
    started = runShutdown(signal, deps);
    return started;
  };
}

export async function runShutdown(signal: string, deps: ShutdownDeps): Promise<void> {
  const timeoutMs = Math.max(500, deps.timeoutMs ?? 5000);
  const startedAt = Date.now();
  const log = deps.log || (() => undefined);
  log('shutdown', { phase: 'start', signal });

  let activeJob: string | null = null;
  try {
    activeJob = deps.cancelActiveJob();
  } catch (error) {
    log('shutdown', { phase: 'cancel-failed', signal, error: (error as Error).message });
  }
  log('shutdown', { phase: 'canceling', signal, activeJob });

  await closeServer(deps.server, timeoutMs);
  log('shutdown', { phase: 'http-closed', signal });

  if (activeJob) {
    const remaining = Math.max(0, timeoutMs - (Date.now() - startedAt));
    let idle = false;
    try {
      idle = remaining > 0 ? await deps.waitForIdle(remaining) : false;
    } catch {
      idle = false;
    }
    log('shutdown', { phase: 'job-drained', signal, activeJob, idle });
  }

  try {
    deps.shutdownRealtime();
  } catch {
    // best effort: realtime is optional
  }
  try {
    deps.checkpointDb();
  } catch (error) {
    log('shutdown', { phase: 'checkpoint-failed', signal, error: (error as Error).message });
  }
  try {
    deps.closeDb();
  } catch (error) {
    log('shutdown', { phase: 'db-close-failed', signal, error: (error as Error).message });
  }
  log('shutdown', { phase: 'done', signal, activeJob });
  deps.exit?.(0);
}
