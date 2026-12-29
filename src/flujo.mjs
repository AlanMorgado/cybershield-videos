import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from './config.mjs';
import { resolveDay } from './calendar.mjs';
import { dateInTz, dayKeyOfDateStr, minutesOfTime, resolveNow, timeOfMinutes, weekdayName } from './dates.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { suggestDescriptions, suggestTitles } from './edit.mjs';
import { createLogger } from './logger.mjs';
import { isCloud } from './osutil.mjs';
import { storyboardResumen } from './escenas/storyboard.mjs';
import { planLine, reportLines } from './lines.mjs';
import { handlePendingAction, pendingItems, sendAllPending, sendDailyPendingSummary, sendPendingItem } from './pendientes.mjs';
import { PUBLISH_MODE, publishNetworks } from './publish.mjs';
import { planApproval, publishTimeLabel } from './schedule.mjs';
import { refreshNetworkStatuses } from './status.mjs';
import { NETWORKS, NETWORK_STATUS, VIDEO_STATUS, getDay, readState, saveState } from './state.mjs';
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
    `Se publica a las ${publishTimeLabel(cfg)} en las 5 redes.`,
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
  const when = plan?.moved
    ? `El horario de hoy ya pasó; queda para ${weekdayName(plan.targetDate)} ${plan.targetDate} a las ${publishTimeLabel(cfg)} (hora de ${cfg.timezone}).`
    : `Se publica hoy a las ${publishTimeLabel(cfg)} en las 5 redes (hora de ${cfg.timezone}).`;
  return [
    `Aprobado: ${video.title}`,
    when,
    ...NETWORKS.map((network) => planLine(network, video.networks?.[network])),
    ...(draftNote ? ['', draftNote] : []),
    ...reportLines(report, dryRun),
  ].join('\n');
}

function deadlineOmitText(cfg) {
  return [
    `No aprobaste antes de las ${cfg.session.approval_deadline}: el video de hoy pasa a pendientes (no se publica solo).`,
    `Te mando los botones: Publicar ahora, Programar mañana ${publishTimeLabel(cfg)} o Descartar.`,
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

async function initOffset(ctx) {
  if (ctx.state.telegramOffset !== null && ctx.state.telegramOffset !== undefined) return;
  try {
    const updates = await getUpdates({ offset: undefined, timeoutSeconds: 0 });
    const last = (updates ?? []).reduce((max, u) => Math.max(max, u.update_id), -1);
    ctx.state.telegramOffset = last + 1;
    ctx.save();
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
    `Escenas distintas: ${sb.distintas ?? '?'} · genéricas: ${sb.genericas ?? 0}`,
  ];
  try {
    await sendMessage(ctx.chatId, lines.join('\n'));
  } catch (err) {
    log.warn(`no se pudo enviar el storyboard: ${err.message}`);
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

async function passToPending(ctx, cb, video, dateStr) {
  const { cfg } = ctx;
  const at = new Date().toISOString();
  video.status = VIDEO_STATUS.OMITIDO;
  video.decision = { action: 'deadline', at };
  for (const network of NETWORKS) {
    video.networks[network] = { status: NETWORK_STATUS.OMITIDO, reason: 'no aprobado a tiempo' };
  }
  ctx.save();
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  log.info(`sin aprobación a las ${cfg.session.approval_deadline}: el video pasa a pendientes.`);
  if (cb?.id) await answerCallback(cb.id, `Pasó la hora límite (${cfg.session.approval_deadline}): pasa a pendientes.`);
  await sendMessage(ctx.chatId, deadlineOmitText(cfg));
  const item = pendingItems(ctx).find((it) => it.dateStr === dateStr && it.index === INDEX);
  if (item) await sendPendingItem(ctx, item);
}

async function approveToday(ctx, cb, dateStr) {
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
  if (ctx.now.minutes >= minutesOfTime(cfg.session.approval_deadline)) {
    await passToPending(ctx, cb, video, dateStr);
    return;
  }
  const plan = planApproval(cfg, ctx.now);
  if (!plan) {
    await answerCallback(cb.id, 'No hay día de publicación disponible.', { alert: true });
    return;
  }
  await answerCallback(cb.id, 'Aprobado');
  const at = new Date().toISOString();
  video.status = VIDEO_STATUS.APROBADO;
  video.decision = { action: 'aprobar', at, targetDate: plan.targetDate };
  for (const [network, entry] of Object.entries(plan.plan)) {
    video.networks[network] = {
      status: NETWORK_STATUS.NO_SUBIDO,
      plannedAt: entry.at,
      plannedDate: entry.dateStr,
      plannedTime: entry.time,
      moved: plan.moved,
    };
  }
  if (plan.moved) getDay(ctx.state, plan.targetDate).reserved = { sourceDate: dateStr, sourceIndex: INDEX, createdAt: at };
  ctx.save();
  await clearKeys(ctx, [video.approval?.messageId, ...(video.approval?.reminderMessageIds ?? [])]);
  log.info(`video APROBADO; se programa ${plan.targetDate} ${publishTimeLabel(cfg)} en las 5 redes${plan.moved ? ' (siguiente día de publicación)' : ''}.`);
  let report = null;
  try {
    const meta = metadataOfVideo(video);
    if (!meta) throw new Error('Falta la metadata del video para publicar.');
    if (!ctx.dryRun) await ensureVideoFile(video, log);
    report = await publishNetworks({
      cfg,
      state: ctx.state,
      save: () => ctx.save(),
      video,
      meta,
      dateStr,
      index: INDEX,
      dryRun: ctx.dryRun,
      log,
    });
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
  await sendMessage(ctx.chatId, `Regenerando el video (${attempt}/${max}). Guion, voz y render; puede tardar varios minutos.`);
  try {
    const { runGenerate } = await import('./generate.mjs');
    const simulated = ctx.now.simulated ? `${ctx.now.dateStr} ${ctx.now.timeStr}` : null;
    const meta = await runGenerate({ dryRun: ctx.dryRun, fechaSimulada: simulated, forceRegenerate: true, stateFile: ctx.stateFile });
    if (!meta) throw new Error('No se generó el video.');
    ctx.state = readState(ctx.stateFile);
    const fresh = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (!fresh) throw new Error('No se encontró el video regenerado en el estado.');
    fresh.regenerations = attempt;
    ctx.save();
    await sendApproval(ctx, meta);
  } catch (err) {
    const current = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (current) {
      current.status = VIDEO_STATUS.ERROR;
      current.error = err.message;
      ctx.save();
    }
    log.error(`regeneración falló: ${err.message}`);
    await sendMessage(ctx.chatId, `La regeneración falló: ${err.message}\nEl video queda en ERROR; puedes rechazarlo.`);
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
  await sendMessage(ctx.chatId, `Cambiando la música a "${track.title ?? track.file}" y regenerando la vista previa (unos minutos)...`);
  try {
    const { runGenerate } = await import('./generate.mjs');
    const simulated = ctx.now.simulated ? `${ctx.now.dateStr} ${ctx.now.timeStr}` : null;
    const freshMeta = await runGenerate({
      dryRun: ctx.dryRun,
      fechaSimulada: simulated,
      forceRegenerate: true,
      stateFile: ctx.stateFile,
      musicOverride: track.file,
    });
    if (!freshMeta) throw new Error('No se generó el video.');
    ctx.state = readState(ctx.stateFile);
    const fresh = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (!fresh) throw new Error('No se encontró el video regenerado en el estado.');
    delete fresh.edit;
    ctx.save();
    await sendApproval(ctx, freshMeta);
  } catch (err) {
    const current = ctx.state.days?.[dateStr]?.videos?.[String(INDEX)];
    if (current) {
      current.status = VIDEO_STATUS.ERROR;
      current.error = err.message;
      ctx.save();
    }
    log.error(`cambio de música falló: ${err.message}`);
    await sendMessage(ctx.chatId, `No se pudo cambiar la música: ${err.message}\nEl video queda en ERROR; puedes rechazarlo.`);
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
  lines.push('', `Hora de publicación: ${publishTimeLabel(cfg)} en las 5 redes. Aprobación hasta las ${cfg.session.approval_deadline}.`);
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
  const { cfg, now } = ctx;
  const video = ctx.state.days?.[now.dateStr]?.videos?.[String(INDEX)];
  if (!video || video.status !== VIDEO_STATUS.PENDIENTE_APROBACION) return;
  if (now.minutes >= minutesOfTime(cfg.session.approval_deadline)) {
    await passToPending(ctx, null, video, now.dateStr);
  }
}

export async function runGenerar({ dryRun = false, fechaSimulada = null, forzar = false } = {}) {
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
    await initOffset(ctx);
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
  const meta = await runGenerate({ dryRun, fechaSimulada, stateFile, forceRegenerate: Boolean(forzar) });
  if (!meta) {
    log.info('no se generó video.');
    return null;
  }
  if (dryRun) {
    log.info('[dry-run] sin Telegram ni cambios de estado.');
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
  await initOffset(ctx);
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
  await checkDeadline(ctx);
  if (!dryRun) {
    try {
      await sendDailyPendingSummary(ctx);
    } catch (err) {
      log.warn(`resumen diario de pendientes: ${err.message}`);
    }
  }
  ctx.save();
}
