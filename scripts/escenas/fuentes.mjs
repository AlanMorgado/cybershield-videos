import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(process.cwd(), 'assets', 'fuentes');
fs.mkdirSync(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

async function descargar(familia, query, destino) {
  const cssUrl = `https://fonts.googleapis.com/css2?family=${query}&display=swap`;
  const css = await (await fetch(cssUrl, { headers: { 'User-Agent': UA } })).text();
  const bloques = css.split('/*').slice(1);
  let elegido = null;
  for (const b of bloques) {
    if (!/latin\s*\*\//.test(b)) continue;
    const m = /src:\s*url\((https:\/\/[^)]+\.woff2)\)/.exec(b);
    if (m) elegido = m[1];
  }
  if (!elegido) throw new Error(`sin woff2 latin para ${familia}`);
  const bytes = Buffer.from(await (await fetch(elegido)).arrayBuffer());
  fs.writeFileSync(destino, bytes);
  console.log(`${familia}: ${path.basename(destino)} ${Math.round(bytes.length / 1024)} KB`);
}

await descargar('Inter', 'Inter:wght@100..900', path.join(OUT, 'inter.woff2'));
await descargar('JetBrains Mono', 'JetBrains+Mono:wght@100..800', path.join(OUT, 'jetbrains-mono.woff2'));
