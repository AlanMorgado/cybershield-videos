import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from './config.mjs';
import { resolveDay } from './calendar.mjs';
import { dateInTz, dayKeyOfDateStr, minutesOfTime, resolveNow, timeOfMinutes, weekdayName } from './dates.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { suggestDescriptions, suggestTitles } from './edit.mjs';
import { createLogger } from './logger.mjs';
import { isCloud } from './osutil.mjs';
import { planLine, reportLines } from './lines.mjs';
import { handlePendingAction, pendingItems, remindPending, sendAllPending, sendDailyPendingSummary } from './pendientes.mjs';
import { PUBLISH_MODE } from './publish.mjs';
import { publishWithRetries } from './publish-run.mjs';
import { planApproval, publishDelayMinutes, publishTimeLabel } from './schedule.mjs';
import { refreshNetworkStatuses } from './status.mjs';
import { NETWORKS, NETWORK_STATUS, VIDEO_STATUS, readState, saveState } from './state.mjs';
import { remoteEnabled, resetRemoteState } from './state-branch.mjs';
import {
  answerCallback,
  clearKeyboard,
  editCaption,
  editKeyboard,
  getUpdates,
  inlineKeyboard,
  ownerChatId,
  sendMessage,
  sendPhoto,
  sendVideo,
} from './telegram.mjs';
import { ensureVideoFile } from './video-file.mjs';

const log = createLogger('flujo');
const INDEX = 1;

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
  return { dateStr, dayKey: dayKeyOfDateStr(dateStr), minutes, timeStr: timeOfMinutes(Math.floor(minutes)), simulated: false, ms: now.getTime() };
}

function clockFor(cfg, fechaSimulada) {
  if (!fechaSimulada) return realLocal(cfg);
  const start = resolveNow(cfg, fechaSimulada);
  return { dateStr: start.dateStr, dayKey: start.dayKey, minutes: minutesOfTime(start.timeStr), timeStr: start.timeStr, simulated: true, ms: null };
}

function stateFileFor(fechaSimulada) {
  return fechaSimulada && !isCloud() ? 'state.sim.json' : null;
}

export function makeCtx({ cfg = loadConfig(), stateFile = null, fechaSimulada = null, dryRun = false } = {}) {
  const state = readState(stateFile);
  const now = clockFor(cfg, fechaSimulada);
  const ctx = { cfg, state, stateFile, now, chatId: ownerChatId(), dryRun };
  // En dry-run nunca se guarda el estado (ni local ni en la rama estado).
  ctx.save = () => {
    if (dryRun) return;
    saveState(ctx.state, ctx.stateFile);
  };
  return ctx;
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

function audioLine(meta) {
  const music = meta?.audio?.music?.title ?? meta?.audio?.music?.file?.split('/').pop() ?? 'sin pista';
  const lufs = meta?.audioFinal?.lufs ?? meta?.audio?.mix?.lufs ?? 'n/d';
  const peak = meta?.audioFinal?.truePeakDb ?? meta?.audio?.mix?.truePeak ?? 'n/d';
  return `Música: ${music} · ${lufs} LUFS · pico ${peak} dBTP`;
}

export function approvalCaption(meta, cfg) {
  const lines = [
    `Vista previa · ${meta.weekdayLabel} ${meta.date} · ${meta.series} / ${meta.pillar}`,
    `Toca ✅ Publicar: se programa en las 5 redes (${publishDelayMinutes(cfg)} min después).`,
    '',
    meta.youtubeTitle,
    '',
    meta.descriptions?.linkedin ?? meta.hook,
    '',
    audioLine(meta),
  ];
  const caption = lines.join('\n');
  return caption.length > 1024 ? `${caption.slice(0, 1023)}…` : caption;
}

function approvalSummaryText(cfg, video, plan, report, dryRun) {
  const draftNote =
    report?.publishMode === 'draft' && report?.done?.length
      ? 'Guardado como borrador (publish_mode: draft; la publicación real se activa con publish_mode: schedule).'
      : null;
  const time = video.networks?.linkedin?.plannedTime ?? plan?.plan?.linkedin?.time ?? '';
  const date = video.networks?.linkedin?.plannedDate ?? plan?.targetDate ?? '';
  const when = `Programado en las 5 redes para ${weekdayName(date)} ${date} a las ${time} (hora de ${cfg.timezone}).`;
  return [
    `Aprobado: ${video.title}`,
    when,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
    ...(draftNote ? ['', draftNote] : []),
    ...reportLines(report, dryRun),
  ].join('\n');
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
  const texto = sb?.texto ?? null;
  if (!texto) return;
  const lines = [
    `Storyboard · ${meta.weekdayLabel ?? ''} ${meta.date ?? ''} · ${meta.series ?? ''}`.trim(),
    texto,
  ];
  try {
    await sendMessage(ctx.chatId, lines.join('\n').slice(0, 4000));
  } catch (err) {
    log.warn(`no se pudo enviar el storyboard: ${err.message}`);
  }
}

/** Envia una prueba del video a Telegram: no toca el estado ni publica, solo ensena el resultado. */
async function enviarPrueba(ctx, meta) {
  const caption = [
    `PRUEBA (no se publica) · ${meta.weekdayLabel ?? ''} ${meta.date}`.trim(),
    meta.youtubeTitle,
    `${Number(meta.durationSeconds ?? 0).toFixed(1)} s · ${meta.capitulos ?? 0}${meta.montaje?.shots?.length ? ` capítulos (${meta.montaje.shots.length})` : ''}`,
    `Audio: ${meta.audioFinal?.lufs ?? 'n/d'} LUFS · pico ${meta.audioFinal?.truePeakDb ?? 'n/d'} dBTP`,
    meta.tone ? `Tono: ${meta.tone.palabrasPorFrase.promedio} palabras/frase · lista prohibida ${meta.tone.coincidenciasListaProhibida}` : null,
    `Guion: ${meta.respaldo ? 'respaldo (el LLM no pasó la compuerta)' : 'LLM'}`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1024);
  try {
    await sendVideo(ctx.chatId, abs(meta.video), {
      caption,
      duration: meta.durationSeconds,
      width: ctx.cfg.video.width,
      height: ctx.cfg.video.height,
    });
    await sendContactSheet(ctx, ctx.now.dateStr);
    await sendStoryboard(ctx, meta);
    log.info('prueba enviada a Telegram (sin cambiar el estado).');
  } catch (err) {
    log.warn(`no se pudo enviar la prueba a Telegram: ${err.message}`);
  }
}

async function sendApproval(ctx, meta) {
  const video = ctx.state.days?.[ctx.now.dateStr]?.videos?.[String(INDEX)];
  if (!video) throw new Error('No hay video para enviar a aprobación.');
  const message = await sendVideo(ctx.chatId, abs(video.video), {
    caption: approvalCaption(meta, ctx.cfg),
    keyboard: kbApproval(ctx.now.dateStr),
    duration: meta.durationSeconds,
    width: ctx.cfg.video.width,
    height: ctx.cfg.video.height,
  });
  video.status = VIDEO_STATUS.PENDIENTE_APROBACION;
  video.fileId = message?.video?.file_id ?? null;
  video.approval = { messageId: message.message_id, chatId: ctx.chatId, sentAt: new Date().toISOString(), reminderMessageIds: [] };
  ctx.save();
  await sendContactSheet(ctx, ctx.now.dateStr);
  await sendStoryboard(ctx, meta);
  log.info(`video enviado a Telegram para aprobación (mensaje ${message.message_id}, file_id ${video.fileId ?? 'n/d'}).`);
}

async function approveToday(ctx, cb, dateStr) {
  const { cfg } = ctx;
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no está pendiente.');
    return;
  }
  const plan = planApproval(cfg, ctx.now);
  if (!plan) {
    await answerCallback(cb.id, 'No hay día de publicación disponible.', { alert: true });
    return;
  }
  await answerCallback(cb.id, `Publicando: ${plan.plan.linkedin.time}`);
  const at = new Date().toISOString();
  video.status = VIDEO_STATUS.APROBADO;
  video.decision = { action: 'aprobar', at, targetDate: plan.targetDate };
  for (const [network, entry] of Object.entries(plan.plan)) {
    video.networks[network] = {
      status: NETWORK_STATUS.NO_SUBIDO,
      plannedAt: entry.at,
      plannedDate: entry.dateStr,
      plannedTime: entry.time,
      moved: false,
    };
  }
  ctx.save();
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  log.info(`video APROBADO; se programa ${plan.targetDate} ${plan.plan.linkedin.time} en las 5 redes.`);
  let report = null;
  try {
    const meta = metadataOfVideo(video);
    if (!meta) throw new Error('Falta la metadata del video para publicar.');
    report = await publishWithRetries(ctx, { video, meta, dateStr, index: INDEX });
  } catch (err) {
    log.error(`publicación del video de hoy: ${err.message}`);
    report = { mode: PUBLISH_MODE, publishMode: cfg.publish_mode, errors: [err.message], warnings: [], limits: [], done: [], skipped: [] };
  }
  const nets = Object.values(video.networks ?? {});
  if (report.errors.length && nets.length && nets.every((info) => info.status === NETWORK_STATUS.ERROR || info.status === NETWORK_STATUS.OMITIDO)) {
    video.status = VIDEO_STATUS.ERROR;
  }
  ctx.save();
  await sendMessage(ctx.chatId, approvalSummaryText(cfg, video, plan, report, ctx.dryRun));
}

async function rejectToday(ctx, cb, dateStr) {
  if (dateStr !== ctx.now.dateStr) {
    await answerCallback(cb.id, 'Ese botón es de otro día.');
    return;
  }
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no está pendiente.');
    return;
  }
  await answerCallback(cb.id, 'Descartado');
  video.status = VIDEO_STATUS.DESCARTADO;
  video.decision = { action: 'rechazar', at: new Date().toISOString() };
  for (const info of Object.values(video.networks ?? {})) info.status = NETWORK_STATUS.DESCARTADO;
  ctx.save();
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  log.info('video DESCARTADO por el usuario.');
  await sendMessage(ctx.chatId, 'Video de hoy DESCARTADO. No se publica nada.');
}

async function regenerateToday(ctx, cb, dateStr) {
  const { cfg } = ctx;
  if (dateStr !== ctx.now.dateStr) {
    await answerCallback(cb.id, 'Ese botón es de otro día.');
    return;
  }
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) {
    await answerCallback(cb.id, 'Este video ya no está pendiente.');
    return;
  }
  const max = cfg.telegram.regenerate_max ?? 2;
  if ((video.regenerations ?? 0) >= max) {
    await answerCallback(cb.id, `Ya se regeneró el máximo (${max} veces).`, { alert: true });
    return;
  }
  await answerCallback(cb.id, 'Regenerando...');
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  const attempt = (video.regenerations ?? 0) + 1;
  video.regenerations = attempt;
  ctx.save();
  log.info(`regeneración ${attempt}/${max} solicitada.`);
  await sendMessage(ctx.chatId, `Regenerando el video (${attempt}/${max}). Se dispara el flujo "Generar video del dia"; la vista previa nueva llega en unos minutos.`);
  try {
    const { dispatchGenerar } = await import('./despacho.mjs');
    await dispatchGenerar({ forzar: true });
  } catch (err) {
    log.error(`no se pudo disparar la regeneración: ${err.message}`);
    await sendMessage(ctx.chatId, `No se pudo disparar la regeneración: ${err.message}`);
  }
}

function approvalVideo(ctx, dateStr) {
  if (dateStr !== ctx.now.dateStr) return { error: 'Ese botón es de otro día.' };
  const video = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) return { error: 'Este video ya no está pendiente.' };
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
  ctx.save();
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
  await answerCallback(cb.id, 'Generando títulos...');
  const options = await suggestTitles(ctx.cfg, metadataOfVideo(video));
  if (!video.edit) video.edit = {};
  video.edit.titleOptions = options;
  ctx.save();
  const text = ['Elige un título:', ...options.map((t, i) => `${i + 1}. ${t}`)].join('\n');
  const sent = await sendMessage(ctx.chatId, text, { keyboard: kbChoices(dateStr, 'ct', options.length) });
  video.edit.optionsMessageId = sent.message_id;
  ctx.save();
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
  ctx.save();
  const text = ['Elige una descripción (se aplica a todas las redes):', ...options.map((o, i) => `${i + 1}. ${o.linkedin}`)].join('\n\n');
  const sent = await sendMessage(ctx.chatId, text.slice(0, 4000), { keyboard: kbChoices(dateStr, 'cs', options.length) });
  video.edit.optionsMessageId = sent.message_id;
  ctx.save();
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
      await answerCallback(cb.id, 'Opción no disponible; genera títulos otra vez.');
      return;
    }
    meta.title = title;
    meta.youtubeTitle = title;
    video.title = title;
    video.meta = meta;
    ctx.save();
    await answerCallback(cb.id, 'Título actualizado');
  } else {
    const option = video.edit?.descriptionOptions?.[optionIndex];
    if (!option) {
      await answerCallback(cb.id, 'Opción no disponible; genera descripciones otra vez.');
      return;
    }
    meta.descriptions = { ...(meta.descriptions ?? {}), ...option };
    video.meta = meta;
    ctx.save();
    await answerCallback(cb.id, 'Descripción actualizada');
  }
  await clearKeys(ctx, [video.edit?.menuMessageId, video.edit?.optionsMessageId]);
  if (video.approval?.messageId) {
    try {
      await editCaption(ctx.chatId, video.approval.messageId, approvalCaption(meta, ctx.cfg), kbApproval(dateStr));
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
  await answerCallback(cb.id, `Música: ${track.title ?? track.file}`);
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? []), video.edit?.menuMessageId, video.edit?.optionsMessageId]);
  log.info(`cambio de música solicitado: ${track.file}`);
  await sendMessage(ctx.chatId, `Cambiando la música a "${track.title ?? track.file}" y regenerando la vista previa (se dispara el flujo "Generar video del dia"; llega en unos minutos).`);
  try {
    const { dispatchGenerar } = await import('./despacho.mjs');
    await dispatchGenerar({ forzar: true, musica: track.file });
  } catch (err) {
    log.error(`cambio de música falló: ${err.message}`);
    await sendMessage(ctx.chatId, `No se pudo cambiar la música: ${err.message}`);
  }
}

export async function estadoText(ctx) {
  const { cfg, now } = ctx;
  const lines = [`Estado · ${now.dateStr} ${now.timeStr} (${cfg.timezone})`];
  const video = ctx.state.days?.[now.dateStr]?.videos?.[String(INDEX)];
  if (video) {
    lines.push(`Video de hoy: ${video.title} · ${video.status}`);
    for (const network of NETWORKS) lines.push(planLine(network, video.networks?.[network]));
  } else {
    lines.push('Video de hoy: todavía no se genera.');
  }
  const pending = pendingItems(ctx);
  lines.push('', `Pendientes: ${pending.length}`);
  for (const item of pending) {
    lines.push(`• ${item.dateStr} ${item.title}: ${item.pendientes.map((p) => `${p.network} (${p.reason})`).join(', ')}`);
  }
  lines.push('', `Al tocar ✅ Publicar se programa en las 5 redes (${publishDelayMinutes(cfg)} min después). Programar mañana usa ${publishTimeLabel(cfg)}.`);
  try {
    const { computeConsumo } = await import('./minutos.mjs');
    const consumo = await computeConsumo();
    lines.push('', consumo.ok ? consumo.text : `Consumo: ${consumo.reason}`);
  } catch (err) {
    lines.push('', `Consumo: no disponible (${err.message})`);
  }
  return lines.join('\n').slice(0, 4000);
}

async function onCommand(ctx, message) {
  const chatId = String(message.chat?.id ?? '');
  if (!ctx.chatId || chatId !== String(ctx.chatId)) return;
  const cmd = String(message.text ?? '').trim().split(/\s+/)[0].toLowerCase().replace(/@\S+$/, '');
  if (cmd === '/pendientes') {
    await sendAllPending(ctx);
    return;
  }
  if (cmd === '/estado') {
    await sendMessage(ctx.chatId, await estadoText(ctx));
  }
}

async function handleUpdate(ctx, update) {
  const message = update.message ?? update.channel_post ?? null;
  if (message) {
    await onCommand(ctx, message);
    return;
  }
  const cb = update.callback_query;
  if (!cb) return;
  const fromChat = String(cb.message?.chat?.id ?? cb.from?.id ?? '');
  if (!ctx.chatId || fromChat !== String(ctx.chatId)) {
    log.warn(`botón ignorado de otro chat (${fromChat}).`);
    await answerCallback(cb.id, 'Este bot es privado.');
    return;
  }
  const parts = String(cb.data ?? '').split('|');
  const [action, arg] = parts;
  if (action === 'ok') return approveToday(ctx, cb, arg);
  if (action === 'no') return rejectToday(ctx, cb, arg);
  if (action === 'rg') return regenerateToday(ctx, cb, arg);
  if (action === 'pn') return handlePendingAction(ctx, cb, parts);
  if (action === 'ed') return openEditMenu(ctx, cb, arg);
  if (action === 'et') return editTitleOptions(ctx, cb, arg);
  if (action === 'es') return editDescriptionOptions(ctx, cb, arg);
  if (action === 'em') return changeMusic(ctx, cb, arg);
  if (action === 'eb') return backToApproval(ctx, cb, arg);
  if (action === 'ct' || action === 'cs') return applyEdit(ctx, cb, parts);
  if (action === 'vl') {
    await answerCallback(cb.id, 'Ese botón de voz ya expiró.');
    return;
  }
  await answerCallback(cb.id, 'Botón no reconocido.');
}

/** Procesa los updates de Telegram (botones y comandos) y avanza el offset. */
export async function processUpdates(ctx, updates) {
  let handled = 0;
  for (const update of updates ?? []) {
    ctx.state.telegramOffset = update.update_id + 1;
    ctx.save();
    try {
      await handleUpdate(ctx, update);
      handled += 1;
    } catch (err) {
      log.error(`actualización ${update.update_id}: ${err.message}`);
    }
  }
  return handled;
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
      ctx.save();
      log.info(`estado real confirmado por API: ${changed.join('; ')}`);
    }
  } catch (err) {
    log.warn(`no se pudo confirmar el estado real en Buffer/Zernio: ${err.message}`);
  }
}

async function checkDeadline(ctx) {
  void ctx;
}

export async function runGenerar({ dryRun = false, fechaSimulada = null, forzar = false, musica = null, prueba = false, servicio = null, escenario = null } = {}) {
  const cfg = loadConfig();
  const stateFile = stateFileFor(fechaSimulada);
  const ctx = makeCtx({ cfg, stateFile, fechaSimulada, dryRun });
  const { now, state } = ctx;
  const stamp = `${now.dateStr} ${now.timeStr}${now.simulated ? ' (simulada)' : ''}`;
  const spec = resolveDay(cfg, now, state);
  if (!spec) {
    log.info(`${stamp}: ${weekdayName(now.dateStr)} es día de descanso (no está en config.calendar). No se genera video.`);
    return null;
  }
  if (!ctx.chatId && !dryRun) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  log.info(`${stamp}: generar${dryRun ? ' [dry-run]' : ''} · ${spec.theme} / ${spec.pillar}`);
  if (!dryRun) {
    await refreshStatuses(ctx);
  }
  const reserved = state.days?.[now.dateStr]?.reserved;
  if (reserved && !forzar) {
    log.info(`hoy no se genera video: día reservado por el pendiente ${reserved.sourceDate} video_${reserved.sourceIndex}.`);
    if (!dryRun) {
      await sendMessage(ctx.chatId, `Hoy no se genera video nuevo: está programado el pendiente de ${reserved.sourceDate} (video_${reserved.sourceIndex}).`);
    }
    return null;
  }
  const existing = state.days?.[now.dateStr]?.videos?.[String(INDEX)];
  const closed = [VIDEO_STATUS.APROBADO, VIDEO_STATUS.PROGRAMADO, VIDEO_STATUS.PUBLICADO, VIDEO_STATUS.OMITIDO, VIDEO_STATUS.DESCARTADO];
  if (existing && closed.includes(existing.status) && !forzar) {
    log.info(`día ya cerrado (${existing.status}); no se envía nada ni se duplica nada.`);
    return null;
  }
  if (existing?.status === VIDEO_STATUS.PENDIENTE_APROBACION && existing.fileId && !forzar) {
    log.info('el video de hoy ya se envió a aprobación; espera los botones en Telegram.');
    return null;
  }
  const started = Date.now();
  const { runGenerate } = await import('./generate.mjs');
  if (forzar && !dryRun && existing?.approval?.messageId) {
    await clearKeys(ctx, [existing.approval.messageId, ...(existing.approval.reminderMessageIds ?? [])]);
  }
  const meta = await runGenerate({ dryRun, fechaSimulada, stateFile, forceRegenerate: Boolean(forzar), musicOverride: musica, servicio, escenario });
  if (!meta) {
    log.info('no se generó video.');
    return null;
  }
  if (dryRun) {
    if (prueba) await enviarPrueba(ctx, meta);
    log.info(`[dry-run] sin cambios de estado${prueba ? ' (prueba enviada a Telegram)' : ''}.`);
    return meta;
  }
  ctx.state = readState(stateFile);
  await sendApproval(ctx, meta);
  log.info(`generación completa en ${((Date.now() - started) / 1000).toFixed(1)} s; esperando aprobación en Telegram.`);
  if (isCloud() && (cfg.minutos?.report_day ?? 'sat') === now.dayKey) {
    try {
      const { reportConsumo } = await import('./minutos.mjs');
      await reportConsumo();
    } catch (err) {
      log.warn(`no se pudo calcular el consumo: ${err.message}`);
    }
  }
  return meta;
}

/** Lee Telegram (botones y comandos) y confirma por API el estado real de las redes. */
export async function procesarTelegram(ctx, { refresh = true } = {}) {
  if (refresh) await refreshStatuses(ctx);
  let updates = [];
  try {
    updates = await getUpdates({ offset: ctx.state.telegramOffset ?? undefined, timeoutSeconds: 0 });
  } catch (err) {
    log.warn(`getUpdates falló: ${err.message}`);
  }
  if (!updates?.length) return 0;
  const handled = await processUpdates(ctx, updates);
  log.info(`actualizaciones procesadas: ${handled}/${updates.length}.`);
  return updates.length;
}

export async function runAprobar({ dryRun = false, fechaSimulada = null, accion = null } = {}) {
  const cfg = loadConfig();
  const stateFile = stateFileFor(fechaSimulada);
  const ctx = makeCtx({ cfg, stateFile, fechaSimulada, dryRun });
  if (!ctx.chatId) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  await procesarTelegram(ctx);
  // Gancho de prueba (solo ejecucion manual): simula el toque de un boton, p. ej. "ok|2026-12-29".
  if (accion) {
    const chat = Number(ctx.chatId);
    log.info(`accion simulada: ${accion}`);
    await handleUpdate(ctx, {
      callback_query: { id: 'sim', data: accion, from: { id: chat }, message: { chat: { id: chat }, message_id: null } },
    });
  }
  if (!dryRun) {
    try {
      await sendDailyPendingSummary(ctx);
      await remindPending(ctx);
    } catch (err) {
      log.warn(`pendientes/recordatorios: ${err.message}`);
    }
  }
  ctx.save();
}

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Relee la rama estado para ver cambios hechos por otros flujos (generar, mantenimiento). */
function freshState(ctx) {
  if (remoteEnabled()) resetRemoteState();
  ctx.state = readState(ctx.stateFile);
  return ctx.state;
}

/** A las 08:00 de un dia de publicacion, si aun no hay video de hoy, dispara generar.yml. */
async function maybeAutoGenerate(ctx) {
  const { cfg, now } = ctx;
  if (now.simulated || ctx.dryRun) return;
  if (now.minutes < minutesOfTime(cfg.session.start)) return;
  const spec = resolveDay(cfg, now, ctx.state);
  if (!spec) return;
  if (ctx.state.days?.[now.dateStr]?.videos?.[String(INDEX)]) return;
  if (ctx.state.autoGenDate === now.dateStr) return;
  ctx.state.autoGenDate = now.dateStr;
  ctx.save();
  try {
    const { dispatchWorkflow } = await import('./despacho.mjs');
    await dispatchWorkflow('generar.yml');
    log.info(`08:00: se dispara generar.yml para ${now.dateStr}.`);
  } catch (err) {
    log.warn(`no se pudo disparar generar.yml: ${err.message}`);
    ctx.state.autoGenDate = null;
    ctx.save();
  }
}

/**
 * Reintenta automaticamente la publicacion de videos ya aprobados a los que les falto alguna red
 * (por ejemplo si se corto la red o Telegram al descargar). Nunca duplica lo que ya salio.
 */
async function autoRetryPublish(ctx) {
  const { cfg, now } = ctx;
  if (ctx.dryRun) return;
  const RETRYABLE = /aborted|timeout|timed out|ECONNRESET|ETIMEDOUT|fetch failed|socket|EAI_AGAIN|EPIPE|502|503|504/i;
  for (const [dateStr, day] of Object.entries(ctx.state.days ?? {})) {
    for (const [key, video] of Object.entries(day.videos ?? {})) {
      if (!video || video.status !== VIDEO_STATUS.APROBADO) continue;
      const pendingNets = Object.entries(video.networks ?? {}).filter(
        ([, info]) =>
          info?.status === NETWORK_STATUS.NO_SUBIDO ||
          (info?.status === NETWORK_STATUS.ERROR && RETRYABLE.test(String(info.error ?? ''))),
      );
      if (!pendingNets.length) continue;
      if (video.lastAutoRetryAt && Date.now() - Date.parse(video.lastAutoRetryAt) < 10 * 60000) continue;
      const meta = metadataOfVideo(video);
      if (!meta) continue;
      const plan = planApproval(cfg, now);
      for (const [network, info] of pendingNets) {
        const entry = plan.plan?.[network];
        video.networks[network] = {
          status: NETWORK_STATUS.NO_SUBIDO,
          plannedAt: entry?.at ?? info?.plannedAt,
          plannedDate: plan.targetDate,
          plannedTime: entry?.time ?? info?.plannedTime,
          moved: false,
        };
      }
      video.lastAutoRetryAt = new Date().toISOString();
      ctx.save();
      log.info(`reintento automatico de publicacion de ${dateStr} video_${key}: ${pendingNets.map(([n]) => n).join(', ')}.`);
      const report = await publishWithRetries(ctx, { video, meta, dateStr, index: Number(key) });
      const nets = Object.values(video.networks ?? {});
      if (nets.length && nets.every((i) => [NETWORK_STATUS.PUBLICADO, NETWORK_STATUS.PROGRAMADO, NETWORK_STATUS.BORRADOR].includes(i?.status))) {
        video.status = nets.every((i) => i?.status === NETWORK_STATUS.PUBLICADO) ? VIDEO_STATUS.PUBLICADO : VIDEO_STATUS.PROGRAMADO;
      }
      ctx.save();
      await sendMessage(ctx.chatId, approvalSummaryText(cfg, video, plan, report, ctx.dryRun));
      break;
    }
  }
}

/**
 * Bot autonomo: long polling a Telegram (publica en cuanto tocas un boton), recordatorios de
 * pendientes y disparo de generar.yml a las 08:00. Antes de terminar se relanza solo.
 */
export async function runBot({ dryRun = false, fechaSimulada = null, minutes = null, accion = null } = {}) {
  const cfg = loadConfig();
  const stateFile = stateFileFor(fechaSimulada);
  if (!ownerChatId()) throw new Error('Falta TELEGRAM_CHAT_ID en los secretos.');
  const total = Number(minutes ?? cfg.bot?.minutes ?? 330);
  const deadline = Date.now() + total * 60000;
  const pollSeconds = Number(cfg.bot?.poll_seconds ?? 25);
  const refreshEvery = Number(cfg.bot?.refresh_minutes ?? 5) * 60000;
  const reminderEvery = Number(cfg.pendientes?.every_min ?? 15) * 60000;
  const ctx = makeCtx({ cfg, stateFile, fechaSimulada, dryRun });
  let lastRefresh = 0;
  let lastReminder = 0;
  let chained = false;
  log.info(`bot iniciado (${total} min, sondeo ${pollSeconds} s, modo ${dryRun ? 'dry-run' : 'real'})`);
  while (Date.now() < deadline) {
    ctx.now = clockFor(cfg, fechaSimulada);
    freshState(ctx);
    if (Date.now() - lastRefresh >= refreshEvery) {
      await refreshStatuses(ctx);
      lastRefresh = Date.now();
    }
    if (Date.now() - lastReminder >= reminderEvery) {
      try {
        await maybeAutoGenerate(ctx);
        await autoRetryPublish(ctx);
        await sendDailyPendingSummary(ctx);
        await remindPending(ctx);
      } catch (err) {
        log.warn(`recordatorios: ${err.message}`);
      }
      ctx.save();
      lastReminder = Date.now();
    }
    if (accion) {
      const chat = Number(ctx.chatId);
      log.info(`accion simulada: ${accion}`);
      await handleUpdate(ctx, {
        callback_query: { id: 'sim', data: accion, from: { id: chat }, message: { chat: { id: chat }, message_id: null } },
      });
      accion = null;
    }
    let updates = [];
    try {
      updates = await getUpdates({ offset: ctx.state.telegramOffset ?? undefined, timeoutSeconds: pollSeconds });
    } catch (err) {
      log.warn(`getUpdates: ${err.message}`);
      await sleepMs(4000);
    }
    if (updates?.length) {
      freshState(ctx);
      await processUpdates(ctx, updates);
      ctx.save();
    }
    if (!chained && Date.now() > deadline - 5 * 60000) {
      chained = true;
      try {
        const { dispatchWorkflow } = await import('./despacho.mjs');
        await dispatchWorkflow('aprobar.yml');
      } catch (err) {
        log.error(`no se pudo encadenar el siguiente turno del bot: ${err.message}`);
      }
    }
  }
  if (!chained) {
    try {
      const { dispatchWorkflow } = await import('./despacho.mjs');
      await dispatchWorkflow('aprobar.yml');
      chained = true;
    } catch (err) {
      log.error(`no se pudo encadenar el siguiente turno del bot: ${err.message}`);
    }
  }
  log.info('bot: turno terminado.');
}
