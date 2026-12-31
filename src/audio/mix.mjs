import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, abs } from '../config.mjs';
import { UserFacingError } from '../errors.mjs';
import { pythonBin } from '../osutil.mjs';

const WHOOSH_PEAK_SECONDS = 0.175;

export function findFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  const base = path.join(ROOT, 'node_modules', '@remotion');
  if (fs.existsSync(base)) {
    for (const name of fs.readdirSync(base)) {
      if (!name.startsWith('compositor-')) continue;
      for (const exe of ['ffmpeg.exe', 'ffmpeg']) {
        const candidate = path.join(base, name, exe);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new UserFacingError('No se encontro el ffmpeg de Remotion (node_modules/@remotion/compositor-*).');
}

function ffmpeg(args) {
  const res = spawnSync(findFfmpeg(), ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (res.status !== 0) {
    const detail = (res.stderr || '').trim().split('\n').slice(-2).join(' ');
    throw new UserFacingError(`ffmpeg fallo: ${detail}`);
  }
  return res.stderr;
}

function parseLoudnorm(stderr) {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start === -1 || end === -1) throw new UserFacingError('loudnorm no devolvio medicion.');
  const data = JSON.parse(stderr.slice(start, end + 1));
  return {
    inputI: Number(data.input_i),
    inputTp: Number(data.input_tp),
    inputLra: Number(data.input_lra),
    inputThresh: Number(data.input_thresh),
    targetOffset: Number(data.target_offset),
  };
}

export function buildCues(segments, taglineStart) {
  const segOf = (kind) => segments.find((s) => s.kind === kind);
  const hook = segOf('hook');
  const closing = segOf('closing');
  const cues = [];
  const add = (file, at) => cues.push({ file: abs(file), at: Math.max(0, Number(at.toFixed(3))) });
  add('assets/audio/sfx/golpe_grave.wav', hook.start);
  add('assets/audio/sfx/barrido_escaneo.wav', hook.start + 0.18);
  for (const kind of ['point1', 'point2', 'point3']) {
    const seg = segOf(kind);
    add(`assets/audio/sfx/blip_${kind.slice(-1)}.wav`, seg.start + 0.02);
    add('assets/audio/sfx/tecleo.wav', seg.start + 0.32);
  }
  for (const boundary of [segOf('point1').start, segOf('point2').start, segOf('point3').start, closing.start]) {
    add('assets/audio/sfx/whoosh.wav', boundary - WHOOSH_PEAK_SECONDS);
  }
  add('assets/audio/firma/firma.wav', taglineStart);
  return cues;
}

/**
 * Efectos suaves de interfaz sintetizados por codigo (seccion 10): clic, tic de contador,
 * check, entrada de tarjeta y whoosh corto. Se mezclan a -18 dBFS o menos.
 */
export function buildCuesSuaves(capitulos, taglineStart) {
  const cues = [];
  const add = (file, at) => cues.push({ file: abs(file), at: Math.max(0, Number(Number(at).toFixed(3))) });
  capitulos.forEach((cap, i) => {
    const inicio = cap.inicio;
    if (i > 0) add('assets/audio/sfx/whoosh.wav', inicio - WHOOSH_PEAK_SECONDS);
    add('assets/audio/sfx/blip_2.wav', inicio + 0.12);
    if (cap.plantilla === 'stat_block') add('assets/audio/sfx/blip_1.wav', inicio + 0.55);
    if (cap.plantilla === 'product_card' || cap.plantilla === 'trust_cards') add('assets/audio/sfx/tecleo.wav', inicio + 0.4);
    if (cap.plantilla === 'cta_button') add('assets/audio/sfx/blip_3.wav', inicio + 0.5);
  });
  if (Number.isFinite(taglineStart)) add('assets/audio/firma/firma.wav', taglineStart);
  return cues;
}

export function measureLoudness(filePath) {
  const measured = parseLoudnorm(
    ffmpeg(['-i', filePath, '-map', '0:a:0', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-']),
  );
  return { lufs: measured.inputI, truePeakDb: measured.inputTp };
}

export async function mixAudio({ cfg, workVideoDir, timeline, music, log, extraCues = [], cuesOverride = null }) {
  const voiceMp3 = path.join(workVideoDir, 'voice.mp3');
  const voiceWav = path.join(workVideoDir, 'voice44.wav');
  const premixWav = path.join(workVideoDir, 'premix.wav');
  const mixWav = path.join(workVideoDir, 'mix.wav');
  if (!fs.existsSync(voiceMp3)) throw new UserFacingError('Audio incompleto: no existe work/voice.mp3 para mezclar.');
  if (!music) throw new UserFacingError('Audio incompleto: falta la pista de música del catálogo.');
  const musicPath = abs(path.join('assets/audio/musica', music.file));
  if (!fs.existsSync(musicPath)) throw new UserFacingError(`Audio incompleto: falta la pista ${music.file} en assets/audio/musica.`);

  const cues = [
    ...(cuesOverride ? cuesOverride : buildCues(timeline.segments, timeline.taglineStart)),
    ...extraCues.map((c) => ({ file: abs(c.file), at: Math.max(0, Number(Number(c.at).toFixed(3))) })),
  ];
  const missing = cues.filter((cue) => !fs.existsSync(cue.file)).map((cue) => path.basename(cue.file));
  if (missing.length) {
    throw new UserFacingError(`Audio incompleto: faltan efectos o firma sonora (${[...new Set(missing)].join(', ')}). El video no se manda a aprobación.`);
  }

  ffmpeg(['-y', '-i', voiceMp3, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', voiceWav]);

  // La pista puede venir a 48 kHz u otra frecuencia: se lleva a 44.1 kHz estereo igual que la voz.
  const musicWav = path.join(workVideoDir, 'music44.wav');
  ffmpeg(['-y', '-i', musicPath, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', musicWav]);
  const duration = Number((timeline.durationSeconds + cfg.video.hold_seconds).toFixed(3));
  const job = {
    voice: voiceWav,
    music: musicWav,
    out: premixWav,
    duration,
    musicStart: cfg.audio.music_start_seconds,
    musicFadeIn: cfg.audio.music_fade_in_seconds,
    musicFadeOut: cfg.audio.music_fade_out_seconds,
    musicEnd: Math.max(cfg.audio.music_start_seconds + 0.5, timeline.taglineStart),
    musicGainDb: cfg.audio.music_gain_db,
    musicPauseGainDb: cfg.audio.music_pause_gain_db,
    sfxGainDb: cfg.audio.sfx_gain_db,
    cues,
  };
  const jobPath = path.join(workVideoDir, 'mix-job.json');
  fs.writeFileSync(jobPath, JSON.stringify(job, null, 1), 'utf8');

  const res = spawnSync(pythonBin(), ['src/audio/mix.py', jobPath], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (res.status !== 0) {
    const detail = (res.stderr || '').trim().split('\n').pop() || 'sin detalle';
    throw new UserFacingError(`Fallo la mezcla de audio: ${detail}`);
  }
  const mixStats = JSON.parse(res.stdout.trim());

  const base = `loudnorm=I=${cfg.audio.target_lufs}:TP=${(cfg.audio.true_peak_db - 0.2).toFixed(1)}:LRA=11`;
  const first = parseLoudnorm(ffmpeg(['-i', premixWav, '-af', `${base}:print_format=json`, '-f', 'null', '-']));
  const second = `${base}:measured_I=${first.inputI}:measured_TP=${first.inputTp}:measured_LRA=${first.inputLra}:measured_thresh=${first.inputThresh}:offset=${first.targetOffset}:linear=true:print_format=json`;
  ffmpeg(['-y', '-i', premixWav, '-af', second, '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', mixWav]);
  const final = parseLoudnorm(ffmpeg(['-i', mixWav, '-af', `${base}:print_format=json`, '-f', 'null', '-']));

  log?.info?.(
    `audio: ${music ? path.basename(music.file) : 'sin musica'} (${music?.bpm ?? 'n/d'} bpm), ${mixStats.cues} efectos, ${final.inputI} LUFS, pico real ${final.inputTp} dBTP`,
  );

  return {
    absPath: mixWav,
    stats: {
      ...mixStats,
      lufs: final.inputI,
      truePeakDb: final.inputTp,
      premixLufs: first.inputI,
      premixTruePeakDb: first.inputTp,
    },
    cues: cues.map((cue) => ({ file: path.relative(ROOT, cue.file).split(path.sep).join('/'), at: cue.at })),
  };
}
