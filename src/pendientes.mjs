import { localToIso, minutesOfTime, weekdayName } from './dates.mjs';
import { buildPendingItems, ensureRecord, isDayBusy } from './inventory.mjs';
import { planLine, reportLines } from './lines.mjs';
import { createLogger } from './logger.mjs';
import { PUBLISH_MODE, publishNetworks } from './publish.mjs';
import { planPendingNext, planPendingNow, publishTimeLabel } from './schedule.mjs';
import { NETWORKS, NETWORK_STATUS, VIDEO_STATUS, getDay } from './state.mjs';
import { answerCallback, clearKeyboard, inlineKeyboard, sendMessage, sendVideoByFileId } from './telegram.mjs';
import { ensureVideoFile } from './video-file.mjs';

const log = createLogger('pendientes');

export function nowMsOf(ctx) {
  if (!ctx.now.simulated) return Date.now();
  return Date.parse(localToIso(ctx.now.dateStr, ctx.now.minutes, ctx.cfg.timezone));
}

export function pendingItems(ctx, extras = []) {
  return buildPendingItems({ cfg: ctx.cfg, state: ctx.state, now: { dateStr: ctx.now.dateStr, ms: nowMsOf(ctx) }, entries: extras });
}

export function kbPending(dateStr, index, cfg) {
  return inlineKeyboard([
    [{ text: '📤 Publicar ahora', data: `pn|now|${dateStr}|${index}` }],
    [{ text: `🗓 Programar mañana ${publishTimeLabel(cfg)}`, data: `pn|next|${dateStr}|${index}` }],
    [{ text: '🗑 Descartar', data: `pn|dis|${dateStr}|${index}` }],
  ]);
}

function itemHead(item, cfg) {
  const parts = [weekdayName(item.dateStr), item.dateStr, item.series, item.pillar].filter(Boolean);
  return `Pendiente · ${parts.join(' · ')}`;
}

export function pendingCaption(item, cfg) {
  const lines = [itemHead(item, cfg), item.title];
  if (item.previousFormat) lines.push('Formato anterior (sin audio de marca)');
  lines.push(`Hora de publicación: ${publishTimeLabel(cfg)} en las 5 redes.`);
  lines.push('Pendiente en:');
  for (const p of item.pendientes) lines.push(`• ${p.network}: ${p.reason}`);
  lines.push('', 'Publicar ahora reintenta solo las redes que faltan. Programar mañana lo pasa al siguiente día de publicación.');
  const text = lines.join('\n');
  return text.length > 1024 ? `${text.slice(0, 1023)}…` : text;
}

export function pendingSummaryText(items, cfg) {
  const lines = [`Pendientes por resolver: ${items.length}`, ''];
  items.forEach((item, i) => {
    const head = [weekdayName(item.dateStr), item.dateStr, item.series].filter(Boolean).join(' · ');
    lines.push(`${i + 1}) ${head} — ${item.title}`);
    lines.push(`   ${item.pendientes.map((p) => `${p.network}: ${p.reason}`).join('; ')}`);
  });
  lines.push(
    '',
    `Cada pendiente llega con botones: Publicar ahora, Programar mañana ${publishTimeLabel(cfg)} y Descartar.`,
    'Comandos: /pendientes (reenvía todo) y /estado (resumen del día y consumo de minutos).',
  );
  return lines.join('\n').slice(0, 4000);
}

export async function sendPendingItem(ctx, item) {
  const caption = pendingCaption(item, ctx.cfg);
  const keyboard = kbPending(item.dateStr, item.index, ctx.cfg);
  let messageId = null;
  if (item.fileId) {
    try {
      const msg = await sendVideoByFileId(ctx.chatId, item.fileId, {
        caption,
        keyboard,
        duration: item.meta?.durationSeconds ?? null,
        width: ctx.cfg.video.width,
        height: ctx.cfg.video.height,
      });
      messageId = msg?.message_id ?? null;
    } catch (err) {
      log.warn(`no se pudo reenviar el video ${item.dateStr} video_${item.index} (${err.message}); se manda solo texto.`);
    }
  }
  if (!messageId) {
    const msg = await sendMessage(ctx.chatId, caption.slice(0, 4000), { keyboard });
    messageId = msg?.message_id ?? null;
  }
  if (messageId) {
    ctx.state.pendingMessages = { ...(ctx.state.pendingMessages ?? {}), [pendingKey(item)]: messageId };
    ctx.save();
  }
  return messageId;
}

export function pendingKey(item) {
  return `${item.dateStr}#${item.index}`;
}

function resolvedStatusText(ctx, dateStr, index) {
  const video = ctx.state.days?.[dateStr]?.videos?.[String(index)];
  if (!video) return `No hay registro de ${dateStr} video_${index}.`;
  if (video.status === VIDEO_STATUS.DESCARTADO) return `${dateStr} video_${index} ya está DESCARTADO.`;
  if (video.status === VIDEO_STATUS.PUBLICADO) return `${dateStr} video_${index} ya está PUBLICADO.`;
  const nets = NETWORKS.map((n) => `${n}: ${video.networks?.[n]?.status ?? 'sin datos'}`).join(', ');
  return `Estado actual de ${dateStr} video_${index}: ${video.status} (${nets}).`;
}

async function clearMessageKeys(ctx, messageId) {
  if (!messageId) return;
  try {
    await clearKeyboard(ctx.chatId, messageId);
  } catch (err) {
    log.warn(`no se pudo quitar los botones del mensaje ${messageId}: ${err.message}`);
  }
}

async function publishPending(ctx, item, target) {
  const { cfg } = ctx;
  const video = ensureRecord(ctx.state, item);
  const at = new Date().toISOString();
  const sameDay = target.targetDate === ctx.now.dateStr;
  const nowMs = nowMsOf(ctx);
  video.status = VIDEO_STATUS.APROBADO;
  video.decision = { action: 'pendiente', at, targetDate: target.targetDate };
  for (const [network, entry] of Object.entries(target.plan)) {
    const current = video.networks[network] ?? {};
    if (current.status === NETWORK_STATUS.PUBLICADO) continue;
    if (current.status === NETWORK_STATUS.PROGRAMADO && Date.parse(current.plannedAt ?? '') > nowMs) continue;
    if (current.status === NETWORK_STATUS.BORRADOR && cfg.publish_mode !== 'schedule') continue;
    video.networks[network] = {
      status: NETWORK_STATUS.NO_SUBIDO,
      plannedAt: entry.at,
      plannedDate: entry.dateStr,
      plannedTime: entry.time,
      moved: false,
    };
  }
  if (!sameDay) {
    getDay(ctx.state, target.targetDate).reserved = { sourceDate: item.dateStr, sourceIndex: item.index, createdAt: at };
  }
  ctx.save();
  let report = null;
  try {
    if (!ctx.dryRun) await ensureVideoFile(video, log);
    report = await publishNetworks({
      cfg,
      state: ctx.state,
      save: () => ctx.save(),
      video,
      meta: item.meta,
      dateStr: item.dateStr,
      index: item.index,
      dryRun: ctx.dryRun,
      log,
    });
  } catch (err) {
    log.error(`publicacion del pendiente ${item.dateStr} video_${item.index}: ${err.message}`);
    report = { mode: PUBLISH_MODE, publishMode: cfg.publish_mode, errors: [err.message], warnings: [], limits: [], done: [], skipped: [] };
  }
  return { report, sameDay, targetDate: target.targetDate };
}

function pendingPublishedText(cfg, item, video, target, report, dryRun) {
  const lines = [
    `Pendiente publicado: ${item.title}`,
    `Programado para ${weekdayName(target.targetDate)} ${target.targetDate} a las ${publishTimeLabel(cfg)} (hora de ${cfg.timezone}).`,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
  ];
  if (!target.sameDay) lines.push('', 'Ese día ya no se generará un video nuevo.');
  if (report?.publishMode === 'draft' && report?.done?.length) {
    lines.push('', 'publish_mode: draft (se guarda como borrador; la publicación real se activa con publish_mode: schedule).');
  }
  lines.push(...reportLines(report, dryRun));
  return lines.join('\n').slice(0, 4000);
}

/** Atiende un boton de pendiente: pn|now|fecha|idx, pn|next|fecha|idx, pn|dis|fecha|idx. */
export async function handlePendingAction(ctx, cb, parts) {
  const [, action, dateStr, indexStr] = parts;
  const index = Number(indexStr);
  const item = pendingItems(ctx).find((it) => it.dateStr === dateStr && it.index === index) ?? null;
  if (!item) {
    await answerCallback(cb.id, 'Ya está resuelto.');
    await sendMessage(ctx.chatId, resolvedStatusText(ctx, dateStr, index));
    await clearMessageKeys(ctx, cb.message?.message_id);
    return;
  }
  const fresh = ctx.state.pendingMessages?.[pendingKey(item)];
  if (fresh && fresh !== cb.message?.message_id) {
    await answerCallback(cb.id, 'Sigue pendiente: te reenvío los botones.');
    await sendPendingItem(ctx, item);
    return;
  }
  const { cfg } = ctx;
  if (action === 'dis') {
    const video = ensureRecord(ctx.state, item);
    await answerCallback(cb.id, 'Descartado');
    const at = new Date().toISOString();
    video.status = VIDEO_STATUS.DESCARTADO;
    video.decision = { action: 'descartar', at };
    for (const network of item.pendingNetworks) {
      video.networks[network] = { ...(video.networks[network] ?? {}), status: NETWORK_STATUS.DESCARTADO, discardedAt: at };
    }
    ctx.save();
    await clearMessageKeys(ctx, cb.message?.message_id);
    log.info(`pendiente ${dateStr} video_${index} DESCARTADO.`);
    await sendMessage(ctx.chatId, `${dateStr} video_${index} DESCARTADO. No se publica.`);
    return;
  }
  if (action !== 'now' && action !== 'next') {
    await answerCallback(cb.id, 'Boton no reconocido.');
    return;
  }
  const target =
    action === 'now'
      ? planPendingNow(cfg, {
          now: ctx.now,
          todayBusy: item.dateStr === ctx.now.dateStr ? false : isDayBusy(ctx.state, ctx.now.dateStr),
        })
      : planPendingNext(cfg, ctx.now);
  if (!target) {
    await answerCallback(cb.id, 'No hay día de publicación disponible.', { alert: true });
    return;
  }
  await answerCallback(cb.id, action === 'now' ? `Publicando para ${target.targetDate}` : `Programado para ${target.targetDate}`);
  const { report } = await publishPending(ctx, item, target);
  const video = ctx.state.days?.[dateStr]?.videos?.[String(index)];
  log.info(`pendiente ${dateStr} video_${index} (${action}) -> ${target.targetDate}: ${report.done?.join(', ') || 'sin cambios'}`);
  await sendMessage(
    ctx.chatId,
    pendingPublishedText(cfg, item, video, { targetDate: target.targetDate, sameDay: target.targetDate === ctx.now.dateStr }, report, ctx.dryRun),
  );
  const still = pendingItems(ctx).some((it) => it.dateStr === dateStr && it.index === index);
  if (!still) await clearMessageKeys(ctx, cb.message?.message_id);
}

/** /pendientes: reenvia todo lo pendiente con botones. */
export async function sendAllPending(ctx) {
  const items = pendingItems(ctx);
  if (!items.length) {
    await sendMessage(ctx.chatId, 'No hay pendientes: todo está publicado, programado o descartado.');
    return 0;
  }
  await sendMessage(ctx.chatId, pendingSummaryText(items, ctx.cfg));
  for (const item of items) await sendPendingItem(ctx, item);
  return items.length;
}

export function inQuietHours(cfg, minutes) {
  const from = minutesOfTime(cfg.pendientes?.quiet_from ?? '21:00');
  const to = minutesOfTime(cfg.pendientes?.quiet_to ?? '07:30');
  return from > to ? minutes >= from || minutes < to : minutes >= from && minutes < to;
}

/** Recordatorio del vigilante: max 8 veces por video al dia y nada entre las 21:00 y 07:30. */
export async function remindPending(ctx, extras = []) {
  const { cfg, now } = ctx;
  if (inQuietHours(cfg, now.minutes)) return { alerted: 0, quiet: true };
  const items = pendingItems(ctx, extras);
  if (!items.length) return { alerted: 0 };
  const max = Number(cfg.pendientes?.max_reminders_per_day ?? 8);
  if (!ctx.state.pendingReminders || ctx.state.pendingReminders.date !== now.dateStr) {
    ctx.state.pendingReminders = { date: now.dateStr, counts: {} };
  }
  const counters = ctx.state.pendingReminders.counts;
  const todo = items.filter((it) => (counters[pendingKey(it)] ?? 0) < max);
  if (!todo.length) return { alerted: 0, items: items.length };
  if (ctx.state.pendingSummary?.date !== now.dateStr) {
    if (ctx.dryRun) log.info(`[dry-run] resumen de pendientes (${items.length})`);
    else await sendMessage(ctx.chatId, pendingSummaryText(items, cfg));
    ctx.state.pendingSummary = { date: now.dateStr, at: new Date().toISOString() };
    ctx.save();
  }
  let alerted = 0;
  for (const item of todo) {
    if (ctx.dryRun) {
      log.info(`[dry-run] recordatorio ${pendingKey(item)} (${(counters[pendingKey(item)] ?? 0) + 1}/${max})`);
      continue;
    }
    await sendPendingItem(ctx, item);
    counters[pendingKey(item)] = (counters[pendingKey(item)] ?? 0) + 1;
    alerted += 1;
    ctx.save();
  }
  return { alerted, items: items.length };
}

/** Resumen diario de pendientes: lo manda el primero de aprobar o vigilante que corra en el dia. */
export async function sendDailyPendingSummary(ctx) {
  if (ctx.state.pendingSummary?.date === ctx.now.dateStr) return 0;
  const items = pendingItems(ctx);
  ctx.state.pendingSummary = { date: ctx.now.dateStr, at: new Date().toISOString() };
  ctx.save();
  if (!items.length) return 0;
  await sendMessage(ctx.chatId, pendingSummaryText(items, ctx.cfg));
  for (const item of items) await sendPendingItem(ctx, item);
  return items.length;
}

