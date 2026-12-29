import { loadConfig } from './config.mjs';
import { estadoText, makeCtx, procesarTelegram } from './flujo.mjs';
import { createLogger } from './logger.mjs';
import { isCloud } from './osutil.mjs';
import { pendingItems, remindPending, sendAllPending } from './pendientes.mjs';
import { NETWORKS, NETWORK_STATUS } from './state.mjs';
import { sendMessage } from './telegram.mjs';

const log = createLogger('vigilante');

/** Pendientes falsos para probar los avisos (--simular N). No tocan Buffer ni Zernio. */
function fakePending(dateStr, count) {
  const list = [];
  for (let i = 1; i <= count; i += 1) {
    const networks = Object.fromEntries(NETWORKS.map((network) => [network, { status: NETWORK_STATUS.ERROR, error: 'forzado a fallar (prueba)' }]));
    list.push({
      dateStr,
      index: 90 + i,
      video: `out/${dateStr}/video_${90 + i}.mp4`,
      metadata: null,
      fileId: null,
      meta: { title: `Pendiente forzado ${i} (prueba)`, series: 'Prueba', pillar: 'Prueba', durationSeconds: null },
      networks,
    });
  }
  return list;
}

/**
 * Vigilante: procesa botones y comandos de Telegram, y recuerda los pendientes
 * (max 8 veces por video al dia, nada entre 21:00 y 07:30). Si no hay nada, termina sin avisar.
 */
export async function runVigilante({ dryRun = false, fechaSimulada = null, simular = 0, comando = null } = {}) {
  const cfg = loadConfig();
  const stateFile = fechaSimulada && !isCloud() ? 'state.sim.json' : null;
  const ctx = makeCtx({ cfg, stateFile, fechaSimulada, dryRun });
  if (!ctx.chatId && !dryRun) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  log.info(`vigilante ${ctx.now.dateStr} ${ctx.now.timeStr}${dryRun ? ' [dry-run]' : ''}`);
  try {
    await procesarTelegram(ctx);
  } catch (err) {
    log.warn(`telegram/estado: ${err.message}`);
  }
  if (comando === 'pendientes') {
    const sent = await sendAllPending(ctx);
    ctx.save();
    log.info(`comando /pendientes: ${sent} pendientes reenviados.`);
    return { comando, sent };
  }
  if (comando === 'estado') {
    const sent = await sendMessage(ctx.chatId, await estadoText(ctx));
    ctx.save();
    log.info(`comando /estado enviado (mensaje ${sent?.message_id ?? 'n/d'}).`);
    return { comando };
  }
  const extras = simular > 0 ? fakePending(ctx.now.dateStr, simular) : [];
  const items = pendingItems(ctx, extras);
  if (!items.length) {
    log.info('sin pendientes ni mensajes nuevos: termina sin avisar.');
    ctx.save();
    return { items: 0, alerted: 0 };
  }
  const result = await remindPending(ctx, extras);
  ctx.save();
  log.info(`pendientes: ${items.length} · avisos enviados: ${result.alerted}${result.quiet ? ' (horario silencioso)' : ''}`);
  return { items: items.length, ...result };
}
