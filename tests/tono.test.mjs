import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClaims } from '../src/claims.mjs';
import { analizarGuion, adjetivosPorSustantivo, esSubcadenaDeVoz, vozCompleta } from '../src/tono.mjs';
import { ESCENA_IDS } from '../src/escenas-v2.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

const claimData = loadClaims();
const clonar = (g) => JSON.parse(JSON.stringify(g));

test('las muestras pasan la compuerta de tono', () => {
  assert.ok(MUESTRAS.length >= 2);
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

test('las etiquetas de 4 o mas palabras se rechazan (anti-guion en pantalla)', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].etiquetas = ['una lo abrio y nadie'];
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /etiqueta "una lo abrio y nadie" con 5 palabras/.test(p)), r.problemas.join(' | '));
});

test('las etiquetas deben ser literales de la voz de su capitulo', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].etiquetas = ['backup'];
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /no es literal de su linea de voz/.test(p)));
});

test('rechaza el cierre fuera de lugar y la escena repetida', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].escena = 'cta_cierre';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /cierre va al final/.test(p)), r.problemas.join(' | '));

  const guion2 = clonar(MUESTRAS[0]);
  guion2.capitulos[1].escena = guion2.capitulos[0].escena;
  const r2 = analizarGuion(guion2, { claimData, cfg: {} });
  assert.ok(r2.problemas.some((p) => /se repite/.test(p)));
});

test('el catalogo de escenas es el mismo en src y en el render', async () => {
  const fs = await import('node:fs');
  const tsx = fs.readFileSync(new URL('../remotion/v2/escenas.tsx', import.meta.url), 'utf8');
  for (const id of ESCENA_IDS) assert.ok(tsx.includes(`'${id}'`), `falta ${id} en remotion/v2/escenas.tsx`);
});

test('el CTA se dice una sola vez y el cierre puede llevar la frase de marca', () => {
  for (const guion of MUESTRAS) {
    const cta = guion.cta.linea;
    const voz = guion.capitulos.map((c) => c.voz).join(' ');
    assert.equal(voz.split(cta).length - 1, 1, `${guion.id}: el CTA debe aparecer exactamente una vez`);
    assert.ok(vozCompleta(guion).includes('Tu información, nuestra prioridad.'), `${guion.id}: falta la frase de marca al cierre`);
  }
});

test('rechaza exclamaciones, cliches y 24/7', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[0].voz = 'Tres personas de tu equipo recibieron un correo. ¡Una lo abrio y nadie lo reporto esa tarde!';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /prohibido/.test(p)));

  const guion2 = clonar(MUESTRAS[0]);
  guion2.capitulos[1].voz = 'Imagina que ese enlace pide tu usuario y tu clave. Nadie revisa los accesos 24/7 abiertos.';
  const r2 = analizarGuion(guion2, { claimData, cfg: {} });
  assert.ok(r2.problemas.some((p) => /24\/7/.test(p)));
});

test('rechaza cifras fuera de claims.json y chips inventados', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[2].voz = 'Revisamos los accesos y ordenamos 97 riesgos por prioridad. Tu autorizas por escrito antes de cualquier cambio.';
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /fuera de claims/.test(p)));

  const guion2 = clonar(MUESTRAS[0]);
  guion2.capitulos[0].chip = 'EJEMPLO DEL SITIO';
  const r2 = analizarGuion(guion2, { claimData, cfg: {} });
  assert.ok(r2.problemas.some((p) => /chip EJEMPLO DEL SITIO sin cifra de ejemplo/.test(p)));
});

test('rechaza promedio de palabras por frase mayor a 11', () => {
  const guion = clonar(MUESTRAS[0]);
  const frase14 = 'El respaldo de tu empresa corre cada noche sin que nadie lo revise nunca.';
  for (const cap of guion.capitulos) {
    if (cap.escena === 'cta_cierre') continue;
    cap.voz = `${frase14} ${frase14}`;
  }
  const r = analizarGuion(guion, { claimData, cfg: {} });
  assert.ok(r.problemas.some((p) => /palabras por frase/.test(p)), r.problemas.join(' | '));
  assert.ok(r.metricas.palabrasPorFrase.promedio > 11);
});

test('el precio solo aparece con mostrar_precio y nunca en el cierre', () => {
  const guion = clonar(MUESTRAS[0]);
  guion.capitulos[2].voz = 'Revisamos los accesos y ordenamos los riesgos desde 7,500 MXN. Tu autorizas por escrito antes de cualquier cambio.';
  const sinPermiso = analizarGuion(guion, { claimData, cfg: { mostrar_precio: false } });
  assert.ok(sinPermiso.problemas.some((p) => /mostrar_precio/.test(p)));
  const conPermiso = analizarGuion(guion, { claimData, cfg: { mostrar_precio: true } });
  assert.equal(conPermiso.problemas.some((p) => /mostrar_precio/.test(p)), false);
});

test('adjetivos acumulados y subcadena de voz', () => {
  const r = adjetivosPorSustantivo('La red lenta y vulnerable del servidor viejo antiguo.');
  assert.ok(r.problemas.length > 0);
  assert.equal(esSubcadenaDeVoz('Tu autorizas por escrito', 'Tú autorizas por escrito antes de cualquier cambio.'), true);
  assert.equal(esSubcadenaDeVoz('autorizas por escrito tú', 'Tú autorizas por escrito antes de cualquier cambio.'), false);
});
