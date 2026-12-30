/** Mapa unico de landings (seccion 12). Ninguna otra ruta es valida como destino. */
export const LANDINGS = {
  Firewall: '/servicios/firewall-empresarial-open-source',
  'Ciberseguridad empresarial': '/servicios/ciberseguridad-empresarial',
  'Auditoría': '/servicios/auditoria-tecnologica',
  'Vulnerabilidades': '/servicios/evaluacion-de-vulnerabilidades',
  'Continuidad y DRP': '/servicios/continuidad-y-drp',
  'Red Asistida': '/red-asistida',
  'Redes': '/servicios/administracion-de-redes',
  'Microsoft 365 / Workspace': '/servicios/migracion-microsoft-365-google-workspace',
  'Respaldos': '/servicios/respaldos-y-recuperacion',
  'Servidores': '/servicios/administracion-de-servidores',
  'Monitoreo': '/servicios/monitoreo-preventivo',
  'Soporte remoto': '/servicios/soporte-remoto-empresarial',
  'Consultoría': '/servicios/consultoria-especializada-ti',
  'Analítica': '/servicios/analitica-de-datos',
  'Dashboards': '/servicios/dashboards-ejecutivos',
  'Automatización': '/servicios/automatizacion-de-procesos',
  'Diagnóstico gratuito': '/diagnostico-gratuito',
};

export const RUTAS_PERMITIDAS = new Set(Object.values(LANDINGS));
export const REDES = ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok'];
export const SITIO = 'https://cybershieldti.net';

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Servicio (tabla 12) -> ruta. Devuelve null si no hay correspondencia. */
export function rutaDeServicio(servicio) {
  const buscado = norm(servicio);
  if (!buscado) return null;
  for (const [nombre, ruta] of Object.entries(LANDINGS)) {
    if (norm(nombre) === buscado) return ruta;
  }
  for (const [nombre, ruta] of Object.entries(LANDINGS)) {
    const clave = norm(nombre);
    if (buscado.includes(clave) || clave.includes(buscado)) return ruta;
  }
  return null;
}

/** Ruta segura: si el servicio no esta en el mapa, el destino es el diagnostico gratuito (ruta valida). */
export function rutaSegura(servicio) {
  return rutaDeServicio(servicio) ?? LANDINGS['Diagnóstico gratuito'];
}

/** Slug del tema para utm_campaign (minusculas, sin acentos, con guiones). */
export function slugDeTema(tema) {
  return norm(tema).replace(/\s+/g, '-').slice(0, 60) || 'tema';
}

/**
 * Enlace con UTM de la seccion 12: utm_source por red, utm_medium=social,
 * utm_campaign con el slug del tema, utm_content con el id del video.
 */
export function enlaceUtm({ red, tema, videoId, servicio = 'Diagnóstico gratuito', ruta = null }) {
  const destino = ruta ?? rutaSegura(servicio);
  if (!destino || !RUTAS_PERMITIDAS.has(destino)) throw new Error(`Landing fuera del mapa: "${servicio}"`);
  const url = new URL(`${SITIO}${destino}`);
  url.searchParams.set('utm_source', red);
  url.searchParams.set('utm_medium', 'social');
  url.searchParams.set('utm_campaign', slugDeTema(tema));
  url.searchParams.set('utm_content', String(videoId));
  url.searchParams.set('mx', '1');
  return url.toString();
}

/** QA de UTM: destino en el mapa, medium social, source de la red, campana y contenido presentes. */
export function validarUtm(enlace, { red = null } = {}) {
  const problemas = [];
  let url;
  try {
    url = new URL(enlace);
  } catch {
    return { ok: false, problemas: [`URL invalida: ${enlace}`] };
  }
  if (url.hostname !== 'cybershieldti.net') problemas.push(`dominio no permitido: ${url.hostname}`);
  if (!RUTAS_PERMITIDAS.has(url.pathname)) problemas.push(`ruta fuera del mapa: ${url.pathname}`);
  if (url.searchParams.get('utm_medium') !== 'social') problemas.push('utm_medium debe ser social');
  if (!url.searchParams.get('utm_source')) problemas.push('falta utm_source');
  else if (red && url.searchParams.get('utm_source') !== red) problemas.push(`utm_source no corresponde a ${red}`);
  if (!url.searchParams.get('utm_campaign')) problemas.push('falta utm_campaign');
  if (!url.searchParams.get('utm_content')) problemas.push('falta utm_content');
  if (url.searchParams.get('mx') !== '1') problemas.push('falta ?mx=1');
  return { ok: problemas.length === 0, problemas };
}
