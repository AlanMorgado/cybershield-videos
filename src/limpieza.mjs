import fs from 'node:fs';
import path from 'node:path';
import { abs } from './config.mjs';
import { createLogger } from './logger.mjs';
import { NETWORK_STATUS, NETWORKS, VIDEO_STATUS, readState, saveState } from './state.mjs';

const log = createLogger('limpieza');

function isPublished(video) {
  if (video?.status === VIDEO_STATUS.PUBLICADO) return true;
  const nets = Object.values(video.networks ?? {});
  return nets.length > 0 && nets.every((info) => info?.status === NETWORK_STATUS.PUBLICADO);
}

function emptyDiscardedNetworks(at) {
  return Object.fromEntries(
    NETWORKS.map((net) => [net, { status: NETWORK_STATUS.DESCARTADO, discardedAt: at }]),
  );
}

function titlesFromMetadata(dirPath) {
  const file = path.join(dirPath, 'metadata.json');
  const map = new Map();
  if (!fs.existsSync(file)) return map;
  try {
    const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(meta.videos)) {
      for (const item of meta.videos) if (item?.index) map.set(Number(item.index), item.title ?? null);
    } else if (meta?.index) {
      map.set(Number(meta.index), meta.title ?? null);
    }
  } catch {
    // metadata ilegible: se registra sin titulo.
  }
  return map;
}

/**
 * Marca como DESCARTADO todos los videos no publicados (los de state.json y los que
 * quedaron en out/ sin registro, como las muestras) y borra sus carpetas de out/.
 */
export async function runDescartar({ dryRun = false } = {}) {
  const state = readState();
  const now = new Date().toISOString();
  const outDir = abs('out');
  const marked = [];
  const added = [];
  const skipped = [];
  const dirsToDelete = [];
  const publishedDates = new Set();

  for (const [dateStr, day] of Object.entries(state.days ?? {})) {
    for (const [index, video] of Object.entries(day.videos ?? {})) {
      if (isPublished(video)) {
        skipped.push(`${dateStr} video_${index} (PUBLICADO)`);
        publishedDates.add(dateStr);
        continue;
      }
      if (!dryRun) {
        video.status = VIDEO_STATUS.DESCARTADO;
        video.discardedAt = now;
        video.discardReason = 'fase-0-rediseno';
        for (const info of Object.values(video.networks ?? {})) {
          if (info?.status === NETWORK_STATUS.PUBLICADO) continue;
          if (info?.postId) continue; // tiene post remoto: lo marca remotos.mjs al cancelarlo
          if (info) info.status = NETWORK_STATUS.DESCARTADO;
        }
      }
      marked.push(`${dateStr} video_${index} (${video.title ?? 'sin titulo'})`);
    }
  }

  if (fs.existsSync(outDir)) {
    const dirs = fs
      .readdirSync(outDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
      .map((entry) => entry.name)
      .sort();

    for (const dateStr of dirs) {
      const dirPath = path.join(outDir, dateStr);
      if (publishedDates.has(dateStr)) {
        skipped.push(`out/${dateStr} (contiene videos publicados)`);
        continue;
      }
      const titles = titlesFromMetadata(dirPath);
      state.days[dateStr] = state.days[dateStr] ?? { videos: {} };
      state.days[dateStr].videos = state.days[dateStr].videos ?? {};
      const files = fs.readdirSync(dirPath).filter((name) => /^video_\d+\.mp4$/.test(name));
      for (const file of files) {
        const index = Number(/^video_(\d+)\.mp4$/.exec(file)[1]);
        if (state.days[dateStr].videos[String(index)]) continue;
        const relMetadata = path.join('out', dateStr, 'metadata.json').replace(/\\/g, '/');
        if (!dryRun) {
          state.days[dateStr].videos[String(index)] = {
            index,
            status: VIDEO_STATUS.DESCARTADO,
            title: titles.get(index) ?? null,
            video: `out/${dateStr}/${file}`,
            metadata: fs.existsSync(path.join(dirPath, 'metadata.json')) ? relMetadata : null,
            discardedAt: now,
            discardReason: 'fase-0-muestra-sin-registro',
            networks: emptyDiscardedNetworks(now),
          };
        }
        added.push(`out/${dateStr}/${file} (sin registro en state.json)`);
      }
      dirsToDelete.push(dirPath);
    }
  }

  const summary = [...marked.map((m) => `DESCARTADO ${m}`), ...added.map((a) => `DESCARTADO ${a}`)];
  if (dryRun) {
    log.info(`[dry-run] se marcarian ${summary.length} videos como DESCARTADO:`);
    for (const line of summary) log.info(`  ${line}`);
    log.info(`[dry-run] se borrarian ${dirsToDelete.length} carpetas:`);
    for (const dir of dirsToDelete) log.info(`  ${path.relative(abs('.'), dir)}`);
    for (const line of skipped) log.info(`  omitido: ${line}`);
    return { marked: marked.length, added: added.length, dirs: dirsToDelete.length, dryRun: true };
  }

  saveState(state);
  let deleted = 0;
  for (const dir of dirsToDelete) {
    fs.rmSync(dir, { recursive: true, force: true });
    deleted += 1;
    log.info(`borrada ${path.relative(abs('.'), dir)}`);
  }
  for (const line of summary) log.info(`DESCARTADO ${line}`);
  for (const line of skipped) log.info(`omitido ${line}`);
  log.info(`listo: ${marked.length} en state.json, ${added.length} muestras registradas, ${deleted} carpetas borradas de out/.`);
  return { marked: marked.length, added: added.length, dirs: deleted, dryRun: false };
}
