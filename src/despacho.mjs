import { env } from './config.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('despacho');

/** Dispara un workflow (workflow_dispatch) del mismo repositorio. */
export async function dispatchWorkflow(workflowFile, inputs = {}) {
  const token = env('GITHUB_TOKEN');
  const repo = env('GITHUB_REPOSITORY');
  if (!token || !repo) throw new Error('Falta GITHUB_TOKEN o GITHUB_REPOSITORY para disparar un flujo.');
  const clean = Object.fromEntries(Object.entries(inputs).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ref: 'main', inputs: Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, String(v)])) }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`GitHub dispatch ${workflowFile}: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
  log.info(`${workflowFile} disparado (${Object.keys(clean).join(', ') || 'sin entradas'}).`);
  return true;
}

/**
 * Dispara el flujo "Generar video del dia" (regenerar / cambiar musica) sin cargar
 * ffmpeg, Python ni las voces en el bot.
 */
export async function dispatchGenerar({ forzar = true, musica = null } = {}) {
  const inputs = { forzar: forzar ? 'true' : 'false' };
  if (musica) inputs.musica = musica;
  return dispatchWorkflow('generar.yml', inputs);
}
