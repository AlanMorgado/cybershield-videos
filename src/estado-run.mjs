/**
 * Estado por corrida: run/{fecha}/estado.json. Cada paso es idempotente y reanudable:
 * un paso ya hecho no se repite. Reintentos con backoff solo en fallos de red (max 2);
 * un fallo de validacion de contenido no se reintenta igual, se regenera.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('estado-run');
export const RED = /fetch failed|ECONNRESET|ETIMEDOUT|ETIMEOUT|socket|aborted|timeout|EAI_AGAIN|ENOTFOUND|EPIPE|HTTP 5\d\d|429/i;
export const VALIDACION = /validaci[oó]n|guion rechazado|no cumple|compuerta|fuera de rango|similitud|prohibid/i;

export function rutaEstado(fecha, base = ROOT) {
  return path.join(base, 'run', String(fecha), 'estado.json');
}

export function leerEstado(fecha, { base = ROOT } = {}) {
  const file = rutaEstado(fecha, base);
  if (!fs.existsSync(file)) {
    return { fecha, pasos: {}, creado: new Date().toISOString(), actualizado: null, intentos: {}, incidentes: [] };
  }
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { intentos: {}, incidentes: [], pasos: {}, ...data };
}

export function guardarEstado(estado, { base = ROOT } = {}) {
  const file = rutaEstado(estado.fecha, base);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  estado.actualizado = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(estado, null, 2) + '\n', 'utf8');
  return file;
}

export function pasoHecho(estado, nombre) {
  return Boolean(estado.pasos?.[nombre]?.ok);
}

export function marcarPaso(estado, nombre, datos = {}) {
  estado.pasos = estado.pasos ?? {};
  estado.pasos[nombre] = { ok: true, at: new Date().toISOString(), ...datos };
  return estado;
}

export function registrarIncidente(estado, incidente) {
  estado.incidentes = estado.incidentes ?? [];
  estado.incidentes.push({ at: new Date().toISOString(), ...incidente });
  return estado;
}

export const espera = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ejecuta un paso una sola vez. Si ya esta hecho, devuelve el resultado guardado.
 * Reintenta solo fallos de red (max 2, backoff 1 s y 3 s) y nunca fallos de validacion.
 */
export async function ejecutarPaso(estado, nombre, fn, { base = ROOT, maxReintentosRed = 2, dormir = espera } = {}) {
  if (pasoHecho(estado, nombre)) {
    log.info(`paso "${nombre}" ya hecho: no se repite.`);
    return { ok: true, reutilizado: true, ...estado.pasos[nombre] };
  }
  estado.intentos = estado.intentos ?? {};
  estado.intentos[nombre] = (estado.intentos[nombre] ?? 0) + 1;
  let ultimo;
  for (let intento = 0; intento <= maxReintentosRed; intento += 1) {
    try {
      const resultado = (await fn()) ?? {};
      marcarPaso(estado, nombre, resultado);
      guardarEstado(estado, { base });
      return { ok: true, ...resultado };
    } catch (err) {
      ultimo = err;
      const mensaje = String(err?.message ?? err);
      const esRed = RED.test(mensaje) && !VALIDACION.test(mensaje);
      if (!esRed) {
        registrarIncidente(estado, { paso: nombre, tipo: 'fallo', mensaje });
        guardarEstado(estado, { base });
        return { ok: false, error: mensaje, reintentable: false };
      }
      if (intento < maxReintentosRed) {
        log.warn(`paso "${nombre}": fallo de red (${mensaje}); reintento ${intento + 1}/${maxReintentosRed}.`);
        await dormir(1000 * (2 * intento + 1));
      }
    }
  }
  const mensaje = String(ultimo?.message ?? ultimo);
  registrarIncidente(estado, { paso: nombre, tipo: 'red', mensaje });
  guardarEstado(estado, { base });
  return { ok: false, error: mensaje, reintentable: true };
}
