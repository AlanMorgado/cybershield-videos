import { abs } from './config.mjs';
import * as buffer from './buffer.mjs';
import * as zernio from './zernio.mjs';
import { ApiError, withRetry } from './retry.mjs';
import { NETWORK_STATUS } from './state.mjs';

export const PUBLISH_MODE = 'live';
export const BUFFER_NETWORKS = ['linkedin', 'facebook', 'instagram'];
export const ZERNIO_NETWORKS = ['youtube', 'tiktok'];

function recordFailure({ network, info, err, report }) {
  info.status = NETWORK_STATUS.ERROR;
  info.error = `${err.message}`;
  info.errorCode = err?.code ?? null;
  info.errorAt = new Date().toISOString();
  info.postId = null;
  report.errors.push(`${network}: ${err.message}`);
  if (err?.code === 'DUPLICATE' || err?.status === 409 || err?.code === 'duplicate_content') {
    report.warnings.push(`${network}: contenido duplicado (409); revisa el panel antes de reintentar.`);
  }
  if (err instanceof ApiError && err.limit) report.limits.push(`${network}: ${err.message}`);
}

function isoDueAt(plannedAt) {
  const d = new Date(plannedAt);
  if (Number.isNaN(d.getTime())) throw new ApiError(`Horario planeado invalido: ${plannedAt}`, { code: 'BAD_DUE_AT' });
  return d.toISOString();
}

async function publishBuffer({ cfg, state, save, video, meta, targets, mode, report, log }) {
  const ctx = await withRetry('Buffer canales', () => buffer.ensureContext(cfg, state), { cfg, log });
  save?.();
  const ready = [];
  for (const [network, info] of targets) {
    if (!ctx.channels?.[network]) {
      const err = new ApiError(`Buffer: no hay canal conectado. Canales disponibles: ${(ctx.available ?? []).join(', ') || 'ninguno'}`, { code: 'NO_CHANNEL' });
      recordFailure({ network, info, err, report });
      save?.();
      continue;
    }
    ready.push([network, info]);
  }
  if (!ready.length) return;

  let asset = video.bufferAsset?.id && video.bufferAsset.source === video.video ? video.bufferAsset : null;
  if (!asset) {
    const uploaded = await withRetry('Buffer subida', () => buffer.uploadVideo(ctx.organizationId, abs(video.video)), { cfg, log });
    const settled = uploaded.status === 'ready'
      ? uploaded
      : await withRetry('Buffer procesamiento', () => buffer.waitAssetReady(ctx.organizationId, uploaded.id, log), { cfg, log });
    video.bufferAsset = { id: settled.id, status: settled.status, source: video.video, uploadedAt: new Date().toISOString() };
    save?.();
    asset = video.bufferAsset;
    log.info(`Buffer: video subido (asset ${asset.id}).`);
  }

  for (const [network, info] of ready) {
    const channel = ctx.channels[network];
    const text = meta.descriptions?.[network] ?? meta.descriptions?.linkedin ?? '';
    try {
      const res = await withRetry(
        `Buffer ${network}`,
        () => buffer.createPost({ channelId: channel.id, network, text, assetId: asset.id, dueAt: isoDueAt(info.plannedAt), saveToDraft: mode === 'draft' }),
        { cfg, log },
      );
      info.provider = 'buffer';
      info.postId = res.id;
      info.channelId = channel.id;
      info.channelName = channel.name;
      info.providerStatus = res.status;
      info.submittedAt = new Date().toISOString();
      info.status = mode === 'draft' ? NETWORK_STATUS.BORRADOR : NETWORK_STATUS.PROGRAMADO;
      delete info.error;
      delete info.errorCode;
      delete info.errorAt;
      report.done.push(network);
      log.info(`Buffer ${network}: ${mode === 'draft' ? 'BORRADOR' : 'PROGRAMADO'} ${res.id} (${channel.name}) para ${info.plannedDate} ${info.plannedTime}.`);
    } catch (err) {
      recordFailure({ network, info, err, report });
      log.error(`Buffer ${network}: ${err.message}`);
      if (err instanceof ApiError && err.limit) break;
    }
    save?.();
  }
}

function titleOf(meta) {
  return meta?.youtubeTitle || meta?.title || '';
}

function youtubeOptions(cfg, meta) {
  const y = cfg.publish?.zernio?.youtube ?? {};
  const title = titleOf(meta);
  return {
    ...(title ? { title } : {}),
    visibility: y.visibility ?? 'public',
    madeForKids: y.made_for_kids ?? false,
    containsSyntheticMedia: y.contains_synthetic_media ?? true,
    notifySubscribers: y.notify_subscribers ?? true,
    ...(y.default_language ? { defaultLanguage: y.default_language } : {}),
    ...(y.default_audio_language ? { defaultAudioLanguage: y.default_audio_language } : {}),
  };
}

function tiktokOptions(cfg) {
  const t = cfg.publish?.zernio?.tiktok ?? {};
  return {
    ...(t.privacy_level ? { privacyLevel: t.privacy_level } : {}),
    allowComment: t.allow_comment ?? true,
    allowDuet: t.allow_duet ?? true,
    allowStitch: t.allow_stitch ?? true,
    commercialContentType: t.commercial_content_type ?? 'brand_organic',
    contentPreviewConfirmed: t.content_preview_confirmed ?? true,
    expressConsentGiven: t.express_consent_given ?? true,
    videoMadeWithAi: t.video_made_with_ai ?? true,
  };
}

function buildZernioPayload({ cfg, network, accountId, meta, mediaUrl, dueAt, mode }) {
  const platform = cfg.publish?.zernio?.platforms?.[network] ?? network;
  const content = meta.descriptions?.[network] ?? meta.descriptions?.linkedin ?? '';
  const platformOptions = network === 'youtube' ? youtubeOptions(cfg, meta) : tiktokOptions(cfg);
  const title = titleOf(meta);
  return {
    content,
    ...(network === 'youtube' && title ? { title } : {}),
    mediaItems: [{ type: 'video', url: mediaUrl, mimeType: 'video/mp4' }],
    platforms: [{ platform, accountId, platformOptions }],
    scheduledFor: dueAt,
    timezone: cfg.timezone,
    ...(mode === 'draft' ? { isDraft: true } : {}),
  };
}

async function publishZernio({ cfg, state, save, video, meta, targets, mode, report, log, dateStr, index }) {
  const ctx = await withRetry('Zernio cuentas', () => zernio.ensureAccounts(cfg, state), { cfg, log });
  save?.();
  const ready = [];
  for (const [network, info] of targets) {
    if (!ctx.accounts?.[network]) {
      const err = new ApiError(`Zernio: no hay cuenta conectada. Cuentas disponibles: ${(ctx.available ?? []).join(', ') || 'ninguna'}`, { code: 'NO_ACCOUNT' });
      recordFailure({ network, info, err, report });
      save?.();
      continue;
    }
    ready.push([network, info]);
  }
  if (!ready.length) return;

  let media = video.zernioMedia?.url && video.zernioMedia.source === video.video ? video.zernioMedia : null;
  if (!media) {
    const uploaded = await withRetry('Zernio subida', () => zernio.uploadVideo(abs(video.video)), { cfg, log });
    video.zernioMedia = { id: uploaded.id, url: uploaded.url, source: video.video, uploadedAt: new Date().toISOString() };
    save?.();
    media = video.zernioMedia;
    log.info(`Zernio: video subido (media ${media.id}).`);
  }

  for (const [network, info] of ready) {
    const account = ctx.accounts[network];
    try {
      const payload = buildZernioPayload({ cfg, network, accountId: account.accountId, meta, mediaUrl: media.url, dueAt: isoDueAt(info.plannedAt), mode });
      const post = await withRetry(
        `Zernio ${network}`,
        () => zernio.createPost(payload, `cybershield-${dateStr}-${index}-${network}`),
        { cfg, log },
      );
      info.provider = 'zernio';
      info.postId = post.id;
      info.accountId = account.accountId;
      info.channelName = account.username ?? account.displayName ?? account.accountId;
      info.providerStatus = post.status ?? null;
      info.submittedAt = new Date().toISOString();
      info.status = mode === 'draft' ? NETWORK_STATUS.BORRADOR : NETWORK_STATUS.PROGRAMADO;
      delete info.error;
      delete info.errorCode;
      delete info.errorAt;
      report.done.push(network);
      log.info(`Zernio ${network}: ${mode === 'draft' ? 'BORRADOR' : 'PROGRAMADO'} ${post.id} (${info.channelName}) para ${info.plannedDate} ${info.plannedTime}.`);
    } catch (err) {
      recordFailure({ network, info, err, report });
      log.error(`Zernio ${network}: ${err.message}`);
      if (err instanceof ApiError && err.limit) break;
    }
    save?.();
  }
}

/**
 * Sube y programa (o guarda como borrador) cada red pendiente del video.
 * Solo toca redes en NO_SUBIDO con horario planeado: nunca duplica lo ya subido.
 */
export async function publishNetworks({ cfg, state, save, video, meta, dateStr, index, dryRun, log }) {
  const mode = cfg.publish_mode === 'schedule' ? 'schedule' : 'draft';
  const report = { mode: PUBLISH_MODE, publishMode: mode, done: [], skipped: [], errors: [], limits: [], warnings: [], dryRun };
  const targets = Object.entries(video.networks ?? {}).filter(
    ([, info]) => info.status === NETWORK_STATUS.NO_SUBIDO && info.plannedAt,
  );
  if (!targets.length) return report;

  if (dryRun) {
    for (const [network, info] of targets) {
      const action = mode === 'draft' ? 'borrador' : 'programado';
      log.info(`[dry-run] ${network}: se subiria el video y quedaria como ${action} para ${info.plannedDate} ${info.plannedTime}.`);
      report.skipped.push(network);
    }
    return report;
  }
  if (!meta) throw new ApiError(`Falta metadata.json del video ${dateStr} video_${index}; no se puede publicar.`, { code: 'NO_META' });

  const groups = [
    ['Buffer', targets.filter(([network]) => BUFFER_NETWORKS.includes(network)), publishBuffer],
    ['Zernio', targets.filter(([network]) => ZERNIO_NETWORKS.includes(network)), publishZernio],
  ];
  for (const [label, list, fn] of groups) {
    if (!list.length) continue;
    try {
      await fn({ cfg, state, save, video, meta, targets: list, mode, report, log, dateStr, index });
    } catch (err) {
      for (const [network, info] of list) {
        if (info.status === NETWORK_STATUS.NO_SUBIDO) recordFailure({ network, info, err, report });
      }
      save?.();
      log.error(`${label}: ${err.message}`);
    }
  }
  return report;
}
