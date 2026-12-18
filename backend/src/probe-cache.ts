/**
 * Small TTL cache for expensive runtime probes (spawning ffmpeg/python or
 * probing the local realtime engine). Concurrent callers share one in-flight
 * probe, results (including negative ones) are cached for the TTL so a real
 * failure is re-checked instead of being hidden forever, and rejected probes
 * are never cached.
 */

export const DEFAULT_PROBE_TTL_MS = 30_000;

/** Read the probe cache TTL. `0` disables caching (always re-probe). */
export function probeTtlMs(): number {
  const raw = process.env.DEVFLOW_PROBE_TTL_MS;
  if (raw === undefined || raw === '') return DEFAULT_PROBE_TTL_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return DEFAULT_PROBE_TTL_MS;
  return value;
}

export interface ProbeCacheOptions {
  /** Fixed TTL, or a function evaluated after each probe resolves. */
  ttlMs?: number | (() => number);
  now?: () => number;
}

export interface ProbeCache<T> {
  get(force?: boolean): Promise<T>;
  invalidate(): void;
}

export function createProbeCache<T>(probe: () => Promise<T>, options: ProbeCacheOptions = {}): ProbeCache<T> {
  const ttl = typeof options.ttlMs === 'function'
    ? options.ttlMs
    : () => (options.ttlMs === undefined ? probeTtlMs() : options.ttlMs as number);
  const now = options.now || Date.now;
  let hasValue = false;
  let value: T | undefined;
  let expiresAt = 0;
  let inflight: Promise<T> | null = null;

  return {
    get(force = false): Promise<T> {
      if (!force && hasValue && now() < expiresAt) return Promise.resolve(value as T);
      if (inflight) return inflight;
      const run = (async () => {
        const result = await probe();
        value = result;
        hasValue = true;
        expiresAt = now() + ttl();
        return result;
      })();
      inflight = run;
      const clear = () => {
        if (inflight === run) inflight = null;
      };
      run.then(clear, clear);
      return run;
    },
    invalidate(): void {
      hasValue = false;
      value = undefined;
      expiresAt = 0;
      inflight = null;
    },
  };
}
