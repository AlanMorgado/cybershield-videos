import test from 'node:test';
import assert from 'node:assert/strict';
import { loadClaims } from '../src/claims.mjs';
import { analizarGuion } from '../src/tono.mjs';
import { BANCO } from '../src/temas.mjs';
import { guionDeRespaldo, normalizarGuionV2, storyboardTextoV2, trozoLiteral } from '../src/guion-v2.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

const cfg = {
  brand: { name: 'CyberShield TI', site: 'cybershieldti.net', cta: 'Agenda tu diagnóstico gratuito' },
  mostrar_precio: false,
};

/** Convierte una muestra en la respuesta cruda que devolveria el LLM. */
function crudoDeMuestra(guion) {
  return {
    titulo: 'Respaldo sin probar: el riesgo que nadie revisa',
    capitulos: guion.capitulos
      .filter((c) => c.plantilla !== 'cta_button')
      .map((c) => ({ nombre: c.nombre, plantilla: c.plantilla, voz: c.voz, pantalla: c.pantalla, chip: c.chip, ancla: c.ancla })),
    hashtags: ['#ciberseguridad', '#respaldos', '#pymes', '#soporte'],
    descripciones: { linkedin: 'Descripcion de LinkedIn.', facebook: 'Descripcion de Facebook.', instagram: 'Descripcion de Instagram.', youtube: 'Descripcion de YouTube.', tiktok: 'Descripcion de TikTok.' },
  };
}

test('la respuesta del LLM se normaliza a un guion v2 que pasa la compuerta', () => {
  const tema = { escenario: 'respaldo que nunca se restauró', servicio: 'Respaldos', dominio: 'infraestructura', origen: 'banco', tendencia: null };
  const guion = normalizarGuionV2(crudoDeMuestra(MUESTRAS[0]), { cfg, tema, id: 'video_2026-12-31', fecha: '2026-12-31' });
  assert.equal(guion.capitulos[0].plantilla, 'alert_hook');
  assert.equal(guion.capitulos[guion.capitulos.length - 1].plantilla, 'cta_button');
  assert.equal(guion.capitulos[guion.capitulos.length - 1].voz, 'Agenda tu diagnóstico gratuito en cybershieldti.net');
  assert.equal(guion.cta.ruta, '/diagnostico-gratuito');
  assert.ok(guion.capitulos.every((c) => c.duracion_s >= 4.5 && c.duracion_s <= 6.5));
  const gate = analizarGuion(guion, { claimData: loadClaims(), cfg });
  assert.deepEqual(gate.problemas, [], gate.problemas.join('; '));
  assert.ok(gate.metricas.duracionTotal >= 28 && gate.metricas.duracionTotal <= 38);
  assert.match(storyboardTextoV2(guion), /alert_hook/);
  assert.match(storyboardTextoV2(guion), /CTA: Agenda tu diagnóstico gratuito/);
});

test('el normalizador corrige plantillas invalidas, el chip y los hashtags', () => {
  const tema = { escenario: 'red lenta en hora pico', servicio: 'Redes', dominio: 'infraestructura', origen: 'banco', tendencia: null };
  const crudo = crudoDeMuestra(MUESTRAS[0]);
  crudo.capitulos[1].plantilla = 'inventada';
  crudo.capitulos[1].chip = 'OTRO CHIP';
  crudo.hashtags = ['#Ciberseguridad', 'sin numeral', '#Redes', '#Pymes', '#Soporte', '#Extra', '#Sobra'];
  const guion = normalizarGuionV2(crudo, { cfg, tema, id: 'x', fecha: '2026-12-31' });
  assert.equal(guion.capitulos[1].plantilla, 'bridge_rings');
  // El chip lo decide el sistema por las cifras reales de la voz (3.2 GB es ejemplo del sitio).
  assert.equal(guion.capitulos[1].chip, 'EJEMPLO DEL SITIO');
  assert.equal(guion.capitulos[0].chip, null);
  assert.ok(guion.hashtags.length <= 6);
  assert.ok(guion.hashtags.every((h) => /^#[a-z0-9]+$/.test(h)));
});

test('un guion que repite la plantilla o abusa de cifras se rechaza en la compuerta', () => {
  const tema = { escenario: 'x', servicio: 'Respaldos', dominio: 'infraestructura', origen: 'banco', tendencia: null };
  const crudo = crudoDeMuestra(MUESTRAS[0]);
  crudo.capitulos[2].plantilla = crudo.capitulos[0].plantilla;
  const guion = normalizarGuionV2(crudo, { cfg, tema, id: 'x', fecha: '2026-12-31' });
  const gate = analizarGuion(guion, { claimData: loadClaims(), cfg });
  assert.equal(gate.ok, false);
  assert.ok(gate.problemas.some((p) => /repite/.test(p)));
});

test('el guion de respaldo pasa la compuerta para todos los servicios del banco', () => {
  const claimData = loadClaims();
  for (const entrada of BANCO) {
    const tema = { escenario: entrada.escenarios[0], servicio: entrada.servicio, dominio: entrada.dominio, origen: 'banco', tendencia: null };
    const guion = guionDeRespaldo({ cfg, tema, fecha: '2026-12-31' });
    const gate = analizarGuion(guion, { claimData, cfg });
    assert.deepEqual(gate.problemas, [], `${entrada.servicio}: ${gate.problemas.join('; ')}`);
    assert.ok(gate.metricas.duracionTotal >= 28 && gate.metricas.duracionTotal <= 38, `${entrada.servicio}: ${gate.metricas.duracionTotal} s`);
    assert.equal(guion.respaldo, true);
  }
});

test('trozoLiteral convierte una pantalla inventada en pedazo literal de la voz', () => {
  const voz = 'Revisamos tu respaldo, validamos la restauracion y te entregamos evidencia.';
  const trozo = trozoLiteral(voz, 'recomendaciones');
  assert.ok(voz.toLowerCase().includes(trozo.toLowerCase()), trozo);
  const palabrasTrozo = trozo.split(/\s+/).length;
  assert.ok(palabrasTrozo >= 2 && palabrasTrozo <= 6, trozo);
  // La coincidencia en la ultima palabra tampoco puede dejar un fragmento de 1 palabra.
  const corto = trozoLiteral('Revisamos tu respaldo y evidencia', 'evidencia');
  assert.equal(corto.split(/\s+/).length >= 2, true, corto);
  assert.ok('Revisamos tu respaldo y evidencia'.toLowerCase().includes(corto.toLowerCase()), corto);
});
