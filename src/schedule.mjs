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
