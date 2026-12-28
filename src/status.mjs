import * as buffer from './buffer.mjs';
import * as zernio from './zernio.mjs';
import { NETWORK_STATUS } from './state.mjs';

const REFRESHABLE = [NETWORK_STATUS.BORRADOR, NETWORK_STATUS.PROGRAMADO];

const BUFFER_STATUS = {
  draft: NETWORK_STATUS.BORRADOR,
  needs_approval: NETWORK_STATUS.BORRADOR,
  scheduled: NETWORK_STATUS.PROGRAMADO,
  sending: NETWORK_STATUS.PROGRAMADO,
  sent: NETWORK_STATUS.PUBLICADO,
  error: NETWORK_STATUS.ERROR,
};

const ZERNIO_LEG_STATUS = {
  pending: NETWORK_STATUS.PROGRAMADO,
  processing: NETWORK_STATUS.PROGRAMADO,
  uploading: NETWORK_STATUS.PROGRAMADO,
  published: NETWORK_STATUS.PUBLICADO,
  failed: NETWORK_STATUS.ERROR,
  cancelled: NETWORK_STATUS.ERROR,
};

function bufferStatus(post) {
  const raw = String(post?.status ?? '');
  const status = BUFFER_STATUS[raw];
  if (!status) return null;
  return { status, providerStatus: raw, error: post?.error?.message ?? null, url: post?.externalLink ?? null };
}

function zernioStatus(post, network, platform) {
  const legs = Array.isArray(post?.platforms) ? post.platforms : [];
  const leg = legs.find((l) => l.platform === platform) ?? legs.find((l) => l.platform === network);
  const legStatus = ZERNIO_LEG_STATUS[String(leg?.status ?? '')];
  if (legStatus) {
    return {
      status: legStatus,
      providerStatus: leg.status,
      error: leg?.error?.message ?? null,
      url: leg?.platformPostUrl ?? null,
    };
  }
  const raw = String(post?.status ?? '');
  let status = null;
  if (raw === 'draft' || raw === 'pending_approval') status = NETWORK_STATUS.BORRADOR;
  else if (['scheduled', 'publishing', 'queued', 'pending'].includes(raw)) status = NETWORK_STATUS.PROGRAMADO;
  else if (raw === 'published') status = NETWORK_STATUS.PUBLICADO;
  else if (['failed', 'cancelled', 'partial', 'error'].includes(raw)) status = NETWORK_STATUS.ERROR;
  if (!status) return null;
  return { status, providerStatus: raw, error: post?.error?.message ?? null, url: null };
}

/**
 * Confirma por API (Buffer y Zernio) el estado real de cada red subida por el programa.
 * No lanza: si una consulta falla, se registra y se conserva el estado guardado.
 */
export async function refreshNetworkStatuses({ cfg, state, log }) {
  const changed = [];
  const platforms = cfg.publish?.zernio?.platforms ?? {};
  for (const [dateStr, day] of Object.entries(state.days ?? {})) {
    for (const [index, video] of Object.entries(day.videos ?? {})) {
      for (const [network, info] of Object.entries(video.networks ?? {})) {
        if (!info?.postId || !info.provider || !REFRESHABLE.includes(info.status)) continue;
        try {
          const next = info.provider === 'buffer'
            ? bufferStatus(await buffer.getPost(info.postId))
            : zernioStatus(await zernio.getPost(info.postId), network, platforms[network] ?? network);
          if (!next) continue;
          info.checkedAt = new Date().toISOString();
          if (next.status !== info.status || next.providerStatus !== info.providerStatus) {
            const before = info.status;
            info.status = next.status;
            info.providerStatus = next.providerStatus;
            if (next.error) info.error = next.error;
            else delete info.error;
            if (next.url) info.postUrl = next.url;
            changed.push(`${dateStr} video_${index} ${network}: ${before} -> ${next.status}`);
          }
        } catch (err) {
          log?.warn(`no se pudo consultar ${info.provider} ${network} (${dateStr} video_${index}): ${err.message}`);
        }
      }
      const nets = Object.values(video.networks ?? {});
      if (nets.length && video.status !== 'PUBLICADO' && nets.every((info) => info?.status === NETWORK_STATUS.PUBLICADO)) {
        video.status = 'PUBLICADO';
        changed.push(`${dateStr} video_${index}: video PUBLICADO`);
      }
    }
  }
  return changed;
}
