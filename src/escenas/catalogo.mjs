/** Catalogo de escenas de simulacion (ids = componentes de remotion/escenas/scenes*.tsx). */
export const CAMARAS = ['crash_zoom', 'dolly_in', 'orbit', 'tilt', 'whip_pan', 'push_through', 'rack_focus', 'speed_ramp', 'shake'];

export const ESCENAS = [
  { id: 'ransomware_lock', nombre: 'Cifrado de archivos', generica: false, sfx: 'cifrado', camaras: ['crash_zoom', 'shake', 'speed_ramp', 'dolly_in'], temas: ['ransomware', 'cifrado', 'cifran', 'secuestro', 'archivos bloqueados'] },
  { id: 'phishing_email', nombre: 'Correo falso', generica: false, sfx: 'alerta', camaras: ['dolly_in', 'rack_focus', 'push_through'], temas: ['phishing', 'correo falso', 'correo sospechoso', 'enlace', 'remitente', 'correo'] },
  { id: 'password_breach', nombre: 'Intentos de acceso', generica: false, sfx: 'alerta', camaras: ['tilt', 'dolly_in', 'crash_zoom'], temas: ['contraseña', 'contrasena', 'clave', 'intentos', 'dos pasos', 'verificacion', 'acceso no autorizado'] },
  { id: 'backup_restore', nombre: 'Respaldo y restauracion', generica: false, sfx: 'restauracion', camaras: ['dolly_in', 'orbit', 'rack_focus'], temas: ['respaldo', 'backup', 'restauracion', 'restaurar', 'recuperar', 'copia de seguridad'] },
  { id: 'network_map', nombre: 'Red y nodos', generica: true, sfx: 'whoosh', camaras: ['orbit', 'tilt', 'dolly_in'], temas: ['red', 'nodos', 'topologia', 'trafico', 'segmentacion', 'conexion'] },
  { id: 'wifi_intruder', nombre: 'Intruso Wi-Fi', generica: false, sfx: 'alerta', camaras: ['tilt', 'orbit', 'crash_zoom'], temas: ['wifi', 'wi-fi', 'inalambric', 'intruso', 'desconocido', 'dispositivo'] },
  { id: 'cloud_move', nombre: 'Migracion a la nube', generica: false, sfx: 'whoosh', camaras: ['dolly_in', 'orbit', 'speed_ramp'], temas: ['nube', 'cloud', 'migracion', 'microsoft', 'google workspace', 'carpetas compartidas'] },
  { id: 'remote_access', nombre: 'Acceso remoto verificado', generica: false, sfx: 'clic', camaras: ['dolly_in', 'tilt', 'rack_focus'], temas: ['remoto', 'confianza cero', 'zero trust', 'autorizacion', 'cada puerta', 'verificacion'] },
  { id: 'server_down', nombre: 'Sistema caido', generica: true, sfx: 'alerta', camaras: ['crash_zoom', 'shake', 'dolly_in'], temas: ['servidor', 'erp', 'caido', 'deja de responder', 'paro', 'interrupcion', 'lento'] },
  { id: 'monitoring_dashboard', nombre: 'Panel de monitoreo', generica: true, sfx: 'clic', camaras: ['dolly_in', 'orbit', 'tilt'], temas: ['monitoreo', 'panel', 'tablero', 'indicadores', 'alertas'] },
  { id: 'audit_checklist', nombre: 'Diagnostico gratuito', generica: false, sfx: 'clic', camaras: ['dolly_in', 'tilt', 'rack_focus'], temas: ['diagnostico', 'revision', 'auditoria', 'checklist', 'riesgos', 'evaluacion'] },
  { id: 'cta_card', nombre: 'Cierre', generica: false, sfx: 'golpe', camaras: ['dolly_in', 'orbit'], temas: ['cierre'] },
];

export const ESCENA_IDS = ESCENAS.map((e) => e.id);
export const GENERICAS = new Set(ESCENAS.filter((e) => e.generica).map((e) => e.id));

export function escenaInfo(id) {
  return ESCENAS.find((e) => e.id === id) ?? null;
}

export function esCamaraValida(cam) {
  return CAMARAS.includes(cam);
}
