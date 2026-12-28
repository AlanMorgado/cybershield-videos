import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { loadRemoteState, remoteEnabled, saveRemoteState } from './state-branch.mjs';

const STATE_FILE = path.join(ROOT, 'state.json');

export const STATE_VERSION = 2;
export const NETWORKS = ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok'];
export const VIDEO_STATUS = {
  GENERADO: 'GENERADO',
  PENDIENTE_APROBACION: 'PENDIENTE_APROBACION',
  APROBADO: 'APROBADO',
  PROGRAMADO: 'PROGRAMADO',
  PUBLICADO: 'PUBLICADO',
  OMITIDO: 'OMITIDO',
  ERROR: 'ERROR',
  DESCARTADO: 'DESCARTADO',
};

export const NETWORK_STATUS = {
  NO_SUBIDO: 'NO_SUBIDO',
  BORRADOR: 'BORRADOR',
  PROGRAMADO: 'PROGRAMADO',
  PUBLICADO: 'PUBLICADO',
  OMITIDO: 'OMITIDO',
  ERROR: 'ERROR',
  DESCARTADO: 'DESCARTADO',
};

export function emptyNetworks() {
  return Object.fromEntries(NETWORKS.map((net) => [net, { status: NETWORK_STATUS.NO_SUBIDO }]));
}

function migrate(state) {
  if (!state.days) state.days = {};
  for (const day of Object.values(state.days)) {
    if (!day.videos) day.videos = {};
    for (const video of Object.values(day.videos)) {
      if (video.status === 'generated') video.status = VIDEO_STATUS.GENERADO;
      if (!video.networks) video.networks = emptyNetworks();
      if (video.nets) delete video.nets;
    }
  }
  state.version = STATE_VERSION;
  if (!Number.isInteger(state.saturdayPillarIndex)) state.saturdayPillarIndex = 0;
  if (!Array.isArray(state.musicLastUsed)) state.musicLastUsed = [];
  if (state.telegramOffset === undefined) state.telegramOffset = null;
  // Limpieza de claves de motores anteriores (looks y planos del sitio).
  if (state.lookLast !== undefined) delete state.lookLast;
  if (state.cinemaLast !== undefined) delete state.cinemaLast;
  return state;
}

function resolveFile(file) {
  return file ? path.resolve(ROOT, file) : STATE_FILE;
}

export function readState(file = null) {
  if (!file && remoteEnabled()) {
    const remote = loadRemoteState();
    return migrate(remote ?? { version: STATE_VERSION, days: {} });
  }
  const target = resolveFile(file);
  if (!fs.existsSync(target)) return migrate({ version: STATE_VERSION, days: {} });
  return migrate(JSON.parse(fs.readFileSync(target, 'utf8')));
}

export function saveState(state, file = null) {
  if (!file && remoteEnabled()) {
    saveRemoteState(state);
    return;
  }
  const target = resolveFile(file);
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, target);
}

export function getDay(state, dateStr) {
  if (!state.days[dateStr]) state.days[dateStr] = { videos: {} };
  return state.days[dateStr];
}

export function getVideo(state, dateStr, index) {
  return state.days[dateStr]?.videos?.[String(index)] ?? null;
}

