import fs from 'node:fs';
import path from 'node:path';
import { env } from './config.mjs';
import { ApiError, retryAfterFrom } from './retry.mjs';

const BASE = 'https://api.zernio.com/v2';
const PROVIDER = 'zernio';

function apiKey() {
  const key = env('ZERNIO_API_KEY');
  if (!key) throw new ApiError('Falta ZERNIO_API_KEY en .env.', { provider: PROVIDER, code: 'NO_KEY' });
  return key;
}

const LIMIT_CODES = ['usage_limit_reached', 'insufficient_balance', 'plan_limit_reached', 'payment_required', 'workspace_billing_required'];

async function request(method, pathname, { body = null, headers = {}, timeoutMs = 120000 } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const code = json?.error?.code ?? null;
    const message = json?.error?.message ?? text.slice(0, 300);
    const retryable = res.status === 429 || res.status >= 500 || json?.error?.retryable === true;
    const limit = res.status === 402 || LIMIT_CODES.includes(code);
    throw new ApiError(`Zernio ${method} ${pathname.split('?')[0]}: ${res.status}${code ? ` ${code}` : ''} ${message}`, {
      status: res.status,
      code,
      retryable,
      limit,
      provider: PROVIDER,
      retryAfterMs: retryAfterFrom(res),
    });
  }
  return json;
}

export async function listAccounts(platform) {
  const data = await request('GET', `/accounts?limit=50&platform=${encodeURIComponent(platform)}`);
  return Array.isArray(data?.data) ? data.data : [];
}

/** Cuenta de Zernio para cada red configurada (youtube, tiktok). Se guarda en state.json. */
export async function ensureAccounts(cfg, state) {
  const cached = state.publishChannels?.zernio;
  if (cached?.accounts && Object.keys(cached.accounts).length) return cached;
  const platforms = cfg.publish?.zernio?.platforms ?? {};
  const accounts = {};
  const available = [];
  for (const [network, platform] of Object.entries(platforms)) {
    const list = await listAccounts(platform);
    available.push(...list.map((acc) => `${acc.platform}:${acc.username ?? acc.id}`));
    const usable = list.filter((acc) => acc.isActive !== false && !acc.needsReconnection && acc.status !== 'disabled');
    const picked = usable[0] ?? null;
    if (picked) accounts[network] = { accountId: picked.id, platform: picked.platform, username: picked.username ?? null, displayName: picked.displayName ?? null };
  }
  state.publishChannels = state.publishChannels ?? {};
  state.publishChannels.zernio = { accounts, available, fetchedAt: new Date().toISOString() };
  return state.publishChannels.zernio;
}

/** Sube el archivo: POST /media/uploads -> PUT bytes -> POST /media/uploads/{id}/complete. */
export async function uploadVideo(filePath) {
  const filename = path.basename(filePath);
  const size = fs.statSync(filePath).size;
  const created = await request('POST', '/media/uploads', {
    body: { filename, contentType: 'video/mp4', size },
    headers: { 'Idempotency-Key': `up-${filename}-${size}` },
  });
  if (!created?.uploadUrl || !created?.id) throw new ApiError('Zernio: /media/uploads no devolvio uploadUrl.', { provider: PROVIDER });
  const put = await fetch(created.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'video/mp4' },
    body: fs.readFileSync(filePath),
    signal: AbortSignal.timeout(600000),
  });
  if (!put.ok) {
    const text = await put.text().catch(() => '');
    throw new ApiError(`Zernio: fallo la subida del archivo (HTTP ${put.status}): ${text.slice(0, 200)}`, {
      status: put.status,
      retryable: put.status === 429 || put.status >= 500,
      provider: PROVIDER,
    });
  }
  const done = await request('POST', `/media/uploads/${encodeURIComponent(created.id)}/complete`);
  if (!done?.url) throw new ApiError('Zernio: /complete no devolvio la url publica del archivo.', { provider: PROVIDER });
  return { id: done.id ?? created.id, url: done.url, status: done.status ?? 'ready' };
}

export async function createPost(payload, idempotencyKey) {
  return request('POST', '/posts', { body: payload, headers: { 'Idempotency-Key': idempotencyKey } });
}

export async function getPost(postId) {
  return request('GET', `/posts/${encodeURIComponent(postId)}`);
}

/** Lista los posts de la cuenta (programados, borradores, publicados, etc.). */
export async function listPosts({ limit = 100 } = {}) {
  const fields = 'id,status,title,content,scheduledFor,timezone,platforms,createdAt';
  const data = await request('GET', `/posts?limit=${encodeURIComponent(limit)}&fields=${encodeURIComponent(fields)}`);
  return Array.isArray(data?.data) ? data.data : [];
}

/** Borra un post que aun no se publica (cancela la programacion o el borrador). */
export async function deletePost(postId) {
  await request('DELETE', `/posts/${encodeURIComponent(postId)}`);
  return { id: postId };
}
