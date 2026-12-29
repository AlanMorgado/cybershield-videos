import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { abs, loadConfig } from './config.mjs';
import { loadCatalog, pickTrack } from './audio/catalog.mjs';
import { findFfmpeg, measureLoudness, mixAudio } from './audio/mix.mjs';
import { buildPosts, buildTimeline, normalizeScript, scriptProblems, utmLink } from './content.mjs';
import { buildSpeechPlan, profileFor, voiceLabel } from './speech.mjs';
import { advancePillar, planOf, resolveDay } from './calendar.mjs';
import { resolveNow, weekdayName } from './dates.mjs';
import { UserFacingError } from './errors.mjs';
import { chatJson, llmLabel } from './llm.mjs';
import { createLogger } from './logger.mjs';
import { buildContactSheet } from './contact.mjs';
import { sendTelegram } from './notify.mjs';
import { buildSystemPrompt, buildUserPrompt, scriptSchema } from './prompt.mjs';
import { probeMedia } from './render.mjs';
import { buildStoryboard } from './escenas/storyboard.mjs';
import { buildMontaje } from './escenas/montaje.mjs';
import { bundleEscenas, LOOPS, prepareRunAssets, renderEscenas } from './escenas/render.mjs';
import { NETWORKS, VIDEO_STATUS, emptyNetworks, getDay, readState, saveState } from './state.mjs';
import { assignStock } from './stock.mjs';
import { synthesize } from './tts.mjs';

const log = createLogger('generate');
const INDEX = 1;

const PREGUNTAS = {
  alerta: '¿Qué revisarías primero en tu red?',
  tip: '¿Cuál de estos pasos aplicarías hoy?',
  red_asistida: '¿Revisarías tu red con IA?',
  diagnostico: '¿Por dónde empezarías?',
  mito_realidad: '¿Conocías este riesgo?',
  pregunta_semana: '¿Cómo lo resuelves en tu empresa?',
};

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function secondsSince(start) {
  return Number(((Date.now() - start) / 1000).toFixed(1));
}

function voiceLetterFromState(cfg, state) {
  const chosen = String(state?.voiceProfile ?? '').toUpperCase();
  return chosen && cfg.voice?.profiles?.[chosen] ? chosen : null;
}

async function prepareVoz({ cfg, spec, script, workVideoDir, state, dryRun = false }) {
  const mp3Path = path.join(workVideoDir, 'voice.mp3');
  const wordsPath = path.join(workVideoDir, 'words.json');
  let speech = buildSpeechPlan({ cfg, script, letter: voiceLetterFromState(cfg, state) });
  const narration = speech.narration;
  const cached = readJson(wordsPath);
  if (cached?.signature === speech.signature && cached?.narration === narration && fs.existsSync(mp3Path) && Array.isArray(cached.words)) {
    log.info(`voz: reutilizada de cache (${voiceLabel(speech.profile)})`);
    return { narration, ttsWords: cached.words, profile: speech.profile, voiceStats: cached.stats ?? null };
  }
  let synth;
  try {
    log.info(`voz: sintetizando ${spec.theme} (${voiceLabel(speech.profile)}, ${speech.utterances.length} segmentos)`);
    synth = await synthesize({ speech, cfg, mp3Path, wordsPath });
  } catch (err) {
    const fallback = profileFor(cfg, cfg.voice?.fallback_profile ?? 'G');
    if (speech.profile.engine === 'piper' || fallback.letter === speech.profile.letter) throw err;
    log.warn(`voz: fallo ${voiceLabel(speech.profile)} (${err.message}); se usa el respaldo ${voiceLabel(fallback)}.`);
    if (!dryRun) {
      await sendTelegram(
        `[cybershield-videos] La voz ${voiceLabel(speech.profile)} fallo: ${err.message}\nSe uso el respaldo automatico ${voiceLabel(fallback)}.`,
      );
    }
    speech = buildSpeechPlan({ cfg, script, letter: fallback.letter });
    synth = await synthesize({ speech, cfg, mp3Path, wordsPath });
  }
  const { words, stats } = synth;
  fs.writeFileSync(wordsPath, JSON.stringify({ signature: speech.signature, narration, words, stats }, null, 1), 'utf8');
  return { narration, ttsWords: words, profile: speech.profile, voiceStats: stats };
}

async function prepareGuion({ cfg, dateStr, spec, workVideoDir, forceRegenerate = false, state = null, dryRun = false }) {
  const cacheFile = path.join(workVideoDir, 'script.json');
  const cacheKey = `${dateStr}|${spec.seriesId}|${spec.pillar}`;
  const cached = cfg.llm.script_cache && !forceRegenerate ? readJson(cacheFile) : null;
  const attempts = 1 + (cfg.llm.script_retries ?? 2);
  let problems = [];
  let script = cached?.key === cacheKey ? cached.script : null;
  let storyboard = cached?.key === cacheKey ? cached.storyboard ?? null : null;
  let failedValidations = 0;
  let tokensPerSecond = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      if (!script) {
        const temperature = attempt === 1 ? cfg.llm.temperature : cfg.llm.retry_temperature;
        log.info(`guion: intento ${attempt}/${attempts} (temperatura ${temperature})`);
        const started = Date.now();
        const { data, metrics } = await chatJson(cfg, {
          system: buildSystemPrompt(cfg),
          user: buildUserPrompt(cfg, spec, { short: attempt > 1, problems }),
          temperature,
          schema: scriptSchema(),
        });
        if (metrics?.tokensPerSecond) tokensPerSecond = metrics.tokensPerSecond;
        script = normalizeScript(data);
        storyboard = null;
        log.info(`guion: respuesta del LLM en ${secondsSince(started)} s`);
      }
    } catch (err) {
      if (/No se pudo conectar/.test(err.message)) throw err;
      failedValidations += 1;
      problems = [err.message];
      log.warn(`guion rechazado: ${err.message}`);
      script = null;
      storyboard = null;
      continue;
    }

    problems = scriptProblems(script, cfg);
    if (problems.length) {
      failedValidations += 1;
      log.warn(`guion rechazado: ${problems.join('; ')}`);
      script = null;
      storyboard = null;
      continue;
    }

    if (!storyboard) {
      const startedSb = Date.now();
      storyboard = await buildStoryboard({ cfg, script });
      log.info(
        `storyboard: ${storyboard.escenas.length} frases, ${storyboard.distintas} escenas distintas, ${storyboard.genericas} genericas (${secondsSince(startedSb)} s)`,
      );
    }
    if (!storyboard.ok) {
      failedValidations += 1;
      problems = [`storyboard no congruente: ${storyboard.motivo} (regenera el guion con escenas especificas a lo que se dice)`];
      log.warn(`guion rechazado por congruencia: ${storyboard.motivo}`);
      script = null;
      storyboard = null;
      continue;
    }

    const startedVoice = Date.now();
    const { narration, ttsWords, profile: voiceProfile, voiceStats } = await prepareVoz({ cfg, spec, script, workVideoDir, state, dryRun });
    const voiceSeconds = secondsSince(startedVoice);
    const timeline = buildTimeline(script, cfg, ttsWords);
    const minNarration = cfg.video.min_seconds - cfg.video.hold_seconds - 0.3;
    const maxNarration = cfg.video.max_seconds - cfg.video.hold_seconds + 0.1;
    if (timeline.durationSeconds < minNarration || timeline.durationSeconds > maxNarration) {
      failedValidations += 1;
      problems = [`duracion de voz ${timeline.durationSeconds.toFixed(1)} s fuera de rango (${minNarration.toFixed(1)} a ${maxNarration.toFixed(1)} s)`];
      log.warn(`guion rechazado: ${problems[0]}`);
      script = null;
      storyboard = null;
      continue;
    }

    if (cfg.llm.script_cache) fs.writeFileSync(cacheFile, JSON.stringify({ key: cacheKey, script, storyboard }, null, 1), 'utf8');
    return { script, storyboard, narration, timeline, tokensPerSecond, failedValidations, voiceSeconds, voiceProfile, voiceStats };
  }

  throw new UserFacingError(`No se pudo generar el guion (${spec.theme}): ${problems.join('; ')}`);
}

function buildEscenasProps({ cfg, spec, script, timeline, montaje, audioSrc }) {
  return {
    width: cfg.video.width,
    height: cfg.video.height,
    fps: cfg.video.fps,
    durationSeconds: montaje.durationSeconds,
    shots: montaje.shots.map((s) => ({
      sceneId: s.sceneId,
      start: s.start,
      duration: s.duration,
      mode: s.mode,
      camera: s.camera,
      transition: s.transition,
      texto: s.texto,
      frase: s.frase,
      stock: s.stock ?? null,
    })),
    audioSrc,
    logoSrc: 'work/logo.png',
    brandName: cfg.brand.name,
    theme: spec.theme,
    hookLine: script.hookLine,
    site: cfg.brand.site,
    cta: script.cta,
    tagline: cfg.brand.tagline,
    accent: cfg.brand.accent ?? '#00DBDB',
    accentAlt: '#00C47F',
    words: timeline.words,
    closingStart: timeline.closingStart,
    taglineStart: timeline.taglineStart,
    commentQuestion: PREGUNTAS[spec.seriesId] ?? '¿Por dónde empezarías?',
    loops: LOOPS,
  };
}

function validateFinal(info, cfg) {
  const problems = [];
  if (info.width !== cfg.video.width || info.height !== cfg.video.height) problems.push(`resolucion ${info.width}x${info.height}`);
  if (!info.hasAudio) problems.push('sin pista de audio');
  const duration = info.durationSeconds ?? 0;
  if (duration < cfg.video.min_seconds - 0.3 || duration > cfg.video.max_seconds + 0.3) {
    problems.push(`duracion ${duration.toFixed(2)} s fuera de ${cfg.video.min_seconds}-${cfg.video.max_seconds} s`);
  }
  if (problems.length) throw new UserFacingError(`Video invalido: ${problems.join('; ')}`);
}

async function warnIfSlow(totalSeconds, stages) {
  if (totalSeconds <= 1800) return;
  log.warn(`Generacion lenta: ${(totalSeconds / 60).toFixed(1)} min (limite 30 min).`);
  const text = [
    `[cybershield-videos] La generacion tardo ${(totalSeconds / 60).toFixed(1)} min (limite 30 min en GitHub Actions).`,
    `Etapas: guion ${stages.script} s, voz ${stages.voice} s, audio ${stages.audio} s, render ${stages.render} s.`,
    'Opciones para acortarla sin bajar la calidad:',
    '1) Bajar video.concurrency a 3 en config.yaml (el ejecutor gratuito tiene 4 vCPU).',
    '2) Pre-renderizar capas reutilizables (assets/efectos ya se reutiliza) y guardarlas en cache de Actions.',
    '3) Hacer el guion mas corto (46 a 58 palabras) para reducir escenas y render.',
    '4) Usar el modelo Flash-Lite como LLM_MODEL en los secretos (guion mas rapido).',
  ].join('\n');
  await sendTelegram(text);
}

/** Mantiene el MP4 en el limite configurado (18 MB) para poder descargarlo con la API de Telegram. */
function ensureMaxSize({ cfg, filePath, log }) {
  const maxMb = Number(cfg.video.max_megabytes ?? 18);
  const maxBytes = maxMb * 1024 * 1024;
  let size = fs.statSync(filePath).size;
  if (size <= maxBytes) return;
  const ffmpeg = findFfmpeg();
  const baseCrf = Number(cfg.video.crf ?? 20);
  for (let step = 0; step < 3 && size > maxBytes; step += 1) {
    const crf = baseCrf + 3 + step * 3;
    const tmp = `${filePath}.small.mp4`;
    log.warn(`render: ${(size / 1024 / 1024).toFixed(1)} MB > ${maxMb} MB; se recodifica con CRF ${crf}.`);
    const res = spawnSync(
      ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', filePath, '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', tmp],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
    );
    if (res.status !== 0 || !fs.existsSync(tmp)) {
      log.warn(`render: no se pudo recodificar para reducir tamano (${(res.stderr || '').trim().split('\n').pop() || 'sin detalle'}).`);
      fs.rmSync(tmp, { force: true });
      return;
    }
    size = fs.statSync(tmp).size;
    if (size <= maxBytes || step === 2) {
      fs.rmSync(filePath, { force: true });
      fs.renameSync(tmp, filePath);
      log.info(`render: tamano final ${(size / 1024 / 1024).toFixed(1)} MB.`);
    } else {
      fs.rmSync(filePath, { force: true });
      fs.renameSync(tmp, filePath);
    }
  }
}

export async function runGenerate({ dryRun = false, fechaSimulada = null, forceRegenerate = false, stateFile = null, musicOverride = null } = {}) {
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
  const workVideoDir = path.join(workDir, `video_${INDEX}`);
  const outputLocation = path.join(outDir, `video_${INDEX}.mp4`);

  const existing = state.days[now.dateStr]?.videos?.[String(INDEX)];
  const closed = [VIDEO_STATUS.ERROR, VIDEO_STATUS.DESCARTADO, VIDEO_STATUS.OMITIDO];
  if (!dryRun && !forceRegenerate && existing?.status && !closed.includes(existing.status) && (existing.fileId || fs.existsSync(abs(existing.video)))) {
    log.info(`${stamp}: video ya generado (${existing.status}), se omite (estado).`);
    return null;
  }

  fs.mkdirSync(workVideoDir, { recursive: true });
  fs.copyFileSync(abs('assets/logo.png'), path.join(workDir, 'logo.png'));

  const startedAll = Date.now();
  log.info(
    `Generacion ${stamp}${dryRun ? ' [dry-run]' : ''}: ${spec.theme} / ${spec.pillar} - LLM ${llmLabel(cfg)} - semana ISO ${now.isoWeek}`,
  );

  const startedScript = Date.now();
  const { script, storyboard, narration, timeline, tokensPerSecond, failedValidations, voiceSeconds, voiceProfile, voiceStats } = await prepareGuion({
    cfg,
    dateStr: now.dateStr,
    spec,
    workVideoDir,
    forceRegenerate,
    state,
    dryRun,
  });
  const scriptSeconds = secondsSince(startedScript);
  log.info(
    `guion: ${scriptSeconds} s (incluye voz ${voiceSeconds} s y storyboard), validaciones fallidas: ${failedValidations}, tokens/s: ${tokensPerSecond ?? 'n/d'}`,
  );

  const minTps = cfg.llm.min_tokens_per_second;
  if (tokensPerSecond !== null && minTps && tokensPerSecond < minTps) {
    log.warn(`LLM por debajo de ${minTps} tokens/s (${tokensPerSecond}).`);
    await sendTelegram(
      `[cybershield-videos] El LLM genero a ${tokensPerSecond} tokens/s (menos de ${minTps}). Revisa el modelo o el equipo antes del siguiente video.`,
    );
  }

  const catalog = loadCatalog(cfg);
  let music = musicOverride ? catalog.tracks.find((t) => t.file === musicOverride) ?? null : null;
  let musicNote = music ? 'pista elegida por edicion' : null;
  if (!music) {
    const picked = pickTrack(catalog, {
      mood: spec.mood,
      lastUsed: state.musicLastUsed,
      noRepeat: cfg.audio.no_repeat_last,
    });
    music = picked.track;
    musicNote = picked.note;
  }
  if (musicNote) log.warn(`audio: ${musicNote}`);
  log.info(`audio: pista ${music.file} (${music.mood}, ${music.bpm} bpm, ${music.outOfRange ? 'fuera de rango' : 'en rango'})`);

  const montaje = buildMontaje({ cfg, timeline, storyboard, music, dateStr: now.dateStr });
  log.info(`montaje: ${montaje.shots.length} tomas · ${montaje.sequence.join(' > ')} · ${montaje.durationSeconds} s`);

  let stock = null;
  try {
    stock = await assignStock({ cfg, timeline, montaje, dateStr: now.dateStr });
    if (stock) {
      for (const copy of stock.copies) {
        const dest = path.join(workDir, copy.to);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(copy.from, dest);
        fs.copyFileSync(copy.bgFrom, path.join(workDir, copy.bgTo));
      }
      log.info(`stock: ${stock.clips.length} clips (${stock.sources.join(', ')}), ${stock.heroShots} tomas protagonistas · ${stock.credit}`);
    } else {
      log.info('stock: biblioteca vacía o deshabilitada; el video usa solo simulación.');
    }
  } catch (err) {
    log.warn(`stock: no se pudo usar (${err.message}); el video sigue con el fondo procedural.`);
  }

  const startedAudio = Date.now();
  const audio = await mixAudio({ cfg, workVideoDir, timeline, music, log, extraCues: montaje.extraCues });
  const audioSeconds = secondsSince(startedAudio);
  log.info(`audio: mezcla en ${audioSeconds} s (${audio.stats.lufs} LUFS, pico real ${audio.stats.truePeakDb} dBTP)`);

  prepareRunAssets(workDir);
  const serveUrl = await bundleEscenas(outDir);

  const startedRender = Date.now();
  log.info(`render: iniciando video_${INDEX}.mp4`);
  await renderEscenas({
    serveUrl,
    inputProps: buildEscenasProps({ cfg, spec, script, timeline, montaje, audioSrc: `work/video_${INDEX}/mix.wav` }),
    outputLocation,
    cfg,
    log,
  });
  const renderSeconds = secondsSince(startedRender);
  log.info(`render: terminado en ${renderSeconds} s`);

  ensureMaxSize({ cfg, filePath: outputLocation, log });
  const finalInfo = await probeMedia(outputLocation);
  validateFinal(finalInfo, cfg);
  const contact = buildContactSheet({
    cfg,
    videoPath: outputLocation,
    outDir,
    durationSeconds: finalInfo.durationSeconds ?? montaje.durationSeconds,
    closingStart: timeline.closingStart,
    log,
  });
  log.info(`hoja de contacto: ${contact?.sheet ? 'ok' : 'no disponible'}`);
  if (contact?.contrast) {
    const c = contact.contrast;
    log.info(`contraste: minimo ${c.minRatio} (objetivo ${c.threshold}) · ${c.passed ? 'ok' : 'bajo'}`);
    if (!c.passed) {
      log.warn(`contraste bajo en video_${INDEX} (${c.minRatio}); revisa out/${now.dateStr}/contacto.jpg`);
      await sendTelegram(
        `[cybershield-videos] El contraste del texto salio bajo en el video de hoy (${c.minRatio}, objetivo ${c.threshold}). Revisa la hoja de fotogramas antes de aprobarlo.`,
      );
    }
  }

  const warnRender = Number(cfg.video.render_warn_seconds ?? 720);
  if (renderSeconds > warnRender) {
    log.warn(`render lento: ${renderSeconds} s (limite ${warnRender} s).`);
    await sendTelegram(
      `[cybershield-videos] El render de hoy tardo ${(renderSeconds / 60).toFixed(1)} min. Opciones sin perder calidad: 1) bajar video.concurrency a 3; 2) cerrar programas pesados durante la sesion; 3) recortar 1 o 2 frases del guion; 4) revisar que los bucles de efectos existan en assets/efectos.`,
    );
  }

  const finalAudio = measureLoudness(outputLocation);
  const lufsOff = Math.abs(finalAudio.lufs - cfg.audio.target_lufs);
  log.info(`audio final: ${finalAudio.lufs} LUFS, pico real ${finalAudio.truePeakDb} dBTP`);
  if (lufsOff > 1 || finalAudio.truePeakDb > cfg.audio.true_peak_db + 0.05) {
    log.warn(`audio final fuera de objetivo (${finalAudio.lufs} LUFS, ${finalAudio.truePeakDb} dBTP; objetivo ${cfg.audio.target_lufs} LUFS, ${cfg.audio.true_peak_db} dBTP)`);
  }

  const createdAt = new Date().toISOString();
  const descriptions = buildPosts(script, cfg, { dateStr: now.dateStr, index: INDEX });
  if (stock?.credit) {
    for (const network of Object.keys(descriptions)) descriptions[network] = `${descriptions[network]}\n\n${stock.credit}`;
  }
  const metadata = {
    date: now.dateStr,
    index: INDEX,
    weekday: now.dayKey,
    weekdayLabel: spec.label,
    isoWeek: now.isoWeek,
    seriesId: spec.seriesId,
    series: spec.theme,
    theme: spec.theme,
    pillar: spec.pillar,
    service: spec.pillar,
    title: script.title,
    youtubeTitle: script.title,
    hookLine: script.hookLine,
    hook: script.hook,
    points: script.points,
    cta: script.cta,
    claims: script.claims,
    tagline: cfg.brand.tagline,
    site: cfg.brand.site,
    hashtags: script.hashtags,
    narration,
    descriptions,
    stock: stock
      ? {
          credit: stock.credit,
          sources: stock.sources,
          heroShots: stock.heroShots,
          clips: stock.clips,
        }
      : null,
    links: Object.fromEntries(NETWORKS.map((net) => [net, utmLink(cfg, net, now.dateStr, INDEX)])),
    storyboard: {
      escenas: storyboard.escenas.map((e) => ({ frase: e.frase, escena: e.escena, modo: e.modo, camara: e.camara, texto: e.texto, kind: e.kind })),
      genericas: storyboard.genericas,
      distintas: storyboard.distintas,
      ratioGenericas: storyboard.ratio,
    },
    montaje: {
      shots: montaje.shots,
      sequence: montaje.sequence,
      distinctScenes: montaje.distinctScenes,
      durationSeconds: montaje.durationSeconds,
      bpm: montaje.bpm,
    },
    audio: {
      voice: voiceProfile.es ?? voiceProfile.model,
      voiceProfile: voiceProfile.letter,
      voiceLabel: voiceLabel(voiceProfile),
      voiceRate: voiceProfile.rate,
      voicePitch: voiceProfile.pitch,
      voiceStats: voiceStats ?? null,
      music: {
        file: `assets/audio/musica/${music.file}`,
        title: music.title,
        bpm: music.bpm,
        durationSeconds: music.durationSeconds,
        mood: music.mood,
        source: music.source,
        license: music.license,
        licenseUrl: music.licenseUrl,
        url: music.url ?? null,
        outOfRange: Boolean(music.outOfRange),
      },
      sfx: audio.cues,
      mix: {
        musicGainDb: cfg.audio.music_gain_db,
        musicPauseGainDb: cfg.audio.music_pause_gain_db,
        sfxGainDb: cfg.audio.sfx_gain_db,
        targetLufs: cfg.audio.target_lufs,
        truePeakDb: cfg.audio.true_peak_db,
        lufs: audio.stats.lufs,
        truePeak: audio.stats.truePeakDb,
        voiceActiveRmsDb: audio.stats.voiceActiveRmsDb,
      },
      mixSeconds: audioSeconds,
    },
    audioFinal: finalAudio,
    contactSheet: contact?.sheet ? `out/${now.dateStr}/contacto.jpg` : null,
    contrast: contact?.contrast ?? null,
    timeline: { closingStart: timeline.closingStart, taglineStart: timeline.taglineStart, segments: timeline.segments },
    video: `out/${now.dateStr}/video_${INDEX}.mp4`,
    durationSeconds: finalInfo.durationSeconds,
    validation: finalInfo,
    llm: { label: llmLabel(cfg), tokensPerSecond, failedValidations },
    generatedAt: createdAt,
    dryRun,
  };
  fs.writeFileSync(path.join(outDir, `video_${INDEX}.json`), JSON.stringify(metadata, null, 2) + '\n', 'utf8');
  fs.writeFileSync(
    path.join(outDir, 'metadata.json'),
    JSON.stringify(
      { date: now.dateStr, weekday: now.dayKey, weekdayLabel: spec.label, isoWeek: now.isoWeek, dryRun, videos: [metadata] },
      null,
      2,
    ) + '\n',
    'utf8',
  );

  if (!dryRun) {
    const day = getDay(state, now.dateStr);
    day.plan = planOf(spec);
    day.videos[String(INDEX)] = {
      index: INDEX,
      status: VIDEO_STATUS.GENERADO,
      seriesId: spec.seriesId,
      series: spec.theme,
      pillar: spec.pillar,
      title: script.title,
      video: metadata.video,
      metadata: `out/${now.dateStr}/video_${INDEX}.json`,
      meta: metadata,
      sizeBytes: fs.statSync(outputLocation).size,
      durationSeconds: finalInfo.durationSeconds,
      generatedAt: createdAt,
      updatedAt: createdAt,
      regenerations: existing?.regenerations ?? 0,
      music: music.file,
      networks: emptyNetworks(),
    };
    state.musicLastUsed.push(music.file);
    const keepMusic = Math.max(cfg.audio.no_repeat_last ?? 4, 12);
    if (state.musicLastUsed.length > keepMusic) state.musicLastUsed = state.musicLastUsed.slice(-keepMusic);
    advancePillar(cfg, state, spec);
    saveState(state, stateFile);
  }

  const totalSeconds = Number(((Date.now() - startedAll) / 1000).toFixed(1));
  log.info(`video_${INDEX}: listo (${(finalInfo.durationSeconds ?? 0).toFixed(1)} s, ${finalInfo.width}x${finalInfo.height}, audio=${finalInfo.hasAudio})`);
  log.info(
    `tiempos: guion ${scriptSeconds} s, audio ${audioSeconds} s, render ${renderSeconds} s, total ${totalSeconds} s${dryRun ? ' [dry-run: state.json sin cambios]' : ''}`,
  );
  await warnIfSlow(totalSeconds, { script: scriptSeconds, voice: voiceSeconds, audio: audioSeconds, render: renderSeconds });
  return metadata;
}




