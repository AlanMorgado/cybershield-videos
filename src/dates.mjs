import { UserFacingError } from './errors.mjs';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function dateInTz(date, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(date)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function todayInTz(tz) {
  return dateInTz(new Date(), tz);
}

export function clockInTz(date, tz) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

/** "HH:MM" a minutos desde la medianoche. */
export function minutesOfTime(timeStr) {
  const [hh, mm] = String(timeStr).split(':').map(Number);
  return hh * 60 + mm;
}

/** Minutos desde la medianoche a "HH:MM". */
export function timeOfMinutes(minutes) {
  const total = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** Suma minutos a un momento local { dateStr, minutes } y regresa el momento local resultante. */
export function addMinutesLocal(dateStr, minutes, deltaMinutes) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + (minutes + deltaMinutes) * 60000);
  return { dateStr: dt.toISOString().slice(0, 10), minutes: dt.getUTCHours() * 60 + dt.getUTCMinutes() };
}

function tzOffsetMinutes(instant, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
    .formatToParts(instant)
    .reduce((acc, part) => ({ ...acc, [part.type]: part.value }), {});
  const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** Momento local (fecha + minutos) a ISO UTC usando la zona configurada. */
export function localToIso(dateStr, minutes, tz) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d) + minutes * 60000;
  let offset = tzOffsetMinutes(new Date(guess), tz);
  offset = tzOffsetMinutes(new Date(guess - offset * 60000), tz);
  return new Date(guess - offset * 60000).toISOString();
}

export function weekdayOfDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function dayKeyOfDateStr(dateStr) {
  return DAY_KEYS[weekdayOfDateStr(dateStr)];
}

/** Nombre del dia en espanol, sin listas fijas en el codigo. */
export function weekdayName(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat('es-MX', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/** Numero de semana ISO-8601 de una fecha AAAA-MM-DD. */
export function isoWeekOfDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const day = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const firstDay = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDay + 3);
  return 1 + Math.round((date - firstThursday) / (7 * 86400000));
}

/** Parsea "AAAA-MM-DD HH:MM" (hora local de la zona configurada). */
export function parseFechaSimulada(value) {
  const text = String(value ?? '').trim();
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/.exec(text);
  if (!match) throw new UserFacingError('--fecha-simulada debe tener formato "AAAA-MM-DD HH:MM" (ejemplo: "2026-12-26 08:00").');
  const [, dateStr, hh, mm] = match;
  const [y, m, d] = dateStr.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  const validDate = probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
  const validTime = Number(hh) < 24 && Number(mm) < 60;
  if (!validDate || !validTime) throw new UserFacingError(`--fecha-simulada invalida: "${text}".`);
  return { dateStr, timeStr: `${hh}:${mm}` };
}

/** Momento actual: real o simulado con --fecha-simulada. */
export function resolveNow(cfg, fechaSimulada = null) {
  if (fechaSimulada) {
    const { dateStr, timeStr } = parseFechaSimulada(fechaSimulada);
    return { dateStr, timeStr, dayKey: dayKeyOfDateStr(dateStr), isoWeek: isoWeekOfDateStr(dateStr), simulated: true };
  }
  const now = new Date();
  const dateStr = dateInTz(now, cfg.timezone);
  return {
    dateStr,
    timeStr: clockInTz(now, cfg.timezone),
    dayKey: dayKeyOfDateStr(dateStr),
    isoWeek: isoWeekOfDateStr(dateStr),
    simulated: false,
  };
}

