import type { FC } from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';
import { Bar, C, FONT_MONO, FONT_SANS, Glass, IconCheck, IconCloud, IconFile, IconLock, IconServer, IconShield, IconX, Pill, SceneBackground, easeInOut, rgba, seg } from './kit';
import type { SceneProps } from './types';

/** cloud_move: archivos migrando a la nube con un escudo. */
export const CloudMove: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const cx = 540;
  const cy = 760;
  const starts = [
    { x: 180, y: 1180 }, { x: 900, y: 1240 }, { x: 240, y: 1460 }, { x: 840, y: 1500 }, { x: 540, y: 1600 },
  ];
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · ARCHIVOS SUELTOS' : 'MIGRACIÓN SEGURA'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <div style={{ position: 'absolute', left: cx - 150, top: cy - 110, width: 300, height: 220, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ position: 'absolute', inset: 0, borderRadius: 40, background: `radial-gradient(60% 60% at 50% 50%, ${rgba(col, 0.22)}, transparent 70%)`, border: `1.5px solid ${rgba(col, 0.4)}` }} />
        <IconCloud color={col} size={170} />
        <div style={{ position: 'absolute', right: 6, bottom: 14 }}>
          <IconShield color={threat ? C.red : C.green} size={70} ok={!threat} />
        </div>
      </div>

      {starts.map((s, i) => {
        const t = threat ? ((p * 0.35 + i * 0.2) % 1) * 0.35 : Math.min(1, seg(p, 0.08 + i * 0.12, 0.55 + i * 0.09));
        const x = s.x + (cx - s.x) * t;
        const y = s.y + (cy - s.y) * t - Math.sin(Math.PI * t) * 90;
        return (
          <div key={i} style={{ position: 'absolute', left: x - 34, top: y - 34, width: 68, height: 68, borderRadius: 16, border: `1.5px solid ${rgba(col, 0.55)}`, background: 'rgba(6,12,16,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: threat ? 0.55 + 0.3 * Math.sin(p * 9 + i) : 1 - t * 0.15, transform: `rotate(${(1 - t) * (i % 2 ? 14 : -14)}deg) scale(${0.85 + 0.25 * t})` }}>
            <IconFile color={col} size={36} />
          </div>
        );
      })}

      <div style={{ position: 'absolute', left: 90, top: 1250, width: 420 }}>
        <Glass x={0} y={0} w={420} h={180} title="COLA DE MIGRACIÓN" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.25, 0.45)}>
          <div style={{ padding: 24 }}>
            <Bar p={threat ? 0.25 : seg(p, 0.2, 0.9)} color={col} h={16} label={threat ? 'ARCHIVOS SUELTOS' : 'COPIA COMPLETA'} />
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/** remote_access: acceso remoto con verificacion en cada puerta (confianza cero). */
export const RemoteAccess: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const gates = [
    { x: 300, name: 'IDENTIDAD', at: 0.22 },
    { x: 540, name: 'EQUIPO', at: 0.44 },
    { x: 780, name: 'PERMISO', at: 0.66 },
  ];
  const tokenX = easeInOut(seg(p, 0.06, 0.86)) * 720 + 150;
  const tokenPos = threat ? Math.min(tokenX, 500) : tokenX;
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · ACCESO REMOTO' : 'CONFIANZA CERO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <div style={{ position: 'absolute', left: 0, top: 780, width: 1080, height: 420 }}>
        <div style={{ position: 'absolute', left: 130, right: 130, top: 196, height: 5, borderRadius: 3, background: `linear-gradient(90deg, ${rgba(col, 0.25)}, ${rgba(col, 0.6)})` }} />
        {gates.map((g) => {
          const reached = tokenPos >= g.x - 40;
          const passed = reached ? seg(p, g.at, g.at + 0.14) : 0;
          const open = !threat ? easeInOut(passed) : 0;
          const blocked = threat ? easeInOut(seg(p, g.at + 0.02, g.at + 0.2)) : 0;
          return (
            <div key={g.name} style={{ position: 'absolute', left: g.x - 20, top: 120, width: 40, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{ width: 40, height: 150, borderRadius: 16, background: rgba(col, 0.6), opacity: 1 - open * 0.85, transform: `scaleY(${1 - open * 0.8})`, transformOrigin: '50% 100%', boxShadow: `0 0 24px ${rgba(col, 0.45)}` }} />
              <div style={{ position: 'absolute', top: 52, opacity: 1 - open, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {threat && blocked > 0.3 ? <IconX color={C.red} size={44} /> : <IconLock color={col} size={44} open={open > 0.5} />}
              </div>
              <div style={{ position: 'absolute', top: 226, fontFamily: FONT_MONO, fontSize: 20, letterSpacing: 2, color: col, whiteSpace: 'nowrap' }}>{g.name}</div>
              <div style={{ position: 'absolute', top: 258, display: 'flex', opacity: passed > 0 ? 1 : 0 }}>
                {!threat ? <IconCheck color={C.green} size={34} /> : <span style={{ fontFamily: FONT_MONO, fontSize: 18, color: C.red }}>BLOQUEADO</span>}
              </div>
            </div>
          );
        })}
        <div style={{ position: 'absolute', left: tokenPos - 30, top: 164, width: 64, height: 64, borderRadius: 32, background: `radial-gradient(circle at 35% 30%, ${rgba(col, 0.9)}, ${rgba(col, 0.35)})`, border: `2px solid ${col}`, boxShadow: `0 0 30px ${rgba(col, 0.55)}` }} />
      </div>

      <div style={{ position: 'absolute', left: 90, top: 1300, width: 900 }}>
        <Glass x={0} y={0} w={900} h={200} title="VERIFICACIÓN POR PUERTA" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.1, 0.3)}>
          <div style={{ padding: 26, display: 'flex', alignItems: 'center', gap: 18 }}>
            {threat ? <IconX color={C.red} size={52} /> : <IconShield color={C.green} size={58} />}
            <span style={{ fontFamily: FONT_MONO, fontSize: 25, letterSpacing: 2, color: threat ? C.red : C.green }}>{threat ? 'ACCESO SIN VERIFICAR' : 'CADA PUERTA VERIFICADA'}</span>
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/** server_down: sistema que deja de responder, errores y metricas que caen. */
export const ServerDown: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const toasts = ['SIN RESPUESTA', 'ERROR DE CONEXIÓN', 'SERVICIO DETENIDO'];
  const graph = (i: number) => {
    const pts: string[] = [];
    for (let k = 0; k <= 20; k += 1) {
      const x = (k / 20) * 320;
      const base = threat ? 90 - Math.pow(k / 20, 1.7) * (55 + i * 12) : 30 + (k / 20) * (45 + i * 10);
      const y = Math.max(6, Math.min(112, base + Math.sin(k * 0.9 + i) * 6));
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · SISTEMA CAÍDO' : 'SISTEMA RECUPERADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={80} y={400} w={920} h={560} title="SISTEMA ERP" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20, padding: 26 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{ height: 210, borderRadius: 18, border: `1.5px solid ${rgba(col, 0.4)}`, background: rgba(col, 0.06), padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <IconServer color={col} size={34} />
                <span style={{ fontFamily: FONT_MONO, fontSize: 18, color: rgba(col, 0.85), letterSpacing: 1 }}>{`SERVICIO ${i + 1}`}</span>
              </div>
              <svg viewBox="0 0 320 120" width="100%" height="110" preserveAspectRatio="none">
                <polyline points={graph(i)} fill="none" stroke={col} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
            </div>
          ))}
        </div>
        <div style={{ padding: '0 30px', display: 'flex', gap: 16, alignItems: 'center' }}>
          {threat ? <IconX color={C.red} size={46} /> : <IconCheck color={C.green} size={46} />}
          <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 34, color: threat ? C.red : C.green }}>{threat ? 'Sin respuesta' : 'Operación estable'}</span>
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 120, top: 1020, width: 840, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {toasts.map((t, i) => {
          const a = threat ? seg(p, 0.25 + i * 0.14, 0.4 + i * 0.14) : seg(p, 0.45 + i * 0.1, 0.6 + i * 0.1);
          return (
            <div key={t} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '20px 24px', borderRadius: 18, border: `1.5px solid ${rgba(col, 0.55)}`, background: rgba(col, 0.1), opacity: a, transform: `translateX(${(1 - a) * 40}px)`, boxShadow: `0 0 26px ${rgba(col, 0.18)}` }}>
              {threat ? <IconX color={C.red} size={42} /> : <IconCheck color={C.green} size={42} />}
              <span style={{ fontFamily: FONT_MONO, fontSize: 25, letterSpacing: 2, color: col }}>{threat ? t : 'SERVICIO RESTABLECIDO'}</span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** monitoring_dashboard: panel con alertas que se resuelven. */
export const MonitoringDashboard: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const alerts = ['ACCESO INESPERADO', 'RESPALDO PENDIENTE', 'EQUIPO SIN REVISIÓN', 'CAMBIO SIN AUTORIZAR'];
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · SIN MONITOREO' : 'MONITOREO ACTIVO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={80} y={400} w={920} h={320} title="PANEL DE MONITOREO" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 16, padding: 24 }}>
          {[0, 1, 2, 3].map((i) => {
            const fixed = !threat && seg(p, 0.35 + i * 0.12, 0.5 + i * 0.12) > 0.5;
            const tl = fixed || !threat ? C.green : C.red;
            return (
              <div key={i} style={{ height: 150, borderRadius: 18, border: `1.5px solid ${rgba(tl, 0.5)}`, background: rgba(tl, 0.09), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
                {fixed || !threat ? <IconCheck color={C.green} size={44} /> : <IconX color={C.red} size={44} />}
                <span style={{ fontFamily: FONT_MONO, fontSize: 18, letterSpacing: 1, color: tl }}>{`NODO ${i + 1}`}</span>
              </div>
            );
          })}
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 80, top: 780, width: 920, display: 'flex', flexDirection: 'column', gap: 16 }}>
        {alerts.map((a, i) => {
          const inT = seg(p, 0.1 + i * 0.1, 0.24 + i * 0.1);
          const resolvedAt = !threat ? seg(p, 0.42 + i * 0.11, 0.56 + i * 0.11) : 0;
          const solved = resolvedAt > 0.5;
          const tl = solved || !threat ? C.green : i % 2 === 0 ? C.red : C.amber;
          return (
            <div key={a} style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '20px 24px', borderRadius: 18, border: `1.5px solid ${rgba(tl, 0.5)}`, background: rgba(tl, 0.09), opacity: inT * (threat ? 1 : 0.55 + 0.45 * resolvedAt), transform: `translateY(${(1 - inT) * 18}px)` }}>
              {solved ? <IconCheck color={C.green} size={42} /> : <span style={{ width: 22, height: 22, borderRadius: 11, background: tl, boxShadow: `0 0 16px ${tl}` }} />}
              <span style={{ fontFamily: FONT_MONO, fontSize: 24, letterSpacing: 2, color: tl }}>{a}</span>
              <span style={{ marginLeft: 'auto', fontFamily: FONT_MONO, fontSize: 19, letterSpacing: 2, color: solved ? C.green : rgba(tl, 0.85) }}>{solved ? 'RESUELTA' : threat ? 'ABIERTA' : 'EN REVISIÓN'}</span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** audit_checklist: diagnostico gratuito con checklist animado e informe con 3 riesgos de ejemplo. */
export const AuditChecklist: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.amber : C.green;
  const items = ['RED', 'ACCESOS', 'RESPALDOS', 'EQUIPOS', 'CONFIGURACIÓN'];
  const risks = ['Accesos sin revisar', 'Respaldo sin probar', 'Servidor sin actualizar'];
  const report = threat ? 0 : seg(p, 0.55, 0.78);
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · SIN DIAGNÓSTICO' : 'DIAGNÓSTICO GRATUITO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={90} y={400} w={900} h={520} title="REVISIÓN DE LA OPERACIÓN" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ padding: '26px 32px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {items.map((it, i) => {
            const tick = seg(p, 0.1 + i * 0.085, 0.2 + i * 0.085);
            const done = !threat && tick > 0.5;
            return (
              <div key={it} style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '16px 20px', borderRadius: 16, border: `1.5px solid ${rgba(done ? C.green : col, 0.45)}`, background: rgba(done ? C.green : col, 0.07) }}>
                {done ? <IconCheck color={C.green} size={40} /> : <IconX color={C.amber} size={40} />}
                <span style={{ fontFamily: FONT_MONO, fontSize: 26, letterSpacing: 2, color: done ? C.green : col }}>{it}</span>
                <span style={{ marginLeft: 'auto', fontFamily: FONT_MONO, fontSize: 19, letterSpacing: 2, color: rgba(done ? C.green : col, 0.8) }}>{done ? 'REVISADO' : 'PENDIENTE'}</span>
              </div>
            );
          })}
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 90, top: 960, width: 900, opacity: report, transform: `translateY(${(1 - report) * 34}px)` }}>
        <Glass x={0} y={0} w={900} h={400} title="INFORME · RIESGOS DE EJEMPLO" tone="resolved">
          <div style={{ padding: '24px 30px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {risks.map((r, i) => {
              const a = seg(p, 0.62 + i * 0.09, 0.74 + i * 0.09);
              return (
                <div key={r} style={{ display: 'flex', alignItems: 'center', gap: 18, opacity: a, transform: `translateX(${(1 - a) * 26}px)` }}>
                  <span style={{ width: 44, height: 44, borderRadius: 22, border: `2px solid ${C.gold}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT_MONO, fontSize: 24, color: C.gold }}>{i + 1}</span>
                  <span style={{ fontFamily: FONT_SANS, fontWeight: 700, fontSize: 34, color: '#fff' }}>{r}</span>
                </div>
              );
            })}
            <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 19, letterSpacing: 2, color: C.muted }}>EJEMPLO ILUSTRATIVO</div>
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/** cta_card: cierre con logo, diagnostico gratuito, sitio y lema. */
export const CtaCard: FC<SceneProps> = ({ p, ctx }) => {
  const enter = easeInOut(seg(p, 0, 0.35));
  const tag = seg(p, 0.28, 0.55);
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(80% 55% at 50% 12%, rgba(0,44,46,0.7) 0%, rgba(0,0,1,1) 72%)' }} />
      <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(46% 30% at 50% 42%, ${rgba(ctx.accent, 0.16 + 0.04 * Math.sin(p * 6.28))} 0%, transparent 70%)` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 400, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, opacity: enter, transform: `translateY(${(1 - enter) * 26}px)` }}>
        <Img src={staticFile(ctx.logoSrc)} style={{ height: 190, width: 'auto', objectFit: 'contain' }} />
        <div style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 56, color: C.text, letterSpacing: -1 }}>{ctx.brandName}</div>
        <div style={{ width: 160, height: 4, borderRadius: 2, background: `linear-gradient(90deg, ${ctx.accent}, ${ctx.accentAlt})` }} />
        <div style={{ marginTop: 18, fontFamily: FONT_MONO, fontSize: 27, letterSpacing: 6, color: ctx.accent, textTransform: 'uppercase' }}>Diagnóstico gratuito</div>
        <div style={{ marginTop: 8, padding: '26px 46px', borderRadius: 999, background: ctx.accent, color: '#001014', fontFamily: FONT_SANS, fontWeight: 800, fontSize: 48, lineHeight: 1.1, textAlign: 'center', boxShadow: `0 0 52px ${rgba(ctx.accent, 0.45)}`, maxWidth: 880 }}>{ctx.cta}</div>
        <div style={{ marginTop: 26, opacity: tag, transform: `translateY(${(1 - tag) * 14}px)`, fontFamily: FONT_SANS, fontWeight: 600, fontSize: 42, color: C.text, textAlign: 'center' }}>{ctx.tagline}</div>
        <div style={{ marginTop: 8, fontFamily: FONT_MONO, fontSize: 29, letterSpacing: 2, color: rgba(C.text, 0.65) }}>{ctx.site}</div>
      </div>
    </AbsoluteFill>
  );
};




