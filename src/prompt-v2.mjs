/** Prompt del guion v2 (secciones 5, 6 y 7): capitulos con plantilla, voz y texto en pantalla. */
import { claimsSummary, loadClaims } from './claims.mjs';
import { CIERRE_PERMITIDO, PLANTILLAS } from './tono.mjs';

const SCHEMA_TEXT = `{
  "titulo": "titulo para YouTube, maximo 70 caracteres, sin signos de exclamacion",
  "capitulos": [
    { "nombre": "Alerta", "plantilla": "alert_hook", "voz": "1 o 2 frases de 8 a 14 palabras", "pantalla": ["fragmento de 2 a 6 palabras", "otro fragmento"], "chip": null, "ancla": ["C02"] }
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
          plantilla: { type: 'string' },
          voz: { type: 'string' },
          pantalla: { type: 'array', items: { type: 'string' } },
          chip: { type: 'string', nullable: true },
          ancla: { type: 'array', items: { type: 'string' } },
        },
        required: ['nombre', 'plantilla', 'voz', 'pantalla', 'ancla'],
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
    'Reglas del guion:',
    '- Segunda persona "tu", presente, voz activa. Una idea por frase. Maximo 2 clausulas por frase.',
    '- Cada frase de 8 a 14 palabras. El promedio de todas las frases debe quedar en 11 palabras o menos.',
    '- Prohibido: signos de exclamacion, "Sabias que", "En la era digital", "Hoy en dia", "sin precedentes", "alarmante", "devastador", "revolucionario", "increible", "blindar", "bunker", "infalible", "garantizado", "el mejor", "lideres", "de clase mundial", "no esperes mas", "actua ya", "al 100%".',
    '- Nunca uses ni insinues 24/7, "24 horas", "todo el dia", "en todo momento", "permanente", "sin descanso" ni "continuo" (salvo frase literal del sitio).',
    '- Maximo un adjetivo por sustantivo, sin acumular adjetivos.',
    '- Cifras: SOLO las de claims.json, con su id en "ancla". Maximo una frase con cifra de cada dos y maximo 2 cifras por capitulo. Las cifras de tipo ejemplo llevan chip "EJEMPLO DEL SITIO".',
    '- Si no hay cifra en claims.json para el tema, no inventes ninguna: escribe el capitulo sin numeros.',
    '- Toda afirmacion de riesgo debe estar anclada a un id de claims.json; si no, suavizala con "puede".',
    '- Jerga tecnica (ransomware, phishing, firewall, backup, zero trust, cloud...): solo si esta en claims.json o si la explicas en la misma frase entre comas.',
    '- Sin precios, sin porcentajes, sin casos de clientes, sin personas ni rostros, sin promesas absolutas.',
    '- "pantalla" son 2 fragmentos de 2 a 6 palabras, sin punto final, y cada uno debe ser un pedazo LITERAL de la frase de voz de ese capitulo. Nunca una idea nueva.',
    '',
    'Estructura: EXACTAMENTE 7 capitulos (6 narrativos + el cierre). El video completo dura entre 28 y 38 segundos.',
    '- Cada capitulo narrativo lleva UNA o DOS frases de 8 a 13 palabras (entre 8 y 20 palabras por capitulo).',
    '- La primera frase del capitulo 1 tiene EXACTAMENTE 8 palabras (nunca 9, nunca 10): es el gancho y dura 3 segundos.',
    '- Una plantilla distinta por capitulo; usa estas seis en el orden que quieras (alert_hook siempre primero): alert_hook, bridge_rings, stat_block, split_compare, product_card, trust_cards. Maximo dos tarjetas (product_card y trust_cards) y maximo un stat_block.',
    '- stat_block es un CONTADOR: solo puedes usarlo si en ese capitulo dices una cifra de claims.json (por ejemplo 2,000 usuarios, 7 años, 1 día hábil, 8 horas hábiles, 1,284 riesgos detenidos). Si el tema no tiene cifra en claims.json, NO uses stat_block: usa slogan_stack en su lugar.',
    '- Capitulo 1 alert_hook: un hecho concreto o una pregunta, sin adjetivos.',
    '- Capitulos 2 a 6: escalada, giro ("pero hay una forma de..."), como se resuelve y resultado.',
    '- Ultimo capitulo cta_button: solo la linea de cierre, tal cual, sin agregar frases.',
    '',
    'EJEMPLO DE FORMA Y LONGITUD (no copies su tema, copia las longitudes):',
    '  alert_hook | voz: "Tres personas de tu equipo recibieron un correo. Una lo abrio y nadie lo reporto esa tarde." | pantalla: ["recibieron un correo", "nadie lo reporto"] | ancla: ["C02"]',
    '  bridge_rings | voz: "Imagina que el respaldo corre cada noche sin avisarte. El dia que lo necesitas, nadie sabe si restaura." | pantalla: ["el respaldo corre cada noche", "nadie sabe si restaura"] | ancla: ["I03"]',
    '  product_card | voz: "Revisamos tu respaldo, validamos la restauracion y te entregamos evidencia. Tu autorizas por escrito antes de cualquier cambio." | pantalla: ["validamos la restauracion", "Tu autorizas por escrito"] | ancla: ["I03", "B13"]',
    '  trust_cards | voz: "Ningun cambio se aplica sin tu autorizacion por escrito. Cada cambio indica como revertirse si algo no te convence." | pantalla: ["sin tu autorizacion por escrito", "como revertirse"] | ancla: ["B12", "B13"]',
    '  cta_button | voz: "Agenda tu diagnostico gratuito en cybershieldti.net." | pantalla: ["diagnostico gratuito"] | ancla: ["B04"]',
    `- Plantillas disponibles: ${PLANTILLAS.join(', ')}. Reglas: una plantilla por capitulo, maximo un stat_block por video, maximo dos capitulos con tarjetas (product_card o trust_cards), la ficha de logo solo va en product_card.`,
    `- Linea de cierre obligatoria: "${CIERRE_PERMITIDO[0]}".`,
    '- Ejemplo de un capitulo valido: "Imagina que el respaldo corre cada noche sin avisarte. El dia que lo necesitas, nadie sabe si restaura."',
    '- El chip NO lo escribas: el sistema lo pone solo cuando usas una cifra de ejemplo del sitio.',
    '- Cifras de ejemplo del sitio (llevan chip automatico): 1,284 riesgos detenidos; 3.2 GB datos en riesgo; 0 incidentes abiertos; Muchos puntos debiles. Cifras publicadas (sin chip): 7 años, 2,000 usuarios, 1 dia habil, 8 horas habiles, 4 horas habiles, tres areas, tres pasos, $0 diagnostico inicial.',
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

export function buildUserPromptV2(cfg, tema, { tendencia = null, evitar = [], problemas = [] } = {}) {
  const lines = [
    `Tema del dia: "${tema.escenario}"`,
    `Servicio promovido: ${tema.servicio} (landing ${tema.ruta ?? ''})`,
    `Dominio: ${tema.dominio}`,
    'El video simula un problema concreto de ese escenario y muestra la solucion paso a paso.',
    'Introduce el ejemplo hipotetico con "imagina" en el capitulo 2 o 3.',
  ];
  if (tendencia) lines.push(`Tendencia de referencia (solo el tema, nunca sus cifras): "${tendencia.titulo}" (${tendencia.fuente} ${tendencia.fecha}).`);
  if (evitar.length) lines.push(`No repitas estos ganchos ni escenarios anteriores: ${evitar.slice(0, 6).join(' | ')}`);
  if (problemas.length) lines.push(`Corrige estos problemas del intento anterior: ${problemas.join('; ')}`);
  lines.push(`Marca: ${cfg.brand.name} (${cfg.brand.site}). Devuelve solo el JSON.`);
  return lines.join('\n');
}
