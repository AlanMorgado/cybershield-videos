import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { spawnSync } from 'node:child_process';
import { ROOT, abs, loadConfig } from '../config.mjs';
import { UserFacingError } from '../errors.mjs';
import { pythonBin } from '../osutil.mjs';

export const MOODS = ['tenso', 'ligero', 'futurista', 'confiable'];
const BPM_MIN = 90;
const BPM_MAX = 130;
const MIN_SECONDS = 25;
const MUSIC_DIR = 'assets/audio/musica';

const AUDIO_EXT = /[.](mp3|wav|m4a|flac|ogg)$/i;

function catalogPath(cfg) {
  return abs(cfg.audio?.catalog ?? 'assets/audio/catalog.json');
}

export function loadCatalog(cfg = loadConfig()) {
  const file = catalogPath(cfg);
  if (!fs.existsSync(file)) return { version: 1, batches: {}, tracks: [] };
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data.batches) data.batches = {};
  if (!Array.isArray(data.tracks)) data.tracks = [];
  return data;
}

function titleFromFile(file) {
  const parts = file.replace(AUDIO_EXT, '').split('-').filter(Boolean);
  if (parts.length > 1 && /^[0-9]+$/.test(parts[parts.length - 1])) parts.pop();
  return parts.join(' ').replace(/\bamp\b/gi, '&');
}

function detectSite(file) {
  const base = file.toLowerCase();
  if (base.includes('pixabay')) return 'pixabay';
  if (/^[a-z0-9_]+(-[a-z0-9_]+)+-[0-9]{4,}[.]/i.test(file)) return 'pixabay';
  return 'desconocido';
}

function urlFromName(file) {
  const match = file.match(/https?_\S+|https?:\/\/[^\s]+/i);
  return match ? match[0].replace(/^https?_/, 'https://').replace(/_/g, '/') : null;
}

function suggestMood(file, bpm, energyDb) {
  const n = file.toLowerCase();
  if (/(dark|trap|glitch|intense|powerful|bad|eclipse)/.test(n)) return 'tenso';
  if (/(futurist|future|cyber|synthwave|neon|hyperspace)/.test(n)) return 'futurista';
  if (/(upbeat|pop|inspir|hot-night|motivat|ways)/.test(n)) return 'ligero';
  if (/(corporate|technology|background|cinematic|moment)/.test(n)) return 'confiable';
  if (!bpm) return energyDb > -16 ? 'ligero' : 'confiable';
  if (bpm >= 118) return 'futurista';
  if (bpm >= 105) return energyDb > -15 ? 'tenso' : 'confiable';
  if (bpm >= 96) return 'ligero';
  return energyDb > -18 ? 'ligero' : 'confiable';
}

function licenseDoc(catalog) {
  const lines = [
    '# Licencias de audio',
    '',
    'Solo se usa audio registrado en este archivo y en catalog.json.',
    'No se permite la YouTube Audio Library (su licencia es solo para YouTube) ni sonidos de la app de TikTok o Instagram.',
    '',
    '## Lotes',
    '',
  ];
  for (const [site, batch] of Object.entries(catalog.batches ?? {})) {
    lines.push(`- ${site}: fuente ${batch.source || 'n/d'} - licencia ${batch.license || 'n/d'} - ${batch.licenseUrl || 'n/d'}`);
  }
  lines.push('', '## Pistas', '', '| Archivo | Titulo | Duracion (s) | BPM | Mood | Fuente | Licencia | URL licencia | URL pista | Registrada |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const t of catalog.tracks ?? []) {
    lines.push(
      `| ${t.file} | ${t.title} | ${t.durationSeconds} | ${t.bpm ?? 'n/d'} | ${t.mood}${t.outOfRange ? ' (fuera de rango)' : ''}${t.blocked ? ' (BLOQUEADA)' : ''} | ${t.source} | ${t.license} | ${t.licenseUrl} | ${t.url ?? '-'} | ${t.addedAt} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

export function saveCatalog(cfg, catalog) {
  catalog.updatedAt = new Date().toISOString();
  const file = catalogPath(cfg);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(path.dirname(file), 'LICENCIAS.md'), licenseDoc(catalog), 'utf8');
}

export function pickTrack(catalog, { mood, lastUsed = [], noRepeat = 4 }) {
  const usable = (catalog.tracks ?? []).filter((t) => !t.blocked && t.mood && t.bpm);
  if (!usable.length) {
    throw new UserFacingError('No hay pistas utilizables en assets/audio/catalog.json. Corre: node src/cli.mjs audio catalog');
  }
  const recent = lastUsed.slice(-noRepeat);
  const choose = (pool) => {
    if (!pool.length) return null;
    const fresh = pool.filter((t) => !recent.includes(t.file));
    return (fresh.length ? fresh : pool).slice().sort((a, b) => {
      const ua = lastUsed.lastIndexOf(a.file);
      const ub = lastUsed.lastIndexOf(b.file);
      return Number(a.outOfRange) - Number(b.outOfRange) || ua - ub || a.file.localeCompare(b.file);
    })[0];
  };
  const inRange = (pool) => pool.filter((t) => !t.outOfRange);
  const ofMood = usable.filter((t) => t.mood === mood);
  let track = choose(inRange(ofMood));
  let note = null;
  if (!track) {
    track = choose(ofMood);
    if (track) note = `solo hay pistas fuera de rango para el mood ${mood}`;
  }
  if (!track) {
    track = choose(inRange(usable));
    if (track) note = `no hay pistas del mood ${mood}; se usa una de mood ${track.mood}`;
  }
  if (!track) {
    track = choose(usable);
    note = 'se usa una pista fuera de rango de otro mood';
  }
  return { track, note };
}

function analyzeFiles(files) {
  const res = spawnSync(pythonBin(), ['src/audio/analyze.py', ...files], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (res.status !== 0) {
    const detail = (res.stderr || '').trim().split('\n').pop() || 'sin detalle';
    throw new UserFacingError(`Fallo el analisis de audio: ${detail}`);
  }
  return JSON.parse(res.stdout);
}

const MOOD_KEYS = { t: 'tenso', l: 'ligero', f: 'futurista', c: 'confiable' };

export async function runAudioCatalog(opts = {}) {
  const cfg = loadConfig();
  const catalog = loadCatalog(cfg);
  const today = new Date().toISOString().slice(0, 10);

  for (const item of opts.moods ?? []) {
    const [file, mood] = item.split('=');
    const entry = catalog.tracks.find((t) => t.file === file || t.file.startsWith(file));
    if (!entry) throw new UserFacingError(`No existe la pista ${file} en catalog.json`);
    if (mood === 'bloqueada') entry.blocked = true;
    else if (MOODS.includes(mood)) entry.mood = mood;
    else throw new UserFacingError(`Mood invalido: ${mood} (usa tenso, ligero, futurista, confiable o bloqueada)`);
  }

  const dir = abs(MUSIC_DIR);
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => AUDIO_EXT.test(f)) : [];
  const known = new Set(catalog.tracks.map((t) => t.file));
  const missing = files.filter((f) => !known.has(f));
  if (!missing.length) {
    saveCatalog(cfg, catalog);
    console.log(`catalog.json al dia: ${files.length} pistas, ${catalog.tracks.filter((t) => t.blocked).length} bloqueadas`);
    return;
  }

  const analysis = analyzeFiles(missing.map((f) => `assets/audio/musica/${f}`));
  const groups = new Map();
  for (const item of analysis) {
    if (item.error) {
      console.warn(`no se pudo analizar ${item.file}: ${item.error}`);
      continue;
    }
    const site = detectSite(item.file);
    if (!groups.has(site)) groups.set(site, []);
    groups.get(site).push(item);
  }

  const rl = opts.acceptSuggested ? null : readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (question) => {
    if (!rl) throw new UserFacingError(`Falta un dato del lote: ${question.trim()} (usa --fuente, --licencia y --url-licencia con --aceptar-sugeridos)`);
    return (await rl.question(question)).trim();
  };
  try {
    for (const [site, items] of groups) {
      let batch = catalog.batches[site];
      if (!batch || opts.fuente || opts.licencia || opts.urlLicencia) {
        const source = opts.fuente ?? (await ask(`[${site}] fuente (sitio de descarga): `)) ?? batch?.source;
        const license = opts.licencia ?? (await ask(`[${site}] licencia: `));
        const licenseUrl = opts.urlLicencia ?? (await ask(`[${site}] URL de la pagina de licencia: `));
        if (!source || !license || !licenseUrl) {
          throw new UserFacingError(`Faltan datos del lote ${site}: usa --fuente, --licencia y --url-licencia.`);
        }
        batch = { source, license, licenseUrl };
        catalog.batches[site] = batch;
      }
      for (const item of items) {
        const suggested = suggestMood(item.file, item.bpm, item.energyDb);
        let mood = suggested;
        let blocked = false;
        if (rl) {
          const answer = (
            await ask(`${item.file} (${item.durationSeconds} s, ${item.bpm ?? 'n/d'} bpm, ${item.energyDb} dB) mood [Enter=${suggested}] t/l/f/c, b=bloqueada, s=omitir: `)
          ).toLowerCase();
          if (answer === 's') continue;
          if (answer === 'b') blocked = true;
          else if (MOOD_KEYS[answer]) mood = MOOD_KEYS[answer];
          else if (MOODS.includes(answer)) mood = answer;
        }
        const bpm = item.bpm ? Math.round(item.bpm * 10) / 10 : null;
        const outOfRange = !bpm || item.durationSeconds < MIN_SECONDS || bpm < BPM_MIN || bpm > BPM_MAX;
        catalog.tracks.push({
          file: item.file,
          title: titleFromFile(item.file),
          bpm,
          durationSeconds: item.durationSeconds,
          energyDb: item.energyDb,
          mood,
          source: batch.source,
          license: batch.license,
          licenseUrl: batch.licenseUrl,
          url: urlFromName(item.file),
          site,
          outOfRange,
          blocked,
          addedAt: today,
        });
        saveCatalog(cfg, catalog);
        console.log(`  + ${item.file} -> ${mood}${blocked ? ' (bloqueada)' : ''}${outOfRange ? ' (fuera de rango)' : ''}`);
      }
    }
  } finally {
    rl?.close();
  }

  const counts = Object.fromEntries(MOODS.map((m) => [m, catalog.tracks.filter((t) => t.mood === m && !t.blocked).length]));
  console.log(`Listo: ${catalog.tracks.length} pistas en catalog.json (${JSON.stringify(counts)}).`);
}
