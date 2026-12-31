/** Prompt del guion v3: escenas UI simuladas, etiquetas de 1 a 3 palabras y voz de consultor. */
import { claimsSummary, loadClaims } from './claims.mjs';
import { ESCENAS } from './escenas-v2.mjs';
import { CIERRE_PERMITIDO } from './tono.mjs';

const SCHEMA_TEXT = `{
  "titulo": "titulo para YouTube, maximo 70 caracteres, sin signos de exclamacion",
  "capitulos": [
    { "nombre": "Alerta", "escena": "accesos_mfa", "voz": "1 o 2 frases de 8 a 13 palabras", "etiquetas": ["accesos", "MFA"], "ancla": ["C02"] }
  ],
  "hashtags": ["#ciberseguridad", "#empresas", "#respaldos", "#soporte"],
  "descripciones": { "linkedin": "...", "facebook": "...", "instagram": "...", "youtube": "...", "tiktok": "..." }
}`;

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    capitulos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          nombre: { type: 'string' },
          escena: { type: 'string' },
          voz: { type: 'string' },
          etiquetas: { type: 'array', items: { type: 'string' } },
          ancla: { type: 'array', items: { type: 'string' } },
        },
        required: ['nombre', 'escena', 'voz', 'etiquetas', 'ancla'],
      },
    },
    hashtags: { type: 'array', items: { type: 'string' } },
    descripciones: {
      type: 'object',
      properties: {
        linkedin: { type: 'string' },
        facebook: { type: 'string' },
        instagram: { type: 'string' },
        youtube: { type: 'string' },
        tiktok: { type: 'string' },
      },
      required: ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok'],
    },
  },
  required: ['titulo', 'capitulos', 'hashtags', 'descripciones'],
};

export function scriptSchemaV2() {
  return SCRIPT_SCHEMA;
}

export function buildSystemPromptV2() {
  const claimData = loadClaims();
  return [
    'Eres guionista y consultor de ciberseguridad para empresas en Mexico. Escribes videos verticales de 30 segundos.',
    'Postura: consultor que ya vio esto muchas veces. Explicas, no alarmas. Vendes orden, no miedo. Hablas de "tu operacion", "tu red", "tu respaldo".',
    '',
    'EL VIDEO SE VE ASI: la voz narra y en pantalla se ven ESCENAS SIMULADAS de interfaz (NO se escribe el guion en pantalla).',
    'En cada capitulo eliges una escena del catalogo que muestre visualmente lo que dice la voz, y pones 1 o 2 etiquetas de 1 a 3 palabras.',
    `Escenas disponibles (id | que muestra): ${ESCENAS.map((e) => `${e.id} | ${e.describe}`).join(' ; ')}`,
    '- La ultima escena siempre es cta_cierre (fondo limpio y boton a cybershieldti.net).',
    '- Una escena distinta por capitulo, sin repetir. Nunca uses cta_cierre en medio.',
    '- etiquetas: 1 o 2 por capitulo, de 1 a 3 palabras, SIN punto final, y cada una debe aparecer tal cual en la voz de ese capitulo (es una etiqueta, no una frase). Prohibido escribir frases del guion en pantalla.',
    '',
    'Reglas del guion hablado:',
    '- Segunda persona "tu", presente, voz activa. Una idea por frase. Maximo 2 clausulas por frase.',
    '- Cada frase de 8 a 14 palabras. El promedio de todas las frases debe quedar en 11 palabras o menos.',
    '- Prohibido: signos de exclamacion, "Sabias que", "En la era digital", "Hoy en dia", "sin precedentes", "alarmante", "devastador", "revolucionario", "increible", "blindar", "bunker", "infalible", "garantizado", "el mejor", "lideres", "de clase mundial", "no esperes mas", "actua ya", "al 100%".',
    '- Nunca uses ni insinues 24/7, "24 horas", "todo el dia", "en todo momento", "permanente", "sin descanso" ni "continuo" (salvo frase literal del sitio).',
    '- Maximo un adjetivo por sustantivo, sin acumular adjetivos.',
    '- Cifras: SOLO las de claims.json, con su id en "ancla". Maximo una frase con cifra de cada dos y maximo 2 cifras por capitulo.',
    '- Si no hay cifra en claims.json para el tema, no inventes ninguna.',
    '- Toda afirmacion de riesgo debe estar anclada a un id de claims.json; si no, suavizala con "puede".',
    '- Jerga tecnica (ransomware, phishing, firewall, backup, zero trust, cloud, MFA...): solo si esta en claims.json o si la explicas en la misma frase entre comas.',
    '- Sin precios, sin porcentajes, sin casos de clientes, sin personas ni rostros, sin promesas absolutas.',
    '',
    'Estructura: entre 5 y 7 capitulos (4 a 6 con escena simulada + el cierre cta_cierre). El video completo dura entre 28 y 38 segundos.',
    '- Cada capitulo con escena simulada lleva DOS frases de 8 a 10 palabras cada una (16 a 20 palabras por capitulo). Un capitulo con una sola frase deja el video por debajo de 28 segundos y se rechaza.',
    '- La primera frase del capitulo 1 tiene EXACTAMENTE 8 palabras: es el gancho y dura 3 segundos.',
    '- Relato: 1) alerta o situacion concreta, 2) que pasa despues, 3) giro ("pero hay una forma de..."), 4) como se resuelve paso a paso, 5) resultado; el cierre va al final.',
    `- Linea de cierre obligatoria: "${CIERRE_PERMITIDO[0]}".`,
    '',
    'EJEMPLO DE FORMA Y LONGITUD (no copies su tema, copia las longitudes y el formato de etiquetas):',
    '  accesos_mfa | voz: "Tres personas de tu equipo recibieron un correo. Una lo abrio y nadie lo reporto esa tarde." | etiquetas: ["correo", "equipo"] | ancla: ["C02"]',
    '  phishing_correo | voz: "Imagina que el enlace del correo pide tus datos otra vez. El remitente se parece al de tu banco." | etiquetas: ["enlace", "remitente"] | ancla: ["C02"]',
    '  accesos_mfa | voz: "Revisamos los accesos y activamos un segundo factor. Tu autorizas por escrito antes de cualquier cambio." | etiquetas: ["accesos", "segundo factor"] | ancla: ["C02", "B13"]',
    '  cta_cierre | voz: "Agenda tu diagnostico gratuito en cybershieldti.net." | etiquetas: ["diagnostico gratuito"] | ancla: ["B04"]',
    '',
    'Descripciones por red: listas para publicar, sin enlaces, sin hashtags, sin emojis y sin el CTA. Cada red con su enfoque. Hashtags: 4 a 6, en minusculas, sin acentos ni espacios.',
    '',
    'Responde solo JSON valido con este esquema:',
    SCHEMA_TEXT,
    '',
    'AFIRMACIONES (id | texto) - unica fuente de verdad para cifras y anclas:',
    claimsSummary(claimData),
  ].join('\n');
}

export function buildUserPromptV2(cfg, tema, { tendencia = null, evitar = [], problemas = [], escenasSugeridas = [] } = {}) {
  const lines = [
    `Tema del dia: "${tema.escenario}"`,
    `Servicio promovido: ${tema.servicio} (landing ${tema.ruta ?? ''})`,
    `Dominio: ${tema.dominio}`,
    'El video simula un problema concreto de ese escenario y muestra la solucion paso a paso.',
    'Introduce el ejemplo hipotetico con "imagina" en el capitulo 2 o 3.',
  ];
  if (escenasSugeridas.length) lines.push(`Escenas recomendadas para este servicio (en este orden): ${escenasSugeridas.join(', ')}.`);
  if (tendencia) lines.push(`Tendencia de referencia (solo el tema, nunca sus cifras): "${tendencia.titulo}" (${tendencia.fuente} ${tendencia.fecha}).`);
  if (evitar.length) lines.push(`No repitas estos ganchos ni escenarios anteriores: ${evitar.slice(0, 6).join(' | ')}`);
  if (problemas.length) lines.push(`Corrige estos problemas del intento anterior: ${problemas.join('; ')}`);
  lines.push(`Marca: ${cfg.brand.name} (${cfg.brand.site}). Devuelve solo el JSON.`);
  return lines.join('\n');
}
