import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProps, contraste, contrasteTokens, repartirPalabras } from '../src/muestra-video.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

/** Voz sintetica: 2.6 palabras por segundo, con marcas por palabra. */
function vozSintetica(guion) {
  const lineas = [...guion.capitulos.map((c) => c.voz), guion.cta.linea];
  const palabras = [];
  let t = 0.2;
  for (const linea of lineas) {
    for (const w of linea.split(/\s+/).filter(Boolean)) {
      palabras.push({ text: w, start: Number(t.toFixed(2)), end: Number((t + 0.36).toFixed(2)) });
      t += 0.38;
    }
    t += 0.35;
  }
  return palabras;
}

test('el reparto usa las marcas de la voz: cada capitulo empieza donde empieza su primera palabra', () => {
  const guion = MUESTRAS[0];
  const palabras = vozSintetica(guion);
  const r = repartirPalabras(guion.capitulos, palabras);
  assert.equal(r.capitulos.length, guion.capitulos.length);
  for (let i = 1; i < r.capitulos.length; i += 1) {
    const previo = r.capitulos[i - 1];
    assert.ok(r.capitulos[i].inicio >= previo.inicio + previo.duracion - 0.01, 'los capitulos no se traslapan');
  }
  for (const c of r.capitulos) {
    assert.ok(c.duracion >= 4.5 && c.duracion <= 6.9, `capitulo ${c.cap.plantilla} de ${c.duracion} s`);
    assert.ok(c.palabras > 0, `${c.cap.plantilla} sin palabras asignadas`);
  }
  assert.ok(r.duracionTotal >= 28, `duracion total ${r.duracionTotal}`);
  assert.equal(r.rango, true);
});

test('las props v2 traen acento por plantilla, chip y capitulos sin huecos', () => {
  const guion = MUESTRAS[0];
  const palabras = vozSintetica(guion);
  const reparto = repartirPalabras(guion.capitulos, palabras);
  const props = buildProps({ guion, reparto, palabras, audioSrc: 'work/video/mix.wav' });
  assert.deepEqual(
    props.capitulos.map((c) => c.plantilla),
    ['alert_hook', 'stat_block', 'bridge_rings', 'product_card', 'cta_button'],
  );
  assert.deepEqual(
    props.capitulos.map((c) => c.acento),
    ['orange', 'orange', 'orange', 'cyan', 'cyan'],
  );
  assert.equal(props.capitulos[1].chip, 'EJEMPLO DEL SITIO');
  assert.equal(props.capitulos[4].cta, 'Agenda tu diagnóstico gratuito en cybershieldti.net');
  const ultimo = props.capitulos[props.capitulos.length - 1];
  assert.ok(ultimo.inicio + ultimo.duracion >= props.duracion - 0.01, 'el ultimo capitulo cubre el hold');
  assert.equal(props.width, 1080);
  assert.equal(props.height, 1920);
  assert.equal(props.fps, 30);
  assert.equal(props.palabras, undefined, 'sin subtitulos: el texto narrado no se muestra en pantalla');
});

test('los tokens cumplen el contraste minimo de 7:1', () => {
  const c = contrasteTokens();
  for (const [nombre, valor] of Object.entries(c)) {
    assert.ok(valor >= 7, `${nombre} = ${valor} (< 7)`);
  }
  assert.equal(contraste('#FFFFFF', '#020A16'), 19.86);
});
