/** Catalogo de musica (assets/audio/catalog.json): lectura y eleccion de pista por mood. */
import fs from 'node:fs';
import { abs, loadConfig } from '../config.mjs';
import { UserFacingError } from '../errors.mjs';

export const MOODS = ['tenso', 'ligero', 'futurista', 'confiable'];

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

export function pickTrack(catalog, { mood, lastUsed = [], noRepeat = 4 }) {
  const usable = (catalog.tracks ?? []).filter((t) => !t.blocked && t.mood && t.bpm);
  if (!usable.length) throw new UserFacingError('No hay pistas utilizables en assets/audio/catalog.json.');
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
