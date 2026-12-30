/**
 * Motor de temas (seccion 8): banco de temas por servicio y escenario, y tendencias
 * desde 5 feeds RSS gratuitos. De las tendencias se guarda y usa solo titulo, fuente,
 * fecha y enlace: nunca su texto ni sus cifras.
 */

export const FEEDS = [
  { fuente: 'WeLiveSecurity', url: 'https://www.welivesecurity.com/es/feed/' },
  { fuente: 'CISA', url: 'https://www.cisa.gov/cybersecurity-advisories/all.xml' },
  { fuente: 'BleepingComputer', url: 'https://www.bleepingcomputer.com/feed/' },
  { fuente: 'The Hacker News', url: 'https://feeds.feedburner.com/TheHackersNews' },
  { fuente: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/' },
];

export const VENTANA_DIAS = 14;

/** Banco de temas: cada servicio del sitio, por dominio, con al menos 3 escenarios. */
export const BANCO = [
  { servicio: 'Firewall', dominio: 'seguridad', escenarios: ['sin control de entrada en la red', 'VPN improvisada entre sucursales', 'bloqueo de amenazas sin licencias costosas'], claves: ['firewall', 'perimetro', 'entrada', 'vpn', 'bloqueo', 'licencias'] },
  { servicio: 'Ciberseguridad empresarial', dominio: 'seguridad', escenarios: ['correo falso que si abrio el equipo', 'accesos que nadie revisa', 'incidente sin registro previo'], claves: ['phishing', 'correo', 'acceso', 'incidente', 'riesgo', 'credencial'] },
  { servicio: 'Auditoría', dominio: 'consultoria', escenarios: ['inventario de TI sin actualizar', 'cambios hechos sin documentar', 'plan de mejora sin prioridad'], claves: ['auditoria', 'inventario', 'documentar', 'mejora', 'estado'] },
  { servicio: 'Vulnerabilidades', dominio: 'seguridad', escenarios: ['servidor con parches atrasados', 'equipo de escritorio sin actualizar', 'hallazgos sin clasificar por riesgo'], claves: ['vulnerabilidad', 'parche', 'actualizacion', 'escaneo', 'cve'] },
  { servicio: 'Continuidad y DRP', dominio: 'seguridad', escenarios: ['paro por caida del servidor', 'sucursal sin plan de retorno', 'proveedor caido sin respaldo'], claves: ['continuidad', 'caida', 'recuperacion', 'paro', 'resiliencia'] },
  { servicio: 'Red Asistida', dominio: 'consultoria', escenarios: ['red sin inventario de equipos', 'redes planas sin separar invitados', 'cambios aplicados sin autorizar'], claves: ['red', 'revision', 'prioridad', 'autorizacion', 'inventario'] },
  { servicio: 'Redes', dominio: 'infraestructura', escenarios: ['red lenta en hora pico', 'puntos de acceso mal colocados', 'enlaces saturados por video'], claves: ['red', 'lento', 'wifi', 'enlace', 'ancho de banda', 'conectividad'] },
  { servicio: 'Microsoft 365 / Workspace', dominio: 'nube', escenarios: ['correo en servidor local al limite', 'carpetas compartidas sin control', 'migracion de correo sin ventana de corte'], claves: ['correo', 'nube', 'migracion', 'workspace', 'microsoft', 'carpetas'] },
  { servicio: 'Respaldos', dominio: 'infraestructura', escenarios: ['respaldo que nunca se restauro', 'copia solo en el mismo servidor', 'archivo borrado sin version anterior'], claves: ['respaldo', 'backup', 'restaurar', 'copia', 'recuperar', 'ransomware'] },
  { servicio: 'Servidores', dominio: 'infraestructura', escenarios: ['servidor sin actualizar en produccion', 'accesos de administrador compartidos', 'disco lleno sin aviso previo'], claves: ['servidor', 'actualizar', 'disco', 'administrador', 'erp'] },
  { servicio: 'Monitoreo', dominio: 'infraestructura', escenarios: ['falla avisada por el usuario', 'caida detectada tarde', 'sin historico de disponibilidad'], claves: ['monitoreo', 'disponibilidad', 'alerta', 'caida', 'supervision'] },
  { servicio: 'Soporte remoto', dominio: 'soporte', escenarios: ['incidencia resuelta a medias', 'usuario bloqueado sin canal de ayuda', 'configuracion repetida en cada equipo'], claves: ['soporte', 'incidencia', 'usuario', 'escritorio', 'ayuda'] },
  { servicio: 'Consultoría', dominio: 'consultoria', escenarios: ['compra de equipo sin dimensionar', 'proyecto de TI sin alcance escrito', 'decisiones tomadas sin inventario'], claves: ['consultoria', 'presupuesto', 'proyecto', 'alcance', 'decision'] },
  { servicio: 'Analítica', dominio: 'analitica', escenarios: ['reportes armados a mano cada semana', 'ventas e inventario en hojas sueltas', 'indicadores que nadie concilia'], claves: ['datos', 'reporte', 'inventario', 'ventas', 'indicador'] },
  { servicio: 'Dashboards', dominio: 'analitica', escenarios: ['direccion sin tablero actualizado', 'cada area reporta distinto', 'indicadores en hojas sin fuente unica'], claves: ['tablero', 'dashboard', 'power bi', 'indicador', 'direccion'] },
  { servicio: 'Automatización', dominio: 'analitica', escenarios: ['avisos copiados a mano', 'alta de usuario repetida en tres sistemas', 'reportes que nadie revisa a tiempo'], claves: ['automatizar', 'proceso', 'aviso', 'integracion', 'reporte'] },
  { servicio: 'Diagnóstico gratuito', dominio: 'consultoria', escenarios: ['no saber por donde empezar', 'presupuesto sin prioridades claras', 'proveedor anterior sin evidencia'], claves: ['diagnostico', 'empezar', 'prioridad', 'evidencia', 'gratuito'] },
];

const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function limpiarXml(texto) {
  return String(texto ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Parsea un feed RSS/Atom y devuelve solo titulo, fuente, fecha y enlace. */
export function parsearFeed(xml, fuente, { ahora = new Date(), dias = VENTANA_DIAS } = {}) {
  const limite = ahora.getTime() - dias * 86400000;
  const items = [];
  for (const bloque of String(xml ?? '').split(/<(?:item|entry)[\s>]/).slice(1)) {
    const titulo = limpiarXml(bloque.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const enlace =
      limpiarXml(bloque.match(/<link[^>]*href="([^"]+)"/)?.[1] ?? '') ||
      limpiarXml(bloque.match(/<link[^>]*>([\s\S]*?)<\/link>/)?.[1] ?? '');
    const fechaCruda = limpiarXml(bloque.match(/<(?:pubDate|published|updated)[^>]*>([\s\S]*?)<\/(?:pubDate|published|updated)>/)?.[1] ?? '');
    const fecha = fechaCruda ? new Date(fechaCruda) : null;
    if (!titulo || !enlace) continue;
    if (fecha && Number.isFinite(fecha.getTime()) && fecha.getTime() < limite) continue;
    if (fecha && fecha.getTime() > ahora.getTime() + 86400000) continue;
    items.push({ titulo, fuente, fecha: fecha && Number.isFinite(fecha.getTime()) ? fecha.toISOString().slice(0, 10) : null, enlace });
  }
  return items;
}

/**
 * Lee los 5 feeds. Un feed caido se salta; si todos caen se devuelve lista vacia
 * y el llamador usa el banco de temas. Solo se usa el titulo como tema.
 */
export async function leerTendencias({ ahora = new Date(), fetchImpl = globalThis.fetch, feeds = FEEDS, dias = VENTANA_DIAS } = {}) {
  const tendencias = [];
  const caidos = [];
  for (const feed of feeds) {
    try {
      const res = await fetchImpl(feed.url, { headers: { 'User-Agent': 'cybershield-videos/1.0' }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      const items = parsearFeed(xml, feed.fuente, { ahora, dias });
      if (!items.length) caidos.push({ fuente: feed.fuente, motivo: 'sin elementos en 14 dias' });
      tendencias.push(...items);
    } catch (err) {
      caidos.push({ fuente: feed.fuente, motivo: String(err?.message ?? err) });
    }
  }
  tendencias.sort((a, b) => String(b.fecha ?? '').localeCompare(String(a.fecha ?? '')));
  return { tendencias, caidos, ventanaDias: dias };
}

/** Cruce tendencia -> servicio: solo se usa el titular como tema, nunca su texto ni sus cifras. */
export function cruceTendencia(titulo) {
  const texto = norm(titulo);
  let mejor = null;
  for (const entrada of BANCO) {
    const score = entrada.claves.filter((k) => texto.includes(k)).length;
    if (score > 0 && (!mejor || score > mejor.score)) mejor = { ...entrada, score };
  }
  return mejor;
}

export const escenarioClave = (servicio, escenario) => `${norm(servicio)}|${norm(escenario)}`;

/** Cuantas veces salio cada servicio y cada pareja servicio+escenario en el historial. */
export function cobertura(historial, { fecha = null, dias = 60 } = {}) {
  const servicios = new Map();
  const parejas = new Set();
  for (const v of historial?.videos ?? []) {
    servicios.set(v.servicio, (servicios.get(v.servicio) ?? 0) + 1);
    if (!fecha || Math.abs(Date.parse(fecha) - Date.parse(v.fecha)) <= dias * 86400000) {
      parejas.add(escenarioClave(v.servicio, v.escenario));
    }
  }
  return { servicios, parejas };
}

/**
 * Seleccion diaria: cruza una tendencia con el servicio que de verdad la resuelve segun el banco;
 * sin cruce valido toma el tema del banco con menos cobertura. Ningun servicio se repite hasta
 * que todos hayan salido.
 */
export function seleccionarTema({ tendencias = [], historial = { videos: [] }, fecha = new Date().toISOString().slice(0, 10) } = {}) {
  const { servicios, parejas } = cobertura(historial, { fecha });
  const sinSalir = BANCO.filter((b) => !servicios.has(b.servicio));
  const candidatos = sinSalir.length ? sinSalir : BANCO;

  const escenarioLibre = (entrada) => {
    const libres = entrada.escenarios.filter((e) => !parejas.has(escenarioClave(entrada.servicio, e)));
    return libres.length ? libres : null;
  };

  for (const tendencia of tendencias) {
    const cruce = cruceTendencia(tendencia.titulo);
    if (!cruce) continue;
    const entrada = candidatos.find((b) => b.servicio === cruce.servicio);
    if (!entrada) continue;
    const libres = escenarioLibre(entrada);
    if (!libres) continue;
    return {
      tema: libres[0],
      servicio: entrada.servicio,
      escenario: libres[0],
      dominio: entrada.dominio,
      origen: 'tendencia',
      tendencia: { titulo: tendencia.titulo, fuente: tendencia.fuente, fecha: tendencia.fecha, enlace: tendencia.enlace },
      motivo: `cruce con la tendencia de ${tendencia.fuente}`,
    };
  }

  const ordenados = [...candidatos].sort((a, b) => (servicios.get(a.servicio) ?? 0) - (servicios.get(b.servicio) ?? 0));
  for (const entrada of ordenados) {
    const libres = escenarioLibre(entrada);
    if (!libres) continue;
    return {
      tema: libres[0],
      servicio: entrada.servicio,
      escenario: libres[0],
      dominio: entrada.dominio,
      origen: 'banco',
      tendencia: null,
      motivo: 'sin cruce valido con tendencias: tema del banco con menos cobertura',
    };
  }
  return null;
}

