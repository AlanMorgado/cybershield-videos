import { isKnownAcronym, loadLexicon } from './lexicon.mjs';
import { groundScriptClaims, loadClaims, validateScriptClaims } from './claims.mjs';
import { enlaceUtm, rutaSegura } from './utm.mjs';

const NETWORKS = ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok'];

const FORBIDDEN = [
  [/24\s*\/\s*7/, 'menciona 24/7'],
  [/\d\s*%/, 'incluye porcentajes o estadisticas'],
  [/\$\s*\d|\bmxn\b|\bpesos\b/i, 'incluye precios'],
  [/garantiz/i, 'usa promesas absolutas'],
  [/100\s*%/, 'usa promesas absolutas'],
  [/\binmune\b|\bimposible de hackear\b/i, 'usa promesas absolutas'],
  [/\bnuestros?\s+equipos?\b/i, 'sugiere equipos propios de CyberShield TI'],
  [/\binstalamos\s+equipos?\b/i, 'sugiere equipos propios de CyberShield TI'],
  [/\b(dos|cuatro|cinco|2|4|5)\s+(riesgos?|pasos?|acciones?|puntos?|consejos?|errores?)\b/i, 'enumera una cantidad que no coincide con los 3 puntos'],
  [/https?:\/\/|www\./i, 'incluye enlaces en el texto'],
  [/\b(nuestro|nuestra|un|una)\s+cliente(s)?\b/i, 'menciona un caso de cliente'],
  [/caso de [eé]xito|seg[uú]n (un|el) estudio|estad[ií]stic/i, 'menciona estudios o estadisticas'],
  [/\b(rostro|foto|selfi)\b/i, 'menciona rostros o fotos'],
];

const splitWords = (s) => String(s).trim().split(/\s+/).filter(Boolean);
const stripAccents = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normKey = (s) => stripAccents(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function idList(value) {
  const list = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  return [...new Set(list.map((v) => String(v).trim().toUpperCase()).filter(Boolean))];
}

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** Numero entero a letras para la narracion hablada (0 a 999,999). */
export function numberToWords(n) {
  if (n < 30) return UNIDADES[n];
  if (n < 100) return DECENAS[Math.floor(n / 10)] + (n % 10 ? ` y ${UNIDADES[n % 10]}` : '');
  if (n < 1000) {
    if (n === 100) return 'cien';
    return CENTENAS[Math.floor(n / 100)] + (n % 100 ? ` ${numberToWords(n % 100)}` : '');
  }
  if (n < 1000000) {
    const miles = Math.floor(n / 1000);
    const resto = n % 1000;
    const mil = miles === 1 ? 'mil' : `${numberToWords(miles)} mil`;
    return mil + (resto ? ` ${numberToWords(resto)}` : '');
  }
  return String(n);
}

/** Convierte digitos y parentesis para que la narracion se pueda decir tal cual. */
export function cleanSpoken(text) {
  const plain = String(text ?? '')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[()[\]]/g, ' ')
    .replace(/(\d+)(?:\.(\d+))?/g, (_, ent, dec) => {
      let out = numberToWords(parseInt(ent, 10));
      if (dec) out += ` punto ${[...dec].map((d) => UNIDADES[Number(d)]).join(' ')}`;
      return out;
    });
  return cleanText(plain);
}

export function normalizeScript(raw) {
  const claimsRaw = raw?.claims ?? {};
  const script = {
    title: cleanText(raw.title),
    hook: cleanSpoken(raw.hook),
    hookLine: cleanSpoken(raw.hookLine || raw.hook).slice(0, 40),
    points: (Array.isArray(raw.points) ? raw.points : []).map(cleanSpoken).filter(Boolean).slice(0, 3),
    cta: cleanSpoken(raw.cta),
    claims: {
      hook: idList(claimsRaw.hook),
      points: [idList(claimsRaw.points?.[0]), idList(claimsRaw.points?.[1]), idList(claimsRaw.points?.[2])],
      cta: idList(claimsRaw.cta),
    },
    hashtags: (Array.isArray(raw.hashtags) ? raw.hashtags : [])
      .map((h) => '#' + stripAccents(cleanText(h)).replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
      .filter((h) => h.length > 1),
    descriptions: {},
  };
  for (const net of NETWORKS) script.descriptions[net] = cleanText(raw?.descriptions?.[net]);
  return groundScriptClaims(script, loadClaims());
}

export function scriptProblems(script, cfg) {
  const problems = [];
  if (!script.title) problems.push('falta title');
  else if (script.title.length > 80) problems.push('title mayor a 80 caracteres');
  if (!script.hook) problems.push('falta hook');
  if (script.points.length !== 3 || script.points.some((p) => !p)) problems.push('se requieren 3 puntos');
  if (normKey(script.cta) !== normKey(cfg.brand.cta)) problems.push(`el CTA debe ser "${cfg.brand.cta}"`);
  if (script.hashtags.length < 4 || script.hashtags.length > 6) problems.push('hashtags: se requieren 4 a 6');
  for (const net of NETWORKS) {
    if (!script.descriptions[net]) problems.push(`falta la descripcion de ${net}`);
  }
  const spoken = [script.hook, ...script.points, script.cta, cfg.brand.tagline].join(' ');
  const total = splitWords(spoken).length;
  if (total < 50 || total > 74) problems.push(`palabras habladas fuera de rango: ${total} (se esperan 50 a 74)`);
  problems.push(...spokenStyleProblems(spoken, loadLexicon(cfg)));
  problems.push(...conversationalProblems(script));
  problems.push(...validateScriptClaims(script, loadClaims()));
  const all = [script.title, spoken, ...Object.values(script.descriptions)].join(' ');
  for (const [re, why] of FORBIDDEN) if (re.test(all)) problems.push(`texto no permitido: ${why}`);
  if (cfg.brand.consultant_name && all.toLowerCase().includes(cfg.brand.consultant_name.toLowerCase())) {
    problems.push('menciona el nombre del consultor');
  }
  return problems;
}

export function narrationParts(script, cfg) {
  const sentence = (s) => {
    const t = s.trim().replace(/\s+/g, ' ');
    return /[.!?]$/.test(t) ? t : t + '.';
  };
  return [script.hook, ...script.points, `${script.cta} ${cfg.brand.tagline}`].map(sentence);
}

export function narrationText(script, cfg) {
  return narrationParts(script, cfg).join(' ');
}

/** Reglas de voz conversacional: pregunta retorica, ejemplo hipotetico y hookLine sobrio. */
function conversationalProblems(script) {
  const problems = [];
  const hookLine = script.hookLine ?? '';
  const words = splitWords(hookLine);
  if (!hookLine) problems.push('falta hookLine (frase corta en pantalla de 0 a 1.5 s)');
  else if (words.length < 2 || words.length > 6) problems.push(`hookLine debe tener 2 a 6 palabras (tiene ${words.length})`);
  else if (hookLine.length > 34) problems.push(`hookLine mayor a 34 caracteres (tiene ${hookLine.length})`);
  if (/\d/.test(hookLine)) problems.push('hookLine no debe llevar digitos');
  const spoken = [script.hook, ...script.points].join(' ');
  if (!/\?/.test(spoken)) problems.push('falta una pregunta retorica en la narracion');
  if (!/\b(imagina|imag[ií]nate|por ejemplo)\b/i.test(spoken)) {
    problems.push('falta un ejemplo hipotetico introducido con "imagina" o "por ejemplo"');
  }
  return problems;
}

/** Reglas de redaccion para voz: frases cortas, sin parentesis, numeros con letras y siglas conocidas. */
function spokenStyleProblems(spoken, lexicon) {
  const problems = [];
  if (/[()\[\]{}]/.test(spoken)) problems.push('usa parentesis en la narracion');
  if (/\d/.test(spoken)) problems.push('usa digitos en la narracion: escribe los numeros con letras, como se dicen');
  for (const word of splitWords(spoken)) {
    const bare = word.replace(/^[¿¡"“«(]+|[.,;:!?)"”»]+$/g, '');
    if (/^[A-ZÁÉÍÓÚÑ]{2,6}s?$/.test(bare) && !isKnownAcronym(lexicon, bare)) {
      problems.push(`sigla sin explicar "${bare}": sustituyela por como se dice`);
    }
  }
  for (const piece of spoken.split(/(?<=[.!?…])\s+/)) {
    const count = splitWords(piece).length;
    if (count > 18) problems.push(`frase de ${count} palabras (maximo 18): dividela en frases cortas`);
  }
  return [...new Set(problems)];
}


/**
 * Enlace con UTM de la seccion 12: utm_source por red, utm_medium=social,
 * utm_campaign con el slug del tema y utm_content con el id del video.
 * El destino siempre es una ruta del mapa de landings.
 */
export function utmLink(cfg, network, dateStr, index, { servicio = 'Diagnóstico gratuito', tema = null } = {}) {
  return enlaceUtm({
    red: network,
    tema: tema ?? `cybershield-videos-${dateStr}`,
    videoId: `video_${index}`,
    servicio,
    ruta: rutaSegura(servicio),
  });
}

export function buildPosts(script, cfg, { dateStr, index, servicio = 'Diagnóstico gratuito', tema = null } = {}) {
  const { brand } = cfg;
  const tags = script.hashtags.join(' ');
  const withLink = (network) => `${brand.cta}: ${utmLink(cfg, network, dateStr, index, { servicio, tema })}`;
  const posts = {};
  for (const net of NETWORKS) {
    posts[net] = `${script.descriptions[net]}\n\n${withLink(net)}\n\n${tags}`;
  }
  return posts;
}

export function buildTimeline(script, cfg, ttsWords) {
  const parts = [
    { kind: 'hook', text: script.hook },
    { kind: 'point1', text: script.points[0] },
    { kind: 'point2', text: script.points[1] },
    { kind: 'point3', text: script.points[2] },
    { kind: 'closing', text: `${script.cta} ${cfg.brand.tagline}` },
  ];
  const expected = [];
  for (const part of parts) {
    for (const word of splitWords(part.text)) expected.push({ seg: part.kind, text: word, key: normKey(word) });
  }
  const tokens = ttsWords
    .map((w) => ({ ...w, key: normKey(w.text) }))
    .filter((t) => t.key);
  const assigned = [];
  let j = 0;
  for (const token of tokens) {
    if (j >= expected.length) break;
    let match = -1;
    for (let k = j; k < Math.min(j + 3, expected.length); k++) {
      if (expected[k].key === token.key) {
        match = k;
        break;
      }
    }
    if (match === -1) match = j;
    for (let k = j; k < match; k++) assigned.push({ ...expected[k], start: token.start, end: token.start });
    assigned.push({ ...expected[match], start: token.start, end: token.end });
    j = match + 1;
  }
  const lastEnd = tokens.length ? tokens[tokens.length - 1].end : 0;
  while (j < expected.length) {
    assigned.push({ ...expected[j], start: lastEnd, end: lastEnd });
    j += 1;
  }

  const kinds = ['hook', 'point1', 'point2', 'point3', 'closing'];
  const segments = kinds.map((kind) => {
    const list = assigned.filter((a) => a.seg === kind);
    return { kind, start: list[0]?.start ?? 0, end: list[list.length - 1]?.end ?? 0 };
  });
  for (let k = 0; k < segments.length - 1; k++) segments[k].end = Math.max(segments[k].start, segments[k + 1].start);
  segments[segments.length - 1].end = lastEnd;

  const closingWords = assigned.filter((a) => a.seg === 'closing');
  const ctaWords = splitWords(script.cta).length;
  const closingStart = segments[segments.length - 1].start;
  const taglineStart = closingWords[ctaWords]?.start ?? closingStart;

  return {
    segments,
    closingStart,
    taglineStart,
    durationSeconds: lastEnd,
    words: assigned.map(({ text, start, end, seg }) => ({ text, start, end, seg })),
  };
}
