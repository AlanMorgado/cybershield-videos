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

/** Videos encontrados en out/AAAA-MM-DD/video_N.mp4 con su metadata (si existe). */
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

function networkPending(info, videoStatus) {
  if ([VIDEO_STATUS.DESCARTADO, VIDEO_STATUS.PUBLICADO, VIDEO_STATUS.OMITIDO].includes(videoStatus)) return false;
  if (!info) return true;
  const status = info.status;
  if ([NETWORK_STATUS.PUBLICADO, NETWORK_STATUS.PROGRAMADO, NETWORK_STATUS.OMITIDO, NETWORK_STATUS.DESCARTADO].includes(status)) return false;
  if (status === NETWORK_STATUS.NO_SUBIDO) return !info.plannedAt;
  return true;
}

/**
 * Inventario de videos pendientes de publicar (al menos una red pendiente).
 * Una red es pendiente si esta NO_SUBIDO sin plan, BORRADOR o ERROR.
 * Un video sin registro en state.json cuenta como NO_SUBIDO en todas sus redes.
 * El video del dia en curso generado por la sesion (con seriesId) no entra: lo maneja la sesion.
 */
export function buildInventory({ state, todayDateStr = null, includeDisk = true }) {
  const items = [];
  const entries = includeDisk ? scanOut() : [];
  if (!includeDisk) {
    for (const [dateStr, day] of Object.entries(state.days ?? {})) {
      for (const [key, record] of Object.entries(day.videos ?? {})) {
        if (!record) continue;
        const index = Number(key);
        entries.push({ dateStr, index, video: record.video, metadata: record.metadata ?? null, meta: record.meta ?? null });
      }
    }
  }
  entries.sort((a, b) => (a.dateStr === b.dateStr ? a.index - b.index : a.dateStr.localeCompare(b.dateStr)));
  for (const entry of entries) {
    if (entry.meta?.dryRun === true) continue; // salidas de prueba (--dry-run): no son videos reales
    const record = state.days?.[entry.dateStr]?.videos?.[String(entry.index)] ?? null;
    const inProgress = record?.seriesId && [VIDEO_STATUS.GENERADO, VIDEO_STATUS.PENDIENTE_APROBACION, VIDEO_STATUS.ERROR].includes(record.status);
    if (todayDateStr && entry.dateStr === todayDateStr && inProgress) continue;
    const status = record?.status ?? VIDEO_STATUS.GENERADO;
    const networks = record?.networks ?? emptyNetworks();
    const pendingNetworks = NETWORKS.filter((network) => networkPending(networks[network], status));
    if (!pendingNetworks.length) continue;
    const meta = entry.meta ?? null;
    items.push({
      dateStr: entry.dateStr,
      index: entry.index,
      video: record?.video ?? entry.video,
      metadataFile: record?.metadata ?? entry.metadata,
      meta,
      title: record?.title ?? meta?.title ?? `video_${entry.index}`,
      series: record?.series ?? meta?.series ?? meta?.theme ?? null,
      pillar: record?.pillar ?? meta?.pillar ?? meta?.service ?? null,
      status,
      createdAt: record?.generatedAt ?? meta?.generatedAt ?? null,
      previousFormat: isPreviousFormat(meta),
      networks,
      pendingNetworks,
    });
  }
  return items;
}

/** Crea el registro en state.json para un video del inventario que no lo tenia. */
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
      durationSeconds: item.meta?.durationSeconds ?? null,
      generatedAt: item.createdAt,
      regenerations: 0,
      networks: emptyNetworks(),
    };
  }
  const record = day.videos[String(item.index)];
  if (!record.networks) record.networks = emptyNetworks();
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
