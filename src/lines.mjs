import { NETWORK_STATUS } from './state.mjs';

export function providerName(info) {
  if (info?.provider === 'zernio') return 'Zernio';
  if (info?.provider === 'buffer') return 'Buffer';
  return null;
}

/** Linea de Telegram con el estado de una red. */
export function planLine(network, info) {
  if (!info) return `• ${network}: sin datos`;
  const time = info.plannedTime ?? '?';
  const provider = providerName(info);
  switch (info.status) {
    case NETWORK_STATUS.OMITIDO:
      return `• ${network}: OMITIDO (${info.reason ?? 'pasada la hora limite'})`;
    case NETWORK_STATUS.BORRADOR:
      return `• ${network}: BORRADOR en ${provider ?? 'el panel'} (hora ${time})`;
    case NETWORK_STATUS.PROGRAMADO:
      return `• ${network}: PROGRAMADO ${time}${provider ? ` (${provider})` : ''}${info.manual ? ' (manual)' : ''}`;
    case NETWORK_STATUS.PUBLICADO:
      return `• ${network}: PUBLICADO${info.postUrl ? ` ${info.postUrl}` : ''}`;
    case NETWORK_STATUS.NO_SUBIDO:
      return `• ${network}: ${time} (sin subir)`;
    case NETWORK_STATUS.ERROR:
      return `• ${network}: ERROR ${info.error ?? ''}`.trimEnd();
    case NETWORK_STATUS.DESCARTADO:
      return `• ${network}: DESCARTADO`;
    default:
      return `• ${network}: ${info.status}`;
  }
}

export function reportLines(report, dryRun) {
  if (!report) return [];
  const lines = [];
  if (report.warnings?.length) lines.push('', 'Avisos:', ...report.warnings.map((w) => `• ${w}`));
  if (report.errors?.length) lines.push('', 'Errores:', ...report.errors.map((e) => `• ${e}`));
  if (report.limits?.length) lines.push('', 'Límite o cobro del plan gratuito; me detuve:', ...report.limits.map((l) => `• ${l}`));
  if (dryRun) lines.push('', '[dry-run] sin llamadas a Buffer ni Zernio.');
  return lines;
}
