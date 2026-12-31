/**
 * Compuerta de tono y texto (secciones 6, 7 y 13). Bloqueante: un fallo detiene ese video.
 * Modelo de guion v3 (direccion hibrida, sin guion narrado en pantalla):
 *   { id, tema, servicio, escenario, capitulos: [{ nombre, escena, voz, etiquetas, chip, ancla, duracion_s }],
 *     cta: { linea, ruta, duracion_s }, precio: null | { texto, claimId } }
 * "etiquetas" son 1 a 3 palabras (nunca el guion), literales de la voz de su capitulo.
 */
import { cifrasDe, cifrasSinClaim, claimDeCifra, sentenceSplit, stripAccents, tokensOf } from './claims.mjs';
import { ESCENA_CIERRE, ESCENA_IDS } from './escenas-v2.mjs';
import { RUTAS_PERMITIDAS, validarUtm } from './utm.mjs';

/** Lista prohibida (seccion 7) mas los equivalentes de 24/7 (seccion 6). */
export const LISTA_PROHIBIDA = [
  [/[¡!]/, 'signo de exclamacion'],
  [/¿\s*sab[ií]as\s+que/i, '"¿Sabias que"'],
  [/en la era digital/i, '"En la era digital"'],
  [/hoy en d[ií]a/i, '"Hoy en dia"'],
  [/los tiempos han cambiado/i, '"Los tiempos han cambiado"'],
  [/sin precedentes/i, '"sin precedentes"'],
  [/alarmante/i, '"alarmante"'],
  [/devastador/i, '"devastador"'],
  [/revolucionari/i, '"revolucionario"'],
  [/incre[ií]ble/i, '"increible"'],
  [/\bblindar?\b|\bblindaje\b/i, '"blindar"'],
  [/b[uú]nker/i, '"bunker"'],
  [/infalible/i, '"infalible"'],
  [/garantiz/i, '"garantizado"'],
  [/el mejor\b/i, '"el mejor"'],
  [/\bl[ií]deres?\b/i, '"lideres"'],
  [/de clase mundial/i, '"de clase mundial"'],
  [/no esperes m[aá]s/i, '"no esperes mas"'],
  [/act[uú]a ya/i, '"actua ya"'],
  [/corre peligro tu negocio/i, '"corre peligro tu negocio"'],
  [/al\s*100\s*%/i, '"al 100%"'],
  [/24\s*[x/]\s*7/i, '24/7'],
  [/24\s*horas/i, '"24 horas"'],
  [/todo el d[ií]a/i, '"todo el dia"'],
  [/en todo momento/i, '"en todo momento"'],
  [/\bpermanente/i, '"permanente"'],
  [/sin descanso/i, '"sin descanso"'],
];

const ADJETIVOS = new Set(
  (
    'lento lenta rapidos rapido rapida critico critica grave graves facil dificil vulnerables vulnerable ' +
    'gigantesco gigantesca peligroso peligrosa inseguro insegura viejo vieja obsoleto obsoleta caro cara costoso costosa ' +
    'complejo compleja simple sencillo sencilla claro clara oscuro oscura grande grandes pequeno pequena nuevo nueva ' +
    'antiguo antigua malo mala bueno buena alto alta bajo baja fuerte debil debiles abierto abierta cerrado cerrada ' +
    'rotas roto rota cifrado cifrada expuesto expuesta abiertas publicas publico publica privadas privada ' +
    'diario diaria mensual anual constante masivo masiva total completo completa manual automatico automatica'
  ).split(/\s+/),
);

const CONECTORES_CLAUSULA = [/,\s+y\s+/g, /,\s+pero\s+/g, /,\s+que\s+/g, /,\s+porque\s+/g, /;\s*/g];

/** Terminos de TI que exigen explicacion entre comas o estar en claims.json. */
const JERGA = ['ransomware', 'phishing', 'firewall', 'zero trust', 'backup', 'endpoint', 'cloud', 'vpn', 'vlan', 'drp', 'edr', 'siem', 'soc', 'mfa', 'malware', 'spyware', 'ids', 'ips', 'dns'];

const RIESGO = /\b(riesgo|riesgos|perder|cifra|cifrado|cifrada|ataque|ca[ií]da|filtra|exfiltra|secuestr|robo|robar|vulnerab|exposici|fraude|bloquead|detenid|sin respaldo|no puede|falla|fallas|intruso|acceso no autorizado)\b/i;

export const ESCENAS = ESCENA_IDS;
export const CIERRE_PERMITIDO = [
  'Agenda tu diagnóstico gratuito en cybershieldti.net',
  'Pide tu diagnóstico gratuito',
  'Revisa tu red sin costo',
];
/** Frases de marca que pueden acompanar al CTA en el capitulo de cierre (una sola, al final). */
export const FRASES_CIERRE = [
  'Tu información, nuestra prioridad.',
  'Cobertura en todo México.',
  'Más de 7 años protegiendo la información.',
];

/**
 * Voz completa del capitulo de cierre: el CTA una sola vez y, al final, una frase de marca.
 * Rota entre la frase del sitio (config.brand.tagline) y la cobertura, por fecha.
 */
export function lineaCierre(ctaLinea, cfg = null, fecha = null) {
  const tagline = String(cfg?.brand?.tagline ?? '').trim();
  const fraseTag = tagline ? (tagline.endsWith('.') ? tagline : `${tagline}.`) : null;
  const opciones = [];
  if (fraseTag && FRASES_CIERRE.includes(fraseTag)) opciones.push(fraseTag);
  if (FRASES_CIERRE.includes('Cobertura en todo México.')) opciones.push('Cobertura en todo México.');
  if (!opciones.length) return ctaLinea;
  const idx = fecha ? Math.abs([...String(fecha)].reduce((a, c) => a + c.charCodeAt(0), 0)) % opciones.length : 0;
  const frase = opciones[idx];
  return ctaLinea.includes(frase) ? ctaLinea : `${ctaLinea}. ${frase}`;
}
export const CHIPS = ['EJEMPLO DEL SITIO', 'SIMULACIÓN'];
export const MAX_ETIQUETAS = 2;
export const MAX_PALABRAS_ETIQUETA = 3;

export const PALABRAS_POR_SEGUNDO = 2.6;
export const segundosDe = (texto) => Number((String(texto ?? '').trim().split(/\s+/).filter(Boolean).length / PALABRAS_POR_SEGUNDO).toFixed(2));

const palabras = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean);
const normPlano = (s) => stripAccents(String(s ?? '')).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

/** Subcadena exacta (normalizada) de la linea de voz: el texto en pantalla no inventa ideas. */
export function esSubcadenaDeVoz(fragmento, lineaVoz) {
  const f = normPlano(fragmento);
  const v = normPlano(lineaVoz);
  if (!f) return false;
  return ` ${v} `.includes(` ${f} `);
}

/** Cifras del capitulo: en claims.json, con chip correcto, 1 cada dos frases y maximo 2. */
function revisarCifras(capitulo, claimData, problemas) {
  const frases = sentenceSplit(capitulo.voz);
  let anteriorConCifra = false;
  let total = 0;
  const ejemplosUsados = new Set();
  for (const frase of frases) {
    const cifras = cifrasDe(frase);
    if (!cifras.length) {
      anteriorConCifra = false;
      continue;
    }
    total += cifras.length;
    if (anteriorConCifra) problemas.push(`${capitulo.escena}: cifras en frases seguidas (maximo una cada dos frases)`);
    anteriorConCifra = true;
    const sinClaim = cifrasSinClaim(frase, claimData);
    if (sinClaim.length) problemas.push(`${capitulo.escena}: cifra fuera de claims.json (${sinClaim.join(', ')})`);
    for (const { crudo } of cifras) {
      const claim = claimDeCifra(crudo, claimData, frase);
      if (claim?.tipo === 'ejemplo') ejemplosUsados.add(claim.id);
    }
  }
  if (total > 2) problemas.push(`${capitulo.escena}: ${total} cifras en un capitulo (maximo 2)`);
  // Chips: EJEMPLO DEL SITIO solo con cifra de ejemplo; SIMULACION en escenas simuladas; nada en el cierre.
  if (capitulo.chip && !CHIPS.includes(capitulo.chip)) problemas.push(`${capitulo.escena}: chip desconocido "${capitulo.chip}"`);
  if (ejemplosUsados.size && capitulo.chip !== 'EJEMPLO DEL SITIO') {
    problemas.push(`${capitulo.escena}: cifra de ejemplo sin chip EJEMPLO DEL SITIO`);
  }
  if (!ejemplosUsados.size && capitulo.chip === 'EJEMPLO DEL SITIO') {
    problemas.push(`${capitulo.escena}: chip EJEMPLO DEL SITIO sin cifra de ejemplo`);
  }
  if (capitulo.chip === 'SIMULACIÓN' && capitulo.escena === ESCENA_CIERRE) {
    problemas.push('el cierre no lleva chip SIMULACIÓN');
  }
  return { total };
}

function revisarJerga(capitulo, claimData, problemas) {
  const txt = normPlano(capitulo.voz);
  // Para la explicacion entre comas hace falta conservar la puntuacion.
  const conComas = stripAccents(String(capitulo.voz ?? '')).toLowerCase();
  for (const termino of JERGA) {
    if (!new RegExp(`\\b${termino}\\b`).test(txt)) continue;
    if (claimData.claims.some((c) => normPlano(c.text).includes(termino))) continue;
    if (!new RegExp(`\\b${termino}\\s*,`).test(conComas)) problemas.push(`${capitulo.escena}: jerga sin explicar "${termino}"`);
  }
}

function revisarFrases(capitulo, problemas) {
  const frases = sentenceSplit(capitulo.voz);
  const esCta = capitulo.escena === ESCENA_CIERRE;
  for (const frase of frases) {
    const n = palabras(frase).length;
    // El CTA es una linea fija de cierre: no se le aplica el rango de 8 a 14 palabras.
    if (!esCta && (n < 8 || n > 14)) problemas.push(`${capitulo.escena}: frase de ${n} palabras (se esperan 8 a 14)`);
    const limpia = frase.replace(/(\d),(?=\d{3}\b)/g, '$1');
    let clausulas = 1 + (limpia.match(/,/g)?.length ?? 0);
    for (const re of CONECTORES_CLAUSULA) clausulas += (limpia.match(re)?.length ?? 0);
    if (clausulas > 2) problemas.push(`${capitulo.escena}: ${clausulas} clausulas en una frase (maximo 2)`);
  }
  return frases;
}

const FUNCIONALES = new Set(
  'de la el los las un una unos unas y o u que en a al con por para se su sus tu tus mi mis es son no si lo le les del como mas pero sin sobre entre cada este esta estos estas ese esa'.split(' '),
);

/** Adjetivos por sustantivo: cero acumulacion, maximo uno por sustantivo (heuristica de lexico). */
export function adjetivosPorSustantivo(texto) {
  const tokens = normPlano(texto).split(' ').filter(Boolean);
  const pares = new Map();
  const problemas = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (!ADJETIVOS.has(tokens[i])) continue;
    let corrida = 1;
    let j = i + 1;
    while (j < tokens.length && ADJETIVOS.has(tokens[j])) {
      corrida += 1;
      j += 1;
    }
    if (corrida > 1) problemas.push(`acumulacion de ${corrida} adjetivos seguidos`);
    // En espanol el adjetivo suele ir despues del sustantivo: se busca primero hacia atras.
    let sustantivo = '';
    for (let k = i - 1; k >= 0; k -= 1) {
      if (!ADJETIVOS.has(tokens[k]) && !FUNCIONALES.has(tokens[k])) {
        sustantivo = tokens[k];
        break;
      }
    }
    if (!sustantivo) {
      for (let k = j; k < tokens.length; k += 1) {
        if (!ADJETIVOS.has(tokens[k])) {
          if (!FUNCIONALES.has(tokens[k])) sustantivo = tokens[k];
          break;
        }
      }
    }
    void j;
    if (!sustantivo) continue;
    const lista = pares.get(sustantivo) ?? [];
    lista.push(tokens[i]);
    pares.set(sustantivo, lista);
  }
  for (const [sustantivo, lista] of pares) {
    if (lista.length > 1) problemas.push(`sustantivo "${sustantivo}" con ${lista.length} adjetivos: ${lista.join(', ')}`);
  }
  const maximo = Math.max(0, ...[...pares.values()].map((l) => l.length));
  return { pares: pares.size, maximo, problemas: [...new Set(problemas)] };
}

/**
 * Etiquetas en pantalla (regla anti-guion): 1 a 3 palabras, maximo 2 por capitulo, literales de
 * la voz de su capitulo, sin punto final y nunca una frase del guion.
 */
function revisarEtiquetas(capitulo, problemas) {
  const etiquetas = capitulo.etiquetas ?? [];
  if (etiquetas.length > MAX_ETIQUETAS) problemas.push(`${capitulo.escena}: ${etiquetas.length} etiquetas (maximo ${MAX_ETIQUETAS})`);
  for (const etiqueta of etiquetas) {
    const n = palabras(etiqueta).length;
    if (n < 1 || n > MAX_PALABRAS_ETIQUETA) {
      problemas.push(`${capitulo.escena}: etiqueta "${etiqueta}" con ${n} palabras (1 a ${MAX_PALABRAS_ETIQUETA}; el guion no se escribe en pantalla)`);
    }
    if (/[.]\s*$/.test(etiqueta)) problemas.push(`${capitulo.escena}: etiqueta con punto final: "${etiqueta}"`);
    if (!esSubcadenaDeVoz(etiqueta, capitulo.voz)) {
      problemas.push(`${capitulo.escena}: la etiqueta "${etiqueta}" no es literal de su linea de voz`);
    }
  }
}

function revisarAnclaje(capitulo, claimData, problemas, metricas) {
  const ids = capitulo.ancla ?? [];
  for (const id of ids) if (!claimData.byId.has(id)) problemas.push(`${capitulo.escena}: ancla inexistente "${id}"`);
  for (const frase of sentenceSplit(capitulo.voz)) {
    if (!RIESGO.test(frase)) continue;
    metricas.afirmacionesRiesgo += 1;
    const tokens = tokensOf(frase);
    const ancladas = ids
      .filter((id) => claimData.byId.has(id))
      .map((id) => claimData.tokensById.get(id))
      .filter(Boolean);
    const cubierta = ancladas.some((t) => {
      for (const token of tokens) if (t.has(token)) return true;
      return false;
    });
    if (ids.length && cubierta) metricas.afirmacionesAncladas += 1;
    else if (!/\bpuede\b|\bpodr[ií]a\b/i.test(frase)) {
      problemas.push(`${capitulo.escena}: afirmacion de riesgo sin ancla en claims.json y sin "puede": "${frase.slice(0, 70)}"`);
    }
  }
}

function revisarContinuo(texto, claimData, problemas) {
  for (const m of String(texto).matchAll(/\bcontinu[oa]s?\b/gi)) {
    const literal = claimData.claims.some((c) => normPlano(c.text).includes('continu'));
    const contexto = normPlano(String(texto).slice(Math.max(0, m.index - 40), m.index + 60));
    const matiz = /programad|por etapas|cada revision/.test(contexto);
    if (!literal || !matiz) problemas.push('"continuo/continua" sin frase literal del sitio y matiz de cadencia');
  }
}

function revisarPrecios(guion, cfg, claimData, problemas) {
  const mostrar = Boolean(cfg?.mostrar_precio);
  const textoGuion = [...guion.capitulos.map((c) => c.voz), guion.cta?.linea ?? ''].join(' ');
  const conMoneda = /\$\s*\d|\bmxn\b|\bpesos\b/i.test(textoGuion);
  if (!mostrar && conMoneda) problemas.push('precio en el guion sin mostrar_precio: true');
  if (!mostrar && guion.precio) problemas.push('guion.precio presente con mostrar_precio: false');
  if (mostrar && guion.precio) {
    const claim = claimData.byId.get(guion.precio.claimId);
    const texto = String(guion.precio.texto ?? '');
    if (!claim) problemas.push(`precio sin claim "${guion.precio.claimId}"`);
    else if (!normPlano(claim.text).includes(normPlano(texto))) problemas.push('el precio no es literal de claims.json');
    if (normPlano(guion.cta?.linea ?? '').includes(normPlano(texto))) problemas.push('el precio no puede ir en el CTA');
    const conPrecio = guion.capitulos.filter((c) => normPlano(c.voz).includes(normPlano(texto)));
    if (conPrecio.some((c) => c.escena === ESCENA_CIERRE)) problemas.push('el precio no va en el capitulo de cierre');
  }
}

/** Compuerta completa: tono, texto, cifras, chips, anclaje, congruencia y UTM. */
export function analizarGuion(guion, { claimData, cfg = {}, enlaces = [] } = {}) {
  const problemas = [];
  const metricas = {
    capitulos: 0,
    duracionTotal: 0,
    palabrasPorFrase: { promedio: 0, minimo: 0, maximo: 0, total: 0 },
    adjetivosPorSustantivo: 0,
    coincidenciasListaProhibida: 0,
    afirmacionesRiesgo: 0,
    afirmacionesAncladas: 0,
    textosEnPantalla: 0,
    congruenciaPantalla: 0,
  };
  if (!guion || !Array.isArray(guion.capitulos)) return { ok: false, problemas: ['guion sin capitulos'], metricas };

  const caps = guion.capitulos;
  metricas.capitulos = caps.length;
  if (caps.length < 5 || caps.length > 7) problemas.push(`${caps.length} capitulos (se esperan 5 a 7)`);

  const escenas = caps.map((c) => c.escena);
  if (new Set(escenas).size !== escenas.length) problemas.push('una escena se repite entre capitulos');
  for (const e of escenas) if (!ESCENAS.includes(e)) problemas.push(`escena desconocida "${e}"`);
  if (escenas[0] === ESCENA_CIERRE) problemas.push('el cierre va al final, no de primero');
  if (escenas[escenas.length - 1] !== ESCENA_CIERRE) problemas.push('el ultimo capitulo debe ser el cierre (cta_cierre)');
  if (escenas.filter((e) => e === ESCENA_CIERRE).length > 1) problemas.push('solo un capitulo de cierre');

  let palabrasTotales = 0;
  let frasesTotales = 0;
  let minimo = Infinity;
  let maximo = 0;

  for (const cap of caps) {
    const esCta = cap.escena === ESCENA_CIERRE;
    const frases = revisarFrases(cap, problemas);
    for (const frase of esCta ? [] : frases) {
      const n = palabras(frase).length;
      palabrasTotales += n;
      frasesTotales += 1;
      minimo = Math.min(minimo, n);
      maximo = Math.max(maximo, n);
    }
    const dur = Number(cap.duracion_s ?? 0);
    if (dur < 4.5 || dur > 6.5) problemas.push(`${cap.escena}: capitulo de ${dur} s (se esperan 4.5 a 6.5 s)`);
    const estimado = segundosDe(cap.voz);
    if (!esCta && Math.abs(estimado - dur) > 1.5) problemas.push(`${cap.escena}: la voz dura ~${estimado} s y el capitulo declara ${dur} s`);
    const adj = adjetivosPorSustantivo(cap.voz);
    for (const p of adj.problemas) problemas.push(`${cap.escena}: ${p}`);
    metricas.adjetivosPorSustantivo = Math.max(metricas.adjetivosPorSustantivo, adj.maximo);
    for (const [re, motivo] of LISTA_PROHIBIDA) {
      if (re.test(cap.voz) || (cap.etiquetas ?? []).some((t) => re.test(t))) {
        metricas.coincidenciasListaProhibida += 1;
        problemas.push(`${cap.escena}: texto prohibido (${motivo})`);
      }
    }
    revisarCifras(cap, claimData, problemas);
    revisarJerga(cap, claimData, problemas);
    revisarAnclaje(cap, claimData, problemas, metricas);
    revisarContinuo(cap.voz, claimData, problemas);
    revisarEtiquetas(cap, problemas);
    metricas.textosEnPantalla += (cap.etiquetas ?? []).length;
    metricas.congruenciaPantalla += (cap.etiquetas ?? []).filter((t) => esSubcadenaDeVoz(t, cap.voz)).length;
  }

  // Gancho: primera frase, una linea de 8 palabras son ~3.1 s a 0.95 de ritmo (tope 3 s con 0.3 de holgura).
  const gancho = caps[0] ? segundosDe(sentenceSplit(caps[0].voz)[0] ?? '') : 0;
  if (gancho > 3.3) problemas.push(`el gancho dura ~${gancho} s (maximo 3 s)`);

  const capCta = caps[caps.length - 1];
  const ctaDur = Number(guion.cta?.duracion_s ?? capCta?.duracion_s ?? 0);
  if (ctaDur < 4 || ctaDur > 5.2) problemas.push(`el CTA ocupa ${ctaDur} s (se esperan 4 a 5 s)`);
  if (capCta && Number(capCta.duracion_s) !== ctaDur) problemas.push('la duracion del CTA no coincide con su capitulo');
  const cta = String(guion.cta?.linea ?? '');
  if (!CIERRE_PERMITIDO.includes(cta)) problemas.push(`CTA fuera de las lineas permitidas: "${cta}"`);
  // El cierre dice el CTA una sola vez y, si agrega algo, debe ser una frase de marca permitida.
  if (capCta) {
    const vozCierre = String(capCta.voz ?? '').trim();
    const restoBruto = vozCierre.startsWith(cta) ? vozCierre.slice(cta.length) : null;
    const resto = restoBruto === null ? null : restoBruto.replace(/^[.\s]+/, '').trim();
    if (resto === null) problemas.push('el capitulo de cierre debe empezar con la linea del CTA');
    else if (resto && !FRASES_CIERRE.includes(resto)) problemas.push(`frase de cierre no permitida: "${resto}"`);
    if (vozCierre.split(cta).length - 1 > 1) problemas.push('el CTA aparece repetido en el cierre');
  }
  if (!guion.cta?.ruta || !RUTAS_PERMITIDAS.has(guion.cta.ruta)) problemas.push(`ruta de CTA fuera del mapa: ${guion.cta?.ruta}`);
  revisarContinuo(cta, claimData, problemas);
  revisarPrecios(guion, cfg, claimData, problemas);

  for (const enlace of enlaces) {
    const v = validarUtm(enlace);
    if (!v.ok) problemas.push(...v.problemas.map((p) => `UTM: ${p}`));
  }

  const total = Number(caps.reduce((acc, c) => acc + Number(c.duracion_s ?? 0), 0).toFixed(2));
  metricas.duracionTotal = total;
  if (total < 28 || total > 38) problemas.push(`duracion total ${total} s (se esperan 28 a 38 s)`);
  const promedio = frasesTotales ? Number((palabrasTotales / frasesTotales).toFixed(2)) : 0;
  metricas.palabrasPorFrase = { promedio, minimo: minimo === Infinity ? 0 : minimo, maximo, total: palabrasTotales };
  if (promedio > 11) problemas.push(`promedio de ${promedio} palabras por frase (maximo 11)`);

  return { ok: problemas.length === 0, problemas: [...new Set(problemas)], metricas };
}

/** Linea de voz completa de un guion: exactamente lo que dicen los capitulos, sin repetir el cierre. */
export function vozCompleta(guion) {
  return guion.capitulos.map((c) => c.voz).filter(Boolean).join(' ');
}
