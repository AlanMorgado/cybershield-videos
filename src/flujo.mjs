import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from './config.mjs';
import { resolveDay } from './calendar.mjs';
import { dateInTz, dayKeyOfDateStr, minutesOfTime, resolveNow, timeOfMinutes, weekdayName } from './dates.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { suggestDescriptions, suggestTitles } from './edit.mjs';
import { buildInventory, ensureRecord, formatCreatedAt, isDayBusy } from './inventory.mjs';
import { createLogger } from './logger.mjs';
import { isCloud } from './osutil.mjs';
import { storyboardResumen } from './escenas/storyboard.mjs';
import { PUBLISH_MODE, publishNetworks } from './publish.mjs';
import { planNetworks, planPendingPublication } from './schedule.mjs';
import { refreshNetworkStatuses } from './status.mjs';
import { NETWORK_STATUS, NETWORKS, VIDEO_STATUS, getDay, readState, saveState } from './state.mjs';
import {
  answerCallback,
  clearKeyboard,
  downloadFile,
  editCaption,
  editKeyboard,
  getUpdates,
  inlineKeyboard,
  ownerChatId,
  sendMessage,
  sendPhoto,
  sendVideo,
  sendVideoByFileId,
} from './telegram.mjs';

const log = createLogger('flujo');
const INDEX = 1;

function localMark(dateStr, minutes) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 60000 + minutes;
}

function realLocal(cfg) {
  const now = new Date();
  const dateStr = dateInTz(now, cfg.timezone);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: cfg.timezone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(now)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const minutes = Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60;
  return { dateStr, dayKey: dayKeyOfDateStr(dateStr), minutes, timeStr: timeOfMinutes(Math.floor(minutes)), simulated: false };
}

function clockFor(cfg, fechaSimulada) {
  if (!fechaSimulada) return realLocal(cfg);
  const start = resolveNow(cfg, fechaSimulada);
  return { dateStr: start.dateStr, dayKey: start.dayKey, minutes: minutesOfTime(start.timeStr), timeStr: start.timeStr, simulated: true };
}

function stateFileFor(fechaSimulada) {
  return fechaSimulada && !isCloud() ? 'state.sim.json' : null;
}

function kbApproval(dateStr) {
  return inlineKeyboard([
    [
      { text: '✅ Publicar', data: `ok|${dateStr}` },
      { text: '✏️ Editar', data: `ed|${dateStr}` },
    ],
    [
      { text: '🔄 Regenerar', data: `rg|${dateStr}` },
      { text: '🗑 Rechazar', data: `no|${dateStr}` },
    ],
  ]);
}

function kbEdit(dateStr) {
  return inlineKeyboard([
    [
      { text: 'Título', data: `et|${dateStr}` },
      { text: 'Descripción', data: `es|${dateStr}` },
    ],
    [
      { text: 'Música', data: `em|${dateStr}` },
      { text: 'Regenerar video', data: `rg|${dateStr}` },
    ],
    [{ text: 'Volver', data: `eb|${dateStr}` }],
  ]);
}

function kbChoices(dateStr, prefix, count) {
  const rows = [];
  for (let i = 0; i < count; i += 1) rows.push([{ text: `Opción ${i + 1}`, data: `${prefix}|${i}|${dateStr}` }]);
  rows.push([{ text: 'Volver', data: `eb|${dateStr}` }]);
  return inlineKeyboard(rows);
}

function kbPending(dateStr, index) {
  return inlineKeyboard([
    [
      { text: 'Publicar', data: `pd|pub|${dateStr}|${index}` },
      { text: 'Ya está publicado', data: `pd|done|${dateStr}|${index}` },
    ],
    [{ text: 'Descartar', data: `pd|dis|${dateStr}|${index}` }],
  ]);
}

function approvalCaption(meta) {
  const head = `Vista previa · ${meta.weekdayLabel} ${meta.date} · ${meta.series} / ${meta.pillar}`;
  const caption = [head, '', meta.youtubeTitle, '', meta.descriptions?.linkedin ?? meta.hook].join('\n');
  return caption.length > 1024 ? `${caption.slice(0, 1023)}…` : caption;
}

function reminderApprovalText(cfg, video) {
  return [
    `Recordatorio: el video de hoy (${video.series}) sigue esperando tu aprobación.`,
    `Si no lo apruebas antes de las ${cfg.session.approval_deadline}, queda OMITIDO y no se publica nada.`,
  ].join('\n');
}

function deadlineOmitText(cfg, video) {
  return `No aprobaste antes de las ${cfg.session.approval_deadline}. El video de hoy (${video.series}) queda OMITIDO: no se publica nada.`;
}

function providerName(info) {
  if (info?.provider === 'zernio') return 'Zernio';
  if (info?.provider === 'buffer') return 'Buffer';
  return null;
}

function planLine(network, info) {
  if (!info) return `• ${network}: sin datos`;
  const time = info.plannedTime ?? '?';
  const moved = info.moved ? ` (movido de ${info.scheduledTime})` : '';
  const provider = providerName(info);
  switch (info.status) {
    case NETWORK_STATUS.OMITIDO:
      return `• ${network}: OMITIDO (${info.reason ?? 'pasada la hora limite'})`;
    case NETWORK_STATUS.BORRADOR:
      return `• ${network}: BORRADOR en ${provider ?? 'el panel'} · programar ${time}${moved}`;
    case NETWORK_STATUS.PROGRAMADO:
      return `• ${network}: PROGRAMADO ${time}${provider ? ` (${provider})` : ''}${info.manual ? ' (manual)' : ''}${moved}`;
    case NETWORK_STATUS.PUBLICADO:
      return `• ${network}: PUBLICADO${info.postUrl ? ` ${info.postUrl}` : ''}`;
    case NETWORK_STATUS.NO_SUBIDO:
      return `• ${network}: ${time} (sin subir)${moved}`;
    case NETWORK_STATUS.ERROR:
      return `• ${network}: ERROR ${info.error ?? ''}`.trimEnd();
    case NETWORK_STATUS.DESCARTADO:
      return `• ${network}: DESCARTADO`;
    default:
      return `• ${network}: ${info.status}`;
  }
}

function reportLines(report, dryRun) {
  if (!report) return [];
  const lines = [];
  if (report.warnings?.length) lines.push('', 'Avisos:', ...report.warnings.map((w) => `• ${w}`));
  if (report.errors?.length) lines.push('', 'Errores:', ...report.errors.map((e) => `• ${e}`));
  if (report.limits?.length) lines.push('', 'Límite o cobro del plan gratuito; me detuve:', ...report.limits.map((l) => `• ${l}`));
  if (dryRun) lines.push('', '[dry-run] sin llamadas a Buffer ni Zernio.');
  return lines;
}

function approvalSummaryText(cfg, video, report, dryRun) {
  const draftNote =
    report?.publishMode === 'draft' && report?.done?.length
      ? 'Guardado como borrador (publish_mode: draft; la programación real se activa con publish_mode: schedule).'
      : null;
  return [
    `Aprobado: ${video.title}`,
    `Resultado por red (hora de ${cfg.timezone}):`,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
    ...(draftNote ? ['', draftNote] : []),
    ...reportLines(report, dryRun),
  ].join('\n');
}

function reconcileSummaryText(cfg, items) {
  const lines = [`Hay ${items.length} ${items.length === 1 ? 'video pendiente' : 'videos pendientes'} de publicar:`, ''];
  items.forEach((item, i) => {
    const tags = [item.previousFormat ? 'formato anterior' : null, item.series ? `${item.series} / ${item.pillar}` : null]
      .filter(Boolean)
      .join(' · ');
    lines.push(`${i + 1}) ${weekdayName(item.dateStr)} ${item.dateStr} · video_${item.index}${tags ? ` (${tags})` : ''}`);
    lines.push(`   ${item.title}`);
    lines.push(`   pendiente en: ${item.pendingNetworks.join(', ')}`);
  });
  lines.push(
    '',
    'Qué hacer:',
    '• Publicar: lo programo hoy si aún hay horarios libres o, si no, el siguiente día de publicación (ese día ya no se genera video nuevo).',
    '• Ya está publicado: lo marco como PUBLICADO porque ya lo subiste por tu cuenta.',
    '• Descartar: lo quito de la lista y no se publica.',
  );
  if (cfg.publish_mode === 'draft') {
    lines.push('', 'publish_mode: draft (se guarda como borrador; la programación real se activa con publish_mode: schedule).');
  }
  return lines.join('\n');
}

function pendingCaption(item, tz) {
  const lines = [`Video pendiente · ${weekdayName(item.dateStr)} ${item.dateStr} · video_${item.index}`, item.title];
  if (item.previousFormat) lines.push('Etiqueta: formato anterior (sin audio de marca)');
  lines.push(`Creado: ${formatCreatedAt(item.createdAt, tz)}`);
  lines.push(`Pendiente en: ${item.pendingNetworks.join(', ')}`);
  lines.push('');
  lines.push(item.meta?.descriptions?.linkedin ?? item.meta?.hook ?? '');
  const text = lines.join('\n');
  return text.length > 1024 ? `${text.slice(0, 1023)}…` : text;
}

function pendingPublishedText(cfg, video, targetDate, report, dryRun, sameDay) {
  const lines = [
    `Publicar: ${video.title}`,
    `Programado para ${weekdayName(targetDate)} ${targetDate} (hora de ${cfg.timezone}):`,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
  ];
  if (!sameDay) lines.push('', 'Ese día ya no se generará un video nuevo.');
  if (report?.publishMode === 'draft' && report?.done?.length) {
    lines.push('', 'Guardado como borrador (publish_mode: draft; la programación real se activa con publish_mode: schedule).');
  }
  lines.push(...reportLines(report, dryRun));
  return lines.join('\n');
}

function save(ctx) {
  saveState(ctx.state, ctx.stateFile);
}

function metadataOfVideo(video) {
  if (video?.meta) return video.meta;
  if (!video?.metadata) return null;
  const file = abs(video.metadata);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function clearKeys(ctx, messageIds) {
  for (const messageId of messageIds.filter(Boolean)) {
    try {
      await clearKeyboard(ctx.chatId, messageId);
    } catch (err) {
      log.warn(`no se pudo quitar los botones del mensaje ${messageId}: ${err.message}`);
    }
  }
}

async function initOffset(ctx) {
  if (ctx.state.telegramOffset !== null && ctx.state.telegramOffset !== undefined) return;
  try {
    const updates = await getUpdates({ offset: undefined, timeoutSeconds: 0 });
    const last = (updates ?? []).reduce((max, u) => Math.max(max, u.update_id), -1);
    ctx.state.telegramOffset = last + 1;
    save(ctx);
    log.info(`offset de Telegram inicializado en ${ctx.state.telegramOffset} (se ignoran mensajes viejos).`);
  } catch (err) {
    log.warn(`no se pudo inicializar el offset de Telegram: ${err.message}`);
  }
}

async function sendContactSheet(ctx, dateStr) {
  const sheet = abs(path.join('out', dateStr, 'contacto.jpg'));
  if (!fs.existsSync(sheet)) return;
  try {
    await sendPhoto(ctx.chatId, sheet, { caption: `Hoja de fotogramas · ${dateStr}` });
  } catch (err) {
    log.warn(`no se pudo enviar la hoja de contacto: ${err.message}`);
  }
}

async function sendStoryboard(ctx, meta) {
  const sb = meta?.storyboard;
  if (!sb?.escenas?.length) return;
  const lines = [
    `Storyboard · ${meta.weekdayLabel ?? ''} ${meta.date ?? ''} · ${meta.series ?? ''}`.trim(),
    'Lo que se dice → lo que se ve:',
    storyboardResumen({ escenas: sb.escenas }),
    '',
    `Escenas distintas: ${sb.distintas ?? '?'} · genericas: ${sb.genericas ?? 0}`,
  ];
  try {
    await sendMessage(ctx.chatId, lines.join('\n'));
  } catch (err) {
    log.warn(`no se pudo enviar el storyboard: ${err.message}`);
  }
}

async function sendApproval(ctx, meta) {
  const video = ctx.state.days?.[ctx.now.dateStr]?.videos?.[String(INDEX)];
  if (!video) throw new Error('No hay video para enviar a aprobacion.');
  const file = abs(video.video);
  const message = await sendVideo(ctx.chatId, file, {
    caption: approvalCaption(meta),
    keyboard: kbApproval(ctx.now.dateStr),
    duration: meta.durationSeconds,
    width: ctx.cfg.video.width,
    height: ctx.cfg.video.height,
  });
  const mark = localMark(ctx.now.dateStr, ctx.now.minutes);
  video.status = VIDEO_STATUS.PENDIENTE_APROBACION;
  video.fileId = message?.video?.file_id ?? null;
  video.approval = {
    messageId: message.message_id,
    chatId: ctx.chatId,
    sentMark: mark,
    lastReminderMark: mark,
    reminders: 0,
    reminderMessageIds: [],
  };
  save(ctx);
  await sendContactSheet(ctx, ctx.now.dateStr);
  await sendStoryboard(ctx, meta);
  log.info(`video enviado a Telegram para aprobacion (mensaje ${message.message_id}, file_id ${video.fileId ?? 'n/d'}).`);
}

async function ensureVideoFile(video) {
  const file = abs(video.video);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  const fileId = video.fileId ?? video.approval?.fileId;
  if (!fileId) throw new Error('El video no esta en este ejecutor y no hay file_id de Telegram para descargarlo.');
  await downloadFile(fileId, file);
  log.info(`video descargado de Telegram por file_id (${path.basename(file)}).`);
  return file;
}

/** Reenvia una sola vez al dia el resumen y cada video pendiente (botones Publicar / Ya esta publicado / Descartar). */
async function reconcilePendientes(ctx) {
  const items = buildInventory({ state: ctx.state, todayDateStr: ctx.now.dateStr, includeDisk: !isCloud() });
  if (!items.length) return 0;
  if (!ctx.state.reconcile || ctx.state.reconcile.date !== ctx.now.dateStr) {
    ctx.state.reconcile = { date: ctx.now.dateStr, sent: [] };
  }
  const sent = new Set(ctx.state.reconcile.sent ?? []);
  const fresh = items.filter((it) => !sent.has(`${it.dateStr}#${it.index}`));
  if (!fresh.length) return items.length;
  log.info(`pendientes por publicar: ${fresh.length} (${fresh.map((i) => `${i.dateStr}#${i.index}`).join(', ')})`);
  await sendMessage(ctx.chatId, reconcileSummaryText(ctx.cfg, fresh));
  for (const item of fresh) {
    const record = ctx.state.days?.[item.dateStr]?.videos?.[String(item.index)];
    const fileId = record?.fileId ?? record?.approval?.fileId ?? null;
    if (fileId) {
      await sendVideoByFileId(ctx.chatId, fileId, {
        caption: pendingCaption(item, ctx.cfg.timezone),
        keyboard: kbPending(item.dateStr, item.index),
        duration: item.meta?.durationSeconds ?? null,
        width: ctx.cfg.video.width,
        height: ctx.cfg.video.height,
      });
    } else {
      await sendMessage(ctx.chatId, pendingCaption(item, ctx.cfg.timezone), {
        keyboard: kbPending(item.dateStr, item.index),
      });
    }
    sent.add(`${item.dateStr}#${item.index}`);
    ctx.state.reconcile.sent = [...sent];
    save(ctx);
  }
  return items.length;
}

async function approveToday(ctx, cb, dateStr) {
  const { cfg } = ctx;
  if (dateStr !== ctx.now.dateStr) {
    await answerCallback(cb.id, 'Ese boton es de otro dia.');
    return;
  }
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no esta pendiente.');
    return;
  }
  await answerCallback(cb.id, 'Aprobado');
  video.status = VIDEO_STATUS.APROBADO;
  video.decision = { action: 'aprobar', at: new Date().toISOString() };
  video.approvedMark = localMark(dateStr, ctx.now.minutes);
  const plan = planNetworks(cfg, { dateStr, dayKey: ctx.now.dayKey, approvedAtMinutes: ctx.now.minutes });
  for (const [network, entry] of Object.entries(plan)) {
    if (entry.status === 'OMITIDO') {
      video.networks[network] = { status: NETWORK_STATUS.OMITIDO, scheduledTime: entry.scheduledTime, plannedTime: entry.time, reason: entry.reason };
      continue;
    }
    video.networks[network] = {
      status: NETWORK_STATUS.NO_SUBIDO,
      scheduledTime: entry.scheduledTime,
      plannedAt: entry.at,
      plannedDate: entry.dateStr,
      plannedTime: entry.time,
      moved: entry.moved,
    };
  }
  save(ctx);
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  const summary = Object.entries(plan).map(([net, e]) => `${net} ${e.status === 'OMITIDO' ? 'OMITIDO' : e.time}`);
  log.info(`video APROBADO; plan: ${summary.join(', ')}`);
  const omitted = Object.entries(plan).filter(([, e]) => e.status === 'OMITIDO').map(([net]) => net);
  if (omitted.length) {
    await sendMessage(ctx.chatId, `Aviso: pasada la hora limite (${cfg.session.late_cutoff ?? '20:00'}), estas redes quedan OMITIDO: ${omitted.join(', ')}.`);
  }
  let report = null;
  try {
    const meta = metadataOfVideo(video);
    if (!meta) throw new Error('Falta la metadata del video para publicar.');
    if (!ctx.dryRun) await ensureVideoFile(video);
    report = await publishNetworks({
      cfg,
      state: ctx.state,
      save: () => save(ctx),
      video,
      meta,
      dateStr,
      index: INDEX,
      dryRun: ctx.dryRun,
      log,
    });
  } catch (err) {
    log.error(`publicacion del video de hoy: ${err.message}`);
    report = { mode: PUBLISH_MODE, publishMode: cfg.publish_mode, errors: [err.message], warnings: [], limits: [], done: [], skipped: [] };
  }
  const nets = Object.values(video.networks ?? {});
  if (report.errors.length && nets.length && nets.every((info) => info.status === NETWORK_STATUS.ERROR || info.status === NETWORK_STATUS.OMITIDO)) {
    video.status = VIDEO_STATUS.ERROR;
  }
  save(ctx);
  await sendMessage(ctx.chatId, approvalSummaryText(cfg, video, report, ctx.dryRun));
}

async function rejectToday(ctx, cb, dateStr) {
  if (dateStr !== ctx.now.dateStr) {
    await answerCallback(cb.id, 'Ese boton es de otro dia.');
    return;
  }
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no esta pendiente.');
    return;
  }
  await answerCallback(cb.id, 'Descartado');
  video.status = VIDEO_STATUS.DESCARTADO;
  video.decision = { action: 'rechazar', at: new Date().toISOString() };
  for (const info of Object.values(video.networks ?? {})) info.status = NETWORK_STATUS.DESCARTADO;
  save(ctx);
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  log.info('video DESCARTADO por el usuario.');
  await sendMessage(ctx.chatId, 'Video de hoy DESCARTADO. No se publica nada.');
}

async function regenerateToday(ctx, cb, dateStr) {
  const { cfg } = ctx;
  if (dateStr !== ctx.now.dateStr) {
    await answerCallback(cb.id, 'Ese boton es de otro dia.');
    return;
  }
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no esta pendiente.');
    return;
  }
  const max = cfg.telegram.regenerate_max ?? 2;
  if ((video.regenerations ?? 0) >= max) {
    await answerCallback(cb.id, `Ya se regenero el maximo (${max} veces).`, { alert: true });
    return;
  }
  await answerCallback(cb.id, 'Regenerando...');
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  const attempt = (video.regenerations ?? 0) + 1;
  video.regenerations = attempt;
  save(ctx);
  log.info(`regeneracion ${attempt}/${max} solicitada.`);
  await sendMessage(ctx.chatId, `Regenerando el video (${attempt}/${max}). Guion, voz y render; puede tardar varios minutos.`);
  try {
    const { runGenerate } = await import('./generate.mjs');
    const simulated = ctx.now.simulated ? `${ctx.now.dateStr} ${ctx.now.timeStr}` : null;
    const meta = await runGenerate({ dryRun: ctx.dryRun, fechaSimulada: simulated, forceRegenerate: true, stateFile: ctx.stateFile });
    if (!meta) throw new Error('No se genero el video.');
    const freshState = readState(ctx.stateFile);
    ctx.state = freshState;
    const fresh = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (!fresh) throw new Error('No se encontro el video regenerado en el estado.');
    fresh.regenerations = attempt;
    save(ctx);
    await sendApproval(ctx, meta);
  } catch (err) {
    const current = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (current) {
      current.status = VIDEO_STATUS.ERROR;
      current.error = err.message;
      save(ctx);
    }
    log.error(`regeneracion fallo: ${err.message}`);
    await sendMessage(ctx.chatId, `La regeneracion fallo: ${err.message}\nEl video queda en ERROR; puedes rechazarlo.`);
  }
}

function findPending(ctx, dateStr, index) {
  return (
    buildInventory({ state: ctx.state, todayDateStr: ctx.now.dateStr, includeDisk: !isCloud() }).find(
      (item) => item.dateStr === dateStr && item.index === index,
    ) ?? null
  );
}

async function onPendingAction(ctx, cb, parts) {
  const [, action, dateStr, indexStr] = parts;
  const item = findPending(ctx, dateStr, Number(indexStr));
  if (!item) {
    await answerCallback(cb.id, 'Ese video ya no esta pendiente.');
    await clearKeys(ctx, [cb.message?.message_id]);
    return;
  }
  if (action === 'dis') {
    const video = ensureRecord(ctx.state, item);
    await answerCallback(cb.id, 'Descartado');
    const at = new Date().toISOString();
    video.status = VIDEO_STATUS.DESCARTADO;
    for (const network of item.pendingNetworks) {
      video.networks[network] = { ...(video.networks[network] ?? {}), status: NETWORK_STATUS.DESCARTADO, discardedAt: at };
    }
    save(ctx);
    await clearKeys(ctx, [cb.message?.message_id]);
    log.info(`pendiente ${dateStr} video_${indexStr} DESCARTADO.`);
    await sendMessage(ctx.chatId, `${dateStr} video_${indexStr} DESCARTADO. No se publica.`);
    return;
  }
  if (action === 'done') {
    const video = ensureRecord(ctx.state, item);
    await answerCallback(cb.id, 'Marcado como publicado');
    const at = new Date().toISOString();
    video.status = VIDEO_STATUS.PUBLICADO;
    for (const network of item.pendingNetworks) {
      video.networks[network] = { ...(video.networks[network] ?? {}), status: NETWORK_STATUS.PUBLICADO, manual: true, confirmedAt: at };
    }
    save(ctx);
    await clearKeys(ctx, [cb.message?.message_id]);
    log.info(`pendiente ${dateStr} video_${indexStr} marcado como PUBLICADO (manual).`);
    await sendMessage(ctx.chatId, `${dateStr} video_${indexStr} marcado como PUBLICADO (manual).`);
    return;
  }
  if (action !== 'pub') {
    await answerCallback(cb.id, 'Boton no reconocido.');
    return;
  }
  const { cfg } = ctx;
  const result = planPendingPublication(cfg, { now: ctx.now, todayBusy: isDayBusy(ctx.state, ctx.now.dateStr) });
  if (!result) {
    await answerCallback(cb.id, 'No hay dia de publicacion disponible.', { alert: true });
    return;
  }
  const { targetDate, plan } = result;
  const sameDay = targetDate === ctx.now.dateStr;
  const video = ensureRecord(ctx.state, item);
  await answerCallback(cb.id, `Programado para ${targetDate}`);
  const at = new Date().toISOString();
  video.status = VIDEO_STATUS.APROBADO;
  video.decision = { action: 'publicar_pendiente', at, targetDate };
  for (const [network, entry] of Object.entries(plan)) {
    video.networks[network] =
      entry.status === 'OMITIDO'
        ? { status: NETWORK_STATUS.OMITIDO, scheduledTime: entry.scheduledTime, plannedTime: entry.time, reason: entry.reason }
        : {
            status: NETWORK_STATUS.NO_SUBIDO,
            scheduledTime: entry.scheduledTime,
            plannedAt: entry.at,
            plannedDate: entry.dateStr,
            plannedTime: entry.time,
            moved: entry.moved,
          };
  }
  if (!sameDay) {
    const target = getDay(ctx.state, targetDate);
    target.reserved = { sourceDate: item.dateStr, sourceIndex: item.index, createdAt: at };
  }
  save(ctx);
  await clearKeys(ctx, [cb.message?.message_id]);
  log.info(`pendiente ${item.dateStr} video_${item.index} programado para ${targetDate}.`);
  let report = null;
  try {
    if (!ctx.dryRun) await ensureVideoFile(video);
    report = await publishNetworks({
      cfg,
      state: ctx.state,
      save: () => save(ctx),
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
  await sendMessage(ctx.chatId, pendingPublishedText(cfg, video, targetDate, report, ctx.dryRun, sameDay));
}

function approvalVideo(ctx, dateStr) {
  if (dateStr !== ctx.now.dateStr) return { error: 'Ese boton es de otro dia.' };
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) return { error: 'Este video ya no esta pendiente.' };
  return { video };
}

async function openEditMenu(ctx, cb, dateStr) {
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  await answerCallback(cb.id, 'Editar vista previa');
  const menu = await sendMessage(ctx.chatId, '¿Qué quieres editar de la vista previa?', { keyboard: kbEdit(dateStr) });
  if (!video.edit) video.edit = {};
  video.edit.menuMessageId = menu.message_id;
  save(ctx);
}

async function backToApproval(ctx, cb, dateStr) {
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  await answerCallback(cb.id, 'Volver');
  await clearKeys(ctx, [video.edit?.menuMessageId, video.edit?.optionsMessageId]);
  if (video.approval?.messageId) {
    try {
      await editKeyboard(ctx.chatId, video.approval.messageId, kbApproval(dateStr));
    } catch (err) {
      log.warn(`no se pudo restaurar los botones: ${err.message}`);
    }
  }
}

async function editTitleOptions(ctx, cb, dateStr) {
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  await answerCallback(cb.id, 'Generando titulos...');
  const options = await suggestTitles(ctx.cfg, metadataOfVideo(video));
  if (!video.edit) video.edit = {};
  video.edit.titleOptions = options;
  save(ctx);
  const text = ['Elige un título:', ...options.map((t, i) => `${i + 1}. ${t}`)].join('\n');
  const sent = await sendMessage(ctx.chatId, text, { keyboard: kbChoices(dateStr, 'ct', options.length) });
  video.edit.optionsMessageId = sent.message_id;
  save(ctx);
}

async function editDescriptionOptions(ctx, cb, dateStr) {
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  await answerCallback(cb.id, 'Generando descripciones...');
  const options = await suggestDescriptions(ctx.cfg, metadataOfVideo(video));
  if (!video.edit) video.edit = {};
  video.edit.descriptionOptions = options;
  save(ctx);
  const text = ['Elige una descripción (se aplica a todas las redes):', ...options.map((o, i) => `${i + 1}. ${o.linkedin}`)].join('\n\n');
  const sent = await sendMessage(ctx.chatId, text.slice(0, 4000), { keyboard: kbChoices(dateStr, 'cs', options.length) });
  video.edit.optionsMessageId = sent.message_id;
  save(ctx);
}

async function applyEdit(ctx, cb, parts) {
  const dateStr = parts[2];
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  const meta = metadataOfVideo(video);
  if (!meta) {
    await answerCallback(cb.id, 'No hay metadata para editar.');
    return;
  }
  const prefix = parts[0];
  const optionIndex = Number(parts[1]);
  if (prefix === 'ct') {
    const title = video.edit?.titleOptions?.[optionIndex];
    if (!title) {
      await answerCallback(cb.id, 'Opcion no disponible; genera titulos otra vez.');
      return;
    }
    meta.title = title;
    meta.youtubeTitle = title;
    video.title = title;
    video.meta = meta;
    save(ctx);
    await answerCallback(cb.id, 'Titulo actualizado');
  } else {
    const option = video.edit?.descriptionOptions?.[optionIndex];
    if (!option) {
      await answerCallback(cb.id, 'Opcion no disponible; genera descripciones otra vez.');
      return;
    }
    meta.descriptions = { ...(meta.descriptions ?? {}), ...option };
    video.meta = meta;
    save(ctx);
    await answerCallback(cb.id, 'Descripcion actualizada');
  }
  await clearKeys(ctx, [video.edit?.menuMessageId, video.edit?.optionsMessageId]);
  if (video.approval?.messageId) {
    try {
      await editCaption(ctx.chatId, video.approval.messageId, approvalCaption(meta), kbApproval(dateStr));
    } catch (err) {
      log.warn(`no se pudo actualizar el caption: ${err.message}`);
    }
  }
  const confirmation = prefix === 'ct' ? `Título actualizado:\n${meta.title}` : `Descripción actualizada para todas las redes.\n\n${meta.descriptions?.linkedin ?? ''}`;
  await sendMessage(ctx.chatId, confirmation.slice(0, 4000));
}

async function changeMusic(ctx, cb, dateStr) {
  const { video, error } = approvalVideo(ctx, dateStr);
  if (error) {
    await answerCallback(cb.id, error);
    return;
  }
  const { cfg } = ctx;
  const meta = metadataOfVideo(video) ?? {};
  const catalog = loadCatalog(cfg);
  const mood = cfg.series?.[video.seriesId]?.mood ?? meta.audio?.music?.mood ?? null;
  const currentFile = meta.audio?.music?.file ? String(meta.audio.music.file).split('/').pop() : video.music ?? null;
  const used = [...(ctx.state.musicLastUsed ?? []), ...(currentFile ? [currentFile] : [])];
  const { track } = pickTrack(catalog, { mood, lastUsed: used, noRepeat: Math.max(6, used.length) });
  if (!track) {
    await answerCallback(cb.id, 'No hay otra pista disponible.', { alert: true });
    return;
  }
  await answerCallback(cb.id, `Musica: ${track.title ?? track.file}`);
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? []), video.edit?.menuMessageId, video.edit?.optionsMessageId]);
  log.info(`cambio de musica solicitado: ${track.file}`);
  await sendMessage(ctx.chatId, `Cambiando la música a "${track.title ?? track.file}" y regenerando la vista previa (unos minutos)...`);
  try {
    const { runGenerate } = await import('./generate.mjs');
    const freshMeta = await runGenerate({ dryRun: ctx.dryRun, fechaSimulada: null, forceRegenerate: true, stateFile: ctx.stateFile, musicOverride: track.file });
    if (!freshMeta) throw new Error('No se genero el video.');
    ctx.state = readState(ctx.stateFile);
    const fresh = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (!fresh) throw new Error('No se encontro el video regenerado en el estado.');
    delete fresh.edit;
    save(ctx);
    await sendApproval(ctx, freshMeta);
  } catch (err) {
    const current = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (current) {
      current.status = VIDEO_STATUS.ERROR;
      current.error = err.message;
      save(ctx);
    }
    log.error(`cambio de musica fallo: ${err.message}`);
    await sendMessage(ctx.chatId, `No se pudo cambiar la música: ${err.message}\nEl video queda en ERROR; puedes rechazarlo.`);
  }
}

async function handleUpdate(ctx, update) {
  const cb = update.callback_query;
  if (!cb) return;
  const fromChat = String(cb.message?.chat?.id ?? cb.from?.id ?? '');
  if (!ctx.chatId || fromChat !== String(ctx.chatId)) {
    log.warn(`boton ignorado de otro chat (${fromChat}).`);
    await answerCallback(cb.id, 'Este bot es privado.');
    return;
  }
  const parts = String(cb.data ?? '').split('|');
  const [action, arg] = parts;
  if (action === 'ok') return approveToday(ctx, cb, arg);
  if (action === 'no') return rejectToday(ctx, cb, arg);
  if (action === 'rg') return regenerateToday(ctx, cb, arg);
  if (action === 'pd') return onPendingAction(ctx, cb, parts);
  if (action === 'ed') return openEditMenu(ctx, cb, arg);
  if (action === 'et') return editTitleOptions(ctx, cb, arg);
  if (action === 'es') return editDescriptionOptions(ctx, cb, arg);
  if (action === 'em') return changeMusic(ctx, cb, arg);
  if (action === 'eb') return backToApproval(ctx, cb, arg);
  if (action === 'ct' || action === 'cs') return applyEdit(ctx, cb, parts);
  if (action === 'vl') {
    await answerCallback(cb.id, 'Ese boton de voz ya expiro; corre voice-lab otra vez.');
    return;
  }
  await answerCallback(cb.id, 'Boton no reconocido.');
}

function hasTrackedPosts(state) {
  const tracked = [NETWORK_STATUS.BORRADOR, NETWORK_STATUS.PROGRAMADO];
  for (const day of Object.values(state.days ?? {})) {
    for (const video of Object.values(day.videos ?? {})) {
      for (const info of Object.values(video.networks ?? {})) {
        if (tracked.includes(info?.status)) return true;
      }
    }
  }
  return false;
}

async function refreshStatuses(ctx) {
  if (ctx.dryRun) return;
  if (!hasTrackedPosts(ctx.state)) return;
  try {
    const changed = await refreshNetworkStatuses({ cfg: ctx.cfg, state: ctx.state, log });
    if (changed.length) {
      save(ctx);
      log.info(`estado real confirmado por API: ${changed.join('; ')}`);
    }
  } catch (err) {
    log.warn(`no se pudo confirmar el estado real en Buffer/Zernio: ${err.message}`);
  }
}

async function checkDeadlineAndReminders(ctx) {
  const { cfg, now } = ctx;
  const video = ctx.state.days?.[now.dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) return;
  const mark = localMark(now.dateStr, now.minutes);
  const deadlineMark = localMark(now.dateStr, minutesOfTime(cfg.session.approval_deadline));
  if (mark >= deadlineMark) {
    video.status = VIDEO_STATUS.OMITIDO;
    video.decision = { action: 'deadline', at: new Date().toISOString() };
    save(ctx);
    await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
    log.info(`sin aprobacion a las ${cfg.session.approval_deadline}: video OMITIDO.`);
    await sendMessage(ctx.chatId, deadlineOmitText(cfg, video));
    return;
  }
  const approval = video.approval ?? {};
  const every = cfg.reminders_in_session?.every_min ?? 10;
  const maxRem = cfg.reminders_in_session?.max ?? 4;
  const elapsed = mark - Math.max(approval.sentMark ?? mark, approval.lastReminderMark ?? mark);
  if ((approval.reminders ?? 0) < maxRem && elapsed >= every) {
    approval.reminders = (approval.reminders ?? 0) + 1;
    approval.lastReminderMark = mark;
    const message = await sendMessage(ctx.chatId, reminderApprovalText(cfg, video), { keyboard: kbApproval(now.dateStr) });
    approval.reminderMessageIds = [...(approval.reminderMessageIds ?? []), message.message_id];
    video.approval = approval;
    save(ctx);
    log.info(`recordatorio de aprobacion ${approval.reminders}/${maxRem} enviado.`);
  }
}

async function pendingReminders(ctx) {
  const { cfg, now } = ctx;
  if (!resolveDay(cfg, now, ctx.state)) return;
  const mark = localMark(now.dateStr, now.minutes);
  const startMark = localMark(now.dateStr, minutesOfTime(cfg.session.start));
  const deadlineMark = localMark(now.dateStr, minutesOfTime(cfg.session.approval_deadline));
  if (mark < startMark || mark > deadlineMark) return;
  const items = buildInventory({ state: ctx.state, todayDateStr: now.dateStr, includeDisk: !isCloud() });
  if (!items.length) return;
  if (!ctx.state.pendingReminder || ctx.state.pendingReminder.date !== now.dateStr) {
    ctx.state.pendingReminder = { date: now.dateStr, reminders: 0, lastMark: startMark };
  }
  const pr = ctx.state.pendingReminder;
  const every = cfg.reminders_in_session?.every_min ?? 10;
  const maxRem = cfg.reminders_in_session?.max ?? 4;
  if (pr.reminders < maxRem && mark - pr.lastMark >= every) {
    pr.reminders += 1;
    pr.lastMark = mark;
    save(ctx);
    await sendMessage(ctx.chatId, reconcileSummaryText(cfg, items));
    log.info(`recordatorio de pendientes ${pr.reminders}/${maxRem} enviado.`);
  }
}

export async function runGenerar({ dryRun = false, fechaSimulada = null, forzar = false } = {}) {
  const cfg = loadConfig();
  const stateFile = stateFileFor(fechaSimulada);
  const state = readState(stateFile);
  const now = clockFor(cfg, fechaSimulada);
  const stamp = `${now.dateStr} ${now.timeStr}${now.simulated ? ' (simulada)' : ''}`;
  const spec = resolveDay(cfg, now, state);
  if (!spec) {
    log.info(`${stamp}: ${weekdayName(now.dateStr)} es dia de descanso (no esta en config.calendar). No se genera video.`);
    return null;
  }
  const chatId = ownerChatId();
  if (!chatId && !dryRun) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  const ctx = { cfg, state, stateFile, now, chatId, dryRun };
  log.info(`${stamp}: generar${dryRun ? ' [dry-run]' : ''} · ${spec.theme} / ${spec.pillar}`);
  if (!dryRun) {
    await initOffset(ctx);
    await refreshStatuses(ctx);
    await reconcilePendientes(ctx);
  }
  const reserved = state.days?.[now.dateStr]?.reserved;
  if (reserved && !forzar) {
    log.info(`hoy no se genera video: dia reservado por el video pendiente ${reserved.sourceDate} video_${reserved.sourceIndex}.`);
    if (!dryRun) {
      await sendMessage(ctx.chatId, `Hoy no se genera video nuevo: está programado el video pendiente de ${reserved.sourceDate} (video_${reserved.sourceIndex}).`);
    }
    return null;
  }
  const existing = state.days?.[now.dateStr]?.videos?.[String(INDEX)];
  const closed = [VIDEO_STATUS.APROBADO, VIDEO_STATUS.PROGRAMADO, VIDEO_STATUS.PUBLICADO, VIDEO_STATUS.OMITIDO, VIDEO_STATUS.DESCARTADO];
  if (existing && closed.includes(existing.status) && !forzar) {
    log.info(`dia ya cerrado (${existing.status}); no se envia nada ni se duplica nada.`);
    return null;
  }
  if (existing?.status === VIDEO_STATUS.PENDIENTE_APROBACION && existing.fileId && !forzar) {
    log.info('el video de hoy ya se envio a aprobacion; espera los botones en Telegram.');
    return null;
  }
  const started = Date.now();
  const { runGenerate } = await import('./generate.mjs');
  if (forzar && !dryRun && existing?.approval?.messageId) {
    await clearKeys(ctx, [existing.approval.messageId, ...(existing.approval.reminderMessageIds ?? [])]);
  }
  const meta = await runGenerate({ dryRun, fechaSimulada, stateFile, forceRegenerate: Boolean(forzar) });
  if (!meta) {
    log.info('no se genero video.');
    return null;
  }
  if (dryRun) {
    log.info('[dry-run] sin Telegram ni cambios de estado.');
    return meta;
  }
  ctx.state = readState(stateFile);
  await sendApproval(ctx, meta);
  log.info(`generacion completa en ${((Date.now() - started) / 1000).toFixed(1)} s; esperando aprobacion en Telegram.`);
  if (isCloud() && (cfg.minutos?.report_day ?? 'sun') === now.dayKey) {
    try {
      const { reportConsumo } = await import('./minutos.mjs');
      await reportConsumo();
    } catch (err) {
      log.warn(`no se pudo calcular el consumo: ${err.message}`);
    }
  }
  return meta;
}

export async function runAprobar({ dryRun = false, fechaSimulada = null } = {}) {
  const cfg = loadConfig();
  const stateFile = stateFileFor(fechaSimulada);
  const state = readState(stateFile);
  const now = clockFor(cfg, fechaSimulada);
  const chatId = ownerChatId();
  if (!chatId) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  const ctx = { cfg, state, stateFile, now, chatId, dryRun };
  await initOffset(ctx);
  await refreshStatuses(ctx);
  let updates = [];
  try {
    updates = await getUpdates({ offset: state.telegramOffset ?? undefined, timeoutSeconds: 0 });
  } catch (err) {
    log.warn(`getUpdates fallo: ${err.message}`);
  }
  for (const update of updates ?? []) {
    const cb = update.callback_query;
    if (cb && String(cb.data ?? '').startsWith('vl|')) {
      const lab = state.voiceLab;
      if (lab?.activeUntil && Date.parse(lab.activeUntil) > Date.now()) {
        log.info('boton de voz reservado para voice-lab; no se consume aqui.');
        break;
      }
    }
    state.telegramOffset = update.update_id + 1;
    save(ctx);
    try {
      await handleUpdate(ctx, update);
    } catch (err) {
      log.error(`boton ${update.callback_query?.data ?? update.update_id}: ${err.message}`);
    }
  }
  if (updates?.length) log.info(`botones procesados: ${updates.length}.`);
  await checkDeadlineAndReminders(ctx);
  await pendingReminders(ctx);
  save(ctx);
}






