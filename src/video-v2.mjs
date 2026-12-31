/**
 * Produccion del video v3 (direccion hibrida): voz, mezcla con efectos suaves, render con las
 * escenas simuladas y los tokens v2, QA y hoja de fotogramas. Lo usan el diario y las muestras.
 */
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { ROOT, abs } from './config.mjs';
import { stripAccents } from './claims.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { buildCuesSuaves, measureLoudness, mixAudio } from './audio/mix.mjs';
import { planParts, profileFor, voiceLabel } from './speech.mjs';
import { synthesize } from './tts.mjs';
import { buildContactSheet } from './contact.mjs';
import { probeMedia } from './render.mjs';

const ENTRY = path.join(ROOT, 'remotion', 'v2', 'index.ts');
const COMPOSITION_ID = 'CybershieldV2';

/**
 * Acento por capitulo: naranja = riesgo (primera mitad del relato) y cian = solucion
 * (segunda mitad y cierre). Nunca se invierte dentro de un video.
 */
export function acentoDeCapitulo(indice, total) {
  if (indice >= total - 1) return 'cyan';
  return indice < Math.ceil((total - 1) / 2) ? 'orange' : 'cyan';
}

/** Contraste WCAG entre dos colores (seccion 4: minimo 7:1 en todo texto principal). */
export function contraste(hexA, hexB) {
  const lum = (hex) => {
    const n = parseInt(String(hex).replace('#', ''), 16);
    const canal = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * canal((n >> 16) & 255) + 0.7152 * canal((n >> 8) & 255) + 0.0722 * canal(n & 255);
  };
  const a = lum(hexA);
  const b = lum(hexB);
  const [claro, oscuro] = a > b ? [a, b] : [b, a];
  return Number(((claro + 0.05) / (oscuro + 0.05)).toFixed(2));
}

export function contrasteTokens() {
  return {
    texto_sobre_fondo: contraste('#FFFFFF', '#020A16'),
    apoyo_sobre_panel: contraste('#8FA3B8', '#0B1621'),
    apoyo_sobre_fondo: contraste('#8FA3B8', '#020A16'),
    naranja_sobre_fondo: contraste('#F89810', '#020A16'),
    cian_sobre_fondo: contraste('#00D8E8', '#020A16'),
    boton_cian: contraste('#020A16', '#00D8E8'),
  };
}

export const norm = (s) =>
  stripAccents(String(s ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Reparte las marcas de tiempo reales de la voz entre los capitulos del guion. */
export function repartirPalabras(capitulos, palabras, { minimo = 28, maximo = 38 } = {}) {
  const tokens = palabras.map((w) => ({ ...w, key: norm(w.text) }));
  let cursor = 0;
  let inicioPrevio = 0;
  const salida = [];
  for (const cap of capitulos) {
    const esperadas = norm(cap.voz).split(' ').filter(Boolean);
    const encontradas = [];
    let j = cursor;
    for (const esperada of esperadas) {
      const limite = Math.min(tokens.length, j + 6);
      let k = j;
      while (k < limite && tokens[k].key !== esperada) k += 1;
      if (k >= limite) continue;
      encontradas.push(tokens[k]);
      j = k + 1;
    }
    let inicio = inicioPrevio;
    let duracion = Math.max(4.5, Number(cap.duracion_s ?? 5));
    if (encontradas.length) {
      inicio = Math.max(inicioPrevio, encontradas[0].start - 0.3);
      const finVoz = encontradas[encontradas.length - 1].end;
      duracion = Math.max(4.5, finVoz - inicio + (cap.escena === 'cta_cierre' ? 0.8 : 0.55));
      cursor = j;
    }
    const inicioR = Number(inicio.toFixed(2));
    const duracionR = Number(Math.min(6.9, duracion).toFixed(2));
    salida.push({ cap, inicio: inicioR, duracion: duracionR, palabras: encontradas.length });
    inicioPrevio = Number((inicioR + duracionR).toFixed(2));
  }
  const total = Number((inicioPrevio + 0.35).toFixed(2));
  return { capitulos: salida, duracionTotal: total, rango: total >= minimo && total <= maximo };
}

/** Props de Remotion a partir del guion (sin guion en pantalla: escenas, etiquetas y chips). */
export function buildProps({ guion, reparto, audioSrc, sitio = 'cybershieldti.net' }) {
  const total = reparto.capitulos.length;
  const capitulos = reparto.capitulos.map(({ cap, inicio, duracion }, i) => ({
    escena: cap.escena,
    etiquetas: cap.etiquetas ?? [],
    chip: cap.chip ?? null,
    acento: acentoDeCapitulo(i, total),
    cta: cap.escena === 'cta_cierre' ? guion.cta.linea : null,
    inicio,
    duracion,
  }));
  if (capitulos.length) {
    const ultimo = capitulos[capitulos.length - 1];
    ultimo.duracion = Number(Math.max(ultimo.duracion, reparto.duracionTotal - ultimo.inicio).toFixed(2));
  }
  return { fps: 30, width: 1080, height: 1920, duracion: reparto.duracionTotal, tema: guion.tema, servicio: guion.servicio, sitio, capitulos, audioSrc };
}

export function copiarFuentes(workDir) {
  const dest = path.join(workDir, 'fuentes');
  fs.mkdirSync(dest, { recursive: true });
  for (const f of ['space-grotesk-700.woff2', 'space-mono-700.woff2', 'OFL-SpaceGrotesk.txt', 'OFL-SpaceMono.txt']) {
    const src = abs(`assets/fuentes/v2/${f}`);
    if (!fs.existsSync(src)) throw new Error(`Falta assets/fuentes/v2/${f}. Ejecuta: node scripts/fetch-fuentes-v2.mjs`);
    fs.copyFileSync(src, path.join(dest, f));
  }
}

async function prepararVoz({ cfg, guion, workVideoDir, log }) {
  // La voz es exactamente lo que dicen los capitulos (el cierre ya es el ultimo capitulo).
  const parts = guion.capitulos.map((c) => c.voz);
  if (!parts.length) throw new Error('El guion no tiene capitulos con voz.');
  const intentos = [cfg.voice?.profile ?? 'J', cfg.voice?.fallback_profile ?? 'G', 'C', 'D'].filter((v, i, a) => v && a.indexOf(v) === i);
  let ultimoError = null;
  for (const letra of intentos) {
    try {
      const profile = profileFor(cfg, letra);
      const speech = planParts({ cfg, parts, profile });
      log.info(`voz: ${voiceLabel(profile)} (${speech.utterances.length} segmentos)`);
      const mp3Path = path.join(workVideoDir, 'voice.mp3');
      const wordsPath = path.join(workVideoDir, 'words.json');
      const { words, stats } = await synthesize({ speech, cfg, mp3Path, wordsPath });
      fs.writeFileSync(wordsPath, JSON.stringify({ words, stats }, null, 1), 'utf8');
      return { words, profile, stats };
    } catch (err) {
      ultimoError = err;
      log.warn(`voz ${letra} fallo (${err.message}); se intenta la siguiente de respaldo.`);
    }
  }
  throw ultimoError ?? new Error('No se pudo sintetizar la voz.');
}

export function problemasDeVideo(info, filePath, cfg) {
  const problemas = [];
  if (info.width !== cfg.video.width || info.height !== cfg.video.height) problemas.push(`resolucion ${info.width}x${info.height}`);
  if (!info.hasAudio) problemas.push('sin pista de audio');
  const dur = Number(info.durationSeconds ?? 0);
  if (dur < 28 || dur > 38) problemas.push(`duracion ${dur.toFixed(2)} s fuera de 28 a 38 s`);
  const pesoMb = fs.statSync(filePath).size / 1024 / 1024;
  if (pesoMb > 18) problemas.push(`peso ${pesoMb.toFixed(1)} MB mayor a 18 MB`);
  return problemas;
}

/**
 * Produce el video completo: voz, mezcla, render, QA y hoja de fotogramas.
 * Deja el MP4 en outDir/videoName y devuelve los datos para la metadata.
 */
export async function producirVideoV2({ cfg, guion, outDir, videoName, workDir = null, log, renderizar = true }) {
  const work = workDir ?? path.join(outDir, 'work');
  const workVideoDir = path.join(work, 'video');
  fs.mkdirSync(workVideoDir, { recursive: true });
  copiarFuentes(work);

  const started = Date.now();
  const { words, profile, stats } = await prepararVoz({ cfg, guion, workVideoDir, log });
  log.info(`voz: ${words.length} palabras en ${((Date.now() - started) / 1000).toFixed(1)} s`);

  const reparto = repartirPalabras(guion.capitulos, words);
  // El video nunca puede quedar mas corto que la voz: si sobra audio, se alarga el hold final.
  const vozEnd = words.length ? words[words.length - 1].end : 0;
  if (reparto.duracionTotal < vozEnd + 0.3) {
    const ajuste = Number((vozEnd + 0.45).toFixed(2));
    log.warn(`audio termina en ${vozEnd.toFixed(2)} s y el video en ${reparto.duracionTotal} s; se ajusta a ${ajuste} s.`);
    reparto.duracionTotal = ajuste;
    reparto.rango = ajuste >= 28 && ajuste <= 38;
  }
  const ultimo = reparto.capitulos[reparto.capitulos.length - 1];
  log.info(`capitulos: ${reparto.capitulos.map((c) => `${c.cap.escena}@${c.inicio}s(${c.duracion}s)`).join(' ')} · total ${reparto.duracionTotal} s`);

  const catalog = loadCatalog(cfg);
  const { track: music } = pickTrack(catalog, { mood: 'confiable', lastUsed: [], noRepeat: 0 });
  const taglineStart = Number((ultimo.inicio + 0.9).toFixed(2));
  const timeline = { segments: [], closingStart: ultimo.inicio, taglineStart, durationSeconds: reparto.duracionTotal, words };
  const cfgAudio = { ...cfg, audio: { ...cfg.audio, sfx_gain_db: -18 } };
  const cuesSuaves = buildCuesSuaves(reparto.capitulos.map((c) => ({ escena: c.cap.escena, inicio: c.inicio })), taglineStart);
  const audio = await mixAudio({ cfg: cfgAudio, workVideoDir, timeline, music, log, cuesOverride: cuesSuaves });
  log.info(`audio: ${audio.stats.lufs} LUFS · pico ${audio.stats.truePeakDb} dBTP · ${audio.cues.length} efectos suaves a -18 dBFS`);

  const props = buildProps({ guion, reparto, audioSrc: 'work/video/mix.wav', sitio: cfg.brand.site });
  const outputLocation = path.join(outDir, videoName);
  const salida = {
    reparto,
    props,
    voz: { perfil: profile.letter, etiqueta: voiceLabel(profile), palabras: words.length, stats },
    audio: { lufs: audio.stats.lufs, truePeakDb: audio.stats.truePeakDb, musica: music.file, efectos: audio.cues.length, gananciaEfectosDb: -18 },
    timeline,
    duracion: reparto.duracionTotal,
  };
  if (!renderizar) return { ...salida, videoPath: null };

  const serveUrl = await bundle({ entryPoint: ENTRY, publicDir: outDir, onProgress: () => undefined });
  const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps: props, logLevel: 'error' });
  const t0 = Date.now();
  let ultimoPaso = -1;
  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    audioCodec: 'aac',
    audioBitrate: '128k',
    crf: 23,
    pixelFormat: 'yuv420p',
    imageFormat: 'jpeg',
    jpegQuality: 92,
    concurrency: cfg.video.concurrency ?? null,
    outputLocation,
    inputProps: props,
    logLevel: 'error',
    timeoutInMilliseconds: 600000,
    overwrite: true,
    onProgress: ({ progress }) => {
      const paso = Math.floor(progress * 4);
      if (paso !== ultimoPaso) {
        ultimoPaso = paso;
        log.info(`render: ${Math.min(100, paso * 25)}%`);
      }
    },
  });
  const renderSeconds = Number(((Date.now() - t0) / 1000).toFixed(1));
  log.info(`render: ${renderSeconds} s`);

  const info = await probeMedia(outputLocation);
  const problemas = problemasDeVideo(info, outputLocation, cfg);
  const final = measureLoudness(outputLocation);
  const pesoMb = Number((fs.statSync(outputLocation).size / 1024 / 1024).toFixed(2));
  log.info(`validacion: ${info.width}x${info.height} ${info.fps} fps ${Number(info.durationSeconds).toFixed(2)} s ${pesoMb} MB · ${final.lufs} LUFS · pico ${final.truePeakDb} dBTP`);
  if (problemas.length) log.warn(`problemas: ${problemas.join('; ')}`);

  const sheet = buildContactSheet({
    cfg,
    videoPath: outputLocation,
    outDir,
    durationSeconds: info.durationSeconds ?? reparto.duracionTotal,
    closingStart: timeline.closingStart,
    log,
  });
  const tokens = contrasteTokens();
  const minimoToken = Math.min(...Object.values(tokens));
  log.info(`contraste de tokens: minimo ${minimoToken} (umbral 7)`);

  return {
    ...salida,
    videoPath: outputLocation,
    renderSeconds,
    pesoMb,
    validacion: { ...info, fps: info.fps ? Number(Number(info.fps).toFixed(2)) : null, lufs: final.lufs, truePeakDb: final.truePeakDb, problemas },
    hoja: sheet?.sheet ? path.relative(ROOT, sheet.sheet).split(path.sep).join('/') : null,
    contrasteTokens: tokens,
  };
}
