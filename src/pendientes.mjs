import { localToIso, minutesOfTime, weekdayName } from './dates.mjs';
import { buildPendingItems, ensureRecord } from './inventory.mjs';
import { planLine, reportLines } from './lines.mjs';
import { createLogger } from './logger.mjs';
import { PUBLISH_MODE } from './publish.mjs';
import { publishWithRetries } from './publish-run.mjs';
import { avisoPrevioMinutos, cadenciaRecordatorios, planAviso, planPendingNext, planPendingNow, publishTimeLabel, ventanaPublicacion } from './schedule.mjs';
import { NETWORKS, NETWORK_STATUS, VIDEO_STATUS, getDay } from './state.mjs';
import { answerCallback, clearKeyboard, inlineKeyboard, sendMessage, sendVideoByFileId } from './telegram.mjs';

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
    [{ text: 'ðŸ“¤ Publicar ahora', data: `pn|now|${dateStr}|${index}` }],
    [{ text: `ðŸ—“ Programar maÃ±ana ${publishTimeLabel(cfg)}`, data: `pn|next|${dateStr}|${index}` }],
    [{ text: 'ðŸ—‘ Descartar', data: `pn|dis|${dateStr}|${index}` }],
  ]);
}

function itemHead(item, cfg) {
  const parts = [weekdayName(item.dateStr), item.dateStr, item.series, item.pillar].filter(Boolean);
  return `Pendiente Â· ${parts.join(' Â· ')}`;
}

export function pendingCaption(item, cfg) {
  const lines = [itemHead(item, cfg), item.title];
  if (item.previousFormat) lines.push('Formato anterior (sin audio de marca)');
  lines.push(`ðŸ“¤ Publicar ahora lo programa en las 5 redes (unos ${Number(cfg.publish_delay_minutes ?? 10)} min despuÃ©s).`);
  lines.push('Pendiente en:');
  for (const p of item.pendientes) lines.push(`â€¢ ${p.network}: ${p.reason}`);
  lines.push('', `ðŸ—“ Programar maÃ±ana lo pasa al siguiente dÃ­a de publicaciÃ³n a las ${publishTimeLabel(cfg)}. ðŸ—‘ Descartar lo quita de la lista.`);
  const text = lines.join('\n');
  return text.length > 1024 ? `${text.slice(0, 1023)}â€¦` : text;
}

export function pendingSummaryText(items, cfg) {
  const lines = [`Pendientes por resolver: ${items.length}`, ''];
  items.forEach((item, i) => {
    const head = [weekdayName(item.dateStr), item.dateStr, item.series].filter(Boolean).join(' Â· ');
    lines.push(`${i + 1}) ${head} â€” ${item.title}`);
    lines.push(`   ${item.pendientes.map((p) => `${p.network}: ${p.reason}`).join('; ')}`);
  });
  lines.push(
    '',
    `Cada pendiente llega con botones: Publicar ahora, Programar maÃ±ana ${publishTimeLabel(cfg)} y Descartar.`,
    'Comandos: /pendientes (reenvÃ­a todo) y /estado (resumen del dÃ­a y consumo de minutos).',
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
  if (video.status === VIDEO_STATUS.DESCARTADO) return `${dateStr} video_${index} ya estÃ¡ DESCARTADO.`;
  if (video.status === VIDEO_STATUS.PUBLICADO) return `${dateStr} video_${index} ya estÃ¡ PUBLICADO.`;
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
    report = await publishWithRetries(ctx, { video, meta: item.meta, dateStr: item.dateStr, index: item.index });
  } catch (err) {
    log.error(`publicacion del pendiente ${item.dateStr} video_${item.index}: ${err.message}`);
    report = { mode: PUBLISH_MODE, publishMode: cfg.publish_mode, errors: [err.message], warnings: [], limits: [], done: [], skipped: [] };
  }
  return { report, sameDay, targetDate: target.targetDate };
}

function pendingPublishedText(cfg, item, video, target, report, dryRun) {
  const time = video.networks?.linkedin?.plannedTime ?? publishTimeLabel(cfg);
  const lines = [
    `Pendiente publicado: ${item.title}`,
    `Programado en las 5 redes para ${weekdayName(target.targetDate)} ${target.targetDate} a las ${time} (hora de ${cfg.timezone}).`,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
  ];
  if (!target.sameDay) lines.push('', 'Ese dÃ­a ya no se generarÃ¡ un video nuevo.');
  if (report?.publishMode === 'draft' && report?.done?.length) {
    lines.push('', 'publish_mode: draft (se guarda como borrador; la publicaciÃ³n real se activa con publish_mode: schedule).');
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
    await answerCallback(cb.id, 'Ya estÃ¡ resuelto.');
    await sendMessage(ctx.chatId, resolvedStatusText(ctx, dateStr, index));
    await clearMessageKeys(ctx, cb.message?.message_id);
    return;
  }
  const fresh = ctx.state.pendingMessages?.[pendingKey(item)];
  if (fresh && fresh !== cb.message?.message_id) {
    await answerCallback(cb.id, 'Sigue pendiente: te reenvÃ­o los botones.');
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
  const target = action === 'now' ? planPendingNow(cfg, { now: ctx.now }) : planPendingNext(cfg, ctx.now);
  if (!target) {
    await answerCallback(cb.id, 'No hay dÃ­a de publicaciÃ³n disponible.', { alert: true });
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
    await sendMessage(ctx.chatId, 'No hay pendientes: todo estÃ¡ publicado, programado o descartado.');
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

/** Ciclo de avisos de la fecha: contadores, ultima hora de aviso y aviso previo ya enviado. */
export function cicloDe(ctx, dateStr) {
  const actual = ctx.state.pendingReminders;
  if (!actual || actual.date !== dateStr) {
    ctx.state.pendingReminders = { date: dateStr, counts: {}, lastAtMin: {}, avisoPrevio: {} };
  }
  ctx.state.pendingReminders.counts = ctx.state.pendingReminders.counts ?? {};
  ctx.state.pendingReminders.lastAtMin = ctx.state.pendingReminders.lastAtMin ?? {};
  ctx.state.pendingReminders.avisoPrevio = ctx.state.pendingReminders.avisoPrevio ?? {};
  return ctx.state.pendingReminders;
}

export function cicloDeItem(ciclo, item) {
  const key = pendingKey(item);
  return { avisos: ciclo.counts[key] ?? 0, ultimoAvisoMin: ciclo.lastAtMin[key] ?? null, avisoPrevio: Boolean(ciclo.avisoPrevio[key]) };
}

function recordatorioTexto(item, numero, maximo, cfg) {
  const restantes = Math.max(0, maximo - numero);
  const horas = Number(cfg.pendientes?.intervalo_recordatorio_min ?? 120) / 60;
  return [
    `Recordatorio ${numero}/${maximo}: ${item.title}`,
    `La ventana de publicaciÃ³n de hoy ya cerrÃ³. Publica con ðŸ“¤ Publicar ahora o muÃ©velo con ðŸ—“ Programar maÃ±ana ${publishTimeLabel(cfg)}.`,
    restantes ? `Quedan ${restantes} recordatorio(s), uno cada ${horas} h.` : 'Es el Ãºltimo recordatorio: si no se publica, pasa solo al siguiente dÃ­a de publicaciÃ³n.',
  ].join('\n');
}

function avisoPrevioLabel(cfg) {
  const mins = avisoPrevioMinutos(cfg);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

/**
 * Recordatorios con la cadencia pedida: un aviso previo a las 10:00, nada dentro de la
 * ventana de publicacion (11:00 a 12:00) y, si no se publica, 3 recordatorios cada 2 horas.
 * Al agotarse los 3, el pendiente pasa solo al siguiente dia de publicacion y el ciclo se reinicia.
 */
export async function remindPending(ctx, extras = []) {
  const { cfg, now } = ctx;
  const resumen = { alerted: 0, reprogramados: 0, ventana: false, quiet: false, items: 0 };
  if (inQuietHours(cfg, now.minutes)) return { ...resumen, quiet: true };
  const items = pendingItems(ctx, extras);
  resumen.items = items.length;
  if (!items.length) return resumen;

  const ciclo = cicloDe(ctx, now.dateStr);
  const { maximo, reprogramarAlAgotar } = cadenciaRecordatorios(cfg);
  let avisoPrevioEnviado = false;
  let cambios = false;

  for (const item of items) {
    const key = pendingKey(item);
    const estado = cicloDeItem(ciclo, item);
    const accion = planAviso({ cfg, nowMinutes: now.minutes, ciclo: estado });
    if (accion === 'ventana') resumen.ventana = true;

    if (accion === 'aviso_previo') {
      const abre = ventanaPublicacion(cfg).desde;
      if (ctx.dryRun) log.info(`[dry-run] aviso previo ${key} (la ventana de publicacion abre a las ${String(Math.floor(abre / 60)).padStart(2, '0')}:${String(abre % 60).padStart(2, '0')})`);
      else await sendPendingItem(ctx, item);
      ciclo.avisoPrevio[key] = true;
      cambios = true;
      avisoPrevioEnviado = true;
      resumen.alerted += 1;
      continue;
    }

    if (accion === 'recordatorio') {
      if (ctx.dryRun) {
        log.info(`[dry-run] recordatorio ${key} (${estado.avisos + 1}/${maximo})`);
      } else {
        await sendPendingItem(ctx, item);
        await sendMessage(ctx.chatId, recordatorioTexto(item, estado.avisos + 1, maximo, cfg));
      }
      ciclo.counts[key] = estado.avisos + 1;
      ciclo.lastAtMin[key] = now.minutes;
      cambios = true;
      resumen.alerted += 1;
      continue;
    }

    if (accion === 'reprogramar' && reprogramarAlAgotar) {
      const target = planPendingNext(cfg, now);
      if (!target) continue;
      if (ctx.dryRun) {
        log.info(`[dry-run] ${key}: se agotaron los ${maximo} recordatorios, pasa a ${target.targetDate}`);
      } else {
        const { report } = await publishPending(ctx, item, target);
        log.info(`pendiente ${key}: ${maximo} recordatorios agotados, pasa a ${target.targetDate} (${report.done?.join(', ') || 'sin cambios'})`);
        await sendMessage(
          ctx.chatId,
          [
            `Se agotaron los ${maximo} recordatorios de ${item.title}.`,
            `Pasa al siguiente dÃ­a de publicaciÃ³n: ${weekdayName(target.targetDate)} ${target.targetDate} a las ${publishTimeLabel(cfg)}.`,
            `El contador se reinicia: maÃ±ana el aviso previo es a las ${avisoPrevioLabel(cfg)} y los recordatorios solo despuÃ©s de la ventana de publicaciÃ³n.`,
            'Ese dÃ­a ya no se genera un video nuevo.',
          ].join('\n'),
        );
        const messageId = ctx.state.pendingMessages?.[key];
        if (messageId) await clearKeyboard(ctx.chatId, messageId).catch(() => undefined);
      }
      delete ciclo.counts[key];
      delete ciclo.lastAtMin[key];
      delete ciclo.avisoPrevio[key];
      cambios = true;
      resumen.reprogramados += 1;
    }
  }

  if (avisoPrevioEnviado && ctx.state.pendingSummary?.date !== now.dateStr) {
    if (ctx.dryRun) log.info(`[dry-run] resumen de pendientes (${items.length})`);
    else await sendMessage(ctx.chatId, pendingSummaryText(items, cfg));
    ctx.state.pendingSummary = { date: now.dateStr, at: new Date().toISOString() };
    cambios = true;
  }
  if (cambios) ctx.save();
  return resumen;
}

/**
 * Resumen diario de pendientes: nunca antes del aviso previo (10:00) y solo si hay pendientes
 * reales (lo aprobado o publicado no aparece).
 */
export async function sendDailyPendingSummary(ctx) {
  const { cfg, now } = ctx;
  if (ctx.state.pendingSummary?.date === now.dateStr) return 0;
  if (now.minutes < avisoPrevioMinutos(cfg)) return 0;
  const items = pendingItems(ctx);
  if (!items.length) return 0;
  ctx.state.pendingSummary = { date: now.dateStr, at: new Date().toISOString() };
  ctx.save();
  if (ctx.dryRun) {
    log.info(`[dry-run] resumen de pendientes (${items.length})`);
    return items.length;
  }
  await sendMessage(ctx.chatId, pendingSummaryText(items, cfg));
  for (const item of items) await sendPendingItem(ctx, item);
  return items.length;
}


