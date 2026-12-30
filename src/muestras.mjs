/**
 * Muestras de la seccion 14 en modo draft: compuerta de tono, anti-repeticion, storyboard
 * y vista previa por Telegram. Sin video renderizado no se envia el MP4: se degrada a
 * storyboard + metricas y se registra el incidente en run/{fecha}/estado.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from './config.mjs';
import { loadClaims } from './claims.mjs';
import { createLogger } from './logger.mjs';
import { enlaceUtm, LANDINGS, REDES, rutaDeServicio } from './utm.mjs';
import { analizarGuion, CIERRE_PERMITIDO, vozCompleta } from './tono.mjs';
import { cargarHistorial, entradaDeGuion, evaluarContraHistorial, guardarHistorial, registrarEnHistorial } from './historial.mjs';
import { ejecutarPaso, guardarEstado, leerEstado, marcarPaso, registrarIncidente, rutaEstado } from './estado-run.mjs';
import { MUESTRAS } from './muestras-guiones.mjs';
import { leerTendencias, seleccionarTema } from './temas.mjs';
import { sendTelegram } from './notify.mjs';
import { dateInTz } from './dates.mjs';

const log = createLogger('muestras');

/** Plantillas del catalogo y que mensaje cubre cada una (seccion 5). */
export const PLANTILLA_INFO = {
  alert_hook: 'gancho de alerta, maximo 3 s',
  stat_block: 'contador con leyenda y chip obligatorio',
  bridge_rings: 'frase puente con anillos de radar',
  slogan_stack: 'eslogan apilado con escudo',
  product_card: 'ficha de logo y lista de lo que se revisa',
  split_compare: 'pantalla dividida de 3 metricas por lado',
  trust_cards: 'tarjetas POR QUE CONFIAR escalonadas',
  cta_button: 'boton cian grande con la URL',
};

export function storyboardTexto(guion, { similitudMaxima = 0, contra = null } = {}) {
  const lineas = [
    `Muestra: ${guion.nombre} (${guion.id})`,
    `Tema: ${guion.tema}`,
    `Servicio: ${guion.servicio} -> ${rutaDeServicio(guion.servicio) ?? 'sin landing'}`,
    `Escenario: ${guion.escenario}`,
    `Similitud maxima contra el historial: ${similitudMaxima}${contra ? ` (${contra})` : ''}`,
    '',
    'Lo que se dice -> lo que se ve:',
  ];
  let t = 0;
  for (const cap of guion.capitulos) {
    const chip = cap.chip ? ` [chip ${cap.chip}]` : '';
    lineas.push(`${t.toFixed(1)}-${(t + cap.duracion_s).toFixed(1)} s · ${cap.plantilla} (${PLANTILLA_INFO[cap.plantilla] ?? ''})${chip}`);
    lineas.push(`   voz: ${cap.voz}`);
    lineas.push(`   pantalla: ${(cap.pantalla ?? []).map((p) => `"${p}"`).join(' · ')}`);
    lineas.push(`   ancla: ${(cap.ancla ?? []).join(', ') || 'sin ancla'}`);
    t += cap.duracion_s;
  }
  lineas.push('', `CTA: ${guion.cta.linea} -> ${guion.cta.ruta}`);
  return lineas.join('\n');
}

export function metricasTexto(analisis, enlaces) {
  const m = analisis.metricas;
  return [
    `Palabras por frase: promedio ${m.palabrasPorFrase.promedio} (min ${m.palabrasPorFrase.minimo}, max ${m.palabrasPorFrase.maximo})`,
    `Adjetivos por sustantivo: ${m.adjetivosPorSustantivo}`,
    `Coincidencias de la lista prohibida: ${m.coincidenciasListaProhibida}`,
    `Anclaje de riesgo: ${m.afirmacionesAncladas}/${m.afirmacionesRiesgo}`,
    `Congruencia pantalla-voz: ${m.congruenciaPantalla}/${m.textosEnPantalla}`,
    `Capitulos: ${m.capitulos} · duracion ${m.duracionTotal} s`,
    `Compuerta: ${analisis.ok ? 'OK' : `RECHAZADO (${(analisis.problemas ?? []).length})`}`,
    enlaces?.length ? `UTM de ejemplo: ${enlaces[0]}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Compuerta completa de una muestra: tono, UTM por red y anti-repeticion. */
export function evaluarMuestra(guion, { claimData, cfg, historial, fecha }) {
  const enlaces = REDES.map((red) => enlaceUtm({ red, tema: guion.tema, videoId: guion.id, servicio: guion.servicio }));
  const analisis = analizarGuion(guion, { claimData, cfg, enlaces });
  const entrada = entradaDeGuion(guion, { fecha });
  const repeticion = evaluarContraHistorial(entrada, historial, { fecha });
  return {
    guion,
    enlaces,
    analisis,
    repeticion,
    ok: analisis.ok && repeticion.ok,
    problemas: [...analisis.problemas, ...repeticion.problemas],
  };
}

export async function runMuestras({ fechaParam = null, enviarTelegram = true, registrar = false } = {}) {
  const cfg = loadConfig();
  const fecha = fechaParam ?? dateInTz(new Date(), cfg.timezone);
  const claimData = loadClaims();
  const historial = cargarHistorial();
  const estado = leerEstado(fecha);
  fs.mkdirSync(abs(path.join('run', fecha)), { recursive: true });

  log.info(`muestras ${fecha} · publish_mode=${cfg.publish_mode} · mostrar_precio=${Boolean(cfg.mostrar_precio)}`);
  if (cfg.publish_mode !== 'draft') log.warn(`publish_mode es "${cfg.publish_mode}": estas muestras son de prueba y no se publican.`);

  // Tema del dia: cruce de tendencias (5 feeds RSS gratuitos) con el banco; si todos caen, banco.
  let temaDelDia = estado.temaDelDia ?? null;
  if (!temaDelDia) {
    try {
      const { tendencias, caidos } = await leerTendencias();
      temaDelDia = seleccionarTema({ tendencias, historial, fecha });
      estado.temaDelDia = temaDelDia;
      estado.tendencias = { total: tendencias.length, caidos, ventanaDias: 14 };
      if (caidos.length) registrarIncidente(estado, { paso: 'tendencias', tipo: 'feed', mensaje: JSON.stringify(caidos) });
      log.info(
        `tema del dia: ${temaDelDia?.escenario} (${temaDelDia?.servicio}) · origen ${temaDelDia?.origen}${
          temaDelDia?.tendencia ? ` · ${temaDelDia.tendencia.fuente} ${temaDelDia.tendencia.fecha}` : ''
        } · ${tendencias.length} tendencias de 14 dias`,
      );
      guardarEstado(estado);
    } catch (err) {
      registrarIncidente(estado, { paso: 'tendencias', tipo: 'externo', mensaje: String(err?.message ?? err) });
      log.warn(`tendencias no disponibles (${err.message}); se usa el banco de temas.`);
    }
  }

  const resultados = [];
  for (const guion of MUESTRAS) {
    const paso = `muestra:${guion.id}`;
    if (estado.pasos?.[paso]?.ok && !registrar) {
      log.info(`paso "${paso}" ya hecho: no se repite.`);
      resultados.push({ id: guion.id, reutilizado: true, ...estado.pasos[paso] });
      continue;
    }
    const resultado = await ejecutarPaso(estado, paso, async () => {
      const r = evaluarMuestra(guion, { claimData, cfg, historial, fecha });
      const salida = {
        id: guion.id,
        nombre: guion.nombre,
        tema: guion.tema,
        servicio: guion.servicio,
        escenario: guion.escenario,
        origen: 'banco',
        tendencia: null,
        ok: r.ok,
        problemas: r.problemas,
        metricas: r.analisis.metricas,
        similitudMaxima: r.repeticion.similitudMaxima,
        contra: r.repeticion.contra,
        enlaces: r.enlaces,
        voz: vozCompleta(guion),
        storyboard: storyboardTexto(guion, { similitudMaxima: r.repeticion.similitudMaxima, contra: r.repeticion.contra }),
        cta: guion.cta,
        ctasPermitidos: CIERRE_PERMITIDO,
        landings: LANDINGS,
      };
      fs.writeFileSync(abs(path.join('run', fecha, `${guion.id}.json`)), JSON.stringify(salida, null, 2) + '\n', 'utf8');
      if (registrar && r.ok) registrarEnHistorial(entradaDeGuion(guion, { fecha }), historial);
      return salida;
    });
    resultados.push(resultado);
  }

  if (registrar) guardarHistorial(historial);

  if (enviarTelegram) {
    for (const r of resultados) {
      const guion = MUESTRAS.find((m) => m.id === r.id);
      const tema = estado.temaDelDia;
      const texto = [
        `MUESTRA ${r.nombre} (draft)`,
        tema
          ? `Tema del dia: ${tema.escenario} · servicio ${tema.servicio} · origen ${tema.origen}${
              tema.tendencia ? ` (${tema.tendencia.fuente} ${tema.tendencia.fecha})` : ''
            }`
          : 'Tema del dia: banco de temas (tendencias no disponibles)',
        guion ? storyboardTexto(guion, { similitudMaxima: r.similitudMaxima ?? 0, contra: r.contra }) : '',
        '',
        metricasTexto({ metricas: r.metricas, problemas: r.problemas ?? [], ok: r.ok }, r.enlaces),
        (r.problemas ?? []).length ? `\nProblemas:\n- ${r.problemas.join('\n- ')}` : '',
      ].join('\n');
      const enviado = await sendTelegram(texto);
      if (!enviado) {
        log.warn('Telegram no disponible: la vista previa queda solo en run/ (degradado y registrado).');
        registrarIncidente(estado, { paso: `telegram:${r.id}`, tipo: 'externo', mensaje: 'Telegram no disponible' });
        break;
      }
      estado.envios = [...(estado.envios ?? []), { at: new Date().toISOString(), muestra: r.id, canal: 'telegram', caracteres: texto.length }];
      log.info(`vista previa enviada a Telegram: ${r.id} (${texto.length} caracteres).`);
      guardarEstado(estado);
    }
  }

  marcarPaso(estado, 'muestras', { total: resultados.length, ok: resultados.filter((r) => r.ok).length });
  guardarEstado(estado);
  log.info(`muestras: ${resultados.filter((r) => r.ok).length}/${resultados.length} pasan la compuerta · estado en ${rutaEstado(fecha)}`);
  return resultados;
}
