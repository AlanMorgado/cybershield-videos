import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClaims } from '../src/claims.mjs';
import { analizarGuion, adjetivosPorSustantivo, esSubcadenaDeVoz } from '../src/tono.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

const claimData = loadClaims();
const clonar = (g) => JSON.parse(JSON.stringify(g));

test('las 4 muestras de la seccion 14 pasan la compuerta de tono', () => {
  assert.equal(MUESTRAS.length, 4);
  for (const guion of MUESTRAS) {
    const r = analizarGuion(guion, { claimData, cfg: { mostrar_precio: false } });
    assert.deepEqual(r.problemas, [], `${guion.id}: ${r.problemas.join('; ')}`);
    assert.equal(r.ok, true);
    assert.ok(r.metricas.palabrasPorFrase.promedio <= 11);
    assert.equal(r.metricas.coincidenciasListaProhibida, 0);
    assert.ok(r.metricas.duracionTotal >= 28 && r.metricas.duracionTotal <= 38);
    assert.equal(r.metricas.congruenciaPantalla, r.metricas.textosEnPantalla);
  }
});

test('rechaza exclamaciones y cliches de la lista prohibida', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].voz = 'Tres personas de tu equipo recibieron un correo. ¡Una lo abrió y nadie lo reportó esa tarde!';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => /prohibido/.test(p)));
});

test('rechaza 24/7 y equivalentes', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[2].voz = 'Imagina que el respaldo corre 24/7 sin avisarte nunca. El día que lo necesitas, nadie sabe si restaura.';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /24\/7/.test(p)));
});

test('rechaza texto en pantalla que no es subcadena literal de la voz', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].pantalla = ['nadie lo revisó'];
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /subcadena literal/.test(p)));
});

test('rechaza cifras fuera de claims.json', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[1].voz = 'El tablero de ejemplo marca 3.2 GB datos en riesgo. Son 97 incidentes abiertos en el mes.';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /fuera de claims/.test(p)));
});

test('un contador (stat_block) sin cifra se rechaza', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[1].voz = 'El tablero de ejemplo marca datos en riesgo. Es un dato de ejemplo, no un resultado medido.';
  guion.capitulos[1].pantalla = ['datos en riesgo', 'dato de ejemplo'];
  guion.capitulos[1].chip = null;
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /stat_block sin cifra/.test(p)), r.problemas.join(' | '));
});

test('exige chip EJEMPLO DEL SITIO cuando la cifra es de tipo ejemplo', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[1].chip = null;
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /sin chip EJEMPLO DEL SITIO/.test(p)));
});

test('rechaza promedio de palabras por frase mayor a 11', () => {
  const guion = clonar(MUESTRAS[0]);
  const frase14 = 'El respaldo de tu empresa corre cada noche sin que nadie lo revise nunca.';
  for (const cap of guion.capitulos) {
    if (cap.plantilla === 'cta_button') continue;
    cap.voz = `${frase14} ${frase14}`;
  }
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /palabras por frase/.test(p)), r.problemas.join(' | '));
  assert.ok(r.metricas.palabrasPorFrase.promedio > 11);
});

test('rechaza precio sin mostrar_precio y solo lo admite en el capitulo de solucion', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[3].voz = 'Revisamos tu respaldo desde 7,500 MXN al mes. Tú autorizas por escrito antes de cualquier cambio.';
  const sinPermiso = analizarGuion(guion, { claimData, cfg: { mostrar_precio: false } });
  assert.ok(sinPermiso.problemas.some((p) => /mostrar_precio/.test(p)));
  const conPermiso = analizarGuion(guion, { claimData, cfg: { mostrar_precio: true } });
  assert.equal(conPermiso.problemas.some((p) => /mostrar_precio/.test(p)), false);
});

test('rechaza jerga sin explicar y permite la explicada entre comas', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[3].voz = 'Revisamos tu zero trust y validamos la restauración del respaldo. Tú autorizas por escrito antes de cualquier cambio.';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /jerga sin explicar/.test(p)));
  guion.capitulos[3].voz = 'Revisamos zero trust, el modelo que verifica cada acceso. Tú autorizas por escrito antes de cualquier cambio.';
  const r2 = analizarGuion(guion, { claimData, cfg: {} });
  assert.equal(r2.problemas.some((p) => /jerga sin explicar/.test(p)), false);
});

test('rechaza dos contadores y mas de dos capitulos con tarjetas', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[2].plantilla = 'stat_block';
  const dosContadores = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(dosContadores.problemas.some((p) => /contador/.test(p)));

  const guion2 = clonar(MUESTRAS[1]);
  guion2.capitulos[1].plantilla = 'product_card';
  guion2.capitulos[3].plantilla = 'trust_cards';
  guion2.capitulos[0].plantilla = 'product_card';
  const tresTarjetas = analizarGuion(guion2, { claimData, cfg: {} });
  assert.ok(tresTarjetas.problemas.some((p) => /tarjetas/.test(p)));
});

test('la acumulacion de adjetivos se detecta', () => {
  const r = adjetivosPorSustantivo('La red lenta y vulnerable del servidor viejo antiguo.');
  assert.ok(r.problemas.length > 0);
});

test('esSubcadenaDeVoz ignora acentos y mayusculas', () => {
  assert.equal(esSubcadenaDeVoz('Tu autorizas por escrito', 'Tú autorizas por escrito antes de cualquier cambio.'), true);
  assert.equal(esSubcadenaDeVoz('autorizas por escrito tú', 'Tú autorizas por escrito antes de cualquier cambio.'), false);
});
