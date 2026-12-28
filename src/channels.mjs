import { loadConfig } from './config.mjs';
import { createLogger } from './logger.mjs';
import * as buffer from './buffer.mjs';
import * as zernio from './zernio.mjs';
import { readState, saveState } from './state.mjs';

/**
 * Consulta por API los canales de Buffer y las cuentas de Zernio, y los guarda
 * en state.json (publishChannels). Solo lectura: no publica nada.
 */
export async function runChannels() {
  const cfg = loadConfig();
  const log = createLogger('channels');
  const state = readState();
  state.publishChannels = {};
  const b = await buffer.ensureContext(cfg, state);
  log.info(`Buffer organizacion ${b.organizationId}: ${Object.entries(b.channels).map(([net, ch]) => `${net}=${ch.name} (${ch.id})`).join(', ') || 'sin canales mapeados'}`);
  if (b.available.length && Object.keys(b.channels).length < 3) log.warn(`Canales disponibles en Buffer: ${b.available.join(', ')}`);
  const z = await zernio.ensureAccounts(cfg, state);
  log.info(`Zernio cuentas: ${Object.entries(z.accounts).map(([net, acc]) => `${net}=${acc.username ?? acc.accountId} (${acc.accountId})`).join(', ') || 'sin cuentas mapeadas'}`);
  if (z.available.length && Object.keys(z.accounts).length < 2) log.warn(`Cuentas disponibles en Zernio: ${z.available.join(', ')}`);
  saveState(state);
  log.info('IDs guardados en state.json (publishChannels).');
}
