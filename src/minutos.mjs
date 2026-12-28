import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';

const log = createLogger('minutos');
const WORKFLOWS = ['generar.yml', 'aprobar.yml', 'vigilante.yml'];
const FREE_MINUTES = 2000;

/**
 * Calcula los minutos de GitHub Actions de los ultimos 7 dias para los tres flujos
 * y manda a Telegram el consumo y la proyeccion mensual (avisa si pasa de 1500).
 */
export async function reportConsumo({ repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN } = {}) {
  if (!repo || !token) {
    log.warn('sin GITHUB_REPOSITORY o GITHUB_TOKEN: no se calcula el consumo.');
    return null;
  }
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const minutes = Object.fromEntries(WORKFLOWS.map((name) => [name, 0]));
  const counts = Object.fromEntries(WORKFLOWS.map((name) => [name, 0]));
  let apiFailed = false;
  for (let page = 1; page <= 5; page += 1) {
    let data;
    try {
      const url = `https://api.github.com/repos/${repo}/actions/runs?created=${encodeURIComponent(`>=${since}`)}&per_page=100&page=${page}`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) {
        log.warn(`API de Actions: HTTP ${res.status}`);
        apiFailed = true;
        break;
      }
      data = await res.json();
    } catch (err) {
      log.warn(`API de Actions: ${err.message}`);
      apiFailed = true;
      break;
    }
    const runs = data?.workflow_runs ?? [];
    for (const run of runs) {
      const file = String(run.path ?? '').split('/').pop();
      if (!WORKFLOWS.includes(file)) continue;
      const start = Date.parse(run.run_started_at ?? run.created_at);
      const end = Date.parse(run.updated_at ?? run.created_at);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      minutes[file] += Math.max(1, Math.ceil((end - start) / 60000));
      counts[file] += 1;
    }
    if (runs.length < 100) break;
  }
  const weekly = Object.values(minutes).reduce((a, b) => a + b, 0);
  const monthly = Math.round((weekly * 30) / 7);
  const lines = [
    'Consumo de GitHub Actions (ultimos 7 dias; minutos redondeados por ejecucion):',
    ...WORKFLOWS.map((name) => `• ${name}: ${minutes[name]} min (${counts[name]} ejecuciones)`),
    `Total semana: ${weekly} min · proyeccion mensual: ${monthly} min (plan gratuito de repo privado: ${FREE_MINUTES} min/mes).`,
  ];
  if (apiFailed) lines.push('(No se pudieron leer todas las ejecuciones; la cifra puede quedar corta.)');
  if (monthly > 1500) {
    lines.push(
      '',
      'La proyeccion pasa de 1,500 min. Para bajarla:',
      '1) En aprobar.yml, cambiar el cron a cada 10 minutos (mitad de ejecuciones).',
      '2) Hacer publico el repositorio: minutos ilimitados sin costo (no hay secretos en el repo).',
      '3) Acortar los pasos de aprobar (omitar npm ci / pip cuando no toque regenerar).',
    );
  }
  const text = lines.join('\n');
  log.info(text.replace(/\n/g, ' | '));
  await sendTelegram(text);
  return { weekly, monthly, minutes, counts };
}
