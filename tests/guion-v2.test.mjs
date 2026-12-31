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
    titulo: 'Accesos sin revisar: el riesgo que nadie mira',
    capitulos: guion.capitulos
      .filter((c) => c.escena !== 'cta_cierre')
      .map((c) => ({ nombre: c.nombre, escena: c.escena, voz: c.voz, etiquetas: c.etiquetas, ancla: c.ancla })),
    hashtags: ['#ciberseguridad', '#accesos', '#pymes', '#soporte'],
    descripciones: { linkedin: 'Descripcion de LinkedIn.', facebook: 'Descripcion de Facebook.', instagram: 'Descripcion de Instagram.', youtube: 'Descripcion de YouTube.', tiktok: 'Descripcion de TikTok.' },
  };
}

test('la respuesta del LLM se normaliza a un guion que pasa la compuerta', () => {
  const tema = { escenario: 'accesos que nadie revisa', servicio: 'Ciberseguridad empresarial', dominio: 'seguridad', origen: 'banco', tendencia: null };
  const guion = normalizarGuionV2(crudoDeMuestra(MUESTRAS[0]), { cfg, tema, id: 'video_2026-12-31', fecha: '2026-12-31' });
  assert.equal(guion.capitulos[guion.capitulos.length - 1].escena, 'cta_cierre');
  assert.ok(guion.capitulos[guion.capitulos.length - 1].voz.startsWith('Agenda tu diagnóstico gratuito en cybershieldti.net'));
  assert.equal(guion.cta.ruta, '/diagnostico-gratuito');
  assert.ok(guion.capitulos.every((c) => c.etiquetas.length >= 1 && c.etiquetas.every((e) => e.split(/\s+/).length <= 3)));
  const gate = analizarGuion(guion, { claimData: loadClaims(), cfg });
  assert.deepEqual(gate.problemas, [], gate.problemas.join('; '));
  assert.match(storyboardTextoV2(guion), /etiquetas:/);
  assert.match(storyboardTextoV2(guion), /CTA: Agenda tu diagnóstico gratuito/);
});

test('el normalizador corrige escenas invalidas, etiquetas largas o inventadas y los hashtags', () => {
  const tema = { escenario: 'red lenta en hora pico', servicio: 'Redes', dominio: 'infraestructura', origen: 'banco', tendencia: null };
  const crudo = crudoDeMuestra(MUESTRAS[0]);
  crudo.capitulos[1].escena = 'inventada';
  crudo.capitulos[0].etiquetas = ['una etiqueta demasiado larga para pantalla'];
  crudo.capitulos[2].etiquetas = ['zzz'];
  crudo.hashtags = ['#Ciberseguridad', 'sin numeral', '#Redes', '#Pymes', '#Soporte', '#Extra', '#Sobra'];
  const guion = normalizarGuionV2(crudo, { cfg, tema, id: 'x', fecha: '2026-12-31' });
  assert.ok(['accesos_mfa', 'red_mapa', 'respaldo_restauracion', 'servidor_estado', 'escaneo_vulnerabilidades'].includes(guion.capitulos[1].escena));
  for (const cap of guion.capitulos) {
    for (const e of cap.etiquetas) assert.ok(e.split(/\s+/).length <= 3, `${cap.escena}: "${e}"`);
  }
  assert.ok(guion.hashtags.length <= 6);
  assert.ok(guion.hashtags.every((h) => /^#[a-z0-9]+$/.test(h)));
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

test('trozoLiteral deja etiquetas de 1 a 3 palabras literales de la voz', () => {
  const voz = 'Revisamos tu respaldo, validamos la restauracion y te entregamos evidencia.';
  const trozo = trozoLiteral(voz, 'recomendaciones');
  assert.ok(voz.toLowerCase().includes(trozo.toLowerCase()), trozo);
  const n = trozo.split(/\s+/).length;
  assert.ok(n >= 1 && n <= 3, trozo);
  const ultimo = trozoLiteral('Revisamos tu respaldo y evidencia', 'evidencia');
  assert.ok('Revisamos tu respaldo y evidencia'.toLowerCase().includes(ultimo.toLowerCase()), ultimo);
});
