import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';

const STOP = new Set([
  'para', 'como', 'pero', 'porque', 'cuando', 'donde', 'desde', 'hasta', 'entre', 'sobre', 'segun', 'segun', 'tambien',
  'todo', 'toda', 'todos', 'todas', 'cada', 'esta', 'este', 'estos', 'estas', 'otro', 'otra', 'otros', 'otras', 'mismo',
  'misma', 'nunca', 'siempre', 'puede', 'pueden', 'tiene', 'tienen', 'hace', 'hacen', 'solo', 'sola', 'mas', 'menos',
  'muy', 'aqui', 'alli', 'ellos', 'ellas', 'nosotros', 'usted', 'ustedes', 'nuestra', 'nuestro', 'nuestras', 'nuestros',
  'trabajo', 'trabaja', 'trabajan', 'hacer', 'hacemos', 'tener', 'tiene', 'sobre', 'traves', 'mediante', 'dentro', 'fuera',
]);

export const stripAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normText = (s) => stripAccents(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

export function tokensOf(text) {
  const out = new Set();
  for (const word of normText(text).split(' ')) {
    if (word.length >= 4 && !STOP.has(word)) out.add(word.slice(0, 6));
  }
  return out;
}

export function loadClaims() {
  const file = path.join(ROOT, 'claims.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const crudas = Array.isArray(data.claims) ? data.claims : [];
  // Esquema 6: texto_exacto, seccion, url, fecha_lectura, tipo. Se conserva `text` por compatibilidad.
  const claims = crudas.map((c) => {
    const texto = c.texto_exacto ?? c.text ?? '';
    const tipo = c.tipo ?? 'publicado';
    return {
      ...c,
      text: texto,
      texto_exacto: texto,
      seccion: c.seccion ?? c.section ?? '',
      tipo,
      chip: tipo === 'ejemplo' ? c.chip ?? 'EJEMPLO DEL SITIO' : null,
    };
  });
  const byId = new Map(claims.map((c) => [c.id, c]));
  const tokensById = new Map(claims.map((c) => [c.id, tokensOf(c.text)]));
  return { claims, byId, tokensById, rules: data.rules ?? [], analyzedAt: data.analyzedAt ?? null };
}

/** Numeros de un texto (enteros, decimales y montos), sin separadores de miles. */
export function cifrasDe(texto) {
  const out = [];
  for (const m of String(texto ?? '').matchAll(/\d(?:[\d.,]*\d)?/g)) {
    const crudo = m[0].replace(/(\d),(?=\d{3}\b)/g, '$1');
    out.push({ crudo: crudo.replace(/\.$/, ''), indice: m.index });
  }
  return out;
}

/** Cifras del texto que no estan respaldadas por ninguna entrada de claims.json. */
export function cifrasSinClaim(texto, claimData) {
  const faltan = [];
  for (const { crudo } of cifrasDe(texto)) {
    if (!claimDeCifra(crudo, claimData, texto)) faltan.push(crudo);
  }
  return faltan;
}

/**
 * Entrada de claims.json que respalda una cifra (coincidencia por numero completo).
 * Si varias entradas comparten la cifra, gana la que comparte mas terminos con el contexto.
 */
export function claimDeCifra(cifra, claimData, contexto = '') {
  const base = String(cifra).replace(/,/g, '');
  const re = new RegExp(`(?<![\\d.,])${base.replace('.', '\\.')}(?![\\d])`);
  const candidatos = claimData.claims.filter((c) => re.test(c.text.replace(/(\d),(?=\d{3}\b)/g, '$1')));
  if (candidatos.length <= 1) return candidatos[0] ?? null;
  const tokens = tokensOf(contexto);
  let mejor = candidatos[0];
  let mejorScore = -1;
  for (const c of candidatos) {
    const propios = tokensOf(c.text);
    let score = 0;
    for (const token of tokens) if (propios.has(token)) score += 1;
    if (score > mejorScore) {
      mejorScore = score;
      mejor = c;
    }
  }
  return mejor;
}

/**
 * Refresco seguro de claims.json: un fetch bloqueado o vacio nunca sobrescribe la ultima
 * version buena. Devuelve { guardado, motivo }.
 */
export function guardarClaimsSiValido(nuevo, { motivo = '' } = {}) {
  const lista = Array.isArray(nuevo?.claims) ? nuevo.claims : [];
  if (motivo) return { guardado: false, motivo };
  if (!lista.length) return { guardado: false, motivo: 'respuesta sin entradas: se conserva la ultima version buena' };
  const incompletas = lista.filter((c) => !c.id || !(c.texto_exacto ?? c.text) || !c.tipo);
  if (incompletas.length) return { guardado: false, motivo: `entradas incompletas (${incompletas.length}): se conserva la ultima version buena` };
  const file = path.join(ROOT, 'claims.json');
  const actual = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...actual, ...nuevo, claims: lista }, null, 2) + '\n', 'utf8');
  return { guardado: true, motivo: null };
}

export function sentenceSplit(text) {
  return String(text)
    .split(/(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function claimsSummary(claimData) {
  return claimData.claims.map((c) => `${c.id} | ${c.text}`).join('\n');
}

