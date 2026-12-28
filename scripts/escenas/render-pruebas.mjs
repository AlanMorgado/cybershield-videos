import fs from 'node:fs';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { renderStill, selectComposition } from '@remotion/renderer';

const ROOT = process.cwd();
const ENTRY = path.join(ROOT, 'remotion', 'escenas', 'index.ts');
const PUBLIC = path.join(ROOT, 'logs', 'escenas', 'pruebas');
const OUT = path.join(PUBLIC, 'stills');

const ESCENAS = [
  'ransomware_lock', 'phishing_email', 'password_breach', 'backup_restore', 'network_map',
  'wifi_intruder', 'cloud_move', 'remote_access', 'server_down', 'monitoring_dashboard', 'audit_checklist', 'cta_card',
];

async function main() {
  fs.mkdirSync(path.join(PUBLIC, 'work', 'fuentes'), { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of ['inter.woff2', 'jetbrains-mono.woff2']) {
    fs.copyFileSync(path.join(ROOT, 'assets', 'fuentes', f), path.join(PUBLIC, 'work', 'fuentes', f));
  }
  fs.copyFileSync(path.join(ROOT, 'assets', 'logo.png'), path.join(PUBLIC, 'work', 'logo.png'));

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.split('=')[1].split(',') : null;
  const list = only ? ESCENAS.filter((e) => only.includes(e)) : ESCENAS;

  const t0 = Date.now();
  const serveUrl = await bundle({ entryPoint: ENTRY, publicDir: PUBLIC, onProgress: () => undefined });
  console.log(`[pruebas] bundle en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  let n = 0;
  for (const sceneId of list) {
    for (const mode of sceneId === 'cta_card' ? ['resolved'] : ['threat', 'resolved']) {
      const inputProps = { sceneId, mode, camera: 'dolly_in', seconds: 2.2 };
      const composition = await selectComposition({ serveUrl, id: 'EscenaPrueba', inputProps, logLevel: 'error' });
      const output = path.join(OUT, `${sceneId}__${mode}.png`);
      const t = Date.now();
      await renderStill({ composition, serveUrl, inputProps, output, frame: 40, imageFormat: 'png', logLevel: 'error', overwrite: true });
      n += 1;
      console.log(`[pruebas] ${sceneId} ${mode}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    }
  }
  console.log(`[pruebas] ${n} vistas en ${((Date.now() - t0) / 1000).toFixed(1)} s -> ${OUT}`);
}

await main();
