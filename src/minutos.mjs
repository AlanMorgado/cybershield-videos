import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';

const log = createLogger('minutos');
const WORKFLOWS = ['generar.yml', 'aprobar.yml', 'vigilante.yml', 'stock-semilla.yml'];
const FREE_MINUTES = 2000;

/**
 * Minutos de GitHub Actions de los ultimos 7 dias por flujo y proyeccion mensual.
 * Cada ejecucion se redondea hacia arriba al minuto (asi factura GitHub).
 */
export async function computeConsumo({ repo = process.env.GITHUB_REPOSITORY, token = process.env.GITHUB_TOKEN } = {}) {
  if (!repo || !token) return { ok: false, reason: 'sin GITHUB_REPOSITORY o GITHUB_TOKEN' };
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const minutes = Object.fromEntries(WORKFLOWS.map((name) => [name, 0]));
  const counts = Object.fromEntries(WORKFLOWS.map((name) => [name, 0]));
  const seconds = Object.fromEntries(WORKFLOWS.map((name) => [name, 0]));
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
      const dur = Math.max(1, (end - start) / 1000);
      minutes[file] += Math.max(1, Math.ceil(dur / 60));
      seconds[file] += dur;
      counts[file] += 1;
    }
    if (runs.length < 100) break;
  }
  const weekly = Object.values(minutes).reduce((a, b) => a + b, 0);
  const monthly = Math.round((weekly * 30) / 7);
  const avgSeconds = Object.fromEntries(WORKFLOWS.map((name) => [name, counts[name] ? Math.round(seconds[name] / counts[name]) : 0]));
  const lines = [
    'Consumo de GitHub Actions (ultimos 7 dias; minutos redondeados por ejecucion):',
    ...WORKFLOWS.map((name) => `• ${name}: ${minutes[name]} min (${counts[name]} ejecuciones, ${avgSeconds[name]} s promedio)`),
    `Total semana: ${weekly} min · proyeccion mensual: ${monthly} min (plan gratuito de repo privado: ${FREE_MINUTES} min/mes).`,
  ];
  if (apiFailed) lines.push('(No se pudieron leer todas las ejecuciones; la cifra puede quedar corta.)');
  if (monthly > 1500) {
    lines.push(
      '',
      'La proyeccion pasa de 1,500 min. Para bajarla:',
      '1) Hacer publico el repositorio: minutos ilimitados sin costo (no hay secretos en el repo).',
      '2) Subir aprobar.yml a cada 20 minutos (mitad de ejecuciones).',
      '3) Quitar el cron de las 08:00 del vigilante (el resumen de pendientes ya lo manda aprobar.yml a las 08:10).',
    );
  }
  return { ok: true, weekly, monthly, minutes, counts, avgSeconds, apiFailed, text: lines.join('\n') };
}

/** Manda a Telegram el consumo y la proyeccion mensual (avisa si pasa de 1500 min). */
export async function reportConsumo() {
  const report = await computeConsumo();
  if (!report.ok) {
    log.warn(`sin datos de consumo: ${report.reason}`);
    return null;
  }
  log.info(report.text.replace(/\n/g, ' | '));
  await sendTelegram(report.text);
  return report;
}
