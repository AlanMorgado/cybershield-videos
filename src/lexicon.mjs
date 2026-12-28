import fs from 'node:fs';
import { load as loadYaml } from 'js-yaml';
import { abs } from './config.mjs';

const splitWords = (s) => String(s).trim().split(/\s+/).filter(Boolean);
export const stripAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const normKey = (s) => stripAccents(s).toLowerCase().replace(/[^a-z0-9]/g, '');

export function loadLexicon(cfg) {
  const file = abs(cfg.voice?.lexicon ?? 'lexicon.yaml');
  if (!fs.existsSync(file)) return { terms: [], keys: new Set(), fingerprint: 'sin-lexico' };
  const raw = loadYaml(fs.readFileSync(file, 'utf8')) ?? {};
  const terms = [];
  const keys = new Set();
  for (const [term, def] of Object.entries(raw.terms ?? {})) {
    const parts = splitWords(term).map(normKey).filter(Boolean);
    if (!parts.length) continue;
    terms.push({ term, keys: parts, key: parts.join(''), say: String(def?.say ?? term) });
    keys.add(parts.join(''));
  }
  // Primero los terminos mas largos (multi-palabra) para que ganen sobre los cortos.
  terms.sort((a, b) => b.keys.length - a.keys.length || b.key.length - a.key.length);
  return { terms, keys, fingerprint: `${Math.round(fs.statSync(file).mtimeMs)}` };
}

export function isKnownAcronym(lexicon, token) {
  const key = normKey(token);
  if (!key) return true;
  if (lexicon.keys.has(key)) return true;
  return lexicon.keys.has(key.replace(/(es|s)$/, ''));
}
