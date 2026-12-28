import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, abs } from './config.mjs';
import { UserFacingError } from './errors.mjs';
import { pythonBin } from './osutil.mjs';
import { findFfmpeg } from './audio/mix.mjs';

function runPython(args) {
  return new Promise((resolve) => {
    const child = spawn(pythonBin(), args, { cwd: ROOT, env: process.env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => resolve({ code: -1, stdout, stderr: `${stderr}${err.message}` }));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/**
 * Sintetiza la voz a partir del plan de habla (src/speech.mjs).
 * Devuelve las marcas de tiempo por palabra original (formato de buildTimeline) y estadisticas.
 */
export async function synthesize({ speech, cfg, mp3Path, wordsPath }) {
  fs.mkdirSync(path.dirname(mp3Path), { recursive: true });
  const rawWordsPath = path.join(path.dirname(mp3Path), 'words.raw.json');
  const piperDir = abs(cfg.voice?.piper?.model_dir ?? 'tools/piper/voices');
  const job = {
    out: mp3Path,
    words: rawWordsPath,
    ffmpeg: findFfmpeg(),
    engine: speech.profile.engine ?? 'edge',
    model: speech.profile.engine === 'piper' && speech.profile.model ? path.join(piperDir, speech.profile.model) : speech.profile.model ?? null,
    geminiModel: speech.profile.engine === 'gemini' ? speech.profile.model : null,
    geminiVoice: speech.profile.engine === 'gemini' ? speech.profile.voiceName : null,
    rate: speech.profile.rate,
    pitch: speech.profile.pitch,
    postprocess: Boolean(speech.profile.postprocess),
    highpassHz: speech.profile.highpassHz,
    targetLufs: speech.profile.targetLufs,
    truePeakDb: cfg.audio?.true_peak_db ?? -1.5,
    utterances: speech.utterances,
    joins: speech.joins,
  };
  const jobPath = path.join(path.dirname(mp3Path), 'tts-job.json');
  fs.writeFileSync(jobPath, JSON.stringify(job, null, 1), 'utf8');
  const res = await runPython(['src/tts.py', '--job', jobPath]);
  if (res.code !== 0) {
    const detail = (res.stderr || res.stdout).trim().split('\n').pop() || 'sin detalle';
    throw new UserFacingError(`Fallo la voz (${speech.profile.es ?? speech.profile.model}): ${detail} No se cambio de voz automaticamente.`);
  }
  const raw = JSON.parse(fs.readFileSync(rawWordsPath, 'utf8'));
  const narrationWords = speech.narration.trim().split(/\s+/).filter(Boolean);
  const words = raw.timings.map(([orig, start, end]) => ({ text: narrationWords[orig] ?? '', start, end }));
  if (!Array.isArray(words) || words.length === 0) throw new UserFacingError('El motor de voz no devolvio marcas de tiempo por palabra.');
  const stats = (() => {
    try {
      return JSON.parse(res.stdout.trim().split('\n').pop());
    } catch {
      return null;
    }
  })();
  return { words, stats };
}
