export class ApiError extends Error {
  constructor(message, { status = null, code = null, retryable = false, limit = false, provider = null, retryAfterMs = 0 } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.limit = limit;
    this.provider = provider;
    this.retryAfterMs = retryAfterMs;
  }
}

export function retrySettings(cfg) {
  const r = cfg.publish?.retry ?? {};
  return {
    attempts: r.attempts ?? 4,
    baseMs: (r.base_seconds ?? 2) * 1000,
    maxMs: (r.max_seconds ?? 30) * 1000,
  };
}

export function retryAfterFrom(res) {
  const header = res.headers.get('retry-after');
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

/** Reintenta con espera creciente solo errores marcados como retryable (nunca limites/cobros). */
export async function withRetry(label, fn, { cfg, log }) {
  const { attempts, baseMs, maxMs } = retrySettings(cfg);
  let last = null;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return await fn(i);
    } catch (err) {
      last = err;
      if (!(err instanceof ApiError) || !err.retryable || err.limit || i === attempts) throw err;
      const backoff = Math.min(maxMs, baseMs * 2 ** (i - 1));
      const wait = Math.min(maxMs, Math.max(backoff, err.retryAfterMs ?? 0)) + Math.floor(Math.random() * 300);
      log?.warn(`${label}: intento ${i}/${attempts} fallo (${err.message}); reintento en ${(wait / 1000).toFixed(1)} s.`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw last;
}
