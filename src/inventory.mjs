import fs from 'node:fs';
import path from 'node:path';
import { abs } from './config.mjs';
import { NETWORKS, NETWORK_STATUS, VIDEO_STATUS, emptyNetworks } from './state.mjs';

const DATE_DIR = /^\d{4}-\d{2}-\d{2}$/;
const VIDEO_FILE = /^video_(\d+)\.mp4$/;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Videos encontrados en out/AAAA-MM-DD/video_N.mp4 con su metadata (si existe). Solo en local. */
export function scanOut() {
  const outRoot = abs('out');
  if (!fs.existsSync(outRoot)) return [];
  const found = [];
  const dates = fs
    .readdirSync(outRoot)
    .filter((name) => DATE_DIR.test(name) && fs.statSync(path.join(outRoot, name)).isDirectory())
    .sort();
  for (const dateStr of dates) {
    const dir = path.join(outRoot, dateStr);
    for (const name of fs.readdirSync(dir).sort()) {
      const match = VIDEO_FILE.exec(name);
      if (!match) continue;
      const index = Number(match[1]);
      const metadataFile = path.join(dir, `video_${index}.json`);
      found.push({
        dateStr,
        index,
        video: `out/${dateStr}/${name}`,
        metadata: fs.existsSync(metadataFile) ? `out/${dateStr}/video_${index}.json` : null,
        meta: fs.existsSync(metadataFile) ? readJson(metadataFile) : null,
      });
    }
  }
  return found;
}

/** Un video es "formato anterior" si no tiene el audio de marca registrado en su metadata. */
export function isPreviousFormat(meta) {
  return !meta?.audio?.music?.file;
}

export function providerLabel(provider) {
  if (provider === 'buffer') return 'Buffer';
  if (provider === 'zernio') return 'Zernio';
  return 'el panel';
}

/**
 * Motivo por el que una red sigue pendiente (null si ya quedo resuelta).
 * Pendiente = sin subir, borrador, error, omitido por no aprobar a tiempo, o programado que no salio.
 */
export function networkPendingReason(network, info, { nowMs, overdueMinutes }) {
  if (!info) return 'sin subir';
  switch (info.status) {
    case NETWORK_STATUS.PUBLICADO:
    case NETWORK_STATUS.DESCARTADO:
      return null;
    case NETWORK_STATUS.ERROR:
      return `error: ${info.error ?? 'fallo al publicar'}`;
    case NETWORK_STATUS.BORRADOR:
      return `borrador en ${providerLabel(info.provider)} sin publicar`;
    case NETWORK_STATUS.OMITIDO:
      return 'no aprobado a tiempo';
    case NETWORK_STATUS.PROGRAMADO: {
      const at = Date.parse(info.plannedAt ?? '');
      if (Number.isFinite(at) && at + overdueMinutes * 60000 < nowMs) {
        return `programado ${info.plannedDate ?? ''} ${info.plannedTime ?? ''} y no salio`.replace(/\s+/g, ' ');
      }
      return null;
    }
    case NETWORK_STATUS.NO_SUBIDO:
    default: {
      // Autorizado y programado a futuro: no es pendiente todavia (ni su aviso).
      const at = Date.parse(info.plannedAt ?? '');
      if (Number.isFinite(at) && at + overdueMinutes * 60000 > nowMs) return null;
      return 'sin subir';
    }
  }
}

/**
 * Inventario de videos pendientes (al menos una red pendiente).
 * No entran los DESCARTADO ni el video del dia que aun espera aprobacion dentro de la ventana.
 */
export function buildPendingItems({ cfg, state, now, entries: extraEntries = [] }) {
  const overdueMinutes = Number(cfg.pendientes?.overdue_minutes ?? 15);
  const nowMs = now?.ms ?? Date.now();
  const entries = [];
  for (const [dateStr, day] of Object.entries(state.days ?? {})) {
    for (const [key, record] of Object.entries(day.videos ?? {})) {
      if (!record) continue;
      entries.push({ dateStr, index: Number(key), record });
    }
  }
  for (const extra of extraEntries) {
    if (entries.some((e) => e.dateStr === extra.dateStr && e.index === extra.index)) continue;
    entries.push({ dateStr: extra.dateStr, index: extra.index, record: null, fallback: extra });
  }
  entries.sort((a, b) => (a.dateStr === b.dateStr ? a.index - b.index : a.dateStr.localeCompare(b.dateStr)));

  const items = [];
  for (const entry of entries) {
    const record = entry.record ?? null;
    const status = record?.status ?? VIDEO_STATUS.GENERADO;
    if (status === VIDEO_STATUS.DESCARTADO) continue;
    const meta = record?.meta ?? entry.fallback?.meta ?? null;
    if (meta?.dryRun === true) continue;
    const networks = record?.networks ?? entry.fallback?.networks ?? emptyNetworks();
    if (status === VIDEO_STATUS.PENDIENTE_APROBACION && entry.dateStr === now?.dateStr) continue;
    const pendientes = NETWORKS.map((network) => ({
      network,
      reason: networkPendingReason(network, networks[network], { nowMs, overdueMinutes }),
    })).filter((p) => p.reason);
    if (!pendientes.length) continue;
    items.push({
      dateStr: entry.dateStr,
      index: entry.index,
      video: record?.video ?? entry.fallback?.video ?? `out/${entry.dateStr}/video_${entry.index}.mp4`,
      metadataFile: record?.metadata ?? entry.fallback?.metadata ?? null,
      meta,
      title: record?.title ?? meta?.title ?? `video_${entry.index}`,
      series: record?.series ?? meta?.series ?? meta?.theme ?? null,
      pillar: record?.pillar ?? meta?.pillar ?? meta?.service ?? null,
      status,
      createdAt: record?.generatedAt ?? meta?.generatedAt ?? null,
      previousFormat: isPreviousFormat(meta),
      networks,
      fileId: record?.fileId ?? record?.approval?.fileId ?? null,
      pendientes,
      pendingNetworks: pendientes.map((p) => p.network),
    });
  }
  return items;
}

/** Crea el registro en state.json para un video pendiente que no lo tenia. */
export function ensureRecord(state, item) {
  if (!state.days[item.dateStr]) state.days[item.dateStr] = { videos: {} };
  const day = state.days[item.dateStr];
  if (!day.videos[String(item.index)]) {
    day.videos[String(item.index)] = {
      index: item.index,
      status: VIDEO_STATUS.GENERADO,
      title: item.title,
      video: item.video,
      metadata: item.metadataFile,
      meta: item.meta ?? null,
      durationSeconds: item.meta?.durationSeconds ?? null,
      generatedAt: item.createdAt,
      regenerations: 0,
      networks: emptyNetworks(),
    };
  }
  const record = day.videos[String(item.index)];
  if (!record.networks) record.networks = emptyNetworks();
  if (!record.meta && item.meta) record.meta = item.meta;
  return record;
}

/** Un dia esta ocupado si tiene reserva o un video vigente del formato nuevo. */
export function isDayBusy(state, dateStr) {
  const day = state.days?.[dateStr];
  if (day?.reserved) return true;
  return Object.values(day?.videos ?? {}).some(
    (record) => record.seriesId && ![VIDEO_STATUS.DESCARTADO, VIDEO_STATUS.OMITIDO].includes(record.status),
  );
}

export function formatCreatedAt(iso, tz) {
  if (!iso) return 'fecha desconocida';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'fecha desconocida';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(date)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
