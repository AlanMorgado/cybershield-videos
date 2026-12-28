import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderMedia, selectComposition } from '@remotion/renderer';

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, 'remotion', 'efectos', 'index.ts');
const OUT = path.join(ROOT, 'assets', 'efectos');

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const serveUrl = await bundle({ entryPoint: ENTRY, publicDir: path.join(ROOT, 'assets'), onProgress: () => undefined });
  for (const [id, file, crf] of [['EfectoGrano', 'grano.mp4', 30], ['EfectoDestello', 'destello.mp4', 22]]) {
    const composition = await selectComposition({ serveUrl, id, logLevel: 'error' });
    const t0 = Date.now();
    await renderMedia({
      composition,
      serveUrl,
      codec: 'h264',
      outputLocation: path.join(OUT, file),
      crf,
      pixelFormat: 'yuv420p',
      imageFormat: 'jpeg',
      jpegQuality: 85,
      concurrency: null,
      logLevel: 'error',
      overwrite: true,
    });
    console.log(`[efectos] ${file}: ${composition.durationInFrames} fotogramas en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}

await main();
