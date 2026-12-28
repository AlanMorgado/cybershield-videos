import { UserFacingError } from './errors.mjs';

function buildSpec(cfg, now, dayCfg, plan) {
  const series = cfg.series?.[plan.seriesId];
  if (!series) throw new UserFacingError(`config.yaml: la serie "${plan.seriesId}" no existe en series.`);
  return {
    dayKey: now.dayKey,
    label: dayCfg.label,
    seriesId: plan.seriesId,
    theme: series.theme,
    mood: series.mood ?? null,
    angle: series.angle,
    pillar: plan.pillar,
    pillarIndex: plan.pillarIndex ?? null,
    rotatesPillar: plan.pillarIndex !== null && plan.pillarIndex !== undefined,
  };
}

/**
 * Resuelve el video del dia segun config.calendar.
 * Devuelve null si el dia no esta en el calendario (descanso).
 * Si el dia ya tiene plan guardado en state.json, lo reutiliza (idempotencia).
 */
export function resolveDay(cfg, now, state) {
  const dayCfg = cfg.calendar?.[now.dayKey];
  if (!dayCfg) return null;

  const savedPlan = state?.days?.[now.dateStr]?.plan;
  if (savedPlan?.seriesId && savedPlan?.pillar) return buildSpec(cfg, now, dayCfg, savedPlan);

  const seriesIds = Array.isArray(dayCfg.series) ? dayCfg.series : [dayCfg.series];
  const seriesId = seriesIds.length > 1 ? seriesIds[now.isoWeek % 2 === 1 ? 0 : 1] : seriesIds[0];

  let pillar = dayCfg.pillar;
  let pillarIndex = null;
  if (pillar === 'rotate') {
    const list = cfg.pillars ?? [];
    if (!list.length) throw new UserFacingError('config.yaml: falta la lista pillars para el pilar rotativo.');
    pillarIndex = (state?.saturdayPillarIndex ?? 0) % list.length;
    pillar = list[pillarIndex];
  }
  return buildSpec(cfg, now, dayCfg, { seriesId, pillar, pillarIndex });
}

/** Plan a guardar en state.json para no volver a rotar el mismo dia. */
export function planOf(spec) {
  return { seriesId: spec.seriesId, pillar: spec.pillar, pillarIndex: spec.pillarIndex };
}

/** Avanza la rotacion del pilar solo cuando el video quedo generado. */
export function advancePillar(cfg, state, spec) {
  if (!spec.rotatesPillar) return;
  const list = cfg.pillars ?? [];
  if (!list.length) return;
  state.saturdayPillarIndex = ((spec.pillarIndex ?? 0) + 1) % list.length;
}
