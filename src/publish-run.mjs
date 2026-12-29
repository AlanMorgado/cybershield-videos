import { createLogger } from './logger.mjs';
import { PUBLISH_MODE, publishNetworks } from './publish.mjs';
import { NETWORK_STATUS } from './state.mjs';
import { ensureVideoFile } from './video-file.mjs';

const log = createLogger('publish');

const RETRYABLE = /aborted|timeout|timed out|ECONNRESET|ETIMEDOUT|fetch failed|socket hang up|EAI_AGAIN|EPIPE|502|503|504/i;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sube y programa en las redes pendientes con rondas de reintento: si algo falla por red
 * (timeout, 5xx, conexion) se vuelve a intentar sin duplicar lo que ya salio.
 */
export async function publishWithRetries(ctx, { video, meta, dateStr, index }) {
  const { cfg } = ctx;
  const rounds = Math.max(1, Number(cfg.publish?.retry?.rounds ?? 4));
  const baseWait = Number(cfg.publish?.retry?.round_wait_seconds ?? 6);
  let report = null;
  for (let round = 1; round <= rounds; round += 1) {
    for (const [network, info] of Object.entries(video.networks ?? {})) {
      if (info?.status === NETWORK_STATUS.ERROR && RETRYABLE.test(String(info.error ?? ''))) {
        video.networks[network] = {
          status: NETWORK_STATUS.NO_SUBIDO,
          plannedAt: info.plannedAt,
          plannedDate: info.plannedDate,
          plannedTime: info.plannedTime,
          moved: info.moved ?? false,
        };
      }
    }
    try {
      if (!ctx.dryRun) await ensureVideoFile(video, log);
      report = await publishNetworks({
        cfg,
        state: ctx.state,
        save: () => ctx.save(),
        video,
        meta,
        dateStr,
        index,
        dryRun: ctx.dryRun,
        log,
      });
    } catch (err) {
      report = {
        mode: PUBLISH_MODE,
        publishMode: cfg.publish_mode,
        done: report?.done ?? [],
        skipped: [],
        errors: [err.message],
        warnings: report?.warnings ?? [],
        limits: report?.limits ?? [],
      };
      log.warn(`publicacion ronda ${round}/${rounds}: ${err.message}`);
      if (round < rounds && RETRYABLE.test(err.message)) {
        await sleep(baseWait * 1000 * round);
        continue;
      }
      for (const [network, info] of Object.entries(video.networks ?? {})) {
        if (info?.status === NETWORK_STATUS.NO_SUBIDO) {
          video.networks[network] = { ...info, status: NETWORK_STATUS.ERROR, error: err.message, errorAt: new Date().toISOString() };
        }
      }
      ctx.save();
      return report;
    }
    const failed = Object.entries(video.networks ?? {}).filter(([, info]) => info?.status === NETWORK_STATUS.ERROR);
    const waiting = Object.entries(video.networks ?? {}).filter(([, info]) => info?.status === NETWORK_STATUS.NO_SUBIDO && info?.plannedAt);
    if (!failed.length && !waiting.length) return report;
    if (report?.limits?.length) return report;
    if (round === rounds) {
      for (const [network, info] of waiting) {
        video.networks[network] = { ...info, status: NETWORK_STATUS.ERROR, error: report?.errors?.join('; ') || 'no se pudo subir' };
      }
      ctx.save();
      return report;
    }
    const motivo = failed.map(([name, info]) => `${name}: ${info.error ?? 'error'}`).join(', ') || 'redes sin subir';
    log.warn(`publicacion: ronda ${round}/${rounds} incompleta (${motivo}); reintento en ${baseWait * round} s.`);
    await sleep(baseWait * 1000 * round);
  }
  return report;
}
