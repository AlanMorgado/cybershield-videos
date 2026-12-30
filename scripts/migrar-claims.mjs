/**
 * Migra claims.json al esquema de la seccion 6: cada entrada lleva
 * id, texto_exacto, seccion, url, fecha_lectura y tipo (publicado | ejemplo).
 * Es aditivo: conserva los ids y textos existentes y agrega la semilla verificada.
 * Uso: node scripts/migrar-claims.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(ROOT, 'claims.json');
const SITE = 'https://cybershieldti.net';
const LECTURA_ANTERIOR = '2026-12-23';
const LECTURA_SEMILLA = '2026-12-30';

const RUTA_POR_SECCION = [
  [/firewall/i, '/servicios/firewall-empresarial-open-source'],
  [/ciberseguridad empresarial/i, '/servicios/ciberseguridad-empresarial'],
  [/auditor/i, '/servicios/auditoria-tecnologica'],
  [/vulnerabilidad/i, '/servicios/evaluacion-de-vulnerabilidades'],
  [/continuidad/i, '/servicios/continuidad-y-drp'],
  [/red asistida/i, '/red-asistida'],
  [/redes/i, '/servicios/administracion-de-redes'],
  [/microsoft 365|workspace/i, '/servicios/migracion-microsoft-365-google-workspace'],
  [/respaldo/i, '/servicios/respaldos-y-recuperacion'],
  [/servidor/i, '/servicios/administracion-de-servidores'],
  [/monitoreo/i, '/servicios/monitoreo-preventivo'],
  [/soporte remoto/i, '/servicios/soporte-remoto-empresarial'],
  [/consultor/i, '/servicios/consultoria-especializada-ti'],
  [/anal[íi]tica/i, '/servicios/analitica-de-datos'],
  [/dashboard/i, '/servicios/dashboards-ejecutivos'],
  [/automatizaci[oó]n/i, '/servicios/automatizacion-de-procesos'],
  [/plan|portada|hero|preguntas frecuentes|c[oó]mo trabajamos|por qu[ée] elegirnos|tres [aá]reas/i, '/'],
];

function urlDeSeccion(seccion) {
  const ruta = RUTA_POR_SECCION.find(([re]) => re.test(seccion ?? ''))?.[1] ?? '/';
  return `${SITE}${ruta}?mx=1`;
}

/** Semilla verificada (seccion 16). tipo: publicado salvo indicacion. */
const SEMILLA = [
  { id: 'B15', texto_exacto: 'Más de 7 años protegiendo la información', seccion: 'Quién lidera tu proyecto', tipo: 'publicado' },
  { id: 'B02', texto_exacto: 'Desde pyme hasta empresas de más de 2,000 usuarios', seccion: 'Hero y FAQ', tipo: 'publicado' },
  { id: 'B08', texto_exacto: 'Tres áreas estratégicas', seccion: 'Tres áreas', tipo: 'publicado' },
  { id: 'B18', texto_exacto: 'Tres pasos, sin sorpresas', seccion: 'Cómo trabajamos', tipo: 'publicado' },
  { id: 'B04', texto_exacto: '$0 diagnóstico inicial', seccion: 'Experiencia que protege', tipo: 'publicado' },
  { id: 'B06', texto_exacto: '1 día hábil respuesta inicial', seccion: 'Experiencia que protege', tipo: 'publicado' },
  { id: 'P03', texto_exacto: '8 horas hábiles', seccion: 'Plazos por plan', tipo: 'publicado' },
  { id: 'P04', texto_exacto: '4 horas hábiles', seccion: 'Plazos por plan', tipo: 'publicado' },
  { id: 'B03', texto_exacto: 'Cobertura en todo México; base en Tlajomulco de Zúñiga, Jalisco', seccion: 'Portada y preguntas frecuentes', tipo: 'publicado' },
  { id: 'G02', texto_exacto: 'Teléfono +52 33 2963 9725; correo ventas@cybershieldti.net', seccion: 'Contacto', tipo: 'publicado' },
  { id: 'P06', texto_exacto: 'Mensualidades de planes: 4,500 / 9,500 / 18,000 MXN', seccion: 'Planes', tipo: 'publicado' },
  { id: 'C10', texto_exacto: 'Servicios desde 7,500 a 20,000 MXN', seccion: 'Servicios y precios', tipo: 'publicado' },
  { id: 'C11', texto_exacto: 'Red Asistida desde 5,500 MXN', seccion: 'Red Asistida con IA', tipo: 'publicado' },
  { id: 'I09', texto_exacto: 'Soporte remoto 600 MXN por incidente', seccion: 'Planes y precios', tipo: 'publicado' },
  { id: 'I10', texto_exacto: 'Consultoría 1,200 MXN por hora', seccion: 'Planes y precios', tipo: 'publicado' },
  { id: 'I11', texto_exacto: 'Monitoreo 4,500 MXN al mes', seccion: 'Planes y precios', tipo: 'publicado' },
  { id: 'E01', texto_exacto: '1,284 riesgos detenidos', seccion: 'Analítica / tablero de ejemplo', tipo: 'ejemplo' },
  { id: 'E02', texto_exacto: '3.2 GB datos en riesgo', seccion: 'Analítica / tablero de ejemplo', tipo: 'ejemplo' },
  { id: 'E03', texto_exacto: '0 incidentes abiertos', seccion: 'Analítica / tablero de ejemplo', tipo: 'ejemplo' },
  { id: 'E04', texto_exacto: 'Muchos puntos débiles', seccion: 'Analítica / tablero de ejemplo', tipo: 'ejemplo' },
];

const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const previos = Array.isArray(data.claims) ? data.claims : [];
const porId = new Map(previos.map((c) => [c.id, c]));
const salida = [];

function entrada({ id, texto, seccion, tipo, fecha }) {
  const chip = tipo === 'ejemplo' ? 'EJEMPLO DEL SITIO' : null;
  return { id, texto_exacto: texto, seccion, url: urlDeSeccion(seccion), fecha_lectura: fecha, tipo, ...(chip ? { chip } : {}) };
}

for (const sem of SEMILLA) {
  const previo = porId.get(sem.id);
  salida.push(
    entrada({ id: sem.id, texto: sem.texto_exacto, seccion: previo?.section ?? sem.seccion, tipo: sem.tipo, fecha: LECTURA_SEMILLA }),
  );
  porId.delete(sem.id);
}

for (const c of porId.values()) {
  salida.push(
    entrada({
      id: c.id,
      texto: c.texto_exacto ?? c.text,
      seccion: c.seccion ?? c.section ?? 'Portada',
      tipo: c.tipo ?? 'publicado',
      fecha: c.fecha_lectura ?? LECTURA_ANTERIOR,
    }),
  );
}

salida.sort((a, b) => a.id.localeCompare(b.id));

const out = {
  source: `${SITE}/?mx=1`,
  analyzedAt: LECTURA_SEMILLA,
  refreshedOn: 'monday',
  rules: [
    'claims.json es la unica fuente de cifras. Ninguna cifra fuera de esta lista puede aparecer en guion ni en pantalla.',
    'Cada entrada lleva id, texto_exacto, seccion, url, fecha_lectura y tipo (publicado | ejemplo).',
    'tipo ejemplo = el sitio lo marca como "Cifras de ejemplo, no resultados medidos": en pantalla lleva chip EJEMPLO DEL SITIO.',
    'Los contadores de escenas simuladas llevan chip SIMULACIÓN.',
    'Si una cifra desaparece o cambia en el sitio, se deja de usar el mismo dia.',
    'De las tendencias se toma el tema, nunca sus cifras.',
    'Precios: por defecto no aparecen; solo con mostrar_precio: true, solo el precio del servicio promovido y nunca en el CTA.',
    'Red Asistida con IA corre sobre la infraestructura del cliente o a distancia desde Mexico; nunca implica equipo propio de CyberShield TI.',
  ],
  claims: salida,
};

fs.writeFileSync(FILE, JSON.stringify(out, null, 2) + '\n', 'utf8');
const ejemplos = salida.filter((c) => c.tipo === 'ejemplo').length;
console.log(`claims.json migrado: ${salida.length} entradas (${ejemplos} de tipo ejemplo).`);
