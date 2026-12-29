import { env } from './config.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('despacho');

/**
 * Dispara el flujo "Generar video del dia" (Regenerar / cambiar musica) desde aprobar.yml,
 * para que aprobar.yml no tenga que cargar ffmpeg, Python ni las voces en cada sondeo.
 */
export async function dispatchGenerar({ forzar = true, musica = null } = {}) {
  const token = env('GITHUB_TOKEN');
  const repo = env('GITHUB_REPOSITORY');
  if (!token || !repo) throw new Error('Falta GITHUB_TOKEN o GITHUB_REPOSITORY para disparar generar.yml.');
  const inputs = { forzar: forzar ? 'true' : 'false' };
  if (musica) inputs.musica = musica;
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/generar.yml/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main', inputs }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub dispatch: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  log.info(`generar.yml disparado (forzar=${forzar}${musica ? `, musica=${musica}` : ''}).`);
  return true;
}
