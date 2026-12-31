import test from 'node:test';
import assert from 'node:assert/strict';
import { cadenciaRecordatorios, planAviso, ventanaPublicacion } from '../src/schedule.mjs';
import { buildPendingItems } from '../src/inventory.mjs';
import { remindPending } from '../src/pendientes.mjs';
import { NETWORK_STATUS, VIDEO_STATUS, emptyNetworks } from '../src/state.mjs';

const cfg = {
  timezone: 'America/Mexico_City',
  publish_time: '11:30',
  publish_delay_minutes: 10,
  calendar: { tue: {}, wed: {}, thu: {}, fri: {}, sat: {} },
  video: { width: 1080, height: 1920 },
  pendientes: {
    ventana_publicacion: '11:00-12:00',
    aviso_previo: '10:00',
    max_recordatorios: 3,
    intervalo_recordatorio_min: 120,
    reprogramar_al_agotar: true,
    quiet_from: '21:00',
    quiet_to: '07:30',
    overdue_minutes: 15,
  },
};

const hhmm = (h, m = 0) => h * 60 + m;

test('la ventana de publicacion es 11:00 a 12:00 y la cadencia es 3 avisos cada 2 h', () => {
  assert.deepEqual(ventanaPublicacion(cfg), { desde: hhmm(11), hasta: hhmm(12) });
  assert.deepEqual(cadenciaRecordatorios(cfg), { maximo: 3, intervaloMin: 120, reprogramarAlAgotar: true });
});

test('antes de las 10:00 no se avisa nada (nada de alertas de madrugada)', () => {
  for (const m of [hhmm(6), hhmm(7, 15)]) assert.equal(planAviso({ cfg, nowMinutes: m, ciclo: {} }), 'silencio', `a las ${m}`);
  for (const m of [hhmm(8), hhmm(9, 59)]) assert.equal(planAviso({ cfg, nowMinutes: m, ciclo: {} }), 'espera', `a las ${m}`);
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(23), ciclo: {} }), 'silencio');
});

test('a las 10:00 hay un solo aviso previo y dentro de la ventana no se recuerda', () => {
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(10), ciclo: {} }), 'aviso_previo');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(10, 30), ciclo: { avisoPrevio: true } }), 'espera');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(11), ciclo: { avisoPrevio: true } }), 'ventana');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(11, 59), ciclo: { avisoPrevio: true } }), 'ventana');
});

test('tras cerrar la ventana: 3 recordatorios cada 2 h y luego se reprograma', () => {
  const ciclo = { avisoPrevio: true, avisos: 0, ultimoAvisoMin: null };
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(12), ciclo }), 'recordatorio');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(13), ciclo: { ...ciclo, avisos: 1, ultimoAvisoMin: hhmm(12) } }), 'espera');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(14), ciclo: { ...ciclo, avisos: 1, ultimoAvisoMin: hhmm(12) } }), 'recordatorio');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(16), ciclo: { ...ciclo, avisos: 2, ultimoAvisoMin: hhmm(14) } }), 'recordatorio');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(17), ciclo: { ...ciclo, avisos: 3, ultimoAvisoMin: hhmm(16) } }), 'espera');
  assert.equal(planAviso({ cfg, nowMinutes: hhmm(18), ciclo: { ...ciclo, avisos: 3, ultimoAvisoMin: hhmm(16) } }), 'reprogramar');
});

function estadoConVideo({ status, plannedAt }) {
  const networks = emptyNetworks();
  for (const net of Object.keys(networks)) {
    networks[net] = { status: NETWORK_STATUS.NO_SUBIDO, plannedAt, plannedDate: '2026-12-29', plannedTime: '11:30', moved: false };
  }
  return {
    days: {
      '2026-12-29': {
        videos: {
          '1': { index: 1, status, title: 'Video de ayer', series: 'Alerta', pillar: 'Seguridad', networks, meta: {} },
        },
      },
    },
  };
}

test('lo ya autorizado o publicado deja de ser pendiente (sin avisos de mas)', () => {
  const ahora = Date.parse('2026-12-30T16:00:00Z');
  const futuro = new Date(Date.parse('2026-12-30T16:30:00Z')).toISOString();
  const autorizado = buildPendingItems({ cfg, state: estadoConVideo({ status: VIDEO_STATUS.APROBADO, plannedAt: futuro }), now: { dateStr: '2026-12-30', ms: ahora } });
  assert.equal(autorizado.length, 0, 'autorizado con hora futura no es pendiente');

  const publicado = estadoConVideo({ status: VIDEO_STATUS.PUBLICADO, plannedAt: futuro });
  for (const net of Object.keys(publicado.days['2026-12-29'].videos['1'].networks)) {
    publicado.days['2026-12-29'].videos['1'].networks[net] = { status: NETWORK_STATUS.PUBLICADO };
  }
  assert.equal(buildPendingItems({ cfg, state: publicado, now: { dateStr: '2026-12-30', ms: ahora } }).length, 0);

  const vencido = new Date(ahora - 40 * 60000).toISOString();
  const noSalio = buildPendingItems({ cfg, state: estadoConVideo({ status: VIDEO_STATUS.APROBADO, plannedAt: vencido }), now: { dateStr: '2026-12-30', ms: ahora } });
  assert.equal(noSalio.length, 1, 'programado que no salio si es pendiente');
});

function ctxDe(minutes, state) {
  return {
    cfg,
    state,
    now: { dateStr: '2026-12-30', minutes, timeStr: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, simulated: true },
    chatId: '1',
    dryRun: true,
    save: () => undefined,
  };
}

test('ciclo completo del dia: aviso previo, silencio en la ventana, 3 recordatorios y reprogramacion', async () => {
  const state = estadoConVideo({ status: VIDEO_STATUS.GENERADO, plannedAt: null });
  state.pendingReminders = {};

  assert.equal((await remindPending(ctxDe(hhmm(8), state))).alerted, 0, 'a las 08:00 no se avisa');

  const r1 = await remindPending(ctxDe(hhmm(10), state));
  assert.equal(r1.alerted, 1);
  assert.equal(state.pendingReminders.avisoPrevio['2026-12-29#1'], true);

  const r2 = await remindPending(ctxDe(hhmm(11, 20), state));
  assert.equal(r2.alerted, 0);
  assert.equal(r2.ventana, true, 'dentro de la ventana solo hay botones, no recordatorios');

  assert.equal((await remindPending(ctxDe(hhmm(12), state))).alerted, 1);
  assert.equal(state.pendingReminders.counts['2026-12-29#1'], 1);

  assert.equal((await remindPending(ctxDe(hhmm(13), state))).alerted, 0, 'a 1 h del aviso no se repite');
  assert.equal((await remindPending(ctxDe(hhmm(14), state))).alerted, 1);
  assert.equal((await remindPending(ctxDe(hhmm(16), state))).alerted, 1);
  assert.equal(state.pendingReminders.counts['2026-12-29#1'], 3);

  const r7 = await remindPending(ctxDe(hhmm(18), state));
  assert.equal(r7.reprogramados, 1, 'a las 18:00 se agotaron los 3 avisos y pasa al dia siguiente');
  assert.equal(state.pendingReminders.counts['2026-12-29#1'], undefined, 'el contador se reinicia');
});

test('el mismo dia del video no se recuerda como pendiente mientras espera aprobacion', () => {
  const state = estadoConVideo({ status: VIDEO_STATUS.PENDIENTE_APROBACION, plannedAt: null });
  state.days['2026-12-30'] = state.days['2026-12-29'];
  delete state.days['2026-12-29'];
  const items = buildPendingItems({ cfg, state, now: { dateStr: '2026-12-30', ms: Date.parse('2026-12-30T17:00:00Z') } });
  assert.equal(items.length, 0);
});
