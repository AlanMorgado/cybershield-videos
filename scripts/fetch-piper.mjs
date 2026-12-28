import fs from 'node:fs';
import path from 'node:path';

/** Descarga los modelos de voz Piper (G y H) a tools/piper/voices. Uso: node scripts/fetch-piper.mjs */
const DEST = path.join(process.cwd(), 'tools', 'piper', 'voices');
const BASE = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX';
const VOICES = [
  ['claude/high', 'es_MX-claude-high'],
  ['ald/medium', 'es_MX-ald-medium'],
];

fs.mkdirSync(DEST, { recursive: true });

async function download(url, dest) {
  if (fs.existsSync(dest) && fs.statSync(dest).size > 1024) {
    console.log(`ya existe ${path.basename(dest)}`);
    return;
  }
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar ${url}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buffer);
  console.log(`${path.basename(dest)}: ${(buffer.length / 1024 / 1024).toFixed(1)} MB`);
}

for (const [folder, name] of VOICES) {
  for (const ext of ['.onnx', '.onnx.json']) {
    await download(`${BASE}/${folder}/${name}${ext}?download=true`, path.join(DEST, `${name}${ext}`));
  }
}
