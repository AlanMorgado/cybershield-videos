/**
 * Guion v2 del dia: tema (tendencias + banco), guion por capitulos con LLM, compuerta de tono
 * y anti-repeticion. Tres intentos y, si no pasa, se devuelve el motivo para el reporte.
 */
import { chatJson, llmLabel } from './llm.mjs';
import { cifrasDe, claimDeCifra, loadClaims, sentenceSplit, stripAccents } from './claims.mjs';
import { createLogger } from './logger.mjs';
import { analizarGuion, CIERRE_PERMITIDO, esSubcadenaDeVoz, PLANTILLAS } from './tono.mjs';
import { entradaDeGuion, evaluarContraHistorial, registrarEnHistorial } from './historial.mjs';
import { leerTendencias, seleccionarTema } from './temas.mjs';
import { rutaSegura } from './utm.mjs';
import { buildSystemPromptV2, buildUserPromptV2, scriptSchemaV2 } from './prompt-v2.mjs';

const log = createLogger('guion-v2');
const PALABRAS_POR_SEGUNDO = 2.6;
const palabras = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean);
const limpio = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) =>
  stripAccents(String(s ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const segundos = (texto) => Number(Math.min(6.5, Math.max(4.5, palabras(texto).length / PALABRAS_POR_SEGUNDO)).toFixed(1));

/** Historial guardado en el estado (rama estado), con historial.json como semilla. */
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
export async function temaDelDia({ historial, fecha, log: logger = log }) {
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

/** Normaliza la respuesta del LLM al guion v2 que consumen la compuerta y el video. */
export function normalizarGuionV2(raw, { cfg, tema, id, fecha }) {
  const claimData = loadClaims();
  const ctaLinea = CIERRE_PERMITIDO.includes(`${cfg.brand.cta} en ${cfg.brand.site}`)
    ? `${cfg.brand.cta} en ${cfg.brand.site}`
    : CIERRE_PERMITIDO[0];
  const capitulosBrutos = Array.isArray(raw?.capitulos) ? raw.capitulos : [];
  const trozoCta = ctaLinea.split(' ').slice(2, 4).join(' ');
  const capitulos = capitulosBrutos.map((c, i) => {
    const plantilla = PLANTILLAS.includes(c?.plantilla) ? c.plantilla : null;
    const voz = limpio(c?.voz);
    const pantalla = (Array.isArray(c?.pantalla) ? c.pantalla : [])
      .map((p) => limpio(p).replace(/\.\s*$/, ''))
      .filter(Boolean)
      .slice(0, 3);
    const esCta = plantilla === 'cta_button';
    const textoVoz = esCta ? ctaLinea : voz;
    // El texto en pantalla siempre es un pedazo literal de la voz de su capitulo.
    const pantallaLiteral = pantalla
      .map((p) => (esSubcadenaDeVoz(p, textoVoz) ? p : trozoLiteral(textoVoz, p)))
      .filter(Boolean);
    // El chip se decide por las cifras que de verdad hay en la voz, no por lo que diga el LLM.
    const conEjemplo = cifrasDe(textoVoz).some(({ crudo }) => claimDeCifra(crudo, claimData, textoVoz)?.tipo === 'ejemplo');
    return {
      nombre: limpio(c?.nombre) || `Capitulo ${i + 1}`,
      plantilla: esCta ? 'cta_button' : plantilla ?? 'bridge_rings',
      voz: textoVoz,
      pantalla: esCta ? [trozoCta] : pantallaLiteral,
      chip: conEjemplo ? 'EJEMPLO DEL SITIO' : null,
      ancla: (Array.isArray(c?.ancla) ? c.ancla : []).map((a) => String(a).trim().toUpperCase()).filter(Boolean),
      duracion_s: esCta ? 4.5 : segundos(textoVoz),
    };
  });
  // El cierre siempre existe y va al final; la apertura siempre es el gancho de alerta.
  const sinCierre = capitulos.filter((c) => c.plantilla !== 'cta_button');
  sinCierre.push({
    nombre: 'Cierre',
    plantilla: 'cta_button',
    voz: ctaLinea,
    pantalla: [trozoCta],
    chip: null,
    ancla: ['B04'],
    duracion_s: 4.5,
  });
  if (sinCierre[0].plantilla !== 'alert_hook') {
    const idx = sinCierre.findIndex((c) => c.plantilla === 'alert_hook');
    if (idx > 0) [sinCierre[0], sinCierre[idx]] = [sinCierre[idx], sinCierre[0]];
  }
  capitulos.length = 0;
  capitulos.push(...sinCierre);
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
    plantillaApertura: capitulos[0]?.plantilla ?? 'alert_hook',
    precio: null,
    fecha,
    capitulos,
    cta: { linea: ctaLinea, ruta: rutaSegura('Diagnóstico gratuito'), duracion_s: 4.5 },
    hashtags,
    descripciones,
  };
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

/** Pedazo natural de 3 a 5 palabras que no termina en articulo ni preposicion. */
function trozoNatural(frase, minimo = 3, maximo = 5) {
  const lista = palabras(frase);
  const funcionales = new Set(['el', 'la', 'de', 'en', 'un', 'una', 'a', 'y', 'que', 'sin', 'tu', 'su', 'para', 'con', 'por', 'al', 'se', 'lo', 'los', 'las']);
  const acc = [];
  for (let i = 0; i < lista.length; i += 1) {
    acc.push(lista[i]);
    const siguiente = norm(lista[i + 1] ?? '');
    const ultima = norm(acc[acc.length - 1]);
    if (acc.length >= minimo && !funcionales.has(ultima) && (!siguiente || funcionales.has(siguiente))) break;
    if (acc.length >= maximo) break;
  }
  return acc.join(' ');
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

/** Frase literal del fragmento (2 a 6 palabras) dentro de la voz: repara pantallas inventadas. */
export function trozoLiteral(voz, fragmento) {
  const deVoz = palabras(voz);
  const buscadas = palabras(fragmento);
  if (!buscadas.length) return deVoz.slice(0, 3).join(' ');
  let mejor = null;
  for (let i = 0; i < deVoz.length; i += 1) {
    let coinciden = 0;
    for (let k = 0; k < Math.min(6, buscadas.length); k += 1) {
      if (norm(deVoz[i + k] ?? '') === norm(buscadas[k])) coinciden += 1;
    }
    if (!mejor || coinciden > mejor.coincidencias) mejor = { i, coincidencias: coinciden };
  }
  const inicio = Math.min(mejor && mejor.coincidencias > 0 ? mejor.i : 0, Math.max(0, deVoz.length - 2));
  const largo = Math.min(4, Math.max(2, deVoz.length - inicio));
  return deVoz.slice(inicio, inicio + largo).join(' ');
}

/**
 * Guion de respaldo (escenario que ya existe, validado por la misma compuerta): se usa cuando
 * el LLM falla los 3 intentos. Mantiene el tema del dia, el servicio y el CTA.
 */
export function guionDeRespaldo({ cfg, tema, fecha }) {
  const claim = CLAIM_POR_SERVICIO[tema.servicio] ?? 'I05';
  const escenario = limpio(tema.escenario);
  const apertura = APERTURAS[Math.abs([...String(fecha)].reduce((a, c) => a + c.charCodeAt(0), 0)) % APERTURAS.length];
  // "puede" ancla la afirmacion de riesgo sin prometer nada y mantiene el capitulo en 16 a 18 palabras.
  const segunda = `${escenario.charAt(0).toUpperCase()}${escenario.slice(1)} puede pasar sin aviso.`;
  const capitulos = [
    {
      nombre: 'Alerta',
      plantilla: 'alert_hook',
      voz: `${apertura} ${segunda}`,
      pantalla: [trozoNatural(apertura), trozoNatural(escenario)],
      chip: null,
      ancla: [claim, 'B19'],
      duracion_s: segundos(`${apertura} ${segunda}`),
    },
    {
      nombre: 'Puente',
      plantilla: 'bridge_rings',
      voz: 'Imagina que esto sigue igual durante seis meses. Nadie mide el avance ni el efecto en tu operacion.',
      pantalla: ['esto sigue igual', 'el efecto en tu operacion'],
      chip: null,
      ancla: [claim],
      duracion_s: segundos('Imagina que esto sigue igual durante seis meses. Nadie mide el avance ni el efecto en tu operacion.'),
    },
    {
      nombre: 'Solucion',
      plantilla: 'product_card',
      voz: 'Revisamos tu operacion y ordenamos los riesgos por prioridad. Tu autorizas por escrito antes de cualquier cambio.',
      pantalla: ['ordenamos los riesgos', 'Tu autorizas por escrito'],
      chip: null,
      ancla: [claim, 'B19', 'B13'],
      duracion_s: segundos('Revisamos tu operacion y ordenamos los riesgos por prioridad. Tu autorizas por escrito antes de cualquier cambio.'),
      fichaLogo: true,
    },
    {
      nombre: 'Confianza',
      plantilla: 'trust_cards',
      voz: 'Compromisos por escrito en cada servicio y cada plan. Firmamos un acuerdo de confidencialidad antes de revisar.',
      pantalla: ['Compromisos por escrito', 'un acuerdo de confidencialidad'],
      chip: null,
      ancla: ['B12', 'B14'],
      duracion_s: segundos('Compromisos por escrito en cada servicio y cada plan. Firmamos un acuerdo de confidencialidad antes de revisar.'),
    },
    {
      nombre: 'Cierre',
      plantilla: 'cta_button',
      voz: CIERRE_PERMITIDO[0],
      pantalla: [CIERRE_PERMITIDO[0].split(' ').slice(2, 4).join(' ')],
      chip: null,
      ancla: ['B04'],
      duracion_s: 4.5,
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
    plantillaApertura: 'alert_hook',
    precio: null,
    fecha,
    respaldo: true,
    capitulos,
    cta: { linea: CIERRE_PERMITIDO[0], ruta: rutaSegura('Diagnóstico gratuito'), duracion_s: 4.5 },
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
    'Lo que se dice -> lo que se ve:',
  ];
  let t = 0;
  for (const cap of guion.capitulos) {
    lineas.push(`${t.toFixed(1)}-${(t + Number(cap.duracion_s)).toFixed(1)} s · ${cap.plantilla}${cap.chip ? ` [chip ${cap.chip}]` : ''}`);
    lineas.push(`   voz: ${cap.voz}`);
    lineas.push(`   pantalla: ${(cap.pantalla ?? []).map((p) => `"${p}"`).join(' · ') || 'sin texto en pantalla'}`);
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
        user: buildUserPromptV2(cfg, tema, { tendencia: tema.tendencia, evitar, problemas }),
        temperature: temperatura,
        maxTokens: 2200, // 7 capitulos + 5 descripciones no caben en el limite por omision
        schema: scriptSchemaV2(),
      });
      const guion = normalizarGuionV2(data, { cfg, tema, id: `video_${fecha}`, fecha });
      const gate = analizarGuion(guion, { claimData, cfg });
      const repeticion = evaluarContraHistorial(entradaDeGuion(guion, { fecha }), historial, { fecha });
      const total = gate.metricas.duracionTotal;
      const ajuste = [];
      if (total < 28) ajuste.push(`el video dura ${total} s: agrega uno o dos capitulos narrativos mas (maximo 7 capitulos en total) con plantillas distintas`);
      if (total > 38) ajuste.push(`el video dura ${total} s: quita un capitulo narrativo`);
      const primera = sentenceSplit(guion.capitulos[0]?.voz ?? '')[0] ?? '';
      const ganchoLargo = palabras(primera).length > 8 ? [`el gancho tiene ${palabras(primera).length} palabras: la primera frase debe tener EXACTAMENTE 8`] : [];
      const todos = [...gate.problemas, ...repeticion.problemas, ...ganchoLargo, ...ajuste];
      logger.info(`guion v2: ${guion.capitulos.map((c) => `${c.plantilla}:${palabras(c.voz).length}p/${c.duracion_s}s`).join(' ')} · total ${gate.metricas.duracionTotal} s`);
      if (!todos.length) {
        logger.info(`guion v2 ok: ${guion.capitulos.length} capitulos, ${gate.metricas.duracionTotal} s, ${gate.metricas.palabrasPorFrase.promedio} palabras/frase, tokens/s ${metrics?.tokensPerSecond ?? 'n/d'}`);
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
  return {
    ok: true,
    guion: respaldo,
    problemas: [],
    intentos: intentosMax,
    respaldo: true,
    metricas: gate.metricas,
    similitudMaxima: repeticion.similitudMaxima,
    tokensPerSecond: null,
  };
}

/** Resumen corto de frases del guion, para descripciones y metadata. */
export function frasesDelGuionV2(guion) {
  return guion.capitulos.flatMap((c) => sentenceSplit(c.voz));
}
