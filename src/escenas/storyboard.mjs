import { sentenceSplit } from '../claims.mjs';
import { chatJson } from '../llm.mjs';
import { createLogger } from '../logger.mjs';
import { CAMARAS, ESCENAS, ESCENA_IDS, GENERICAS, escenaInfo } from './catalogo.mjs';

const log = createLogger('storyboard');

const STORY_SCHEMA = {
  type: 'object',
  properties: {
    escenas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          frase: { type: 'string' },
          escena: { type: 'string' },
          camara: { type: 'string' },
          texto: { type: 'string' },
          parametros: { type: 'object' },
        },
        required: ['frase', 'escena', 'camara', 'texto'],
      },
    },
  },
  required: ['escenas'],
};

const SCHEMA_TEXT = `{ "escenas": [ { "frase": "frase textual del guion", "escena": "id del catalogo", "camara": "movimiento", "texto": "texto en pantalla de 2 a 6 palabras", "parametros": {} } ] }`;

const REGLAS = [
  [/phishing|correo falso|correo sospechos|enlace|remitente|bandeja/i, 'phishing_email'],
  [/ransomware|cifrad|secuestr/i, 'ransomware_lock'],
  [/respaldo|backup|restaur|recuperar|copia/i, 'backup_restore'],
  [/contrase|clave|dos pasos|intentos|verificaci[oó]n en dos/i, 'password_breach'],
  [/wifi|wi-fi|inal[aá]mbric|dispositivo desconocido|intruso/i, 'wifi_intruder'],
  [/nube|cloud|microsoft|google workspace|migraci[oó]n/i, 'cloud_move'],
  [/remoto|confianza cero|zero trust|autoriza|cada puerta/i, 'remote_access'],
  [/servidor|erp|deja de responder|ca[ií]d|paro|interrupci[oó]n/i, 'server_down'],
  [/monitoreo|panel|tablero|indicadores/i, 'monitoring_dashboard'],
  [/diagn[oó]stico|revisi[oó]n|auditor[ií]a|riesgos|checklist/i, 'audit_checklist'],
  [/red|nodos|tr[aá]fico|segment/i, 'network_map'],
];

const DEFAULT_POR_KIND = { hook: 'network_map', point1: 'monitoring_dashboard', point2: 'audit_checklist', point3: 'monitoring_dashboard', closing: 'cta_card' };

export function escenaPorTexto(texto, fallback = null) {
  const t = String(texto ?? '');
  for (const [re, id] of REGLAS) if (re.test(t)) return id;
  return fallback;
}

function limpiarTexto(texto) {
  const words = String(texto ?? '').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 6).join(' ');
}

function camaraPorDefecto(id, semilla = 0) {
  const info = escenaInfo(id);
  const lista = info?.camaras ?? CAMARAS;
  return lista[semilla % lista.length];
}

/** Frases del guion con su tipo (hook, point1..3, closing). */
export function frasesDelGuion(script) {
  const out = [];
  const push = (texto, kind) => {
    for (const s of sentenceSplit(texto)) out.push({ frase: s, kind });
  };
  push(script.hook, 'hook');
  (script.points ?? []).forEach((p, i) => push(p, `point${i + 1}`));
  push(script.cta, 'closing');
  return out;
}

function modoDeFrase(kind, frase) {
  if (kind === 'closing') return 'resolved';
  if (kind === 'hook' || kind === 'point1') return 'threat';
  if (/con cybershield|se resuelve|resolvemos|autorizas|restauramos|protegemos|con red asistida|monitoreo|diagn[oó]stico/i.test(frase)) return 'resolved';
  return 'resolved';
}

async function storyboardLLM(cfg, frases, fallback) {
  const catalogo = ESCENAS.map((e) => `${e.id} | ${e.nombre} | temas: ${e.temas.join(', ')}`).join('\n');
  const system = [
    'Eres director de escena de videos verticales de ciberseguridad. Convierte cada frase del guion en una escena de simulacion.',
    'Cada frase debe ir a UNA escena del catalogo que la represente visualmente. Evita escenas genericas si existe una especifica.',
    'Devuelve JSON valido con este esquema:',
    SCHEMA_TEXT,
    '- "frase": copia la frase del guion.',
    '- "escena": solo un id del catalogo.',
    '- "camara": uno de: ' + CAMARAS.join(', ') + '.',
    '- "texto": 2 a 6 palabras, sin cifras.',
    '',
    'CATALOGO (id | nombre | temas):',
    catalogo,
  ].join('\n');
  const user = ['Frases del guion, en orden:', ...frases.map((f, i) => `${i + 1}. [${f.kind}] ${f.frase}`)].join('\n');
  const { data } = await chatJson(cfg, { system, user, temperature: 0.4, schema: STORY_SCHEMA });
  const list = Array.isArray(data?.escenas) ? data.escenas : [];
  return fallback.map((f, i) => {
    const byIndex = list[i];
    const byFrase = list.find((x) => String(x?.frase ?? '').trim() === f.frase);
    return { ...f, llm: byIndex ?? byFrase ?? {} };
  });
}

/**
 * Segunda pasada: guion -> storyboard. Usa el LLM local y cae a reglas por palabras clave.
 * Devuelve { ok, motivo, escenas, genericas, distintas, ratio }.
 */
export async function buildStoryboard({ cfg, script, usarLLM = true }) {
  const frases = frasesDelGuion(script);
  const fallback = frases.map((f, i) => {
    const porRegla = f.kind === 'closing' ? 'cta_card' : escenaPorTexto(f.frase, null);
    const escena = porRegla ?? DEFAULT_POR_KIND[f.kind] ?? 'network_map';
    return {
      frase: f.frase,
      kind: f.kind,
      escena,
      camara: camaraPorDefecto(escena, i),
      texto: limpiarTexto(f.frase),
      parametros: {},
      porRegla: !porRegla,
    };
  });

  let fuentes = fallback;
  if (usarLLM) {
    try {
      fuentes = await storyboardLLM(cfg, frases, fallback);
    } catch (err) {
      log.warn(`storyboard por LLM fallo (${err.message}); se usan reglas por palabras clave.`);
    }
  }

  const escenas = fuentes.map((f) => {
    const llm = f.llm ?? {};
    const idLLM = ESCENA_IDS.includes(llm.escena) ? llm.escena : null;
    const reglaEspecifica = f.porRegla === false || !GENERICAS.has(f.escena);
    let id = idLLM && (!GENERICAS.has(idLLM) || !reglaEspecifica) ? idLLM : f.escena;
    if (f.kind === 'closing') id = 'cta_card';
    else if (id === 'cta_card') id = f.escena === 'cta_card' ? DEFAULT_POR_KIND[f.kind] ?? 'network_map' : f.escena;
    return {
      frase: f.frase,
      kind: f.kind,
      escena: id,
      modo: modoDeFrase(f.kind, f.frase),
      camara: CAMARAS.includes(llm.camara) ? llm.camara : camaraPorDefecto(id, 0),
      texto: limpiarTexto(llm.texto) || f.texto,
      parametros: llm.parametros && typeof llm.parametros === 'object' ? llm.parametros : f.parametros,
      porRegla: !idLLM && f.porRegla,
    };
  });

  const noCierre = escenas.filter((e) => e.kind !== 'closing');
  const genericas = noCierre.filter((e) => GENERICAS.has(e.escena)).length;
  const ratio = noCierre.length ? genericas / noCierre.length : 0;
  const distintas = new Set(noCierre.map((e) => e.escena)).size;
  let ok = true;
  let motivo = null;
  const maxGenericas = Number(cfg.escenas?.max_genericas_ratio ?? 0.3);
  if (ratio > maxGenericas) {
    ok = false;
    motivo = `mas del ${Math.round(maxGenericas * 100)}% de las frases cayeron en escenas genericas (${genericas}/${noCierre.length})`;
  } else if (distintas < 2) {
    ok = false;
    motivo = 'el video depende de una sola escena';
  }
  return { ok, motivo, escenas, genericas, distintas, ratio: Number(ratio.toFixed(2)) };
}

export function storyboardResumen(storyboard) {
  return (storyboard?.escenas ?? [])
    .map((e, i) => {
      const info = escenaInfo(e.escena);
      const frase = e.frase.length > 78 ? `${e.frase.slice(0, 77)}…` : e.frase;
      return `${i + 1}. 「${frase}」 → ${e.escena}${info ? ` (${info.nombre})` : ''} · ${e.modo}`;
    })
    .join('\n');
}

