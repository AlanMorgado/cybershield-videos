import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { abs, env, loadConfig } from './config.mjs';
import { findFfmpeg } from './audio/mix.mjs';
import { dateInTz } from './dates.mjs';
import { createLogger } from './logger.mjs';
import { pythonBin } from './osutil.mjs';
import { probeMedia } from './render.mjs';

const log = createLogger('stock');

export function stockCfg(cfg) {
  return cfg.stock ?? {};
}

function manifestPath(cfg) {
  return abs(stockCfg(cfg).manifest ?? 'stock/manifest.json');
}

export function loadManifest(cfg) {
  const file = manifestPath(cfg);
  if (!fs.existsSync(file)) return { version: 1, clips: [], lastSeedDate: null, lastRenewMonth: null, renewDue: 0 };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data.clips)) data.clips = [];
    return data;
  } catch {
    return { version: 1, clips: [], lastSeedDate: null, lastRenewMonth: null, renewDue: 0 };
  }
}

export function saveManifest(cfg, manifest) {
  const file = manifestPath(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  manifest.updatedAt = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
}

function cacheRoot(cfg) {
  return abs(stockCfg(cfg).cache_dir ?? 'tools/stock-cache');
}

export function clipPaths(cfg, id) {
  const dir = path.join(cacheRoot(cfg), 'clips');
  return { clip: path.join(dir, `${id}.mp4`), bg: path.join(dir, `${id}.bg.mp4`) };
}

/** Semilla estable (misma fecha = misma variacion; distinta fecha = distinto encuadre y color). */
export function seedOf(text) {
  return crypto.createHash('sha1').update(String(text)).digest().readUInt32BE(0);
}

export function rand01(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function sha1(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 16);
}

async function fetchJson(url, headers = {}, label = 'API') {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(25000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${text.slice(0, 160)}`);
  return JSON.parse(text);
}

function todayStr(cfg) {
  return dateInTz(new Date(), cfg.timezone ?? 'America/Mexico_City');
}

function inRange(cfg, seconds) {
  const s = stockCfg(cfg);
  const min = Number(s.min_seconds ?? 5);
  const max = Number(s.max_seconds ?? 12);
  return Number.isFinite(seconds) && seconds >= min && seconds <= max;
}

/** Consulta en ingles para cada palabra clave (los bancos buscan mejor en ingles). */
function queryFor(cfg, keyword) {
  const map = stockCfg(cfg).query_map ?? {};
  return map[keyword] ?? keyword;
}

/** Titulo o etiquetas con personas, rostros o texto/logos de terceros: se rechaza el clip. */
function blocked(cfg, text) {
  const list = new Set((stockCfg(cfg).blocklist ?? []).map((w) => String(w).toLowerCase()));
  const words = String(text ?? '')
    .toLowerCase()
    .split(/[^a-záéíóúñü0-9]+/i)
    .filter(Boolean);
  return words.some((w) => list.has(w));
}

/** Cache de respuestas por 24 h (Pixabay lo exige en sus terminos). */
function cachedResponse(cfg, name, key, produce) {
  const dir = path.join(cacheRoot(cfg), 'api');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}-${sha1(key)}.json`);
  const hours = Number(stockCfg(cfg).cache_hours ?? 24);
  if (fs.existsSync(file)) {
    const age = Date.now() - fs.statSync(file).mtimeMs;
    if (age < hours * 3600000) return JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  return produce(file);
}

/** Busca videos en Pixabay (solo stock; respuesta en cache 24 h). */
async function searchPixabay(cfg, keyword) {
  const s = stockCfg(cfg).sources?.pixabay ?? {};
  const key = env('PIXABAY_API_KEY');
  if (!s.enabled || !key) return [];
  const query = queryFor(cfg, keyword);
  const url = `${s.api}?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&video_type=film&safesearch=true&per_page=20&lang=en`;
  const data = await cachedResponse(cfg, 'pixabay', url, async (file) => {
    const json = await fetchJson(url, {}, 'Pixabay');
    fs.writeFileSync(file, JSON.stringify(json), 'utf8');
    return json;
  });
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return hits
    .filter((hit) => inRange(cfg, Number(hit.duration)))
    .filter((hit) => !blocked(cfg, hit.tags ?? ''))
    .map((hit) => {
      const v = hit.videos?.large?.url || hit.videos?.medium?.url || null;
      return {
        id: `pixabay-${hit.id}`,
        source: 'pixabay',
        sourceId: String(hit.id),
        title: String(hit.tags ?? '').slice(0, 120),
        pageUrl: hit.pageURL ?? null,
        downloadUrl: v,
        author: hit.user ?? '',
        license: s.license,
        licenseUrl: s.license_url,
        keywords: [keyword],
        durationSeconds: Number(hit.duration),
      };
    })
    .filter((item) => item.downloadUrl);
}

/** Busca videos en Coverr (solo stock: nunca IA ni premium; nivel Demo). */
async function searchCoverr(cfg, keyword) {
  const s = stockCfg(cfg).sources?.coverr ?? {};
  const key = env('COVERR_API_KEY');
  if (!s.enabled || !key) return [];
  const filters = [];
  if (s.exclude_ai) filters.push('is_ai_generated:false');
  if (s.exclude_premium) filters.push('is_premium:false');
  const build = (vertical) => {
    const f = [...filters];
    if (vertical && s.vertical) f.push('is_vertical:true');
    const qs = new URLSearchParams({ query: queryFor(cfg, keyword), urls: 'true', page_size: '20' });
    if (f.length) qs.set('filter', f.join(','));
    return `${s.api}?${qs}`;
  };
  const call = async (url) => {
    try {
      return await fetchJson(url, { Authorization: `Bearer ${key}` }, 'Coverr');
    } catch (err) {
      if (!/HTTP 401/.test(err.message)) throw err;
      return fetchJson(url, { 'X-API-Key': key }, 'Coverr');
    }
  };
  const data = await cachedResponse(cfg, 'coverr', build(true), async (file) => {
    let json = await call(build(true));
    if (!Array.isArray(json?.hits) || !json.hits.length) json = await call(build(false));
    fs.writeFileSync(file, JSON.stringify(json), 'utf8');
    return json;
  });
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return hits
    .filter((hit) => hit.is_ai_generated !== true && hit.is_premium !== true)
    .filter((hit) => inRange(cfg, Number(hit.duration)))
    .filter((hit) => !blocked(cfg, `${hit.title ?? ''} ${Array.isArray(hit.tags) ? hit.tags.join(' ') : ''}`))
    .filter((hit) => hit?.urls?.mp4 || hit?.urls?.mp4_download)
    .map((hit) => ({
      id: `coverr-${hit.id}`,
      source: 'coverr',
      sourceId: String(hit.id),
      title: String(hit.title ?? '').slice(0, 120),
      pageUrl: `https://coverr.co/videos/${hit.id}`,
      downloadUrl: hit.urls?.mp4_download ?? hit.urls?.mp4,
      author: hit.author?.name ?? (typeof hit.author === 'string' ? hit.author : '') ?? '',
      license: s.license,
      licenseUrl: s.license_url,
      keywords: [keyword],
      durationSeconds: Number(hit.duration),
    }));
}

async function download(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000), headers: { 'User-Agent': 'cybershield-videos/1.0' } });
  if (!res.ok) throw new Error(`descarga HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  return dest;
}

/** ffmpeg completo: el del sistema (o FFMPEG_PATH); el de Remotion es una build recortada. */
function stockFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  const probe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (probe.status === 0) return 'ffmpeg';
  return findFfmpeg();
}

function ffmpeg(args) {
  const res = spawnSync(stockFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (res.status !== 0) throw new Error(`ffmpeg: ${(res.stderr || '').trim().split('\n').slice(-2).join(' ') || 'sin detalle'}`);
}

/** Convierte a 1080x1920 H.264 (<= max_megabytes) y crea el fondo pequeno desenfocado (barato de decodificar). */
export function convertClip(cfg, src, clipPath, bgPath) {
  const s = stockCfg(cfg);
  const maxSeconds = String(Number(s.max_seconds ?? 12));
  const maxBytes = Number(s.max_megabytes ?? 4) * 1024 * 1024;
  fs.mkdirSync(path.dirname(clipPath), { recursive: true });
  const base = ['-t', maxSeconds, '-an', '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  let crf = 26;
  for (let i = 0; i < 4; i += 1) {
    ffmpeg(['-i', src, ...base, '-crf', String(crf), clipPath]);
    if (fs.statSync(clipPath).size <= maxBytes) break;
    crf += 4;
  }
  ffmpeg(['-i', clipPath, '-vf', 'scale=270:480,gblur=sigma=6', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', bgPath]);
  return fs.statSync(clipPath).size;
}

/** true si OpenCV detecta algun rostro; null si no se pudo revisar. */
export function hasFaces(cfg, clipPath) {
  const s = stockCfg(cfg).faces ?? {};
  if (s.enabled === false) return false;
  const samples = Number(s.samples ?? 5);
  const res = spawnSync(pythonBin(), ['src/stock_faces.py', clipPath, String(samples)], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
  if (res.status !== 0) {
    log.warn(`revision de rostros no disponible: ${(res.stderr || res.stdout || '').trim().split('\n').pop() || 'sin detalle'}`);
    return null;
  }
  try {
    const data = JSON.parse(res.stdout.trim().split('\n').pop());
    return data.ok ? Number(data.faces) > 0 : null;
  } catch {
    return null;
  }
}

/** Descarga, convierte y revisa rostros. Devuelve { ok, motivo?, meta? }. */
async function prepareCandidate(cfg, cand) {
  const { clip, bg } = clipPaths(cfg, cand.id);
  if (!fs.existsSync(clip) || !fs.existsSync(bg)) {
    const tmp = path.join(cacheRoot(cfg), 'tmp', `${cand.id}.src`);
    await download(cand.downloadUrl, tmp);
    convertClip(cfg, tmp, clip, bg);
    fs.rmSync(tmp, { force: true });
  }
  if (hasFaces(cfg, clip) === true) return { ok: false, motivo: 'rostro detectado' };
  const info = await probeMedia(clip);
  return {
    ok: true,
    meta: {
      ...cand,
      durationSeconds: Number((info.durationSeconds ?? cand.durationSeconds ?? 0).toFixed(2)),
      width: info.width ?? 1080,
      height: info.height ?? 1920,
      bytes: fs.statSync(clip).size,
    },
  };
}

function keywordOrder(cfg, manifest) {
  const counts = {};
  for (const clip of manifest.clips) for (const k of clip.keywords ?? []) counts[k] = (counts[k] ?? 0) + 1;
  return [...(stockCfg(cfg).keywords ?? [])].sort((a, b) => (counts[a] ?? 0) - (counts[b] ?? 0));
}

/** Llena la biblioteca: hasta per_run clips por ejecucion (una ejecucion al dia). */
export async function seedStock({ cfg, dryRun = false, maxClips = null } = {}) {
  const s = stockCfg(cfg);
  const manifest = loadManifest(cfg);
  const today = todayStr(cfg);
  if (manifest.lastSeedDate === today && !dryRun) {
    log.info(`stock: ya se corrio hoy (${today}); una ejecucion al dia.`);
    return { added: 0, total: manifest.clips.length, skipped: 'ya-se-corrio-hoy' };
  }
  const month = today.slice(0, 7);
  if (manifest.lastRenewMonth !== month) {
    manifest.lastRenewMonth = month;
    manifest.renewDue = Number(s.renew_per_month ?? 4);
  }
  const cap = Number(s.target_max ?? 32);
  if (manifest.clips.length >= cap && manifest.renewDue > 0) {
    const viejos = [...manifest.clips].sort((a, b) => String(a.addedAt ?? '').localeCompare(String(b.addedAt ?? ''))).slice(0, manifest.renewDue);
    const ids = new Set(viejos.map((c) => c.id));
    manifest.clips = manifest.clips.filter((c) => !ids.has(c.id));
    manifest.renewDue = Math.max(0, manifest.renewDue - ids.size);
    log.info(`stock: renovacion mensual; se quitaron ${ids.size} clips viejos del manifiesto.`);
  }
  const perRun = Number(s.per_run ?? 8);
  const wanted = Math.min(perRun, maxClips ?? perRun, cap - manifest.clips.length);
  if (wanted <= 0) {
    log.info(`stock: biblioteca llena (${manifest.clips.length}/${cap}).`);
    return { added: 0, total: manifest.clips.length };
  }
  const perSource = Number(s.per_source_per_run ?? 4);
  const have = new Set(manifest.clips.map((c) => c.id));
  const keywords = keywordOrder(cfg, manifest);
  const results = { added: 0, rejected: [], errors: [] };
  for (const source of ['pixabay', 'coverr']) {
    const quota = Math.min(perSource, wanted - results.added);
    if (quota <= 0) break;
    let added = 0;
    for (const keyword of keywords) {
      if (added >= quota) break;
      let candidates = [];
      try {
        candidates = source === 'pixabay' ? await searchPixabay(cfg, keyword) : await searchCoverr(cfg, keyword);
      } catch (err) {
        results.errors.push(`${source}: ${err.message}`);
        log.warn(`stock ${source} (${keyword}): ${err.message}`);
        break;
      }
      for (const cand of candidates.filter((c) => !have.has(c.id)).slice(0, 4)) {
        if (added >= quota) break;
        try {
          const prep = await prepareCandidate(cfg, cand);
          if (!prep.ok) {
            results.rejected.push(`${cand.id}: ${prep.motivo}`);
            log.info(`stock ${cand.id} rechazado: ${prep.motivo}`);
            continue;
          }
          if (dryRun) {
            log.info(`[dry-run] se agregaria ${cand.id} (${keyword}, ${prep.meta.durationSeconds} s)`);
          } else {
            manifest.clips.push({ ...prep.meta, addedAt: new Date().toISOString() });
            saveManifest(cfg, manifest);
          }
          have.add(cand.id);
          added += 1;
          results.added += 1;
          log.info(`stock: + ${cand.id} (${source}, "${keyword}", ${prep.meta.durationSeconds} s, ${(prep.meta.bytes / 1024 / 1024).toFixed(1)} MB)`);
        } catch (err) {
          results.errors.push(`${cand.id}: ${err.message}`);
          log.warn(`stock ${cand.id}: ${err.message}`);
        }
      }
    }
  }
  // La marca de "ya corrio hoy" solo se guarda si la corrida sirvio (agrego clips o no hubo errores).
  if (!dryRun && (results.added > 0 || results.errors.length === 0)) {
    manifest.lastSeedDate = today;
  }
  if (!dryRun) saveManifest(cfg, manifest);
  return { ...results, total: manifest.clips.length };
}

/** Flujo manual stock-semilla: llena la biblioteca y avisa por Telegram. */
export async function runStockSemilla({ dryRun = false, max = null } = {}) {
  const cfg = loadConfig();
  const result = await seedStock({ cfg, dryRun, maxClips: max });
  log.info(`stock-semilla: ${result.added} nuevos, ${result.total} en la biblioteca, ${result.rejected?.length ?? 0} rechazados, ${result.errors?.length ?? 0} errores.`);
  if (!dryRun && ((result.added ?? 0) > 0 || (result.errors?.length ?? 0) > 0)) {
    try {
      const { sendTelegram } = await import('./notify.mjs');
      const lines = [`[cybershield-videos] Biblioteca de stock: ${result.total} clips (${result.added} nuevos en esta corrida).`];
      if (result.rejected?.length) lines.push(`Rechazados: ${result.rejected.slice(0, 6).join('; ')}`);
      if (result.errors?.length) lines.push(`Errores: ${result.errors.slice(0, 4).join('; ')}`);
      await sendTelegram(lines.join('\n'));
    } catch (err) {
      log.warn(`no se pudo avisar por Telegram: ${err.message}`);
    }
  }
  return result;
}

/** URL de descarga fresca: si la del manifiesto fallo, se pide otra vez por id del clip. */
async function resolveDownloadUrl(cfg, clip, intento = 1) {
  if (clip.downloadUrl && intento === 1) return clip.downloadUrl;
  if (clip.source === 'pixabay') {
    const s = stockCfg(cfg).sources?.pixabay ?? {};
    const data = await fetchJson(`${s.api}?key=${encodeURIComponent(env('PIXABAY_API_KEY'))}&id=${encodeURIComponent(clip.sourceId)}`, {}, 'Pixabay');
    const hit = data?.hits?.[0];
    return hit?.videos?.large?.url || hit?.videos?.medium?.url || null;
  }
  if (clip.source === 'coverr') {
    const s = stockCfg(cfg).sources?.coverr ?? {};
    const base = String(s.api).replace(/\/+$/, '');
    const url = `${base}/${encodeURIComponent(clip.sourceId)}`;
    const key = env('COVERR_API_KEY');
    let data;
    try {
      data = await fetchJson(url, { Authorization: `Bearer ${key}` }, 'Coverr');
    } catch {
      data = await fetchJson(url, { 'X-API-Key': key }, 'Coverr');
    }
    return data?.urls?.mp4_download ?? data?.urls?.mp4 ?? null;
  }
  return null;
}

/** Asegura los archivos del clip en la cache (si la cache se perdio, los vuelve a bajar por id). */
export async function ensureStockFiles(cfg, clips) {
  const list = [];
  for (const clip of clips) {
    const { clip: clipFile, bg } = clipPaths(cfg, clip.id);
    try {
      if (!fs.existsSync(clipFile) || !fs.existsSync(bg)) {
        const tmp = path.join(cacheRoot(cfg), 'tmp', `${clip.id}.src`);
        const url = await resolveDownloadUrl(cfg, clip, 1);
        try {
          await download(url, tmp);
        } catch (err) {
          const fresh = await resolveDownloadUrl(cfg, clip, 2);
          if (!fresh) throw err;
          await download(fresh, tmp);
        }
        convertClip(cfg, tmp, clipFile, bg);
        fs.rmSync(tmp, { force: true });
      }
      list.push({ id: clip.id, source: clip.source, clipFile, bgFile: bg, seconds: clip.durationSeconds ?? 8 });
    } catch (err) {
      log.warn(`stock: no se pudo preparar ${clip.id} (${err.message}); el video sigue sin ese clip.`);
    }
  }
  return list;
}

export function stockCredit(cfg, sources) {
  const names = [];
  if (sources.includes('pixabay')) names.push('Pixabay');
  if (sources.includes('coverr')) names.push(String(stockCfg(cfg).sources?.coverr?.credit ?? 'Coverr (coverr.co)'));
  if (!names.length) return null;
  return `Material de archivo: ${names.join(' · ')}`;
}

const TINTS = ['#2CCFCF', '#1F8A8A', '#3E7CB1'];

function stockVariant(seed, i, salt) {
  const r = (k) => rand01(seed + i * 13.37 + k * 7.71 + salt);
  return {
    scale: Number((1.05 + r(1) * 0.2).toFixed(3)),
    posX: Number(((r(2) - 0.5) * 14).toFixed(2)),
    posY: Number(((r(3) - 0.5) * 10).toFixed(2)),
    tint: TINTS[Math.floor(r(4) * TINTS.length) % TINTS.length],
    flip: r(5) > 0.5,
    offsetSeconds: Number((r(6) * 1.4).toFixed(2)),
    opacity: Number((0.32 + r(7) * 0.14).toFixed(2)),
  };
}

/**
 * Elige de 2 a 4 tomas de stock (gancho y transiciones, 1.5 a 3 s: cada toma del montaje ya dura eso)
 * y un fondo tenue para cada toma. La variacion (encuadre, tinte, recorte) se siembra con la fecha.
 */
export async function assignStock({ cfg, timeline, montaje, dateStr }) {
  const s = stockCfg(cfg);
  if (s.enabled === false) return null;
  const manifest = loadManifest(cfg);
  if (!manifest.clips.length) return null;
  const files = await ensureStockFiles(cfg, manifest.clips);
  if (!files.length) return null;
  const seed = seedOf(dateStr);
  const shotsMax = Number(s.shots_max ?? 4);
  const shotsMin = Number(s.shots_min ?? 2);
  const heroIdx = new Set([0]);
  for (const segment of timeline.segments ?? []) {
    if (!String(segment.kind).startsWith('point')) continue;
    let best = 0;
    let bestD = Infinity;
    montaje.shots.forEach((shot, i) => {
      const d = Math.abs(shot.start - segment.start);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (bestD < 1.2) heroIdx.add(best);
  }
  const usable = (i) => Boolean(montaje.shots[i]) && montaje.shots[i].sceneId !== 'cta_card';
  const chosen = [...heroIdx].filter(usable).sort((a, b) => a - b).slice(0, shotsMax);
  for (let i = 1; chosen.length < Math.min(shotsMin, montaje.shots.length) && i < montaje.shots.length; i += 1) {
    if (usable(i) && !chosen.includes(i)) chosen.push(i);
  }
  const heroes = new Set(chosen);
  const pick = (i, salt) => files[Math.floor(rand01(seed + i * 11.3 + salt) * files.length) % files.length];
  const usedIds = new Set();
  montaje.shots.forEach((shot, i) => {
    const backdrop = pick(i + 1, 2);
    const hero = heroes.has(i) ? pick(i + 1, 5) : null;
    usedIds.add(backdrop.id);
    if (hero) usedIds.add(hero.id);
    shot.stock = {
      ...(hero ? { hero: { id: hero.id, file: `work/stock/${hero.id}.mp4`, seconds: hero.seconds, ...stockVariant(seed, i, 1) } } : {}),
      backdrop: { id: backdrop.id, file: `work/stock/${backdrop.id}.bg.mp4`, seconds: backdrop.seconds, ...stockVariant(seed, i, 2) },
    };
  });
  const used = files.filter((f) => usedIds.has(f.id));
  const sources = [...new Set(used.map((f) => f.source))];
  return {
    credit: stockCredit(cfg, sources),
    sources,
    heroShots: chosen.length,
    clips: used.map((f) => {
      const c = manifest.clips.find((x) => x.id === f.id) ?? {};
      return {
        id: f.id,
        source: f.source,
        author: c.author ?? '',
        pageUrl: c.pageUrl ?? null,
        license: c.license ?? null,
        licenseUrl: c.licenseUrl ?? null,
        keywords: c.keywords ?? [],
      };
    }),
    copies: used.map((f) => ({ from: f.clipFile, to: path.join('stock', `${f.id}.mp4`), bgFrom: f.bgFile, bgTo: path.join('stock', `${f.id}.bg.mp4`) })),
  };
}
