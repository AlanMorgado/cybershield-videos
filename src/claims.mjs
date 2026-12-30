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

export const FACT_MARKERS = [
  /\d/,
  /%/,
  /\$/,
  /mxn/i,
  /gratuit/i,
  /sin costo/i,
  /sin compromiso/i,
  /confidencial/i,
  /\bnda\b/i,
  /autoriza/i,
  /solo lectura/i,
  /d[ií]a h[aá]bil/i,
  /horas? h[aá]bil/i,
  /m[aá]ximo/i,
  /m[aá]s de/i,
  /nunca/i,
  /ning[uú]n/i,
  /ninguna/i,
  /sin tocar/i,
  /no se aplica/i,
  /no cambia/i,
  /compras equipo/i,
  /power bi/i,
  /pfsense/i,
  /\bvlan\b/i,
  /\bvpn\b/i,
  /\bids\b/i,
  /\bips\b/i,
  /zero trust/i,
  /firewall/i,
  /phishing/i,
  /ransomware/i,
  /backup/i,
  /respald/i,
  /diagn[oó]stic/i,
  /plan (b[aá]sico|profesional|empresarial)/i,
  /red asistida/i,
  /cobertura/i,
  /tlajomulco/i,
  /2,?000/,
  /siete a[nñ]os/i,
  /7 a[nñ]os/i,
  /revisi[oó]n/i,
  /monitoreo/i,
  /servidor/i,
  /red(es)? (separada|corporativ)/i,
  /contrase[nñ]as? d[eé]bil/i,
  /sin licencias/i,
  /videoteca/i,
  /cotizador/i,
  /simulador/i,
];

export const stripAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const normText = (s) => stripAccents(s).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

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

export function hasFactMarker(sentence) {
  return FACT_MARKERS.some((re) => re.test(sentence));
}

/** Frase hipotetica (ejemplo): no afirma un hecho de la empresa, describe un escenario. */
export function esHipotetica(sentence) {
  return /^\s*(imagina|imag[ií]nate|imagínate|por ejemplo|sup[oó]n|piensa)\b/i.test(String(sentence ?? ''));
}

function sharesToken(sentenceTokens, claimTokens) {
  for (const token of sentenceTokens) if (claimTokens.has(token)) return true;
  return false;
}

/**
 * Valida que toda afirmacion factual del guion tenga un id de claims.json y que el id
 * corresponda a una afirmacion relacionada con lo que se dice.
 */
export function validateScriptClaims(script, claimData) {
  const problems = [];
  const cited = script.claims ?? { hook: [], points: [[], [], []], cta: [] };
  const segments = [
    { kind: 'hook', text: script.hook, ids: cited.hook ?? [] },
    ...(script.points ?? []).map((text, i) => ({ kind: `point${i + 1}`, text, ids: cited.points?.[i] ?? [] })),
    { kind: 'cta', text: script.cta, ids: cited.cta ?? [] },
  ];

  for (const seg of segments) {
    for (const id of seg.ids ?? []) {
      if (!claimData.byId.has(id)) problems.push(`claim inexistente "${id}" en ${seg.kind}`);
    }
    if (seg.text && (seg.ids ?? []).length === 0) {
      problems.push(`${seg.kind}: falta citar al menos un id de claims.json`);
    }
  }

  for (const seg of segments) {
    if (!seg.text) continue;
    const claimTokens = (seg.ids ?? []).map((id) => claimData.tokensById.get(id)).filter(Boolean);
    for (const sentence of sentenceSplit(seg.text)) {
      if (!hasFactMarker(sentence) || esHipotetica(sentence)) continue;
      const sentenceTokens = tokensOf(sentence);
      const matched = claimTokens.some((tokens) => sharesToken(sentenceTokens, tokens));
      if (!matched) {
        problems.push(`afirmación factual sin id válido en ${seg.kind}: "${sentence.slice(0, 90)}"`);
      }
    }
  }
  return problems;
}

export function claimsSummary(claimData) {
  return claimData.claims.map((c) => `${c.id} | ${c.text}`).join('\n');
}

/**
 * Ancla cada afirmacion factual del guion al id de la afirmacion de claims.json que
 * corresponde (mayor coincidencia de terminos). Si ninguna afirmacion la respalda,
 * no se ancla y el validador la rechaza.
 */
export function groundScriptClaims(script, claimData) {
  const claims = script.claims ?? { hook: [], points: [[], [], []], cta: [] };
  const clean = (list) => (list ?? []).filter((id) => claimData.byId.has(id));
  claims.hook = clean(claims.hook);
  claims.cta = clean(claims.cta);
  claims.points = [0, 1, 2].map((i) => clean(claims.points?.[i]));
  const add = (list, id) => (list.includes(id) ? list : [...list, id]);
  const bestClaimFor = (sentence) => {
    const tokens = tokensOf(sentence);
    if (!tokens.size) return null;
    let bestId = null;
    let bestScore = 0;
    for (const claim of claimData.claims) {
      const claimTokens = claimData.tokensById.get(claim.id);
      let score = 0;
      for (const token of tokens) if (claimTokens.has(token)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        bestId = claim.id;
      }
    }
    return bestScore >= 1 ? bestId : null;
  };
  const coveredBy = (ids, sentence) => {
    const tokens = tokensOf(sentence);
    return ids.some((id) => {
      const claimTokens = claimData.tokensById.get(id);
      if (!claimTokens) return false;
      for (const token of tokens) if (claimTokens.has(token)) return true;
      return false;
    });
  };

  const segments = [
    { text: script.hook, key: 'hook' },
    ...(script.points ?? []).map((text, i) => ({ text, key: `point${i + 1}` })),
    { text: script.cta, key: 'cta' },
  ];
  for (const seg of segments) {
    if (!seg.text) continue;
    const getIds = () => (seg.key === 'hook' ? claims.hook : seg.key === 'cta' ? claims.cta : claims.points[Number(seg.key.slice(-1)) - 1]);
    const setIds = (ids) => {
      if (seg.key === 'hook') claims.hook = ids;
      else if (seg.key === 'cta') claims.cta = ids;
      else claims.points[Number(seg.key.slice(-1)) - 1] = ids;
    };
    for (const sentence of sentenceSplit(seg.text)) {
      if (!hasFactMarker(sentence) || esHipotetica(sentence)) continue;
      const ids = getIds();
      if (coveredBy(ids, sentence)) continue;
      const best = bestClaimFor(sentence);
      if (best) setIds(add(ids, best));
    }
  }
  script.claims = claims;
  return script;
}
