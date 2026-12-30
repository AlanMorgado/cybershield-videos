/**
 * Anti-repeticion (seccion 9). historial.json guarda tema, servicio, escenario, gancho,
 * frases clave, plantillas y secuencia de escenas de cada video, aprobado o no.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { sentenceSplit, stripAccents } from './claims.mjs';

export const ARCHIVO = path.join(ROOT, 'historial.json');
const STOP = new Set(
  (
    'a al algo como con de del el ella en es esta este esto ha hay la las le les lo los mas me mi no nos o para pero por que se ' +
    'si sin sobre son su sus te tu un una uno y ya vas van va ser tiene tienen puede pueden desde hasta entre cada todo toda ' +
    'tambien cuando donde porque muy aqui asi eso esa ese'
  ).split(/\s+/),
);
const CIERRE = /agenda tu diagn[oó]stico gratuito( en cybershieldti\.net)?|pide tu diagn[oó]stico gratuito|revisa tu red sin costo/i;

export const normalizar = (texto) =>
  stripAccents(String(texto ?? ''))
    .toLowerCase()
    .replace(CIERRE, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));

export function trigramas(texto) {
  const palabras = normalizar(texto);
  const set = new Set();
  for (let i = 0; i + 2 < palabras.length; i += 1) set.add(`${palabras[i]} ${palabras[i + 1]} ${palabras[i + 2]}`);
  return set;
}

export function similitud(a, b) {
  const A = a instanceof Set ? a : trigramas(a);
  const B = b instanceof Set ? b : trigramas(b);
  if (!A.size || !B.size) return 0;
  let comunes = 0;
  for (const g of A) if (B.has(g)) comunes += 1;
  return Number((comunes / (A.size + B.size - comunes)).toFixed(4));
}

export function primerasPalabras(texto, n = 6) {
  return normalizar(texto).slice(0, n).join(' ');
}

export function cargarHistorial(archivo = ARCHIVO) {
  if (!fs.existsSync(archivo)) return { version: 1, videos: [] };
  const data = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  return { version: data.version ?? 1, videos: Array.isArray(data.videos) ? data.videos : [] };
}

export function guardarHistorial(historial, archivo = ARCHIVO) {
  fs.writeFileSync(archivo, JSON.stringify(historial, null, 2) + '\n', 'utf8');
}

export function entradaDeGuion(guion, { fecha }) {
  const texto = [...guion.capitulos.map((c) => c.voz), guion.cta?.linea ?? ''].join(' ');
  return {
    fecha,
    id: guion.id,
    tema: guion.tema,
    servicio: guion.servicio,
    escenario: guion.escenario,
    gancho: sentenceSplit(guion.capitulos[0].voz)[0] ?? '',
    frasesClave: guion.capitulos.flatMap((c) => sentenceSplit(c.voz)).slice(0, 4),
    texto,
    plantillas: guion.capitulos.map((c) => c.plantilla),
    secuenciaEscenas: guion.capitulos.map((c) => `${c.plantilla}:${c.nombre ?? ''}`),
    apertura: guion.capitulos[0].plantilla,
    resultado: 'pendiente',
  };
}

const diasEntre = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

/**
 * Devuelve { ok, problemas, similitudMaxima, motivo } contra el historial.
 * Limites: pareja servicio+escenario 60 dias, 6 primeras palabras del gancho,
 * similitud de 3-gramas <= 0.35, secuencia de plantillas y apertura del dia anterior.
 */
export function evaluarContraHistorial(entrada, historial, { fecha = entrada.fecha, maxSimilitud = 0.35 } = {}) {
  const problemas = [];
  const videos = historial.videos ?? [];
  let similitudMaxima = 0;
  let contra = null;
  const gancho = primerasPalabras(entrada.gancho);
  const tr = trigramas(entrada.texto ?? '');
  const aperturaAyer = videos.find((v) => diasEntre(v.fecha, fecha) === 1 && v.fecha < fecha);

  for (const v of videos) {
    if (v.id && entrada.id && v.id === entrada.id) continue;
    if (v.servicio === entrada.servicio && v.escenario === entrada.escenario && diasEntre(v.fecha, fecha) <= 60) {
      problemas.push(`servicio y escenario repetidos de ${v.fecha} (${entrada.servicio} / ${entrada.escenario})`);
    }
    if (gancho && primerasPalabras(v.gancho) === gancho) {
      problemas.push(`el gancho comparte las 6 primeras palabras con el video de ${v.fecha}`);
    }
    const sim = similitud(tr, v.texto ?? '');
    if (sim > similitudMaxima) {
      similitudMaxima = sim;
      contra = v.fecha;
    }
    if (sim > maxSimilitud) problemas.push(`similitud ${sim} con el video de ${v.fecha} (maximo ${maxSimilitud})`);
    if (JSON.stringify(v.plantillas ?? []) === JSON.stringify(entrada.plantillas ?? [])) {
      problemas.push(`secuencia de plantillas repetida del video de ${v.fecha}`);
    }
  }
  if (aperturaAyer && aperturaAyer.apertura === entrada.apertura) {
    problemas.push(`misma plantilla de apertura que el dia anterior (${aperturaAyer.fecha})`);
  }
  return { ok: problemas.length === 0, problemas: [...new Set(problemas)], similitudMaxima, contra };
}

export function registrarEnHistorial(entrada, historial) {
  const videos = historial.videos.filter((v) => v.id !== entrada.id);
  videos.push(entrada);
  videos.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  historial.videos = videos.slice(-400);
  return historial;
}
