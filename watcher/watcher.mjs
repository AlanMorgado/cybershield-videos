#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const STATE_FILE = path.join(ROOT, '.watcher-state', 'alerts.json');
const BUFFER_API = 'https://api.buffer.com';
const ZERNIO_API = 'https://api.zernio.com/v2';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] ?? null : null;
};

const cfg = loadYaml(fs.readFileSync(path.join(ROOT, 'config.yaml'), 'utf8'));
const TZ = cfg.timezone ?? 'America/Mexico_City';

const log = (msg) => console.log(`[vigilante] ${msg}`);

function tzOffsetMinutes(instant, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(instant)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

function dateInTz(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function timeInTz(date) {
  return new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

/** Hora actual, o --now "AAAA-MM-DD HH:MM" (hora de Mexico) para probar. */
function resolveNow() {
  const raw = value('--now');
  if (!raw) return new Date();
  const match = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(raw.trim());
  if (!match) throw new Error('--now debe tener formato "AAAA-MM-DD HH:MM" (hora de Mexico)');
  const [, y, mo, d, hh, mm] = match;
  const guess = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(hh), Number(mm));
  const offset = tzOffsetMinutes(new Date(guess), TZ);
  return new Date(guess - offset * 60000);
}

function env(name) {
  const v = (process.env[name] ?? '').trim();
  if (!v) throw new Error(`Falta la variable ${name} (secret de GitHub Actions o .env local).`);
  return v;
}

async function fetchJson(url, options, label) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${text.slice(0, 200)}`);
  return JSON.parse(text);
}

/** Posts de Buffer con estado scheduled o error cuya hora ya paso. */
async function bufferProblems(cutoff, lookbackStart) {
  const token = env('BUFFER_API_KEY');
  const gql = async (query) => {
    const data = await fetchJson(
      BUFFER_API,
      { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) },
      'Buffer',
    );
    if (data.errors?.length) throw new Error(`Buffer: ${data.errors[0].message}`);
    return data.data;
  };
  let org = String(cfg.buffer?.organization_id ?? '').trim();
  if (!org) {
    const data = await gql('query { account { organizations { id name } } }');
    org = data?.account?.organizations?.[0]?.id ?? '';
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(org)) throw new Error('Buffer: no se encontro organizationId.');
  const query = `query {
  posts(first: 50, input: {
    organizationId: ${JSON.stringify(org)},
    filter: { status: [scheduled, error], dueAt: { start: ${JSON.stringify(lookbackStart)}, end: ${JSON.stringify(cutoff.toISOString())} } }
  }) {
    edges { node { id status dueAt channelService channel { name service } error { message } } }
  }
}`;
  const data = await gql(query);
  const nodes = (data?.posts?.edges ?? []).map((edge) => edge.node);
  return nodes.map((post) => ({
    key: `buffer:${post.id}`,
    providerName: 'Buffer',
    network: post.channel?.service ?? post.channelService ?? 'buffer',
    channel: post.channel?.name ?? '',
    dueAt: post.dueAt,
    state: post.status,
    detail: post.status === 'error' ? `error: ${post.error?.message ?? 'sin detalle'}` : 'sigue sin publicarse',
    panel: cfg.buffer?.panel_url ?? 'https://publish.buffer.com',
  }));
}

/** Posts de Zernio (scheduled, partial, failed) con destinos youtube/tiktok que ya pasaron su hora. */
async function zernioProblems(cutoff, now, lookbackStart) {
  const token = env('ZERNIO_API_KEY');
  const platforms = String(cfg.zernio?.platform ?? 'youtube,tiktok');
  const wanted = platforms.split(',').map((p) => p.trim()).filter(Boolean);
  const fromMs = new Date(lookbackStart).getTime();
  const problems = [];
  for (const status of ['scheduled', 'partial', 'failed']) {
    let cursor = null;
    for (let page = 0; page < 5; page += 1) {
      const qs = new URLSearchParams({ status, platform: platforms, limit: '100', fields: 'id,status,scheduledFor,platforms' });
      if (cursor) qs.set('cursor', cursor);
      const data = await fetchJson(`${ZERNIO_API}/posts?${qs}`, { headers: { Authorization: `Bearer ${token}` } }, 'Zernio');
      for (const post of data?.data ?? []) {
        for (const leg of post.platforms ?? []) {
          if (!wanted.includes(leg.platform)) continue;
          if (leg.status === 'published') continue;
          const due = leg.scheduledFor ?? post.scheduledFor;
          if (!due) continue;
          const dueMs = new Date(due).getTime();
          if (Number.isNaN(dueMs) || dueMs < fromMs) continue;
          const failed = ['failed', 'cancelled'].includes(leg.status);
          const overdue = dueMs < cutoff.getTime();
          if (!overdue && !(failed && dueMs < now.getTime())) continue;
          problems.push({
            key: `zernio:${post.id}:${leg.platform}`,
            providerName: 'Zernio',
            network: leg.platform,
            channel: leg.username ?? leg.displayName ?? '',
            dueAt: due,
            state: leg.status,
            detail: failed ? `error: ${leg.error?.message ?? leg.platformError ?? 'fallo al publicar'}` : 'sigue sin publicarse',
            panel: cfg.zernio?.panel_url ?? 'https://zernio.com',
          });
        }
      }
      const more = data?.pagination?.hasMore;
      cursor = data?.pagination?.nextCursor ?? null;
      if (!more || !cursor) break;
    }
  }
  return problems;
}

function readCounters(today) {
  const fresh = { date: today, counts: {}, previous: null };
  if (flag('--reset-contadores') || !fs.existsSync(STATE_FILE)) return fresh;
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    if (raw.date === today) return { date: today, counts: raw.counts ?? {}, previous: raw.previous ?? null };
    return { date: today, counts: {}, previous: { date: raw.date, counts: raw.counts ?? {} } };
  } catch {
    return fresh;
  }
}

function writeCounters(state) {
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

/** Post falso para probar el aviso (--simular N). No toca Buffer ni Zernio. */
function simulatedProblems(count, now) {
  const list = [];
  for (let i = 1; i <= count; i += 1) {
    list.push({
      key: `simulado:${i}`,
      providerName: 'Zernio',
      network: 'tiktok',
      channel: 'cybershield.ti',
      dueAt: new Date(now.getTime() - 60 * 60000).toISOString(),
      state: 'failed',
      detail: 'error: post forzado a fallar (prueba)',
      panel: cfg.zernio?.panel_url ?? 'https://zernio.com',
    });
  }
  return list;
}

function buildMessage(problems, counters, max, now, apiErrors) {
  const lines = [
    `[CyberShield vigilante] ${problems.length} ${problems.length === 1 ? 'publicacion' : 'publicaciones'} con retraso o error · ${dateInTz(now)} ${timeInTz(now)} (${TZ})`,
  ];
  for (const p of problems) {
    const count = (counters.counts[p.key] ?? 0) + 1;
    const carry = counters.previous?.counts?.[p.key] ? ' · viene de dias anteriores' : '';
    const due = new Date(p.dueAt);
    lines.push('');
    lines.push(`• ${p.network}${p.channel ? ` (${p.channel})` : ''} · ${p.providerName} · programado ${dateInTz(due)} ${timeInTz(due)} · estado: ${p.state}${carry}`);
    lines.push(`  ${p.detail}`);
    lines.push(`  Panel: ${p.panel}`);
    lines.push(`  Aviso ${count}/${max} de este post hoy.`);
  }
  if (apiErrors?.length) {
    lines.push('', 'Errores al consultar las APIs:');
    for (const err of apiErrors) lines.push(`• ${err}`);
  }
  lines.push('', 'Revisa el panel para publicarlo ahora o corregir el error. Te aviso cada 30 minutos mientras siga pendiente.');
  return lines.join('\n');
}

async function sendTelegram(text) {
  const token = env('TELEGRAM_BOT_TOKEN');
  const chatId = env('TELEGRAM_CHAT_ID');
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Telegram: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
}

async function main() {
  const now = resolveNow();
  const today = dateInTz(now);
  const dryRun = flag('--dry-run');
  const cutoff = new Date(now.getTime() - (cfg.overdue_minutes ?? 15) * 60000);
  const lookbackStart = new Date(now.getTime() - (cfg.lookback_days ?? 3) * 86400000).toISOString();
  const max = cfg.max_alerts_per_post ?? 8;

  const problems = [];
  const apiErrors = [];
  try {
    problems.push(...(await bufferProblems(cutoff, lookbackStart)));
  } catch (err) {
    apiErrors.push(err.message);
  }
  try {
    problems.push(...(await zernioProblems(cutoff, now, lookbackStart)));
  } catch (err) {
    apiErrors.push(err.message);
  }
  const simulated = Number(value('--simular') ?? 0) || 0;
  if (simulated > 0) problems.push(...simulatedProblems(simulated, now));

  const counters = readCounters(today);
  const alertable = problems.filter((p) => (counters.counts[p.key] ?? 0) < max);
  log(`ahora ${dateInTz(now)} ${timeInTz(now)} | pendientes: ${problems.length} | por avisar: ${alertable.length} | errores de API: ${apiErrors.length}${dryRun ? ' [dry-run]' : ''}`);

  if (!alertable.length && !apiErrors.length) {
    log('nada pendiente: no se envia mensaje.');
    return;
  }

  const text = buildMessage(alertable, counters, max, now, apiErrors);
  if (dryRun) {
    console.log('--- mensaje (dry-run, no enviado) ---');
    console.log(text);
    return;
  }
  await sendTelegram(text);
  const next = { ...counters, counts: { ...counters.counts } };
  for (const p of alertable) next.counts[p.key] = (next.counts[p.key] ?? 0) + 1;
  writeCounters(next);
  log(`aviso enviado por Telegram (${alertable.length} posts, ${apiErrors.length} errores de API).`);
}

main().catch((err) => {
  console.error(`[vigilante] ERROR ${err.message}`);
  process.exitCode = 1;
});
