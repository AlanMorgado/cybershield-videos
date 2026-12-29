import fs from 'node:fs';
import path from 'node:path';
import { env } from './config.mjs';
import { ApiError, retryAfterFrom } from './retry.mjs';

const API_URL = 'https://api.buffer.com';
const UPLOAD_URL = 'https://uploads.buffer.com/uploads';
const PROVIDER = 'buffer';

function apiKey() {
  const key = env('BUFFER_API_KEY');
  if (!key) throw new ApiError('Falta BUFFER_API_KEY en .env.', { provider: PROVIDER, code: 'NO_KEY' });
  return key;
}

/** Los IDs de Buffer son ObjectIds; se validan antes de interpolarlos en la consulta. */
function idOf(value, label) {
  const id = String(value ?? '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new ApiError(`Buffer: ${label} invalido.`, { provider: PROVIDER, code: 'BAD_ID' });
  return id;
}

function gqlString(value) {
  return JSON.stringify(String(value ?? ''));
}

export async function graphql(query) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) {
    const retryable = res.status === 429 || res.status >= 500 || res.status === 409;
    const limit = res.status === 402;
    throw new ApiError(`Buffer HTTP ${res.status}: ${text.slice(0, 300)}`, {
      status: res.status,
      code: res.status === 409 ? 'DUPLICATE' : null,
      retryable,
      limit,
      provider: PROVIDER,
      retryAfterMs: retryAfterFrom(res),
    });
  }
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(`Buffer: respuesta no JSON (${text.slice(0, 200)}).`, { provider: PROVIDER });
  }
  if (Array.isArray(json.errors) && json.errors.length) {
    const first = json.errors[0];
    const code = first?.extensions?.code ?? null;
    const message = first?.message ?? 'error';
    const retryable = ['RATE_LIMIT_EXCEEDED', 'UNEXPECTED', 'INTERNAL_SERVER_ERROR'].includes(code) || /timeout|try again/i.test(message);
    const limit = /limit|usage|quota|payment|plan/i.test(`${code} ${message}`);
    throw new ApiError(`Buffer: ${message}${code ? ` (${code})` : ''}`, { code, retryable, limit, provider: PROVIDER });
  }
  return json.data;
}

/** Organizacion y canal de Buffer para cada red configurada. Se guarda en state.json. */
export async function ensureContext(cfg, state) {
  const cached = state.publishChannels?.buffer;
  if (cached?.organizationId && cached.channels && Object.keys(cached.channels).length) return cached;

  let organizationId = cfg.publish?.buffer?.organization_id || '';
  if (!organizationId) {
    const data = await graphql('query { account { organizations { id name } } }');
    const orgs = data?.account?.organizations ?? [];
    if (!orgs.length) throw new ApiError('Buffer: la cuenta no tiene organizaciones.', { provider: PROVIDER, code: 'NO_ORG' });
    organizationId = orgs[0].id;
  }
  idOf(organizationId, 'organizationId');

  const data = await graphql(`query { channels(input: { organizationId: ${gqlString(organizationId)} }) { id name service } }`);
  const channels = data?.channels ?? [];
  const services = cfg.publish?.buffer?.services ?? {};
  const mapped = {};
  for (const [network, service] of Object.entries(services)) {
    const channel = channels.find((ch) => ch.service === service);
    if (channel) mapped[network] = { id: channel.id, name: channel.name, service: channel.service };
  }
  state.publishChannels = state.publishChannels ?? {};
  state.publishChannels.buffer = {
    organizationId,
    channels: mapped,
    available: channels.map((ch) => `${ch.service}:${ch.name}`),
    fetchedAt: new Date().toISOString(),
  };
  return state.publishChannels.buffer;
}

/** Sube el archivo con la API de subida de Buffer (tus, un solo POST). */
export async function uploadVideo(organizationId, filePath) {
  idOf(organizationId, 'organizationId');
  const size = fs.statSync(filePath).size;
  const metadata = [
    `filename ${Buffer.from(path.basename(filePath)).toString('base64')}`,
    `organizationId ${Buffer.from(organizationId).toString('base64')}`,
  ].join(',');
  const res = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey()}`,
      'Tus-Resumable': '1.0.0',
      'Content-Type': 'application/offset+octet-stream',
      'Upload-Length': String(size),
      'Upload-Metadata': metadata,
    },
    body: fs.readFileSync(filePath),
    signal: AbortSignal.timeout(600000),
  });
  const text = await res.text();
  if (!res.ok) {
    const retryable = res.status === 429 || (res.status >= 500 && res.status !== 413);
    const limit = res.status === 413;
    throw new ApiError(`Buffer subida HTTP ${res.status}: ${text.slice(0, 300)}`, {
      status: res.status,
      retryable,
      limit,
      provider: PROVIDER,
      retryAfterMs: retryAfterFrom(res),
    });
  }
  const asset = JSON.parse(text);
  if (!asset?.id) throw new ApiError('Buffer subida: la respuesta no trae el asset id.', { provider: PROVIDER });
  return { id: asset.id, status: asset.status ?? 'ready', size: asset.size ?? size };
}

/** Lee el asset hasta que Buffer lo marca como listo (espera 5 s y duplica hasta 60 s). */
export async function waitAssetReady(organizationId, assetId, log) {
  idOf(organizationId, 'organizationId');
  idOf(assetId, 'assetId');
  let wait = 5000;
  for (let i = 0; i < 8; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    const data = await graphql(
      `query { assets(input: { organizationId: ${gqlString(organizationId)}, ids: [${gqlString(assetId)}] }) { edges { node { id status type } } } }`,
    );
    const node = (data?.assets?.edges ?? []).map((edge) => edge.node).find((n) => n.id === assetId);
    if (node?.status === 'ready') return { id: assetId, status: 'ready' };
    if (node?.status === 'failed') {
      throw new ApiError('Buffer: el video fallo al procesarse; hay que subirlo de nuevo.', { provider: PROVIDER, code: 'ASSET_FAILED' });
    }
    log?.info(`Buffer: el video sigue en procesamiento (${node?.status ?? 'sin dato'}), espero ${Math.round(wait / 1000)} s.`);
    wait = Math.min(60000, wait * 2);
  }
  throw new ApiError('Buffer: el video sigue en procesamiento; se reintentara en la siguiente corrida.', {
    provider: PROVIDER,
    code: 'ASSET_PROCESSING',
    retryable: true,
  });
}

/** Metadata por red: Facebook e Instagram exigen `type: reel` para video vertical. */
function metadataFor(network) {
  if (network === 'facebook') return 'metadata: { facebook: { type: reel } }';
  if (network === 'instagram') return 'metadata: { instagram: { type: reel, shouldShareToFeed: true, isAiGenerated: true } }';
  return null;
}

/** Crea el post en el canal: borrador (saveToDraft) o programado (customScheduled + dueAt). */
export async function createPost({ channelId, network = null, text, assetId, dueAt, saveToDraft }) {
  idOf(channelId, 'channelId');
  idOf(assetId, 'assetId');
  const dueLine = dueAt && !saveToDraft ? `, dueAt: ${gqlString(dueAt)}` : '';
  const draftLine = saveToDraft ? ', saveToDraft: true' : '';
  const meta = metadataFor(network);
  const metaLine = meta ? `\n    ${meta},` : '';
  const query = `mutation {
  createPost(input: {
    channelId: ${gqlString(channelId)},
    text: ${gqlString(text)},${metaLine}
    schedulingType: automatic,
    mode: customScheduled${dueLine}${draftLine},
    assets: [{ video: { id: ${gqlString(assetId)} } }]
  }) {
    ... on PostActionSuccess { post { id status dueAt } }
    ... on LimitReachedError { message }
    ... on MutationError { message }
  }
}`;
  const data = await graphql(query);
  const result = data?.createPost;
  if (result?.post?.id) return { id: result.post.id, status: result.post.status ?? null };
  const message = result?.message ?? 'sin detalle';
  const limit = /limit|plan|upgrade/i.test(message);
  const duplicate = /duplicate|already/i.test(message);
  throw new ApiError(`Buffer createPost: ${message}`, {
    provider: PROVIDER,
    code: duplicate ? 'DUPLICATE' : 'CREATE_FAILED',
    limit,
    retryable: duplicate,
  });
}

/** Lista los posts de la organizacion filtrados por estado (draft, needs_approval, scheduled). */
export async function listPosts(organizationId, statuses = ['draft', 'needs_approval', 'scheduled']) {
  idOf(organizationId, 'organizationId');
  const statusList = statuses.map((s) => String(s).replace(/[^a-z_]/g, '')).filter(Boolean).join(', ');
  const all = [];
  let after = null;
  for (let page = 0; page < 20; page += 1) {
    const afterArg = after ? `, after: ${gqlString(after)}` : '';
    const data = await graphql(
      `query Remotos { posts(first: 100${afterArg}, input: { organizationId: ${gqlString(organizationId)}, filter: { status: [${statusList}] } }) { pageInfo { endCursor hasNextPage } edges { node { id status dueAt createdAt channelId text } } } }`,
    );
    const edges = data?.posts?.edges ?? [];
    all.push(...edges.map((edge) => edge.node).filter(Boolean));
    const info = data?.posts?.pageInfo;
    if (!info?.hasNextPage || !info.endCursor) break;
    after = info.endCursor;
  }
  return all;
}

/** Borra un post de Buffer (borrador o programado). Devuelve el id borrado. */
export async function deletePost(postId) {
  idOf(postId, 'postId');
  const data = await graphql(
    `mutation BorrarPost { deletePost(input: { id: ${gqlString(postId)} }) { __typename ... on DeletePostSuccess { id } ... on InvalidInputError { message } ... on NotFoundError { message } ... on UnauthorizedError { message } ... on UnexpectedError { message } } }`,
  );
  const result = data?.deletePost;
  if (result?.__typename === 'DeletePostSuccess') return { id: result.id ?? postId };
  const code = result?.__typename && result.__typename !== 'DeletePostSuccess' ? result.__typename : 'DELETE_FAILED';
  throw new ApiError(`Buffer deletePost: ${result?.message ?? 'sin detalle'}`, { provider: PROVIDER, code });
}

/** Estado real del post en Buffer: draft, scheduled, sent, error, etc. */
export async function getPost(postId) {
  idOf(postId, 'postId');
  const data = await graphql(
    `query { post(input: { id: ${gqlString(postId)} }) { id status dueAt externalLink error { message } } }`,
  );
  const post = data?.post;
  if (!post) throw new ApiError(`Buffer: el post ${postId} ya no existe.`, { provider: PROVIDER, code: 'NOT_FOUND' });
  return post;
}
