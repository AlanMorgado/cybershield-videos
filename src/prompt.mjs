import { claimsSummary, loadClaims } from './claims.mjs';

const SCHEMA_TEXT = `{
  "title": "titulo para YouTube, maximo 70 caracteres",
  "hookLine": "frase corta en pantalla para el gancho de 0 a 1.5 s (2 a 6 palabras, sin digitos)",
  "hook": "gancho hablado de 3 segundos, 7 a 10 palabras",
  "points": ["punto 1 (problema), 12 a 15 palabras", "punto 2 (solucion), 12 a 15 palabras", "punto 3 (prueba o como funciona), 12 a 15 palabras"],
  "cta": "Agenda tu diagnóstico gratuito",
  "claims": { "hook": ["B02"], "points": [["B01"], ["C01"], ["R03"]], "cta": ["B04"] },
  "hashtags": ["#ciberseguridad", "#empresas", "#cloud", "#soporte"],
  "descriptions": {
    "linkedin": "260 a 420 caracteres",
    "facebook": "220 a 380 caracteres",
    "instagram": "180 a 320 caracteres",
    "youtube": "220 a 420 caracteres",
    "tiktok": "100 a 200 caracteres"
  }
}`;

const SCRIPT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    hookLine: { type: 'string' },
    hook: { type: 'string' },
    points: { type: 'array', items: { type: 'string' } },
    cta: { type: 'string' },
    claims: {
      type: 'object',
      properties: {
        hook: { type: 'array', items: { type: 'string' } },
        points: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
        cta: { type: 'array', items: { type: 'string' } },
      },
      required: ['hook', 'points', 'cta'],
    },
    hashtags: { type: 'array', items: { type: 'string' } },
    descriptions: {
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
  required: ['title', 'hookLine', 'hook', 'points', 'cta', 'claims', 'hashtags', 'descriptions'],
};

export function scriptSchema() {
  return SCRIPT_SCHEMA;
}

export function buildSystemPrompt() {
  const claimData = loadClaims();
  return [
    'Eres guionista de videos verticales de ciberseguridad para empresas en Mexico.',
    'Publico: directores y duenos de empresa. Lenguaje claro y cotidiano, sin tecnicismos.',
    'Reglas obligatorias:',
    '- No inventes estadisticas, porcentajes, estudios ni casos reales.',
    '- Sin promesas absolutas: nada de "garantiza", "100%", "inmune", "imposible".',
    '- Sin precios, costos ni rangos de inversion.',
    '- Nunca menciones "24/7".',
    '- No menciones nombres ni fotos de consultores.',
    '- Red Asistida solo se describe sobre la infraestructura del cliente o de forma remota; nunca con equipo propio de CyberShield TI.',
    '- Espanol de Mexico, tono profesional y directo, escrito para ser hablado.',
    '- Frases cortas: maximo 18 palabras por frase y una sola idea por frase.',
    '- Sin parentesis, sin guiones largos y sin siglas sin explicar (escribe \"ve pe ene\" en lugar de VPN).',
    '- Escribe los numeros con letras, como se dicen (\"treinta minutos\", no \"30\").',
    '- Puedes usar terminos de TI en ingles (firewall, phishing, ransomware, backup, Wi-Fi, Zero Trust, cloud, endpoint); el sistema los pronuncia bien.',
    '- El hook detiene el scroll en 3 segundos; cada punto es una idea concreta.',
    '- "points" es un array con EXACTAMENTE 3 cadenas (no 2, no 4).',
    '- El CTA debe decir exactamente: "Agenda tu diagnóstico gratuito".',
    '- No enumeres cantidades en titulo, hook ni descripciones (evita "cuatro riesgos", "tres pasos"): los puntos se presentan por separado.',
    '- Hashtags: 4 a 6, en minusculas, sin acentos ni espacios.',
    '- Descripciones listas para publicar por red: sin enlaces, sin hashtags, sin emojis y sin el CTA (el sistema agrega el CTA con su enlace UTM). Cada una con su propio enfoque.',
    '- Responde solo con JSON válido que cumpla este esquema:',
    SCHEMA_TEXT,
    '',
    'AFIRMACIONES (id | texto) — la única fuente de verdad. Cita los ids en "claims":',
    claimsSummary(claimData),
    '',
    'Reglas adicionales de esta versión:',
    '- Público: directores y dueños de empresas mexicanas de 250 a 2,000+ usuarios. Tono profesional «lo justo».',
    '- Incluye una pregunta retórica y un ejemplo hipotético con "imagina" o "por ejemplo".',
    '- hookLine: de 2 a 6 palabras para pantalla, pregunta o idea de impacto, sin cifras.',
    '- Términos en inglés permitidos y bien dichos: firewall, phishing, ransomware, backup, Zero Trust, Wi-Fi, cloud, endpoint.',
    '- Cita siempre un id en hook, al menos uno en cada punto y uno en cta. Sin id válido el guion se rechaza.',
  ].join('\n');
}

export function buildUserPrompt(cfg, spec, { short = false, problems = [] } = {}) {
  const { brand } = cfg;
  const words = short ? '46 a 58 palabras' : '52 a 66 palabras';
  const lines = [
    `Video de hoy: "${spec.theme}" (pilar: ${spec.pillar}). Se publica el ${spec.label}.`,
    `Objetivo: ${spec.angle}`,
    `Narracion total: ${words} habladas (aprox 25 a 33 segundos), con acentos correctos.`,
    `Estructura hablada: hook + 3 puntos + CTA. El sistema agrega al final la frase "${brand.tagline}".`,
    'Cita en "claims" los ids de las afirmaciones que uses en hook, cada punto y cta (cta usa siempre B04).',
    'point1 DEBE empezar con "Imagina" o "Por ejemplo" (ejemplo hipotetico).',
    'Incluye una pregunta retorica con signos ¿...? en el hook o en point1.',
    'Para cada frase con un termino tecnico, cita el id de la afirmacion que contiene ese termino.',
  ];
  if (problems.length) lines.push(`Corrige estos problemas del intento anterior: ${problems.join('; ')}.`);
  lines.push(`Marca: ${brand.name} (${brand.site}).`, 'Devuelve solo el JSON.');
  return lines.join('\n');
}

