/**
 * Muestra visual v2: toma uno de los guiones de muestra (seccion 14), sintetiza la voz,
 * mezcla audio suave, renderiza con las plantillas y tokens v2 y entrega el MP4.
 * Uso: node src/cli.mjs muestra-video [--muestra muestra_alerta] [--sin-telegram]
 */
import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { ROOT, abs, loadConfig } from './config.mjs';
import { loadClaims, stripAccents } from './claims.mjs';
import { createLogger } from './logger.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { buildCuesSuaves, measureLoudness, mixAudio } from './audio/mix.mjs';
import { planParts, profileFor, voiceLabel } from './speech.mjs';
import { synthesize } from './tts.mjs';
import { buildContactSheet } from './contact.mjs';
import { probeMedia } from './render.mjs';
import { sendTelegram } from './notify.mjs';
import { ownerChatId, sendVideo } from './telegram.mjs';
import { MUESTRAS } from './muestras-guiones.mjs';
import { analizarGuion } from './tono.mjs';
import { rutaDeServicio } from './utm.mjs';

const log = createLogger('muestra-video');
const ENTRY = path.join(ROOT, 'remotion', 'v2', 'index.ts');
const COMPOSITION_ID = 'CybershieldV2';

/** Acento por plantilla: naranja = riesgo, cian = solucion (nunca se invierte en un video). */
const ACENTO_POR_PLANTILLA = {
  alert_hook: 'orange',
  stat_block: 'orange',
  bridge_rings: 'orange',
  split_compare: 'orange',
  slogan_stack: 'cyan',
  product_card: 'cyan',
  trust_cards: 'cyan',
  cta_button: 'cyan',
};

const norm = (s) =>
  stripAccents(String(s ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Reparte las marcas de tiempo reales de la voz entre los capitulos del guion:
 * cada capitulo dura lo que marcan sus palabras (seccion 11).
 */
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
      duracion = Math.max(4.5, finVoz - inicio + (cap.plantilla === 'cta_button' ? 0.8 : 0.55));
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

/** Props de Remotion a partir del guion y del reparto real de la voz. */
export function buildProps({ guion, reparto, palabras, audioSrc, sitio = 'cybershieldti.net' }) {
  const capitulos = reparto.capitulos.map(({ cap, inicio, duracion }) => ({
    plantilla: cap.plantilla,
    etiqueta: String(cap.nombre ?? cap.plantilla).toUpperCase(),
    pantalla: cap.pantalla ?? [],
    chip: cap.chip ?? null,
    acento: ACENTO_POR_PLANTILLA[cap.plantilla] ?? 'cyan',
    cta: cap.plantilla === 'cta_button' ? guion.cta.linea : null,
    inicio,
    duracion,
  }));
  // El ultimo capitulo cubre el hold final: nunca queda un hueco sin plantilla.
  if (capitulos.length) {
    const ultimo = capitulos[capitulos.length - 1];
    ultimo.duracion = Number(Math.max(ultimo.duracion, reparto.duracionTotal - ultimo.inicio).toFixed(2));
  }
  return {
    fps: 30,
    width: 1080,
    height: 1920,
    duracion: reparto.duracionTotal,
    tema: guion.tema,
    servicio: guion.servicio,
    sitio,
    capitulos,
    palabras: palabras.map((w) => ({ text: w.text, start: w.start, end: w.end })),
    audioSrc,
  };
}

function copiarFuentes(workDir) {
  const dest = path.join(workDir, 'fuentes');
  fs.mkdirSync(dest, { recursive: true });
  for (const f of ['space-grotesk-700.woff2', 'space-mono-700.woff2', 'OFL-SpaceGrotesk.txt', 'OFL-SpaceMono.txt']) {
    const src = abs(`assets/fuentes/v2/${f}`);
    if (!fs.existsSync(src)) throw new Error(`Falta assets/fuentes/v2/${f}. Ejecuta: node scripts/fetch-fuentes-v2.mjs`);
    fs.copyFileSync(src, path.join(dest, f));
  }
}

async function prepararVoz({ cfg, guion, workVideoDir }) {
  const parts = [...guion.capitulos.map((c) => c.voz), guion.cta.linea];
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

function problemasDeVideo(info, filePath, cfg) {
  const problemas = [];
  if (info.width !== cfg.video.width || info.height !== cfg.video.height) problemas.push(`resolucion ${info.width}x${info.height}`);
  if (!info.hasAudio) problemas.push('sin pista de audio');
  const dur = Number(info.durationSeconds ?? 0);
  if (dur < 28 || dur > 38) problemas.push(`duracion ${dur.toFixed(2)} s fuera de 28 a 38 s`);
  const pesoMb = fs.statSync(filePath).size / 1024 / 1024;
  if (pesoMb > 18) problemas.push(`peso ${pesoMb.toFixed(1)} MB mayor a 18 MB`);
  return problemas;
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

export async function runMuestraVideo({ muestraId = 'muestra_alerta', enviarTelegram = true, renderizar = true } = {}) {
  const cfg = loadConfig();
  const guion = MUESTRAS.find((m) => m.id === muestraId) ?? MUESTRAS[0];
  const claimData = loadClaims();
  const gate = analizarGuion(guion, { claimData, cfg });
  if (!gate.ok) throw new Error(`La muestra ${guion.id} no pasa la compuerta de tono: ${gate.problemas.join('; ')}`);

  const outDir = abs(path.join('out', `muestra-v2-${guion.id}`));
  const workDir = path.join(outDir, 'work');
  const workVideoDir = path.join(workDir, 'video');
  fs.mkdirSync(workVideoDir, { recursive: true });
  log.info(`muestra visual ${guion.id} · publish_mode=${cfg.publish_mode} · tono OK`);

  copiarFuentes(workDir);
  const started = Date.now();
  const { words, profile, stats } = await prepararVoz({ cfg, guion, workVideoDir });
  log.info(`voz: ${words.length} palabras en ${((Date.now() - started) / 1000).toFixed(1)} s`);

  const reparto = repartirPalabras(guion.capitulos, words);
  const ultimo = reparto.capitulos[reparto.capitulos.length - 1];
  log.info(`capitulos: ${reparto.capitulos.map((c) => `${c.cap.plantilla}@${c.inicio}s(${c.duracion}s)`).join(' ')} · total ${reparto.duracionTotal} s`);
  if (!reparto.rango) log.warn(`duracion ${reparto.duracionTotal} s fuera de 28 a 38 s`);

  const catalog = loadCatalog(cfg);
  const { track: music } = pickTrack(catalog, { mood: 'confiable', lastUsed: [], noRepeat: 0 });
  const taglineStart = Number((ultimo.inicio + 0.9).toFixed(2));
  const timeline = { segments: [], closingStart: ultimo.inicio, taglineStart, durationSeconds: reparto.duracionTotal, words };
  const cfgAudio = { ...cfg, audio: { ...cfg.audio, sfx_gain_db: -18 } };
  const cuesSuaves = buildCuesSuaves(reparto.capitulos.map((c) => ({ plantilla: c.cap.plantilla, inicio: c.inicio })), taglineStart);
  const audio = await mixAudio({ cfg: cfgAudio, workVideoDir, timeline, music, log, cuesOverride: cuesSuaves });
  log.info(`audio: ${audio.stats.lufs} LUFS · pico ${audio.stats.truePeakDb} dBTP · ${audio.cues.length} efectos suaves a -18 dBFS`);

  const props = buildProps({ guion, reparto, palabras: words, audioSrc: 'work/video/mix.wav', sitio: cfg.brand.site });
  const outputLocation = path.join(outDir, `muestra-v2-${guion.id}.mp4`);
  const metadata = {
    muestra: guion.id,
    nombre: guion.nombre,
    tema: guion.tema,
    servicio: guion.servicio,
    landing: rutaDeServicio(guion.servicio),
    escenario: guion.escenario,
    plantillas: reparto.capitulos.map((c) => c.cap.plantilla),
    duracion: reparto.duracionTotal,
    enRango: reparto.rango,
    tono: gate.metricas,
    voz: { perfil: profile.letter, etiqueta: voiceLabel(profile), palabras: words.length, stats },
    audio: { lufs: audio.stats.lufs, truePeakDb: audio.stats.truePeakDb, musica: music.file, efectos: audio.cues.length, gananciaEfectosDb: -18 },
    capitulos: props.capitulos,
    palabras: words,
    contrasteTokens: contrasteTokens(),
  };

  if (renderizar) {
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
    metadata.renderSeconds = Number(((Date.now() - t0) / 1000).toFixed(1));
    log.info(`render: ${metadata.renderSeconds} s`);

    const info = await probeMedia(outputLocation);
    const problemas = problemasDeVideo(info, outputLocation, cfg);
    const final = measureLoudness(outputLocation);
    metadata.video = path.relative(ROOT, outputLocation).split(path.sep).join('/');
    metadata.pesoMb = Number((fs.statSync(outputLocation).size / 1024 / 1024).toFixed(2));
    metadata.validacion = { ...info, lufs: final.lufs, truePeakDb: final.truePeakDb, problemas };
    log.info(`validacion: ${info.width}x${info.height} ${info.fps} fps ${Number(info.durationSeconds).toFixed(2)} s ${metadata.pesoMb} MB · ${final.lufs} LUFS · pico ${final.truePeakDb} dBTP`);
    if (problemas.length) log.warn(`problemas: ${problemas.join('; ')}`);

    const sheet = buildContactSheet({
      cfg,
      videoPath: outputLocation,
      outDir,
      durationSeconds: info.durationSeconds ?? metadata.duracion,
      closingStart: timeline.closingStart,
      log,
    });
    metadata.hoja = sheet?.sheet ? path.relative(ROOT, sheet.sheet).split(path.sep).join('/') : null;
    metadata.contraste = sheet?.contrast ?? null;
    if (sheet?.contrast) log.info(`contraste minimo ${sheet.contrast.minRatio} (umbral ${sheet.contrast.threshold})`);
  }

  fs.writeFileSync(path.join(outDir, 'muestra.json'), JSON.stringify(metadata, null, 2) + '\n', 'utf8');

  if (enviarTelegram && metadata.video) {
    const caption = [
      `MUESTRA VISUAL v2 · ${guion.nombre}`,
      `${metadata.capitulos.length} capítulos · ${metadata.duracion} s · ${metadata.pesoMb} MB`,
      `Plantillas: ${metadata.plantillas.join(' → ')}`,
      `Voz ${metadata.voz.etiqueta} · ${metadata.audio.lufs} LUFS · pico ${metadata.audio.truePeakDb} dBTP`,
      `Tono: ${gate.metricas.palabrasPorFrase.promedio} palabras/frase · ${gate.metricas.coincidenciasListaProhibida} en lista prohibida · pantalla=voz ${gate.metricas.congruenciaPantalla}/${gate.metricas.textosEnPantalla}`,
      `Tema de muestra: ${guion.tema} · ${guion.servicio}`,
    ]
      .join('\n')
      .slice(0, 1024);
    let enviado = false;
    const chatId = ownerChatId();
    try {
      if (chatId) {
        await sendVideo(chatId, outputLocation, { caption, duration: metadata.duracion, width: 1080, height: 1920 });
        enviado = true;
      }
    } catch (err) {
      log.warn(`no se pudo mandar el video a Telegram: ${err.message}`);
    }
    if (!enviado) {
      await sendTelegram(`${caption}\n\nEl MP4 queda en el artefacto de esta corrida.`);
      log.warn('Telegram no recibio el video: se avisa por texto y queda en el artefacto.');
    } else {
      log.info('muestra enviada a Telegram.');
    }
    metadata.telegram = enviado;
  }

  log.info(`listo: ${metadata.video ?? 'sin render'}`);
  return metadata;
}

