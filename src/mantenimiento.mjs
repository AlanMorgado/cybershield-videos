import * as buffer from './buffer.mjs';
import { createLogger } from './logger.mjs';
import { readState, saveState } from './state.mjs';
import * as zernio from './zernio.mjs';

const log = createLogger('mantenimiento');

/** Administracion manual: borra posts de Buffer/Zernio, quita un dia y reinicia contadores. */
export async function limpiar({ bufferIds = [], zernioIds = [], dia = null, resetContadores = false } = {}) {
  const results = { deletedBuffer: [], deletedZernio: [], errors: [] };
  for (const id of bufferIds) {
    try {
      await buffer.deletePost(id);
      results.deletedBuffer.push(id);
      log.info(`Buffer: post ${id} borrado.`);
    } catch (err) {
      results.errors.push(`buffer ${id}: ${err.message}`);
      log.warn(`Buffer ${id}: ${err.message}`);
    }
  }
  for (const id of zernioIds) {
    try {
      await zernio.deletePost(id);
      results.deletedZernio.push(id);
      log.info(`Zernio: post ${id} borrado.`);
    } catch (err) {
      results.errors.push(`zernio ${id}: ${err.message}`);
      log.warn(`Zernio ${id}: ${err.message}`);
    }
  }
  if (dia) {
    const state = readState(null);
    if (state.days?.[dia]) {
      delete state.days[dia];
      saveState(state);
      log.info(`estado: dia ${dia} quitado.`);
    } else {
      log.info(`estado: el dia ${dia} no existia.`);
    }
  }
  if (resetContadores) {
    const state = readState(null);
    state.pendingSummary = null;
    state.pendingReminders = null;
    state.pendingMessages = {};
    state.telegramOffset = null;
    saveState(state);
    log.info('estado: contadores de pendientes, mensajes y offset reiniciados.');
  }
  return results;
}
