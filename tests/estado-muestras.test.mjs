import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ejecutarPaso, guardarEstado, leerEstado, rutaEstado } from '../src/estado-run.mjs';
import { evaluarMuestra } from '../src/muestras.mjs';
import { loadClaims, guardarClaimsSiValido } from '../src/claims.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cs-'));
const dormir = async () => {};

test('un paso ya hecho no se repite y el estado queda en run/{fecha}/estado.json', async () => {
  const base = tmp();
  const estado = leerEstado('2026-12-30', { base });
  let veces = 0;
  const fn = async () => {
    veces += 1;
    return { valor: 42 };
  };
  const primero = await ejecutarPaso(estado, 'guion', fn, { base, dormir });
  const segundo = await ejecutarPaso(estado, 'guion', fn, { base, dormir });
  assert.equal(veces, 1);
  assert.equal(primero.ok, true);
  assert.equal(segundo.reutilizado, true);
  assert.ok(fs.existsSync(rutaEstado('2026-12-30', base)));
  const enDisco = JSON.parse(fs.readFileSync(rutaEstado('2026-12-30', base), 'utf8'));
  assert.equal(enDisco.pasos.guion.valor, 42);
});

test('reintenta fallos de red con backoff (max 2) y no reintenta fallos de validacion', async () => {
  const base = tmp();
  const estado = leerEstado('2026-12-30', { base });
  let intentosRed = 0;
  const red = await ejecutarPaso(
    estado,
    'tendencias',
    async () => {
      intentosRed += 1;
      throw new Error('fetch failed: ECONNRESET');
    },
    { base, dormir },
  );
  assert.equal(intentosRed, 3);
  assert.equal(red.ok, false);
  assert.equal(red.reintentable, true);

  let intentosValidacion = 0;
  const validacion = await ejecutarPaso(
    estado,
    'guion',
    async () => {
      intentosValidacion += 1;
      throw new Error('guion rechazado: la validacion de tono no cumple');
    },
    { base, dormir },
  );
  assert.equal(intentosValidacion, 1);
  assert.equal(validacion.ok, false);
  assert.equal(validacion.reintentable, false);
});

test('red caida a la mitad: el paso se reintenta y termina bien', async () => {
  const base = tmp();
  const estado = leerEstado('2026-12-30', { base });
  let intentos = 0;
  const r = await ejecutarPaso(
    estado,
    'render',
    async () => {
      intentos += 1;
      if (intentos < 2) throw new Error('socket hang up');
      return { ok: true };
    },
    { base, dormir },
  );
  assert.equal(r.ok, true);
  assert.equal(intentos, 2);
});

test('el estado se relee del disco y conserva incidentes', async () => {
  const base = tmp();
  const estado = leerEstado('2026-12-30', { base });
  await ejecutarPaso(
    estado,
    'tts',
    async () => {
      throw new Error('la validacion de texto no cumple');
    },
    { base, dormir },
  );
  const releido = leerEstado('2026-12-30', { base });
  assert.equal(releido.incidentes.length, 1);
  assert.equal(releido.incidentes[0].paso, 'tts');
  guardarEstado(releido, { base });
});

test('un fetch bloqueado nunca sobrescribe claims.json con vacios', async () => {
  const vacio = guardarClaimsSiValido({ claims: [] });
  assert.equal(vacio.guardado, false);
  const bloqueado = guardarClaimsSiValido({ claims: [{ id: 'X', texto_exacto: 'x', tipo: 'publicado' }] }, { motivo: 'HTTP 403' });
  assert.equal(bloqueado.guardado, false);
  const incompleto = guardarClaimsSiValido({ claims: [{ id: 'X' }] });
  assert.equal(incompleto.guardado, false);
  assert.match(incompleto.motivo, /incompletas/);
});

test('las 4 muestras pasan compuerta y anti-repeticion y traen UTM valido por red', () => {
  const claimData = loadClaims();
  const historial = { version: 1, videos: [] };
  for (const guion of MUESTRAS) {
    const r = evaluarMuestra(guion, { claimData, cfg: { mostrar_precio: false }, historial, fecha: '2026-12-30' });
    assert.deepEqual(r.problemas, [], `${guion.id}: ${r.problemas.join('; ')}`);
    assert.equal(r.ok, true);
    assert.equal(r.enlaces.length, 5);
    for (const enlace of r.enlaces) assert.match(enlace, /utm_medium=social/);
  }
});
