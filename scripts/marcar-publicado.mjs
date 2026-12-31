/**
 * Marca un video como PUBLICADO en la rama estado cuando se publico fuera del bot (panel de
 * Buffer/Zernio o un toque que el bot no alcanzo a registrar). Asi deja de contar como pendiente
 * y no se reprograma.
 * Uso: node scripts/marcar-publicado.mjs 2026-12-30 ["nota"]
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const fecha = process.argv[2];
const nota = process.argv[3] ?? 'publicado fuera del bot; confirmado por el usuario';
if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha ?? '')) {
  console.error('Uso: node scripts/marcar-publicado.mjs AAAA-MM-DD ["nota"]');
  process.exit(1);
}

const REPO = 'AlanMorgado/cybershield-videos';
const sh = (cmd) => execSync(cmd, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim();

const meta = JSON.parse(sh(`gh api repos/${REPO}/contents/state.json?ref=estado`));
const estado = JSON.parse(Buffer.from(meta.content, 'base64').toString('utf8'));
const dia = estado.days?.[fecha];
if (!dia) {
  console.error(`No hay videos en ${fecha} dentro del estado.`);
  process.exit(1);
}

const ahora = new Date().toISOString();
for (const [key, video] of Object.entries(dia.videos ?? {})) {
  const abiertas = Object.values(video.networks ?? {}).filter((n) => n?.status !== 'PUBLICADO');
  if (!abiertas.length) {
    console.log(`${fecha} video_${key}: ya estaba PUBLICADO en las 5 redes.`);
    continue;
  }
  for (const red of Object.keys(video.networks ?? {})) {
    if (video.networks[red]?.status === 'PUBLICADO') continue;
    video.networks[red] = { status: 'PUBLICADO', manual: true, confirmedAt: ahora, note: nota };
  }
  video.status = 'PUBLICADO';
  video.decision = { action: 'publicado_manual', at: ahora, note: nota };
  video.updatedAt = ahora;
  delete estado.pendingMessages?.[`${fecha}#${key}`];
  delete estado.pendingReminders?.counts?.[`${fecha}#${key}`];
  delete estado.pendingReminders?.lastAtMin?.[`${fecha}#${key}`];
  delete estado.pendingReminders?.avisoPrevio?.[`${fecha}#${key}`];
  console.log(`${fecha} video_${key}: marcado PUBLICADO (${abiertas.length} redes cerradas).`);
}

const carga = {
  message: `Estado: ${fecha} publicado (cierre manual)`,
  content: Buffer.from(JSON.stringify(estado, null, 1)).toString('base64'),
  sha: meta.sha,
  branch: 'estado',
};
const tmp = path.join(os.tmpdir(), `estado-${fecha}.json`);
fs.writeFileSync(tmp, JSON.stringify(carga), 'utf8');
sh(`gh api -X PUT repos/${REPO}/contents/state.json --input "${tmp}"`);
fs.rmSync(tmp, { force: true });
console.log('estado actualizado en la rama estado.');
