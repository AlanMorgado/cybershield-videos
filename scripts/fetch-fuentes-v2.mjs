/**
 * Descarga las fuentes OFL de la seccion 4 (Space Grotesk 700 y Space Mono 700) y sus
 * licencias a assets/fuentes/v2 para vendorizarlas en el repositorio. Sin costo y sin llaves.
 * Uso: node scripts/fetch-fuentes-v2.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'assets', 'fuentes', 'v2');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const FUENTES = [
  {
    archivo: 'space-grotesk-700.woff2',
    css: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@700&display=swap',
    licencia: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/OFL.txt',
    licenciaArchivo: 'OFL-SpaceGrotesk.txt',
  },
  {
    archivo: 'space-mono-700.woff2',
    css: 'https://fonts.googleapis.com/css2?family=Space+Mono:wght@700&display=swap',
    licencia: 'https://raw.githubusercontent.com/google/fonts/main/ofl/spacemono/OFL.txt',
    licenciaArchivo: 'OFL-SpaceMono.txt',
  },
];

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res;
}

fs.mkdirSync(DEST, { recursive: true });
for (const fuente of FUENTES) {
  const css = await (await get(fuente.css)).text();
  const url = /src:\s*url\(([^)]+\.woff2)\)/.exec(css)?.[1] ?? null;
  if (!url) throw new Error(`No se encontro el woff2 en el CSS de ${fuente.archivo}`);
  const bin = Buffer.from(await (await get(url)).arrayBuffer());
  fs.writeFileSync(path.join(DEST, fuente.archivo), bin);
  const lic = await (await get(fuente.licencia)).text();
  fs.writeFileSync(path.join(DEST, fuente.licenciaArchivo), lic, 'utf8');
  console.log(`${fuente.archivo}: ${bin.length} bytes · ${fuente.licenciaArchivo}: ${lic.length} bytes`);
}
