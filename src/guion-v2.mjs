/**
 * Guion v3 del dia: tema (tendencias + banco), guion por capitulos con escenas simuladas,
 * compuerta de tono y anti-repeticion. Red de seguridad: reparacion de etiquetas y guion
 * de respaldo cuando el LLM no pasa la compuerta en 3 intentos.
 */
import { chatJson, llmLabel } from './llm.mjs';
import { cifrasDe, claimDeCifra, loadClaims, sentenceSplit, stripAccents } from './claims.mjs';
import { createLogger } from './logger.mjs';
import { analizarGuion, CIERRE_PERMITIDO, esSubcadenaDeVoz, lineaCierre, MAX_PALABRAS_ETIQUETA } from './tono.mjs';
import { ESCENA_CIERRE, ESCENA_IDS, escenasDeServicio } from './escenas-v2.mjs';
import { entradaDeGuion, evaluarContraHistorial, registrarEnHistorial } from './historial.mjs';
import { BANCO, leerTendencias, seleccionarTema } from './temas.mjs';
import { rutaSegura } from './utm.mjs';
import { buildSystemPromptV2, buildUserPromptV2, scriptSchemaV2 } from './prompt-v2.mjs';

const log = createLogger('guion-v2');
const PALABRAS_POR_SEGUNDO = 2.6;
const palabras = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean);
const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const segundos = (texto) => Number(Math.min(6.5, Math.max(4.5, palabras(texto).length / PALABRAS_POR_SEGUNDO)).toFixed(1));
const norm = (s) =>
  stripAccents(String(s ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Historial guardado en el estado (rama estado). */
export function historialDeEstado(state) {
  const videos = Array.isArray(state?.historialV2) ? state.historialV2 : [];
  return { version: 1, videos };
}

export function registrarGuionEnEstado(state, guion, { fecha, resultado = 'generado' }) {
  const historial = historialDeEstado(state);
  const entrada = entradaDeGuion(guion, { fecha });
  entrada.resultado = resultado;
  registrarEnHistorial(entrada, historial);
  state.historialV2 = historial.videos;
  return entrada;
}

/** Tema del dia: cruce de tendencias con el banco; si los feeds caen, banco por cobertura. */
export async function temaDelDia({ historial, fecha, servicio = null, escenario = null, log: logger = log }) {
  if (servicio) {
    const entrada = BANCO.find((b) => b.servicio === servicio);
    if (!entrada) throw new Error(`Servicio desconocido para la prueba: ${servicio}`);
    const usados = new Set((historial?.videos ?? []).map((v) => `${v.servicio}|${v.escenario}`));
    const elegido = escenario ?? entrada.escenarios.find((e) => !usados.has(`${servicio}|${e}`)) ?? entrada.escenarios[0];
    logger.info(`tema forzado: ${elegido} · ${servicio}`);
    return { tema: elegido, escenario: elegido, servicio, dominio: entrada.dominio, origen: 'prueba', tendencia: null, motivo: 'servicio forzado en la corrida' };
  }
  try {
    const { tendencias, caidos } = await leerTendencias();
    const tema = seleccionarTema({ tendencias, historial, fecha });
    if (caidos.length) logger.warn(`feeds caidos: ${caidos.map((c) => `${c.fuente} (${c.motivo})`).join(', ')}`);
    logger.info(`tema del dia: ${tema.escenario} · ${tema.servicio} · origen ${tema.origen}${tema.tendencia ? ` (${tema.tendencia.fuente} ${tema.tendencia.fecha})` : ''}`);
    return tema;
  } catch (err) {
    logger.warn(`tendencias no disponibles (${err.message}); se usa el banco de temas.`);
    const tema = seleccionarTema({ tendencias: [], historial, fecha });
    logger.info(`tema del dia (banco): ${tema.escenario} · ${tema.servicio}`);
    return tema;
  }
}

/** Pedazo literal de 1 a 3 palabras dentro de la voz (repara etiquetas inventadas o muy largas). */
export function trozoLiteral(voz, etiqueta, maxPalabras = MAX_PALABRAS_ETIQUETA) {
  const deVoz = palabras(voz);
  if (!deVoz.length) return '';
  const buscadas = palabras(etiqueta);
  let mejor = { i: 0, coincidencias: 0 };
  for (let i = 0; i < deVoz.length; i += 1) {
    let coinciden = 0;
    for (let k = 0; k < Math.min(maxPalabras, buscadas.length); k += 1) {
      if (norm(deVoz[i + k] ?? '') === norm(buscadas[k])) coinciden += 1;
    }
    if (coinciden > mejor.coincidencias) mejor = { i, coincidencias: coinciden };
  }
  const inicio = Math.min(mejor.i, Math.max(0, deVoz.length - 1));
  const largo = Math.min(maxPalabras, Math.max(1, deVoz.length - inicio));
  return deVoz.slice(inicio, inicio + largo).join(' ');
}

/** Claim que respalda a cada servicio (para anclar el riesgo del guion de respaldo). */
export const CLAIM_POR_SERVICIO = {
  Firewall: 'C01',
  'Ciberseguridad empresarial': 'C02',
  'Auditoría': 'C03',
  'Vulnerabilidades': 'C04',
  'Continuidad y DRP': 'C05',
  'Red Asistida': 'R02',
  Redes: 'I01',
  'Microsoft 365 / Workspace': 'I02',
  Respaldos: 'I03',
  Servidores: 'I04',
  Monitoreo: 'I05',
  'Soporte remoto': 'I06',
  'Consultoría': 'I07',
  'Analítica': 'D01',
  Dashboards: 'D02',
  'Automatización': 'D03',
  'Diagnóstico gratuito': 'G01',
};

/** Normaliza la respuesta del LLM al guion v3 (escenas + etiquetas de 1 a 3 palabras). */
export function normalizarGuionV2(raw, { cfg, tema, id, fecha }) {
  const claimData = loadClaims();
  const ctaLinea = CIERRE_PERMITIDO.includes(`${cfg.brand.cta} en ${cfg.brand.site}`)
    ? `${cfg.brand.cta} en ${cfg.brand.site}`
    : CIERRE_PERMITIDO[0];
  const vozCierre = lineaCierre(ctaLinea, cfg, fecha);
  const trozoCta = ctaLinea.split(' ').slice(2, 4).join(' ');
  const brutos = Array.isArray(raw?.capitulos) ? raw.capitulos : [];
  const vistos = new Set();
  const capitulos = [];
  brutos.forEach((c, i) => {
    const escena = ESCENA_IDS.includes(c?.escena) ? c.escena : null;
    const voz = limpio(c?.voz);
    const esCta = escena === ESCENA_CIERRE;
    const textoVoz = esCta ? ctaLinea : voz;
    const conEjemplo = cifrasDe(textoVoz).some(({ crudo }) => claimDeCifra(crudo, claimData, textoVoz)?.tipo === 'ejemplo');
    let etiquetas = (Array.isArray(c?.etiquetas) ? c.etiquetas : [])
      .map((e) => limpio(e).replace(/\.\s*$/, ''))
      .filter(Boolean)
      .slice(0, 2)
      .map((e) => {
        const corta = palabras(e).length > MAX_PALABRAS_ETIQUETA ? palabras(e).slice(0, MAX_PALABRAS_ETIQUETA).join(' ') : e;
        return esSubcadenaDeVoz(corta, textoVoz) ? corta : trozoLiteral(textoVoz, corta);
      })
      .filter(Boolean);
    if (esCta) etiquetas = [trozoCta];
    if (!etiquetas.length && textoVoz) etiquetas = [trozoLiteral(textoVoz, palabras(textoVoz)[0] ?? '')];
    const escenaFinal = esCta ? ESCENA_CIERRE : escena ?? escenasDeServicio(tema.servicio)[i] ?? 'red_mapa';
    if (vistos.has(escenaFinal) && !esCta) return;
    vistos.add(escenaFinal);
    capitulos.push({
      nombre: limpio(c?.nombre) || `Capitulo ${i + 1}`,
      escena: escenaFinal,
      voz: textoVoz,
      etiquetas,
      chip: conEjemplo ? 'EJEMPLO DEL SITIO' : escenaFinal === ESCENA_CIERRE ? null : 'SIMULACIÓN',
      ancla: (Array.isArray(c?.ancla) ? c.ancla : []).map((a) => String(a).trim().toUpperCase()).filter(Boolean),
      duracion_s: esCta ? 4.5 : segundos(textoVoz),
    });
  });
  // El cierre siempre existe y va al final: CTA una sola vez + frase de marca.
  const sinCierre = capitulos.filter((c) => c.escena !== ESCENA_CIERRE);
  sinCierre.push({
    nombre: 'Cierre',
    escena: ESCENA_CIERRE,
    voz: vozCierre,
    etiquetas: [trozoCta],
    chip: null,
    ancla: ['B04'],
    duracion_s: 5.0,
  });
  const hashtags = (Array.isArray(raw?.hashtags) ? raw.hashtags : [])
    .map((h) => '#' + stripAccents(limpio(h)).replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
    .filter((h) => h.length > 1)
    .slice(0, 6);
  const descripciones = {};
  for (const red of ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok']) descripciones[red] = limpio(raw?.descripciones?.[red]);
  return {
    id,
    nombre: limpio(raw?.titulo) || tema.escenario,
    titulo: limpio(raw?.titulo),
    tema: tema.escenario,
    servicio: tema.servicio,
    escenario: tema.escenario,
    dominio: tema.dominio,
    origen: tema.origen,
    tendencia: tema.tendencia ?? null,
    escenaApertura: sinCierre[0]?.escena ?? 'red_mapa',
    precio: null,
    fecha,
    capitulos: sinCierre,
    cta: { linea: ctaLinea, ruta: rutaSegura('Diagnóstico gratuito'), duracion_s: 5.0 },
    hashtags,
    descripciones,
  };
}

/** Aperturas de 8 palabras para el guion de respaldo (se rotan por dia). */
const APERTURAS = [
  'Esto pasa en una empresa como la tuya.',
  'Nadie reviso nunca el acceso de aquel proveedor.',
  'Tres correos llegaron a la misma oficina hoy.',
  'La red de tu oficina abrio una puerta.',
  'Un respaldo sin prueba es solo una copia.',
  'Esto ocurre dentro de una operacion sin revision.',
];

/**
 * Guion de respaldo (escenario que ya existe, validado por la misma compuerta): se usa cuando
 * el LLM falla los 3 intentos. Mantiene tema, servicio, escenas recomendadas y CTA.
 */
export function guionDeRespaldo({ cfg, tema, fecha }) {
  const claim = CLAIM_POR_SERVICIO[tema.servicio] ?? 'I05';
  const escenario = limpio(tema.escenario);
  const apertura = APERTURAS[Math.abs([...String(fecha)].reduce((a, c) => a + c.charCodeAt(0), 0)) % APERTURAS.length];
  const segunda = `${escenario.charAt(0).toUpperCase()}${escenario.slice(1)} puede pasar sin aviso.`;
  const escenas = escenasDeServicio(tema.servicio).slice(0, 4);
  const cap = (nombre, escena, voz, etiquetas, ancla) => ({ nombre, escena, voz, etiquetas, chip: 'SIMULACIÓN', ancla, duracion_s: segundos(voz) });
  const ctaLinea = CIERRE_PERMITIDO[0];
  const capitulos = [
    cap('Alerta', escenas[0], `${apertura} ${segunda}`, [trozoLiteral(`${apertura} ${segunda}`, escenario)], [claim, 'B19']),
    cap('Contexto', escenas[1], 'Imagina que esto sigue igual durante seis meses. Nadie mide el avance ni el efecto en tu operacion.', ['seis meses', 'operacion'], [claim]),
    cap('Solucion', escenas[2], 'Revisamos tu operacion y ordenamos los riesgos por prioridad. Tu autorizas por escrito antes de cualquier cambio.', ['riesgos por prioridad', 'autorizas'], [claim, 'B19', 'B13']),
    cap('Confianza', escenas[3], 'Compromisos por escrito en cada servicio y cada plan. Firmamos un acuerdo de confidencialidad antes de revisar.', ['cada plan', 'confidencialidad'], ['B12', 'B14']),
    {
      nombre: 'Cierre',
      escena: ESCENA_CIERRE,
      voz: lineaCierre(ctaLinea, cfg, fecha),
      etiquetas: [ctaLinea.split(' ').slice(2, 4).join(' ')],
      chip: null,
      ancla: ['B04'],
      duracion_s: 5.0,
    },
  ];
  return {
    id: `video_${fecha}`,
    nombre: `Respaldo: ${escenario}`,
    titulo: `${escenario.charAt(0).toUpperCase()}${escenario.slice(1)}: que revisar en tu operacion`,
    tema: escenario,
    servicio: tema.servicio,
    escenario,
    dominio: tema.dominio,
    origen: tema.origen,
    tendencia: tema.tendencia ?? null,
    escenaApertura: escenas[0],
    precio: null,
    fecha,
    respaldo: true,
    capitulos,
    cta: { linea: ctaLinea, ruta: rutaSegura('Diagnóstico gratuito'), duracion_s: 5.0 },
    hashtags: ['#ciberseguridad', '#empresas', '#soporte', '#respaldo'],
    descripciones: {},
  };
}

/** Texto de storyboard para la vista previa de Telegram (lo que se dice -> lo que se ve). */
export function storyboardTextoV2(guion) {
  const lineas = [
    `Tema: ${guion.tema} · servicio ${guion.servicio} · origen ${guion.origen ?? 'banco'}`,
    guion.tendencia ? `Tendencia: ${guion.tendencia.titulo} (${guion.tendencia.fuente} ${guion.tendencia.fecha})` : 'Tendencia: sin cruce valido, tema del banco',
    '',
    'Lo que se dice -> lo que se ve (escena simulada y etiquetas, sin guion en pantalla):',
  ];
  let t = 0;
  for (const cap of guion.capitulos) {
    lineas.push(`${t.toFixed(1)}-${(t + Number(cap.duracion_s)).toFixed(1)} s · ${cap.escena}${cap.chip ? ` [chip ${cap.chip}]` : ''}`);
    lineas.push(`   voz: ${cap.voz}`);
    lineas.push(`   etiquetas: ${(cap.etiquetas ?? []).map((p) => `"${p}"`).join(' · ') || 'sin etiquetas'}`);
    lineas.push(`   ancla: ${(cap.ancla ?? []).join(', ') || 'sin ancla'}`);
    t += Number(cap.duracion_s);
  }
  lineas.push('', `CTA: ${guion.cta.linea} -> ${guion.cta.ruta}`);
  return lineas.join('\n');
}

/**
 * Genera el guion del dia: hasta 3 intentos (temperatura alta y luego baja). Cada intento
 * debe pasar la compuerta de tono y el anti-repeticion. Devuelve { ok, guion, problemas, intentos }.
 */
export async function generarGuionV2({ cfg, tema, historial, fecha, intentosMax = 3, log: logger = log }) {
  const claimData = loadClaims();
  const escenasSugeridas = escenasDeServicio(tema.servicio);
  const evitar = (historial?.videos ?? [])
    .filter((v) => v.servicio === tema.servicio || v.escenario === tema.escenario)
    .slice(-6)
    .map((v) => `${v.gancho} (${v.escenario})`);
  let problemas = [];
  for (let intento = 1; intento <= intentosMax; intento += 1) {
    const temperatura = intento === 1 ? cfg.llm.temperature : Math.max(0.3, cfg.llm.temperature - 0.4 * (intento - 1));
    try {
      logger.info(`guion v2: intento ${intento}/${intentosMax} (temperatura ${temperatura}) · LLM ${llmLabel(cfg)}`);
      const { data, metrics } = await chatJson(cfg, {
        system: buildSystemPromptV2(),
        user: buildUserPromptV2(cfg, tema, { tendencia: tema.tendencia, evitar, problemas, escenasSugeridas }),
        temperature: temperatura,
        maxTokens: 2200,
        schema: scriptSchemaV2(),
      });
      const guion = normalizarGuionV2(data, { cfg, tema, id: `video_${fecha}`, fecha });
      const gate = analizarGuion(guion, { claimData, cfg });
      const repeticion = evaluarContraHistorial(entradaDeGuion(guion, { fecha }), historial, { fecha });
      const total = gate.metricas.duracionTotal;
      const ajuste = [];
      if (total < 28) ajuste.push(`el video dura ${total} s: agrega uno o dos capitulos con escena simulada (maximo 7 capitulos en total)`);
      if (total > 38) ajuste.push(`el video dura ${total} s: quita un capitulo`);
      const primera = sentenceSplit(guion.capitulos[0]?.voz ?? '')[0] ?? '';
      const ganchoLargo = palabras(primera).length > 8 ? [`el gancho tiene ${palabras(primera).length} palabras: la primera frase debe tener EXACTAMENTE 8`] : [];
      const todos = [...gate.problemas, ...repeticion.problemas, ...ganchoLargo, ...ajuste];
      logger.info(`guion v2: ${guion.capitulos.map((c) => `${c.escena}:${palabras(c.voz).length}p/${c.duracion_s}s`).join(' ')} · total ${total} s`);
      if (!todos.length) {
        logger.info(`guion v2 ok: ${guion.capitulos.length} capitulos, ${total} s, ${gate.metricas.palabrasPorFrase.promedio} palabras/frase, tokens/s ${metrics?.tokensPerSecond ?? 'n/d'}`);
        return { ok: true, guion, problemas: [], intentos: intento, metricas: gate.metricas, similitudMaxima: repeticion.similitudMaxima, tokensPerSecond: metrics?.tokensPerSecond ?? null };
      }
      problemas = todos;
      logger.warn(`guion v2 rechazado (intento ${intento}): ${todos.slice(0, 4).join('; ')}`);
    } catch (err) {
      if (/No se pudo conectar/.test(err.message)) throw err;
      problemas = [err.message];
      logger.warn(`guion v2 fallo (intento ${intento}): ${err.message}`);
    }
  }
  return { ok: false, guion: null, problemas, intentos: intentosMax };
}

/**
 * Guion del dia con red de seguridad: 3 intentos con el LLM y, si todos fallan,
 * el guion de respaldo (mismo tema y servicio), que pasa por la misma compuerta.
 */
export async function guionDelDia({ cfg, tema, historial, fecha, intentosMax = 3, log: logger = log }) {
  const resultado = await generarGuionV2({ cfg, tema, historial, fecha, intentosMax, log: logger });
  if (resultado.ok) return resultado;
  logger.warn(`los ${intentosMax} intentos del LLM fallaron (${resultado.problemas.slice(0, 2).join('; ')}); se usa el guion de respaldo.`);
  const respaldo = guionDeRespaldo({ cfg, tema, fecha });
  const gate = analizarGuion(respaldo, { claimData: loadClaims(), cfg });
  const repeticion = evaluarContraHistorial(entradaDeGuion(respaldo, { fecha }), historial, { fecha });
  const problemas = [...gate.problemas, ...repeticion.problemas];
  if (problemas.length) {
    logger.error(`el guion de respaldo tampoco paso la compuerta: ${problemas.join('; ')}`);
    return { ok: false, guion: null, problemas: [...problemas, ...resultado.problemas], intentos: intentosMax, respaldoFallido: true };
  }
  logger.info(`guion de respaldo ok: ${respaldo.capitulos.length} capitulos, ${gate.metricas.duracionTotal} s, ${gate.metricas.palabrasPorFrase.promedio} palabras/frase`);
  return { ok: true, guion: respaldo, problemas: [], intentos: intentosMax, respaldo: true, metricas: gate.metricas, similitudMaxima: repeticion.similitudMaxima, tokensPerSecond: null };
}

