import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { ROOT, abs } from '../config.mjs';
import { UserFacingError } from '../errors.mjs';

const ENTRY = path.join(ROOT, 'remotion', 'escenas', 'index.ts');
const COMPOSITION_ID = 'CybershieldEscenas';

export const LOOPS = { grano: 'work/efectos/grano.mp4', destello: 'work/efectos/destello.mp4' };

/** Copia fuentes y bucles de efectos a la carpeta publica del render (work/). */
export function prepareRunAssets(workDir) {
  const fuentesDest = path.join(workDir, 'fuentes');
  fs.mkdirSync(fuentesDest, { recursive: true });
  for (const f of ['inter.woff2', 'jetbrains-mono.woff2']) {
    const src = abs(`assets/fuentes/${f}`);
    if (!fs.existsSync(src)) throw new UserFacingError(`Falta la fuente ${f} en assets/fuentes.`);
    fs.copyFileSync(src, path.join(fuentesDest, f));
  }
  const efectosDest = path.join(workDir, 'efectos');
  fs.mkdirSync(efectosDest, { recursive: true });
  for (const f of ['grano.mp4', 'destello.mp4']) {
    const src = abs(`assets/efectos/${f}`);
    if (!fs.existsSync(src)) throw new UserFacingError(`Falta assets/efectos/${f}. Ejecuta: node scripts/escenas/render-efectos.mjs`);
    fs.copyFileSync(src, path.join(efectosDest, f));
  }
}

export function bundleEscenas(publicDir) {
  return bundle({ entryPoint: ENTRY, publicDir, onProgress: () => undefined });
}

export async function renderEscenas({ serveUrl, inputProps, outputLocation, cfg, log }) {
  const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps, logLevel: 'error' });
  let lastStep = -1;
  await renderMedia({
    composition,
    serveUrl,
    codec: 'h264',
    audioCodec: 'aac',
    outputLocation,
    inputProps,
    crf: cfg.video.crf,
    concurrency: cfg.video.concurrency ?? null,
    imageFormat: 'jpeg',
    jpegQuality: cfg.video.jpeg_quality,
    pixelFormat: 'yuv420p',
    logLevel: 'error',
    timeoutInMilliseconds: 240000,
    overwrite: true,
    onProgress: ({ progress }) => {
      const step = Math.floor(progress * 4);
      if (step !== lastStep) {
        lastStep = step;
        log.info(`render ${path.basename(outputLocation)}: ${Math.min(100, step * 25)}%`);
      }
    },
  });
}
