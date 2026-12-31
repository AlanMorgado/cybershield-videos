import { addDays, addMinutesLocal, dayKeyOfDateStr, localToIso, minutesOfTime, timeOfMinutes } from './dates.mjs';
import { NETWORKS } from './state.mjs';

/** Minutos desde medianoche de la hora de la opcion "Programar manana" (config.publish_time). */
export function publishMinutes(cfg) {
  return minutesOfTime(cfg.publish_time ?? '11:30');
}

export function publishTimeLabel(cfg) {
  return timeOfMinutes(publishMinutes(cfg));
}

/** Minutos de retraso al publicar desde Telegram (config.publish_delay_minutes). */
export function publishDelayMinutes(cfg) {
  return Number(cfg.publish_delay_minutes ?? 10);
}

/** Hora de publicacion inmediata: ahora + retraso, redondeado al siguiente multiplo de 5 min. */
export function immediateMinutes(now, cfg) {
  return Math.ceil((now.minutes + publishDelayMinutes(cfg)) / 5) * 5;
}

/**
 * Ventana de publicacion del dia (config.pendientes.ventana_publicacion, por omision 11:00 a 12:00).
 * Dentro de la ventana no se mandan recordatorios: la vista previa ya trae sus botones.
 */
export function ventanaPublicacion(cfg) {
  const [desde, hasta] = String(cfg.pendientes?.ventana_publicacion ?? '11:00-12:00').split('-');
  return { desde: minutesOfTime(desde ?? '11:00'), hasta: minutesOfTime(hasta ?? '12:00') };
}

/** Hora del primer aviso del dia (config.pendientes.aviso_previo, por omision 10:00). */
export function avisoPrevioMinutos(cfg) {
  return minutesOfTime(cfg.pendientes?.aviso_previo ?? '10:00');
}

/** Maximo de recordatorios tras cerrar la ventana (por omision 3) y su separacion (120 min). */
export function cadenciaRecordatorios(cfg) {
  return {
    maximo: Number(cfg.pendientes?.max_recordatorios ?? 3),
    intervaloMin: Number(cfg.pendientes?.intervalo_recordatorio_min ?? 120),
    reprogramarAlAgotar: cfg.pendientes?.reprogramar_al_agotar !== false,
  };
}

/**
 * Decide que toca hacer con un pendiente segun la hora local (minutos desde medianoche).
 * ciclo = { avisos, ultimoAvisoMin, avisoPrevio } del dia en curso.
 * Devuelve: 'silencio' | 'espera' | 'aviso_previo' | 'ventana' | 'recordatorio' | 'reprogramar'.
 */
export function planAviso({ cfg, nowMinutes, ciclo = {} }) {
  const quietFrom = minutesOfTime(cfg.pendientes?.quiet_from ?? '21:00');
  const quietTo = minutesOfTime(cfg.pendientes?.quiet_to ?? '07:30');
  const enSilencio = quietFrom > quietTo ? nowMinutes >= quietFrom || nowMinutes < quietTo : nowMinutes >= quietFrom && nowMinutes < quietTo;
  if (enSilencio) return 'silencio';

  const { desde, hasta } = ventanaPublicacion(cfg);
  const { maximo, intervaloMin } = cadenciaRecordatorios(cfg);
  const avisos = Number(ciclo.avisos ?? 0);
  const ultimo = ciclo.ultimoAvisoMin === null || ciclo.ultimoAvisoMin === undefined ? null : Number(ciclo.ultimoAvisoMin);

  if (nowMinutes < avisoPrevioMinutos(cfg)) return 'espera';
  if (nowMinutes < desde) return ciclo.avisoPrevio ? 'espera' : 'aviso_previo';
  if (nowMinutes < hasta) return 'ventana';
  if (avisos < maximo) {
    if (ultimo === null || nowMinutes - ultimo >= intervaloMin) return 'recordatorio';
    return 'espera';
  }
  if (ultimo === null || nowMinutes - ultimo >= intervaloMin) return 'reprogramar';
  return 'espera';
}

/** Plan de un dia: las 5 redes a la misma hora. null si es dia de descanso (salvo requireCalendar=false). */
export function planForDate(cfg, dateStr, minutes = null, requireCalendar = true) {
  if (requireCalendar && !cfg.calendar?.[dayKeyOfDateStr(dateStr)]) return null;
  const mins = minutes ?? publishMinutes(cfg);
  const time = timeOfMinutes(mins);
  const at = localToIso(dateStr, mins, cfg.timezone);
  return Object.fromEntries(
    NETWORKS.map((network) => [network, { status: 'PLANEADO', dateStr, minutes: mins, time, at, moved: false }]),
  );
}

/** Siguiente dia de publicacion (dia presente en config.calendar) despues de una fecha. */
export function nextPublicationDate(cfg, fromDateStr) {
  for (let offset = 1; offset <= 8; offset += 1) {
    const candidate = addDays(fromDateStr, offset);
    if (cfg.calendar?.[dayKeyOfDateStr(candidate)]) return candidate;
  }
  return null;
}

export function futureDayPlan(cfg, dateStr) {
  return planForDate(cfg, dateStr);
}

/**
 * Plan al aprobar (boton Publicar): se programa en las 5 redes a los pocos minutos,
 * cualquier dia y a cualquier hora. Si cruza medianoche, pasa al dia siguiente.
 */
export function planApproval(cfg, now) {
  const wrapped = addMinutesLocal(now.dateStr, 0, immediateMinutes(now, cfg));
  const plan = planForDate(cfg, wrapped.dateStr, wrapped.minutes, false);
  return { targetDate: wrapped.dateStr, plan, moved: false };
}

/** "Publicar ahora" de un pendiente: igual que aprobar (inmediato en las 5 redes). */
export function planPendingNow(cfg, { now }) {
  return planApproval(cfg, now);
}

/** "Programar manana": siguiente dia de publicacion del calendario a la hora de config.publish_time. */
export function planPendingNext(cfg, now) {
  const next = nextPublicationDate(cfg, now.dateStr);
  return next ? { targetDate: next, plan: planForDate(cfg, next) } : null;
}
