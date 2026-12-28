import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, abs } from './config.mjs';
import { findFfmpeg } from './audio/mix.mjs';
import { pythonBin } from './osutil.mjs';

/**
 * Genera la hoja de contacto (6 fotogramas) y verifica el contraste del texto
 * sobre fotogramas de muestra. Regresa null si falla (no bloquea el video).
 */
export function buildContactSheet({ cfg, videoPath, outDir, durationSeconds, closingStart, log }) {
  const sheetCfg = cfg.video.contact_sheet ?? {};
  const times = [...(sheetCfg.times ?? [0.5, 3, 10, 18, 25])];
  const cells = times
    .filter((t) => t < durationSeconds - 0.25)
    .map((t) => ({ time: t, label: 'fotograma' }));
  cells.push({ time: Math.max(0.2, Number((durationSeconds - 0.35).toFixed(2))), label: 'cierre' });
  cells.sort((a, b) => a.time - b.time);

  const job = {
    video: videoPath,
    ffmpeg: findFfmpeg(),
    frames_dir: path.join(outDir, 'work', 'contacto-frames'),
    sheet: path.join(outDir, 'contacto.jpg'),
    cellWidth: sheetCfg.cell_width ?? 360,
    cellHeight: sheetCfg.cell_height ?? 640,
    quality: sheetCfg.quality ?? 82,
    durationSeconds,
    closingStart: closingStart ?? null,
    cells,
    contrast: cfg.video.contrast ?? { min_ratio: 4.5, samples: [3, 10, 18, 25] },
  };
  const jobPath = path.join(outDir, 'work', 'contacto-job.json');
  fs.mkdirSync(path.dirname(jobPath), { recursive: true });
  fs.writeFileSync(jobPath, JSON.stringify(job, null, 1), 'utf8');
  const res = spawnSync(pythonBin(), ['src/contact.py', jobPath], { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (res.status !== 0) {
    log?.warn?.(`hoja de contacto fallo: ${(res.stderr || '').trim().split('\n').pop() || 'sin detalle'}`);
    return null;
  }
  try {
    return JSON.parse(res.stdout.trim());
  } catch {
    log?.warn?.('hoja de contacto: salida no reconocida');
    return null;
  }
}
