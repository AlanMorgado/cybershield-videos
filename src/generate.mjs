/**
 * Generacion diaria del video (motor v2): tema del dia (tendencias + banco), guion por capitulos
 * con compuerta de tono y anti-repeticion, voz, mezcla, render con plantillas v2, QA, hoja de
 * fotogramas y metadata lista para aprobar en Telegram y publicar con UTM.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { abs, loadConfig } from './config.mjs';
import { findFfmpeg } from './audio/mix.mjs';
import { buildPosts, utmLink } from './content.mjs';
import { advancePillar, planOf, resolveDay } from './calendar.mjs';
import { resolveNow, weekdayName } from './dates.mjs';
import { UserFacingError } from './errors.mjs';
import { llmLabel } from './llm.mjs';
import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';
import { NETWORKS, VIDEO_STATUS, emptyNetworks, getDay, readState, saveState } from './state.mjs';
import { sentenceSplit } from './claims.mjs';
import { vozCompleta } from './tono.mjs';
import { rutaSegura, validarUtm } from './utm.mjs';
import { producirVideoV2 } from './video-v2.mjs';
import { guionDelDia, historialDeEstado, registrarGuionEnEstado, storyboardTextoV2, temaDelDia } from './guion-v2.mjs';

const log = createLogger('generate');
const INDEX = 1;

function secondsSince(start) {
  return Number(((Date.now() - start) / 1000).toFixed(1));
}

/** Mantiene el MP4 en el limite configurado (18 MB) para poder descargarlo con la API de Telegram. */
function ensureMaxSize({ cfg, filePath, log: logger }) {
  const maxBytes = Number(cfg.video.max_megabytes ?? 18) * 1024 * 1024;
  let size = fs.statSync(filePath).size;
  if (size <= maxBytes) return;
  const ffmpeg = findFfmpeg();
  const baseCrf = Number(cfg.video.crf ?? 20);
  for (let step = 0; step < 3 && size > maxBytes; step += 1) {
    const crf = baseCrf + 3 + step * 3;
    const tmp = `${filePath}.small.mp4`;
    logger.warn(`render: ${(size / 1024 / 1024).toFixed(1)} MB > limite; se recodifica con CRF ${crf}.`);
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    );
    if (res.status !== 0 || !fs.existsSync(tmp)) {
      logger.warn(`render: no se pudo recodificar (${(res.stderr || '').trim().split('\n').pop() || 'sin detalle'}).`);
      fs.rmSync(tmp, { force: true });
      return;
    }
    size = fs.statSync(tmp).size;
    fs.rmSync(filePath, { force: true });
    fs.renameSync(tmp, filePath);
    logger.info(`render: tamano final ${(size / 1024 / 1024).toFixed(1)} MB.`);
  }
}

function descripcionesUtiles(guion) {
  const respaldo = `${guion.titulo}. ${guion.cta.linea}`;
  const out = {};
  for (const red of ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok']) {
    out[red] = String(guion.descripciones?.[red] ?? '').trim() || respaldo;
  }
  return out;
}

export async function runGenerate({ dryRun = false, fechaSimulada = null, forceRegenerate = false, stateFile = null, musicOverride = null, servicio = null, escenario = null } = {}) {
  void musicOverride;
  const cfg = loadConfig();
  const now = resolveNow(cfg, fechaSimulada);
  const state = readState(stateFile);
  const spec = resolveDay(cfg, now, state);
  const stamp = `${now.dateStr} ${now.timeStr}${now.simulated ? ' (simulada)' : ''}`;

  if (!spec) {
    log.info(`${stamp}: ${weekdayName(now.dateStr)} es dia de descanso (no esta en config.calendar). No se genera video.`);
    return null;
  }

  const outDir = abs(path.join('out', now.dateStr));
  const workDir = path.join(outDir, 'work');
  const outputLocation = path.join(outDir, `video_${INDEX}.mp4`);

  const existing = state.days[now.dateStr]?.videos?.[String(INDEX)];
  const closed = [VIDEO_STATUS.ERROR, VIDEO_STATUS.DESCARTADO, VIDEO_STATUS.OMITIDO];
  if (!dryRun && !forceRegenerate && existing?.status && !closed.includes(existing.status) && (existing.fileId || fs.existsSync(abs(existing.video)))) {
    log.info(`${stamp}: video ya generado (${existing.status}), se omite (estado).`);
    return null;
  }

  fs.mkdirSync(workDir, { recursive: true });
  const startedAll = Date.now();
  log.info(`Generacion v2 ${stamp}${dryRun ? ' [dry-run]' : ''}: ${spec.theme} / ${spec.pillar} - LLM ${llmLabel(cfg)} - semana ISO ${now.isoWeek}`);

  // 1) Tema del dia y guion con compuerta de tono + anti-repeticion.
  const historial = historialDeEstado(state);
  const tema = await temaDelDia({ historial, fecha: now.dateStr, servicio, escenario });
  tema.ruta = rutaSegura(tema.servicio);
  const empezadoGuion = Date.now();
  const resultado = await guionDelDia({ cfg, tema, historial, fecha: now.dateStr });
  if (resultado.respaldo) log.warn('se uso el guion de respaldo (el LLM no paso la compuerta en 3 intentos).');
  if (!resultado.ok) {
    const detalle = resultado.problemas.join('; ');
    log.error(`no se pudo generar el guion v2: ${detalle}`);
    if (!dryRun) await sendTelegram(`[cybershield-videos] El guion de hoy no paso la compuerta tras ${resultado.intentos} intentos: ${detalle}`);
    throw new UserFacingError(`No se pudo generar el guion v2 (${tema.escenario}): ${detalle}`);
  }
  const guion = resultado.guion;
  const guionSeconds = secondsSince(empezadoGuion);
  log.info(`guion v2: ${guionSeconds} s · ${resultado.metricas.palabrasPorFrase.promedio} palabras/frase · ${resultado.metricas.duracionTotal} s de guion · similitud max ${resultado.similitudMaxima}`);

  // 2) Voz, mezcla, render v2, QA y hoja de fotogramas.
  const produccion = await producirVideoV2({ cfg, guion, outDir, videoName: `video_${INDEX}.mp4`, workDir, log });
  ensureMaxSize({ cfg, filePath: outputLocation, log });
  if (produccion.validacion?.problemas?.length) {
    const detalle = produccion.validacion.problemas.join('; ');
    if (!dryRun) await sendTelegram(`[cybershield-videos] El video de hoy no paso el QA: ${detalle}`);
    throw new UserFacingError(`Video v2 invalido: ${detalle}`);
  }

  // 3) Metadata y enlaces con UTM del mapa de landings.
  const createdAt = new Date().toISOString();
  const descripciones = descripcionesUtiles(guion);
  guion.descripciones = descripciones;
  const posts = buildPosts({ descriptions: descripciones, hashtags: guion.hashtags }, cfg, {
    dateStr: now.dateStr,
    index: INDEX,
    servicio: tema.servicio,
    tema: guion.tema,
  });
  const links = Object.fromEntries(NETWORKS.map((net) => [net, utmLink(cfg, net, now.dateStr, INDEX, { servicio: tema.servicio, tema: guion.tema })]));
  for (const [net, enlace] of Object.entries(links)) {
    const qa = validarUtm(enlace, { red: net });
    if (!qa.ok) throw new UserFacingError(`UTM invalido para ${net}: ${qa.problemas.join('; ')}`);
  }
  const frases = sentenceSplit(vozCompleta(guion));
  const anclas = [...new Set(guion.capitulos.flatMap((c) => c.ancla ?? []))];
  const metadata = {
    date: now.dateStr,
    index: INDEX,
    weekday: now.dayKey,
    weekdayLabel: spec.label,
    isoWeek: now.isoWeek,
    seriesId: spec.seriesId,
    series: tema.servicio,
    theme: guion.tema,
    pillar: spec.pillar,
    service: tema.servicio,
    motor: 'v2',
    respaldo: Boolean(resultado.respaldo),
    title: guion.titulo,
    youtubeTitle: guion.titulo,
    hookLine: (guion.capitulos[0]?.etiquetas?.[0] ?? guion.tema).slice(0, 40),
    hook: frases[0] ?? '',
    points: frases.slice(1, 4),
    cta: guion.cta.linea,
    claims: anclas,
    tagline: cfg.brand.tagline,
    site: cfg.brand.site,
    hashtags: guion.hashtags,
    narration: vozCompleta(guion),
    descriptions: posts,
    links,
    stock: null,
    tema: { escenario: tema.escenario, dominio: tema.dominio, origen: tema.origen, tendencia: tema.tendencia ?? null },
    storyboard: {
      texto: storyboardTextoV2(guion),
      escenas: guion.capitulos.map((c) => ({ escena: c.escena, nombre: c.nombre, voz: c.voz, etiquetas: c.etiquetas, chip: c.chip ?? null, ancla: c.ancla ?? [], duracion: c.duracion_s })),
    },
    montaje: {
      shots: produccion.props.capitulos,
      sequence: produccion.props.capitulos.map((c) => `${c.escena}@${c.inicio}s`),
      distinctScenes: new Set(guion.capitulos.map((c) => c.escena)).size,
      durationSeconds: produccion.duracion,
    },
    audio: {
      voice: produccion.voz.perfil,
      voiceLabel: produccion.voz.etiqueta,
      voiceStats: produccion.voz.stats ?? null,
      music: { file: `assets/audio/musica/${produccion.audio.musica}`, title: produccion.audio.musica },
      sfx: produccion.audio.efectos,
      mix: { lufs: produccion.audio.lufs, truePeak: produccion.audio.truePeakDb, efectosDb: produccion.audio.gananciaEfectosDb },
    },
    audioFinal: { lufs: produccion.validacion.lufs, truePeakDb: produccion.validacion.truePeakDb },
    contactSheet: produccion.hoja,
    contrast: produccion.contrasteTokens ?? null,
    timeline: { closingStart: produccion.timeline.closingStart, taglineStart: produccion.timeline.taglineStart },
    video: `out/${now.dateStr}/video_${INDEX}.mp4`,
    durationSeconds: produccion.validacion.durationSeconds,
    sizeBytes: fs.statSync(outputLocation).size,
    validation: produccion.validacion,
    tone: resultado.metricas,
    llm: { label: llmLabel(cfg), tokensPerSecond: resultado.tokensPerSecond, intentos: resultado.intentos },
    generadoEn: { guionSeconds, renderSeconds: produccion.renderSeconds, totalSeconds: secondsSince(startedAll) },
    generatedAt: createdAt,
    dryRun,
  };
  fs.writeFileSync(path.join(outDir, `video_${INDEX}.json`), JSON.stringify(metadata, null, 2) + '\n', 'utf8');
  fs.writeFileSync(
    path.join(outDir, 'metadata.json'),
    JSON.stringify({ date: now.dateStr, weekday: now.dayKey, weekdayLabel: spec.label, isoWeek: now.isoWeek, dryRun, videos: [metadata] }, null, 2) + '\n',
    'utf8',
  );

  if (!dryRun) {
    const day = getDay(state, now.dateStr);
    day.plan = planOf(spec);
    day.videos[String(INDEX)] = {
      index: INDEX,
      status: VIDEO_STATUS.GENERADO,
      seriesId: spec.seriesId,
      series: tema.servicio,
      pillar: spec.pillar,
      title: guion.titulo,
      video: metadata.video,
      metadata: `out/${now.dateStr}/video_${INDEX}.json`,
      meta: metadata,
      sizeBytes: metadata.sizeBytes,
      durationSeconds: produccion.validacion.durationSeconds,
      generatedAt: createdAt,
      updatedAt: createdAt,
      regenerations: existing?.regenerations ?? 0,
      music: produccion.audio.musica,
      networks: emptyNetworks(),
    };
    state.musicLastUsed = [...(state.musicLastUsed ?? []), produccion.audio.musica].slice(-12);
    registrarGuionEnEstado(state, guion, { fecha: now.dateStr });
    advancePillar(cfg, state, spec);
    saveState(state, stateFile);
  }

  log.info(`video_${INDEX}: listo (${Number(produccion.validacion.durationSeconds).toFixed(1)} s, 1080x1920, ${produccion.pesoMb} MB, ${produccion.validacion.lufs} LUFS)`);
  log.info(`tiempos: guion ${guionSeconds} s, render ${produccion.renderSeconds} s, total ${secondsSince(startedAll)} s${dryRun ? ' [dry-run: state.json sin cambios]' : ''}`);
  return metadata;
}

