import { addDays, addMinutesLocal, dayKeyOfDateStr, localToIso, minutesOfTime, timeOfMinutes } from './dates.mjs';

/** Horas locales por red para un dia (busca el grupo de config.slots que incluye el dia). */
export function slotTimesFor(cfg, dayKey) {
  for (const group of Object.values(cfg.slots ?? {})) {
    if (Array.isArray(group?.days) && group.days.includes(dayKey)) return group.times ?? {};
  }
  return null;
}

/** Siguiente multiplo de 30 minutos estrictamente mayor al momento dado. */
export function nextHalfHour(minutes) {
  return (Math.floor(minutes / 30) + 1) * 30;
}

/**
 * Plan de horarios por red para un video aprobado.
 * Si el horario de la red ya paso, se mueve al siguiente multiplo de 30 minutos;
 * si con el movimiento se pasa de session.late_cutoff, la red queda OMITIDO.
 */
export function planNetworks(cfg, { dateStr, dayKey, approvedAtMinutes }) {
  const times = slotTimesFor(cfg, dayKey);
  if (!times) return {};
  const cutoff = minutesOfTime(cfg.session.late_cutoff ?? '20:00');
  const plan = {};
  for (const [network, scheduledTime] of Object.entries(times)) {
    const slot = minutesOfTime(scheduledTime);
    let atDate = dateStr;
    let minutes = slot;
    let moved = false;
    if (slot <= approvedAtMinutes) {
      moved = true;
      minutes = nextHalfHour(approvedAtMinutes);
      const wrapped = addMinutesLocal(dateStr, 0, minutes);
      atDate = wrapped.dateStr;
      minutes = wrapped.minutes;
    }
    const withinDay = atDate === dateStr;
    if (!withinDay || minutes > cutoff) {
      plan[network] = {
        status: 'OMITIDO',
        scheduledTime,
        dateStr,
        time: timeOfMinutes(slot),
        at: null,
        moved: false,
        reason: `pasada la hora limite (${timeOfMinutes(cutoff)})`,
      };
      continue;
    }
    plan[network] = {
      status: 'PLANEADO',
      scheduledTime,
      dateStr: atDate,
      time: timeOfMinutes(minutes),
      minutes,
      at: localToIso(atDate, minutes, cfg.timezone),
      moved,
    };
  }
  return plan;
}

/** Siguiente dia de publicacion (dia presente en config.calendar) despues de una fecha. */
export function nextPublicationDate(cfg, fromDateStr) {
  for (let offset = 1; offset <= 8; offset += 1) {
    const candidate = addDays(fromDateStr, offset);
    if (cfg.calendar?.[dayKeyOfDateStr(candidate)]) return candidate;
  }
  return null;
}

/** Plan de un dia futuro: todos los slots intactos (sin mover nada). */
export function futureDayPlan(cfg, dateStr) {
  const dayKey = dayKeyOfDateStr(dateStr);
  if (!slotTimesFor(cfg, dayKey)) return null;
  return planNetworks(cfg, { dateStr, dayKey, approvedAtMinutes: -1 });
}

/**
 * Plan para publicar un video pendiente: hoy si aun hay horarios libres
 * (y el dia no esta ocupado), si no el siguiente dia de publicacion.
 */
export function planPendingPublication(cfg, { now, todayBusy }) {
  if (!todayBusy) {
    const today = planNetworks(cfg, { dateStr: now.dateStr, dayKey: now.dayKey, approvedAtMinutes: now.minutes });
    if (Object.values(today).some((entry) => entry.status !== 'OMITIDO')) return { targetDate: now.dateStr, plan: today };
  }
  let target = now.dateStr;
  while (true) {
    target = nextPublicationDate(cfg, target);
    if (!target) return null;
    const plan = futureDayPlan(cfg, target);
    if (plan) return { targetDate: target, plan };
  }
}
