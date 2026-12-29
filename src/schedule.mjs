import { addDays, dayKeyOfDateStr, localToIso, minutesOfTime, timeOfMinutes } from './dates.mjs';
import { NETWORKS } from './state.mjs';

/** Minutos desde medianoche de la hora unica de publicacion (config.publish_time). */
export function publishMinutes(cfg) {
  return minutesOfTime(cfg.publish_time ?? '11:30');
}

export function publishTimeLabel(cfg) {
  return timeOfMinutes(publishMinutes(cfg));
}

/** Plan de un dia de publicacion: las 5 redes a la misma hora. null si es dia de descanso. */
export function planForDate(cfg, dateStr) {
  if (!cfg.calendar?.[dayKeyOfDateStr(dateStr)]) return null;
  const minutes = publishMinutes(cfg);
  const time = timeOfMinutes(minutes);
  const at = localToIso(dateStr, minutes, cfg.timezone);
  return Object.fromEntries(
    NETWORKS.map((network) => [network, { status: 'PLANEADO', dateStr, minutes, time, at, moved: false }]),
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
 * Plan al aprobar: hoy a la hora unica si el dia es de publicacion y la hora aun no pasa;
 * si no, el siguiente dia de publicacion.
 */
export function planApproval(cfg, now) {
  const today = planForDate(cfg, now.dateStr);
  if (today && now.minutes < publishMinutes(cfg)) return { targetDate: now.dateStr, plan: today, moved: false };
  const next = nextPublicationDate(cfg, now.dateStr);
  if (!next) return null;
  return { targetDate: next, plan: planForDate(cfg, next), moved: true };
}

/** "Publicar ahora": hoy a la hora unica si se puede y el dia no esta ocupado; si no, el siguiente dia. */
export function planPendingNow(cfg, { now, todayBusy }) {
  if (!todayBusy) {
    const today = planForDate(cfg, now.dateStr);
    if (today && now.minutes < publishMinutes(cfg)) return { targetDate: now.dateStr, plan: today };
  }
  const next = nextPublicationDate(cfg, now.dateStr);
  return next ? { targetDate: next, plan: planForDate(cfg, next) } : null;
}

/** "Programar mañana 11:30": siguiente dia de publicacion del calendario (siempre despues de hoy). */
export function planPendingNext(cfg, now) {
  const next = nextPublicationDate(cfg, now.dateStr);
  return next ? { targetDate: next, plan: planForDate(cfg, next) } : null;
}
