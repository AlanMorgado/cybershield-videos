import { chatJson } from './llm.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('edit');

function cleanText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 3 alternativas de titulo (max 70 caracteres, sin cifras ni promesas). */
export async function suggestTitles(cfg, meta) {
  const system = [
    'Eres editor de titulos para videos de ciberseguridad B2B en Mexico.',
    'Devuelve JSON {"titulares":["...","...","..."]} con 3 opciones de maximo 68 caracteres.',
    'Sin cifras, sin porcentajes, sin precios, sin promesas absolutas, sin signos de interrogacion al inicio, sin emojis.',
    'Deben ser claros para duenos de empresa, directos y distintos entre si.',
  ].join('\n');
  const user = [
    `Titulo actual: ${meta.title ?? ''}`,
    `Gancho: ${meta.hookLine ?? ''}`,
    `Tema: ${meta.series ?? ''} / ${meta.pillar ?? ''}`,
    'Devuelve solo el JSON.',
  ].join('\n');
  try {
    const { data } = await chatJson(cfg, { system, user, temperature: 0.8 });
    const list = (Array.isArray(data?.titulares) ? data.titulares : []).map((t) => cleanText(t, 68)).filter(Boolean);
    const unique = [...new Set(list)].slice(0, 3);
    if (unique.length) return unique;
  } catch (err) {
    log.warn(`sugerencias de titulo: ${err.message}`);
  }
  const base = cleanText(meta.title ?? meta.hookLine ?? 'Seguridad para tu empresa', 68);
  return [base, `${base} | CyberShield TI`.slice(0, 68), cleanText(meta.hookLine ?? base, 68)].filter((v, i, arr) => v && arr.indexOf(v) === i);
}

const RANGES = { linkedin: [240, 420], facebook: [200, 380], instagram: [170, 320], youtube: [200, 420], tiktok: [90, 200] };

function clampDesc(value, [min, max]) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) text = 'Protege la informacion de tu empresa con medidas claras y acompanamiento profesional.';
  if (text.length > max) {
    const cut = text.slice(0, max);
    const lastDot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    text = lastDot > min * 0.7 ? cut.slice(0, lastDot + 1) : `${cut.slice(0, max - 1).trim()}…`;
  }
  if (text.length < min) text = `${text} ${'Agenda tu diagnostico gratuito con CyberShield TI.'}`.trim().slice(0, max);
  return text;
}

/** 3 juegos de descripciones por red (mismo formato que el guion). */
export async function suggestDescriptions(cfg, meta) {
  const system = [
    'Eres editor de descripciones para videos de ciberseguridad B2B en Mexico.',
    'Devuelve JSON {"opciones":[{"linkedin":"...","facebook":"...","instagram":"...","youtube":"...","tiktok":"..."}, ...]} con 3 opciones.',
    'Cada opcion debe tener las 5 redes. Sin enlaces, sin hashtags, sin emojis, sin CTA, sin cifras inventadas, sin promesas absolutas.',
    `Longitudes: linkedin ${RANGES.linkedin.join('-')}, facebook ${RANGES.facebook.join('-')}, instagram ${RANGES.instagram.join('-')}, youtube ${RANGES.youtube.join('-')}, tiktok ${RANGES.tiktok.join('-')} caracteres.`,
    'Cada opcion con enfoque distinto (riesgo, beneficio, accion concreta).',
  ].join('\n');
  const user = [
    `Titulo: ${meta.title ?? ''}`,
    `Gancho: ${meta.hookLine ?? ''}`,
    `Narracion: ${meta.narration ?? ''}`,
    `Tema: ${meta.series ?? ''} / ${meta.pillar ?? ''}`,
    'Devuelve solo el JSON.',
  ].join('\n');
  try {
    const { data } = await chatJson(cfg, { system, user, temperature: 0.8 });
    const options = (Array.isArray(data?.opciones) ? data.opciones : []).map((opt) => {
      const out = {};
      for (const net of Object.keys(RANGES)) out[net] = clampDesc(opt?.[net], RANGES[net]);
      return out;
    });
    if (options.length) return options.slice(0, 3);
  } catch (err) {
    log.warn(`sugerencias de descripcion: ${err.message}`);
  }
  const fallback = {};
  for (const net of Object.keys(RANGES)) fallback[net] = clampDesc(meta.descriptions?.[net], RANGES[net]);
  return [fallback];
}
