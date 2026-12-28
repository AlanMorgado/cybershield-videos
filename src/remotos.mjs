import { loadConfig } from './config.mjs';
import { createLogger } from './logger.mjs';
import * as buffer from './buffer.mjs';
import * as zernio from './zernio.mjs';
import { NETWORK_STATUS, readState, saveState } from './state.mjs';
import { answerCallback, clearKeyboard, getUpdates, inlineKeyboard, ownerChatId, sendMessage } from './telegram.mjs';

const log = createLogger('remotos');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const BUFFER_LABEL = {
  draft: 'BORRADOR',
  needs_approval: 'BORRADOR',
  scheduled: 'PROGRAMADO',
  sending: 'PROGRAMANDO',
};

const ZERNIO_PENDING = new Set(['draft', 'pending_approval', 'scheduled', 'queued', 'pending', 'publishing', 'processing']);

function formatDate(iso, timeZone) {
  if (!iso) return 'sin fecha';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'sin fecha';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

function snippet(text, max = 70) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Busca en state.json el video/red al que pertenece un post remoto. */
function findRef(state, provider, postId) {
  for (const [dateStr, day] of Object.entries(state.days ?? {})) {
    for (const [index, video] of Object.entries(day.videos ?? {})) {
      for (const [network, info] of Object.entries(video.networks ?? {})) {
        if (info?.provider === provider && info?.postId === postId) return { dateStr, index, network };
      }
    }
  }
  return null;
}

function bufferNetwork(state, channelId, cfg) {
  const channels = state.publishChannels?.buffer?.channels ?? {};
  const hit = Object.entries(channels).find(([, ch]) => ch?.id === channelId);
  if (hit) return hit[0];
  const services = cfg.publish?.buffer?.services ?? {};
  return Object.keys(services).find((net) => channels[net]?.id === channelId) ?? channelId ?? 'canal';
}

async function inventarioBuffer(cfg, state) {
  const ctx = await buffer.ensureContext(cfg, state);
  const posts = await buffer.listPosts(ctx.organizationId);
  return posts
    .filter((post) => BUFFER_LABEL[String(post?.status ?? '')])
    .map((post) => ({
      provider: 'buffer',
      id: post.id,
      network: bufferNetwork(state, post.channelId, cfg),
      status: BUFFER_LABEL[post.status],
      dueAt: post.dueAt ?? null,
      title: snippet(post.text ?? '', 70),
    }));
}

async function inventarioZernio() {
  const posts = await zernio.listPosts({ limit: 100 });
  const rows = [];
  for (const post of posts) {
    const raw = String(post?.status ?? '');
    const legs = Array.isArray(post?.platforms) ? post.platforms : [];
    const legsPending = legs.length ? legs.some((leg) => ZERNIO_PENDING.has(String(leg?.status ?? ''))) : false;
    if (raw === 'published') continue;
    if (!ZERNIO_PENDING.has(raw) && !legsPending) continue;
    const leg = legs[0] ?? {};
    rows.push({
      provider: 'zernio',
      id: post.id,
      network: leg.platform ?? 'zernio',
      status: raw === 'draft' || raw === 'pending_approval' ? 'BORRADOR' : 'PROGRAMADO',
      dueAt: post.scheduledFor ?? null,
      title: snippet(post.title ?? post.content ?? '', 70),
    });
  }
  return rows;
}

function buildMessage(items, timeZone, notes) {
  if (!items.length) {
    const extra = notes.length ? `\n\nAvisos:\n${notes.join('\n')}` : '';
    return `Revisión de Buffer y Zernio: no hay publicaciones programadas ni borradores.${extra}`;
  }
  const lines = [
    `Revisión de Buffer y Zernio: ${items.length} publicación(es) pendientes (programadas o borradores).`,
    '',
  ];
  const shown = items.slice(0, 25);
  for (const item of shown) {
    lines.push(`${item.token}) ${item.provider} · ${item.network} · ${item.status} · ${formatDate(item.dueAt, timeZone)}`);
    if (item.title) lines.push(`   «${item.title}»`);
    lines.push(`   id ${item.id}`);
  }
  if (items.length > shown.length) lines.push(`… y ${items.length - shown.length} más (no se listan aquí).`);
  lines.push('');
  lines.push('Toca una para cancelarla. Solo se cancela lo que confirmes con el botón.');
  if (notes.length) lines.push(`Avisos: ${notes.join(' | ')}`);
  return lines.join('\n');
}

function buildKeyboard(items) {
  const rows = items.slice(0, 25).map((item) => [
    { text: `Cancelar #${item.token} · ${item.network} · ${item.status}`, data: `rc|${item.token}` },
  ]);
  rows.push([{ text: 'No cancelar nada', data: 'rc|none' }]);
  return inlineKeyboard(rows);
}

function markStateDescartado(state, item) {
  const ref = item.ref ?? findRef(state, item.provider, item.id);
  if (!ref) return;
  const info = state.days?.[ref.dateStr]?.videos?.[ref.index]?.networks?.[ref.network];
  if (!info) return;
  info.status = NETWORK_STATUS.DESCARTADO;
  info.cancelledAt = new Date().toISOString();
}

/** Escucha los botones de Telegram y cancela solo los posts confirmados. */
async function escucharConfirmaciones({ state, timeoutMinutes }) {
  const chatId = ownerChatId();
  const cleanup = state.remoteCleanup;
  let offset = state.telegramOffset ?? null;
  const deadline = Date.now() + timeoutMinutes * 60000;

  while (Date.now() < deadline) {
    const pendientes = cleanup.items.filter((it) => !it.cancelledAt && !it.skipped);
    if (!pendientes.length) break;
    let updates;
    try {
      updates = await getUpdates({ offset, timeoutSeconds: 20 });
    } catch (err) {
      log.warn(`getUpdates: ${err.message}`);
      await sleep(4000);
      continue;
    }
    for (const update of updates ?? []) {
      offset = update.update_id + 1;
      state.telegramOffset = offset;
      saveState(state);
      const cb = update.callback_query;
      if (!cb) continue;
      if (String(cb.message?.chat?.id ?? '') !== String(chatId)) {
        await answerCallback(cb.id, 'Este bot es privado.');
        continue;
      }
      const [action, token] = String(cb.data ?? '').split('|');
      if (action !== 'rc') {
        await answerCallback(cb.id, 'Opción no reconocida.');
        continue;
      }
      if (token === 'none') {
        await answerCallback(cb.id, 'No se cancela nada.');
        if (cleanup.messageId) await clearKeyboard(chatId, cleanup.messageId);
        for (const it of cleanup.items) if (!it.cancelledAt) it.skipped = true;
        cleanup.closedAt = new Date().toISOString();
        saveState(state);
        await sendMessage(chatId, 'Listo: no cancelé nada. Buffer y Zernio quedan igual.');
        return { cancelled: 0, skipped: true };
      }
      const item = cleanup.items.find((it) => it.token === token);
      if (!item || item.cancelledAt || item.skipped) {
        await answerCallback(cb.id, 'Ese botón ya no aplica.');
        continue;
      }
      try {
        if (item.provider === 'buffer') await buffer.deletePost(item.id);
        else await zernio.deletePost(item.id);
        item.cancelledAt = new Date().toISOString();
        markStateDescartado(state, item);
        saveState(state);
        await answerCallback(cb.id, `Cancelada #${item.token}`);
        log.info(`cancelada ${item.provider} ${item.network} ${item.id}`);
        await sendMessage(chatId, `Cancelada #${item.token}: ${item.provider} · ${item.network} · ${item.id}\n(${item.title || 'sin título'})`);
      } catch (err) {
        item.error = err.message;
        saveState(state);
        await answerCallback(cb.id, `No se pudo cancelar: ${err.message}`.slice(0, 200), { alert: true });
        log.error(`no se pudo cancelar ${item.provider} ${item.id}: ${err.message}`);
      }
      const quedan = cleanup.items.filter((it) => !it.cancelledAt && !it.skipped);
      if (!quedan.length) {
        if (cleanup.messageId) await clearKeyboard(chatId, cleanup.messageId).catch(() => {});
        cleanup.closedAt = new Date().toISOString();
        saveState(state);
        return { cancelled: cleanup.items.filter((it) => it.cancelledAt).length, skipped: false };
      }
    }
  }
  const quedan = cleanup.items.filter((it) => !it.cancelledAt && !it.skipped);
  if (quedan.length) {
    await sendMessage(
      chatId,
      `La ventana de ${timeoutMinutes} min terminó. Quedan ${quedan.length} sin cancelar; corre "node src/cli.mjs remotos --timeout-min 30" para seguir escuchando.`,
    );
  }
  return { cancelled: cleanup.items.filter((it) => it.cancelledAt).length, pending: quedan.length };
}

/**
 * Lista lo que hay en Buffer y Zernio (programadas y borradores), lo manda a Telegram
 * con un botón por publicación y, si no se pide solo enviar, espera la confirmación.
 */
export async function runRemotos({ timeoutMinutes = 15, soloEnviar = false, escuchar = false } = {}) {
  const cfg = loadConfig();
  const state = readState();
  const chatId = ownerChatId();
  if (escuchar) {
    const items = state.remoteCleanup?.items ?? [];
    const pendientes = items.filter((it) => !it.cancelledAt && !it.skipped);
    if (!pendientes.length) {
      log.info('No hay confirmaciones pendientes de la última lista remota.');
      return { items: 0, listening: false };
    }
    log.info(`escuchando ${pendientes.length} publicación(es) pendientes (${timeoutMinutes} min)...`);
    return escucharConfirmaciones({ state, timeoutMinutes });
  }
  const notes = [];

  let bufferRows = [];
  let zernioRows = [];
  try {
    bufferRows = await inventarioBuffer(cfg, state);
  } catch (err) {
    notes.push(`Buffer no respondió: ${err.message}`);
    log.warn(`Buffer: ${err.message}`);
  }
  try {
    zernioRows = await inventarioZernio();
  } catch (err) {
    notes.push(`Zernio no respondió: ${err.message}`);
    log.warn(`Zernio: ${err.message}`);
  }

  const items = [...bufferRows, ...zernioRows].map((row, i) => ({
    token: String(i + 1),
    ...row,
    ref: findRef(state, row.provider, row.id),
  }));

  state.remoteCleanup = {
    createdAt: new Date().toISOString(),
    items: items.map((it) => ({ ...it, cancelledAt: null, skipped: false })),
    messageId: null,
    closedAt: null,
  };
  saveState(state);

  log.info(`inventario remoto: ${bufferRows.length} en Buffer, ${zernioRows.length} en Zernio.`);
  const text = buildMessage(items, cfg.timezone, notes);
  const keyboard = items.length ? buildKeyboard(items) : null;
  const msg = await sendMessage(chatId, text, { keyboard });
  state.remoteCleanup.messageId = msg?.message_id ?? null;
  saveState(state);

  if (!items.length || soloEnviar) return { items: items.length, listening: false };
  log.info(`esperando confirmación en Telegram (${timeoutMinutes} min)...`);
  return escucharConfirmaciones({ state, timeoutMinutes });
}
