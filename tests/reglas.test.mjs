import test from 'node:test';
import assert from 'node:assert/strict';
import { LANDINGS, enlaceUtm, rutaDeServicio, slugDeTema, validarUtm } from '../src/utm.mjs';
import { entradaDeGuion, evaluarContraHistorial, normalizar, similitud, trigramas } from '../src/historial.mjs';
import { BANCO, cruceTendencia, leerTendencias, parsearFeed, seleccionarTema } from '../src/temas.mjs';
import { MUESTRAS } from '../src/muestras-guiones.mjs';

const vacio = () => ({ version: 1, videos: [] });

test('el mapa de landings tiene las 17 rutas de la seccion 12 y ninguna mas', () => {
  assert.equal(Object.keys(LANDINGS).length, 17);
  assert.equal(new Set(Object.values(LANDINGS)).size, 17);
});

test('cada servicio del banco tiene landing en el mapa', () => {
  for (const entrada of BANCO) {
    assert.ok(rutaDeServicio(entrada.servicio), `sin landing: ${entrada.servicio}`);
  }
  assert.ok(BANCO.every((b) => b.escenarios.length >= 3));
});

test('el enlace UTM cumple la seccion 12', () => {
  const enlace = enlaceUtm({ red: 'linkedin', tema: 'Respaldo sin probar', videoId: 'video_1', servicio: 'Respaldos' });
  assert.equal(validarUtm(enlace, { red: 'linkedin' }).ok, true);
  const url = new URL(enlace);
  assert.equal(url.pathname, '/servicios/respaldos-y-recuperacion');
  assert.equal(url.searchParams.get('utm_medium'), 'social');
  assert.equal(url.searchParams.get('utm_campaign'), 'respaldo-sin-probar');
  assert.equal(url.searchParams.get('utm_content'), 'video_1');
  assert.equal(url.searchParams.get('mx'), '1');
});

test('el QA rechaza rutas fuera del mapa y utm_medium distinto de social', () => {
  assert.throws(() => enlaceUtm({ red: 'linkedin', tema: 'x', videoId: 'v', ruta: '/servicios/inventado' }));
  const malo = 'https://cybershieldti.net/servicios/inventado?utm_source=linkedin&utm_medium=social&utm_campaign=x&utm_content=v&mx=1';
  assert.equal(validarUtm(malo).ok, false);
  const video = 'https://cybershieldti.net/red-asistida?utm_source=linkedin&utm_medium=video&utm_campaign=x&utm_content=v&mx=1';
  assert.ok(validarUtm(video).problemas.some((p) => /utm_medium/.test(p)));
  assert.equal(slugDeTema('Caída detectada tarde'), 'caida-detectada-tarde');
});

test('la normalizacion quita CTA, puntuacion y stopwords', () => {
  assert.deepEqual(normalizar('Agenda tu diagnóstico gratuito en cybershieldti.net'), []);
  const b = normalizar('Tu red tiene una sola puerta, para todo.');
  assert.ok(!b.includes('para') && !b.includes('tu'));
  assert.deepEqual(normalizar('El respaldo no restaura.'), ['respaldo', 'restaura']);
});

test('la similitud en 3-gramas detecta copias y no infla falsos positivos', () => {
  const texto = MUESTRAS[0].capitulos.map((c) => c.voz).join(' ');
  assert.equal(similitud(trigramas(texto), trigramas(texto)), 1);
  assert.ok(similitud(texto, MUESTRAS[1].capitulos.map((c) => c.voz).join(' ')) < 0.35);
});

test('el anti-repeticion rechaza pareja repetida, gancho repetido y similitud alta', () => {
  const historial = vacio();
  const guion = MUESTRAS[0];
  const previo = entradaDeGuion(guion, { fecha: '2026-12-01' });
  previo.id = 'video_anterior';
  previo.escenas = ['red_mapa', 'servidor_estado', 'escaneo_vulnerabilidades', 'respaldo_restauracion', 'cta_cierre'];
  previo.apertura = 'red_mapa';
  historial.videos.push(previo);
  const r = evaluarContraHistorial(entradaDeGuion(guion, { fecha: '2026-12-30' }), historial, { fecha: '2026-12-30' });
  assert.equal(r.ok, false);
  assert.ok(r.problemas.some((p) => /servicio y escenario repetidos/.test(p)));
  assert.ok(r.problemas.some((p) => /6 primeras palabras/.test(p)));
  assert.ok(r.problemas.some((p) => /similitud/.test(p)));
  assert.ok(r.similitudMaxima > 0.35);
});

test('el anti-repeticion marca la apertura repetida del dia anterior', () => {
  const historial = vacio();
  const ayer = entradaDeGuion(MUESTRAS[0], { fecha: '2026-12-29' });
  historial.videos.push(ayer);
  const hoy = entradaDeGuion(MUESTRAS[1], { fecha: '2026-12-30' });
  hoy.apertura = ayer.apertura;
  const r = evaluarContraHistorial(hoy, historial, { fecha: '2026-12-30' });
  assert.ok(r.problemas.some((p) => /escena de apertura/.test(p)), r.problemas.join(' | '));
  assert.ok(r.similitudMaxima <= 0.35);
});

test('leerTendencias guarda solo titulo, fuente, fecha y enlace de los ultimos 14 dias', async () => {
  const ahora = new Date('2026-12-30T12:00:00Z');
  const xml = `<?xml version="1.0"?><rss><channel>
    <item><title>Ransomware golpea a un proveedor</title><link>https://ejemplo.mx/a</link><pubDate>Tue, 29 Dec 2026 10:00:00 GMT</pubDate><description>cifras 1,000</description></item>
    <item><title>Nota vieja</title><link>https://ejemplo.mx/b</link><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const items = parsearFeed(xml, 'CISA', { ahora });
  assert.equal(items.length, 1);
  assert.deepEqual(Object.keys(items[0]).sort(), ['enlace', 'fecha', 'fuente', 'titulo']);
  const { tendencias, caidos } = await leerTendencias({
    ahora,
    feeds: [
      { fuente: 'CISA', url: 'https://ok' },
      { fuente: 'Caido', url: 'https://caido' },
    ],
    fetchImpl: async (url) => {
      if (url === 'https://caido') throw new Error('ECONNRESET');
      return { ok: true, text: async () => xml };
    },
  });
  assert.equal(tendencias.length, 1);
  assert.equal(caidos.length, 1);
});

test('la seleccion cruza tendencia con servicio y rota servicios', () => {
  const tendencia = { titulo: 'Ransomware cifra respaldos de empresas', fuente: 'CISA', fecha: '2026-12-29', enlace: 'https://ejemplo.mx/a' };
  assert.equal(cruceTendencia(tendencia.titulo).servicio, 'Respaldos');
  const conTendencia = seleccionarTema({ tendencias: [tendencia], historial: vacio(), fecha: '2026-12-30' });
  assert.equal(conTendencia.origen, 'tendencia');
  assert.equal(conTendencia.servicio, 'Respaldos');

  const historial = vacio();
  historial.videos.push(entradaDeGuion(MUESTRAS[0], { fecha: '2026-12-20' }));
  const sinTendencia = seleccionarTema({ tendencias: [], historial, fecha: '2026-12-30' });
  assert.equal(sinTendencia.origen, 'banco');
  assert.notEqual(sinTendencia.servicio, 'Respaldos');
  assert.equal(sinTendencia.tendencia, null);
});
