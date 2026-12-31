/**
 * Catalogo de escenas v2 (direccion visual hibrida): capitulos 1 a N con UI simulada de alto
 * contraste y cierre limpio en navy. La voz narra; en pantalla solo van UI simulada, estados,
 * chips cortos y etiquetas de 1 a 3 palabras (nunca el guion narrado).
 */
export const ESCENAS = [
  {
    id: 'accesos_mfa',
    nombre: 'Panel de accesos y MFA',
    describe: 'panel de accesos con intentos fallidos y segundo factor que se activa',
    usos: ['accesos', 'contraseña', 'mfa', 'usuario', 'sesion', 'cuenta'],
    servicios: ['Ciberseguridad empresarial', 'Microsoft 365 / Workspace', 'Soporte remoto', 'Auditoría'],
  },
  {
    id: 'phishing_correo',
    nombre: 'Correo de phishing inspeccionado',
    describe: 'correo sospechoso abierto, remitente y enlace externo marcados',
    usos: ['correo', 'enlace', 'remitente', 'adjunto', 'phishing'],
    servicios: ['Ciberseguridad empresarial', 'Microsoft 365 / Workspace', 'Soporte remoto'],
  },
  {
    id: 'red_mapa',
    nombre: 'Mapa de red, VLAN y firewall',
    describe: 'diagrama de internet, firewall y segmentos de red (oficina, invitados, servidores)',
    usos: ['red', 'vlan', 'firewall', 'vpn', 'segmento', 'trafego'],
    servicios: ['Firewall', 'Redes', 'Red Asistida', 'Monitoreo', 'Consultoría'],
  },
  {
    id: 'respaldo_restauracion',
    nombre: 'Versiones V1 a V4 y restauración',
    describe: 'linea de versiones V1 a V4 con una restauracion en curso',
    usos: ['respaldo', 'copias', 'version', 'restaurar', 'recuperar', 'archivo'],
    servicios: ['Respaldos', 'Continuidad y DRP', 'Servidores', 'Firewall'],
  },
  {
    id: 'servidor_estado',
    nombre: 'Estado de servidores y servicios',
    describe: 'panel de servicios con estado (ok, lento, caido) y carga de disco',
    usos: ['servidor', 'servicio', 'erp', 'disco', 'caido', 'lento', 'disponibilidad'],
    servicios: ['Servidores', 'Monitoreo', 'Continuidad y DRP', 'Soporte remoto', 'Automatización', 'Consultoría'],
  },
  {
    id: 'escaneo_vulnerabilidades',
    nombre: 'Escaneo y hallazgos por severidad',
    describe: 'barrido de escaneo y hallazgos ordenados por severidad',
    usos: ['vulnerabilidad', 'hallazgo', 'parche', 'riesgo', 'auditoria', 'escaneo'],
    servicios: ['Vulnerabilidades', 'Auditoría', 'Ciberseguridad empresarial', 'Analítica', 'Dashboards', 'Diagnóstico gratuito'],
  },
  {
    id: 'cta_cierre',
    nombre: 'Cierre limpio con boton',
    describe: 'fondo navy limpio con cuadricula, escaner sutil, ficha de logo y boton cian a cybershieldti.net',
    usos: ['cierre'],
    servicios: [],
  },
];

export const ESCENA_IDS = ESCENAS.map((e) => e.id);
export const ESCENA_CIERRE = 'cta_cierre';
export const ESCENAS_UI = ESCENA_IDS.filter((id) => id !== ESCENA_CIERRE);

export function escenaInfo(id) {
  return ESCENAS.find((e) => e.id === id) ?? null;
}

/** Escenas recomendadas para un servicio (en orden); si no hay preferencia, todo el catalogo UI. */
export function escenasDeServicio(servicio) {
  const propias = ESCENAS.filter((e) => e.servicios.includes(servicio)).map((e) => e.id);
  const resto = ESCENAS_UI.filter((id) => !propias.includes(id));
  return [...propias, ...resto];
}
