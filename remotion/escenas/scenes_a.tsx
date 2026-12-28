import type { FC } from 'react';
import { AbsoluteFill } from 'remotion';
import { Bar, C, Cursor, FONT_MONO, FONT_SANS, Glass, IconCheck, IconFile, IconLock, IconMail, IconShield, IconX, Pill, SceneBackground, easeInOut, rgba, seg, toneColor } from './kit';
import type { SceneProps } from './types';

/** ransomware_lock: carpeta que se cifra archivo por archivo, bloqueo y desenlace. */
export const RansomwareLock: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const lockAt = easeInOut(seg(p, 0.5, 0.68));
  const restore = seg(p, 0.3, 0.92);
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · RANSOMWARE' : 'AMENAZA AISLADA'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={100} y={400} w={880} h={560} title="CARPETA · DOCUMENTOS" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 18, padding: 26 }}>
          {Array.from({ length: 12 }, (_, i) => {
            const t = threat ? seg(p, 0.08 + i * 0.028, 0.15 + i * 0.028) : 1 - seg(p, 0.28 + (11 - i) * 0.035, 0.44 + (11 - i) * 0.035);
            const enc = t > 0.5;
            const tl = enc ? C.red : col;
            return (
              <div key={i} style={{ height: 108, borderRadius: 16, border: `1.5px solid ${rgba(tl, 0.45)}`, background: rgba(tl, enc ? 0.14 : 0.06), display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, transform: `scale(${t > 0 && t < 1 ? 1.07 : 1})`, boxShadow: enc ? `0 0 22px ${rgba(C.red, 0.25)}` : 'none' }}>
                {enc ? <IconLock color={C.red} size={36} /> : <IconFile color={col} size={36} />}
                <span style={{ fontFamily: FONT_MONO, fontSize: 15, letterSpacing: 1, color: rgba(tl, 0.85) }}>{`DOC_${String(i + 1).padStart(2, '0')}`}</span>
              </div>
            );
          })}
        </div>
      </Glass>

      {threat ? (
        <div style={{ position: 'absolute', left: 100, top: 400, width: 880, height: 560, opacity: lockAt, transform: `scale(${0.88 + 0.12 * lockAt})` }}>
          <div style={{ position: 'absolute', inset: 0, borderRadius: 28, background: 'rgba(3,0,1,0.88)', border: `1.5px solid ${rgba(C.red, 0.6)}`, boxShadow: `0 0 90px ${rgba(C.red, 0.32)}` }} />
          <div style={{ position: 'relative', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22 }}>
            <IconLock color={C.red} size={120} />
            <div style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 60, letterSpacing: -1.5, color: '#fff' }}>Archivos cifrados</div>
            <div style={{ fontFamily: FONT_MONO, fontSize: 23, letterSpacing: 4, color: C.amber }}>TIEMPO RESTANTE</div>
            <div style={{ width: 440, height: 16, borderRadius: 10, background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
              <div style={{ width: `${(1 - seg(p, 0.55, 0.97)) * 100}%`, height: '100%', background: `linear-gradient(90deg, ${C.amber}, ${C.red})` }} />
            </div>
          </div>
        </div>
      ) : (
        <div style={{ position: 'absolute', left: 100, top: 1000, width: 880, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22, opacity: seg(p, 0.4, 0.66) }}>
          <IconShield color={C.green} size={150} />
          <div style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 54, color: '#fff', letterSpacing: -1 }}>Amenaza aislada</div>
          <Bar p={restore} color={C.green} h={18} w={640} label="RESTAURACIÓN VERIFICADA" />
        </div>
      )}
    </AbsoluteFill>
  );
};

/** phishing_email: correo falso en la bandeja, zoom al remitente y al enlace, cursor que duda y bloqueo. */
export const PhishingEmail: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const zoom = easeInOut(seg(p, 0.2, 0.48));
  const doubts = Math.sin(p * 46) * 1.4 * (seg(p, 0.45, 0.6) * (1 - seg(p, 0.64, 0.72)));
  const click = p > 0.68 ? seg(p, 0.68, 0.78) : 0;
  const verdict = seg(p, 0.8, 0.95);
  const rows = [
    { from: 'avisos@correo-ejemplo.net', subject: 'Actualización de tu cuenta', hot: false },
    { from: 'cuentas@correo-ejemplo.net', subject: 'Verifica tu acceso hoy', hot: true },
    { from: 'soporte@servicio-ejemplo.net', subject: 'Reporte mensual', hot: false },
    { from: 'facturacion@proveedor-ejemplo.net', subject: 'Factura adjunta', hot: false },
  ];
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · PHISHING' : 'CORREO BLOQUEADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={80} y={400} w={920} h={820} title="BANDEJA DE ENTRADA" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)} style={{ opacity: 1 - zoom * 0.55, transform: `scale(${1 - zoom * 0.08})`, transformOrigin: '50% 30%' }}>
        <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {rows.map((r, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 18, padding: '20px 22px', borderRadius: 18, border: `1.5px solid ${rgba(r.hot ? C.amber : C.muted, r.hot ? 0.55 : 0.2)}`, background: r.hot ? rgba(C.amber, 0.1) : 'rgba(255,255,255,0.03)', transform: `scale(${r.hot ? 1 + zoom * 0.05 : 1})`, boxShadow: r.hot ? `0 0 26px ${rgba(C.amber, 0.18)}` : 'none' }}>
              <IconMail color={r.hot ? C.amber : C.muted} size={38} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontFamily: FONT_MONO, fontSize: 21, color: r.hot ? C.amber : C.muted }}>{r.from}</span>
                <span style={{ fontFamily: FONT_SANS, fontWeight: 700, fontSize: 30, color: r.hot ? '#fff' : rgba(C.text, 0.75) }}>{r.subject}</span>
              </div>
            </div>
          ))}
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 90, top: 380, width: 900, opacity: seg(p, 0.3, 0.48), transform: `scale(${0.9 + 0.1 * seg(p, 0.3, 0.5)})` }}>
        <Glass x={0} y={0} w={900} h={640} title="CORREO · DETALLE" tone={threat ? 'threat' : 'resolved'}>
          <div style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 18px', borderRadius: 16, border: `1.5px solid ${rgba(C.amber, 0.6)}`, background: rgba(C.amber, 0.1) }}>
              <span style={{ width: 12, height: 12, borderRadius: 6, background: C.amber }} />
              <span style={{ fontFamily: FONT_MONO, fontSize: 25, color: C.amber }}>cuentas@correo-ejemplo.net</span>
            </div>
            <div style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 46, color: '#fff', letterSpacing: -1 }}>Tu cuenta se bloqueará</div>
            <div style={{ fontFamily: FONT_SANS, fontSize: 28, color: C.muted }}>Confirma tus datos en el siguiente enlace:</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '18px 20px', borderRadius: 16, border: `1.5px solid ${rgba(C.red, 0.6)}`, background: rgba(C.red, 0.1), boxShadow: `0 0 26px ${rgba(C.red, 0.18)}` }}>
              <span style={{ fontFamily: FONT_MONO, fontSize: 26, color: C.red, textDecoration: 'underline' }}>portal-verificacion.ejemplo</span>
            </div>
            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 16 }}>
              {verdict > 0 ? (
                threat ? (
                  <>
                    <IconX color={C.red} size={54} />
                    <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 34, color: C.red, opacity: verdict }}>Enlace sospechoso</span>
                  </>
                ) : (
                  <>
                    <IconShield color={C.green} size={58} />
                    <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 34, color: C.green, opacity: verdict }}>Reportado y bloqueado</span>
                  </>
                )
              ) : (
                <span style={{ fontFamily: FONT_MONO, fontSize: 20, letterSpacing: 2, color: C.muted }}>REMITENTE NO VERIFICADO</span>
              )}
            </div>
          </div>
        </Glass>
      </div>

      <Cursor x={640 + doubts * 40 + zoom * 40} y={960 + doubts * 10} click={click} opacity={seg(p, 0.4, 0.5)} color={threat ? C.amber : C.cyan} />
    </AbsoluteFill>
  );
};

/** password_breach: intentos masivos que fallan contra la verificacion en dos pasos. */
export const PasswordBreach: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const twoFa = easeInOut(seg(p, 0.38, 0.58));
  const ok = seg(p, 0.62, 0.84);
  const attempts = 9;
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · ACCESOS' : 'ACCESO BLOQUEADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={100} y={400} w={520} h={430} title="INICIO DE SESIÓN" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ padding: 26, display: 'flex', flexDirection: 'column', gap: 20 }}>
          {[0, 1].map((r) => (
            <div key={r} style={{ height: 64, borderRadius: 14, border: `1.5px solid ${rgba(C.muted, 0.35)}`, background: 'rgba(255,255,255,0.04)', display: 'flex', alignItems: 'center', padding: '0 18px', gap: 8 }}>
              {r === 0 ? <span style={{ fontFamily: FONT_MONO, fontSize: 22, color: C.muted }}>usuario@empresa-ejemplo.mx</span> : Array.from({ length: 9 }, (_, i) => <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: rgba(C.muted, 0.8) }} />)}
            </div>
          ))}
          <div style={{ fontFamily: FONT_MONO, fontSize: 22, letterSpacing: 2, color: C.muted }}>CONTRASEÑA</div>
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 660, top: 400, width: 330, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {Array.from({ length: attempts }, (_, i) => {
          const t = seg(p, 0.06 + i * 0.055, 0.1 + i * 0.055);
          return (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 12, border: `1px solid ${rgba(C.red, 0.35)}`, background: rgba(C.red, 0.08), opacity: t, transform: `translateX(${(1 - t) * 30}px) scale(${t > 0.6 && t < 0.9 ? 1.04 : 1})` }}>
              <IconX color={C.red} size={26} />
              <span style={{ fontFamily: FONT_MONO, fontSize: 19, color: C.red }}>INTENTO FALLIDO</span>
            </div>
          );
        })}
      </div>

      <div style={{ position: 'absolute', left: 100, top: 880, width: 880, opacity: twoFa, transform: `translateY(${(1 - twoFa) * 30}px)` }}>
        <Glass x={0} y={0} w={880} h={380} title="VERIFICACIÓN EN DOS PASOS" tone="resolved">
          <div style={{ padding: 30, display: 'flex', flexDirection: 'column', gap: 24, alignItems: 'center' }}>
            <div style={{ display: 'flex', gap: 14 }}>
              {Array.from({ length: 6 }, (_, i) => {
                const filled = seg(p, 0.44 + i * 0.035, 0.48 + i * 0.035) > 0.5;
                return (
                  <div key={i} style={{ width: 72, height: 88, borderRadius: 14, border: `1.5px solid ${rgba(C.green, filled ? 0.75 : 0.3)}`, background: rgba(C.green, filled ? 0.16 : 0.05), display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span style={{ fontFamily: FONT_MONO, fontSize: 38, color: C.green }}>{filled ? '•' : ''}</span>
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <IconShield color={C.green} size={64} />
              <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 36, color: C.green, opacity: ok }}>Los intentos no pasaron</span>
            </div>
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/** backup_restore: linea de versiones y restauracion con barra de progreso. */
export const BackupRestore: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const nodes = ['V1', 'V2', 'V3', 'V4'];
  const progress = threat ? seg(p, 0.2, 0.42) * 0.35 : seg(p, 0.3, 0.9);
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · SIN COPIA' : 'RESPALDO VERIFICADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <Glass x={90} y={400} w={900} h={470} title="VERSIONES DEL RESPALDO" tone={threat ? 'threat' : 'resolved'} appear={seg(p, 0.02, 0.2)}>
        <div style={{ padding: '54px 44px', display: 'flex', flexDirection: 'column', gap: 46 }}>
          <div style={{ position: 'relative', height: 10, borderRadius: 5, background: 'rgba(255,255,255,0.1)' }}>
            <div style={{ position: 'absolute', left: 0, top: 0, height: 10, borderRadius: 5, width: `${(threat ? 0.55 : 1) * 100}%`, background: `linear-gradient(90deg, ${rgba(col, 0.5)}, ${col})` }} />
            {nodes.map((n, i) => {
              const bad = threat && i === 2;
              const x = (i / (nodes.length - 1)) * 100;
              return (
                <div key={n} style={{ position: 'absolute', left: `${x}%`, top: -30, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 70, height: 70, borderRadius: 35, background: rgba(bad ? C.red : col, 0.16), border: `2px solid ${bad ? C.red : col}`, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 26px ${rgba(bad ? C.red : col, 0.35)}` }}>
                    {bad ? <IconX color={C.red} size={38} /> : <IconCheck color={col} size={38} />}
                  </div>
                  <span style={{ fontFamily: FONT_MONO, fontSize: 24, color: bad ? C.red : col }}>{n}</span>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 70, fontFamily: FONT_MONO, fontSize: 22, letterSpacing: 2, color: C.muted }}>{threat ? 'COPIA SIN VERIFICAR' : 'COPIA FUERA DE SITIO · LISTA'}</div>
        </div>
      </Glass>

      <div style={{ position: 'absolute', left: 90, top: 930, width: 900, opacity: seg(p, 0.2, 0.32) }}>
        <Glass x={0} y={0} w={900} h={360} title="RESTAURACIÓN" tone={threat ? 'threat' : 'resolved'}>
          <div style={{ padding: 36, display: 'flex', flexDirection: 'column', gap: 26 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              {threat ? <IconX color={C.red} size={52} /> : <IconFile color={C.green} size={52} />}
              <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 36, color: '#fff' }}>{threat ? 'Restauración detenida' : 'Archivos recuperados'}</span>
            </div>
            <Bar p={progress} color={threat ? C.red : C.green} h={20} w="100%" label={threat ? 'SIN RESPUESTA' : 'RESTAURACIÓN VERIFICADA'} />
          </div>
        </Glass>
      </div>
    </AbsoluteFill>
  );
};

/** network_map: topologia con trafico, un nodo que se pone rojo y se aisla. */
export const NetworkMap: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const cx = 540;
  const cy = 1080;
  const sats = [
    { name: 'EQUIPOS', a: -120, r: 330 },
    { name: 'SERVIDORES', a: -30, r: 360 },
    { name: 'INVITADOS', a: 40, r: 330 },
    { name: 'SEDE 2', a: 140, r: 360 },
    { name: 'RESPALDO', a: 215, r: 320 },
  ];
  const badIdx = 1;
  const compromised = threat ? seg(p, 0.34, 0.5) : 0;
  const isolated = !threat ? seg(p, 0.25, 0.5) : 0;
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · RED' : 'NODO AISLADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <svg width={1080} height={1920} style={{ position: 'absolute', inset: 0 }} viewBox="0 0 1080 1920">
        {sats.map((s, i) => {
          const rad = (s.a * Math.PI) / 180;
          const x = cx + Math.cos(rad) * s.r;
          const y = cy + Math.sin(rad) * s.r * 0.82;
          const bad = i === badIdx && compromised > 0.3;
          const cut = i === badIdx && isolated > 0.4;
          const lineCol = bad ? C.red : cut ? C.muted : col;
          return (
            <g key={i}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke={rgba(lineCol, cut ? 0.25 : 0.4)} strokeWidth={3} strokeDasharray={cut ? '10 12' : undefined} />
              {[0, 1, 2].map((k) => {
                const t = (p * 1.6 + k / 3 + i * 0.17) % 1;
                return <circle key={k} cx={540 + (x - 540) * t} cy={cy + (y - cy) * t} r={7} fill={bad ? C.red : col} opacity={cut ? 0 : 0.85} />;
              })}
              <circle cx={x} cy={y} r={58} fill={rgba(bad ? C.red : cut ? C.muted : col, 0.14)} stroke={bad ? C.red : cut ? C.muted : col} strokeWidth={2.5} />
              {bad ? <circle cx={x} cy={y} r={58 + ((p * 3) % 1) * 60} fill="none" stroke={rgba(C.red, 0.5 * (1 - ((p * 3) % 1)))} strokeWidth={3} /> : null}
              <text x={x} y={y + 96} textAnchor="middle" fill={bad ? C.red : cut ? C.muted : col} style={{ fontFamily: FONT_MONO, fontSize: 22, letterSpacing: 2 }}>{s.name}</text>
            </g>
          );
        })}
        <circle cx={cx} cy={cy} r={80} fill={rgba(col, 0.16)} stroke={col} strokeWidth={3} />
        <text x={cx} y={cy + 9} textAnchor="middle" fill="#fff" style={{ fontFamily: FONT_MONO, fontSize: 24, letterSpacing: 2 }}>RED</text>
      </svg>

      <div style={{ position: 'absolute', left: 90, bottom: 470 }}>
        <Pill text={threat ? 'NODO COMPROMETIDO' : 'TRÁFICO LIMPIO'} color={threat ? C.red : C.green} appear={seg(p, 0.45, 0.7)} />
      </div>
    </AbsoluteFill>
  );
};

/** wifi_intruder: radar de dispositivos con uno desconocido que se expulsa. */
export const WifiIntruder: FC<SceneProps> = ({ p, mode }) => {
  const threat = mode === 'threat';
  const col = threat ? C.red : C.green;
  const cx = 540;
  const cy = 1010;
  const rad = 300;
  const known = [
    { a: -140, r: 120 }, { a: -40, r: 190 }, { a: 30, r: 100 }, { a: 95, r: 210 }, { a: 170, r: 150 },
  ];
  const appear = seg(p, 0.22, 0.42);
  const out = !threat ? seg(p, 0.45, 0.85) : 0;
  const unknownA = 250;
  const unknownR = 150 + (520 - 150) * out;
  const ux = cx + Math.cos((unknownA * Math.PI) / 180) * unknownR;
  const uy = cy + Math.sin((unknownA * Math.PI) / 180) * unknownR * 0.9;
  return (
    <AbsoluteFill>
      <SceneBackground tone={mode} p={p} color={col} />
      <Pill text={threat ? 'AMENAZA · WI-FI' : 'DISPOSITIVO EXPULSADO'} color={col} appear={seg(p, 0, 0.16)} style={{ position: 'absolute', top: 300, left: 90 }} />

      <div style={{ position: 'absolute', left: cx - rad, top: cy - rad, width: rad * 2, height: rad * 2, borderRadius: '50%', overflow: 'hidden', border: `1.5px solid ${rgba(col, 0.35)}`, background: 'radial-gradient(circle at 50% 50%, rgba(0,30,34,0.55), rgba(0,0,1,0.85))' }}>
        <div style={{ position: 'absolute', inset: 0, background: `conic-gradient(from ${p * 360}deg, ${rgba(col, 0.45)} 0deg, transparent 52deg, transparent 360deg)`, opacity: 0.55 }} />
        {[0.33, 0.66].map((f) => (
          <div key={f} style={{ position: 'absolute', left: rad - rad * f, top: rad - rad * f, width: rad * 2 * f, height: rad * 2 * f, borderRadius: '50%', border: `1px solid ${rgba(col, 0.22)}` }} />
        ))}
      </div>

      {known.map((k, i) => {
        const x = cx + Math.cos((k.a * Math.PI) / 180) * k.r;
        const y = cy + Math.sin((k.a * Math.PI) / 180) * k.r * 0.9;
        return <div key={i} style={{ position: 'absolute', left: x - 9, top: y - 9, width: 18, height: 18, borderRadius: 9, background: C.cyan, boxShadow: `0 0 14px ${C.cyan}` }} />;
      })}

      {appear > 0 ? (
        <>
          <div style={{ position: 'absolute', left: ux - 12, top: uy - 12, width: 24, height: 24, borderRadius: 12, background: C.red, opacity: appear * (1 - out), boxShadow: `0 0 22px ${C.red}` }} />
          <div style={{ position: 'absolute', left: ux - 12 - ((p * 3) % 1) * 40, top: uy - 12 - ((p * 3) % 1) * 40, width: 24 + ((p * 3) % 1) * 80, height: 24 + ((p * 3) % 1) * 80, borderRadius: '50%', border: `2px solid ${rgba(C.red, 0.5 * (1 - ((p * 3) % 1)))}`, opacity: appear * (1 - out) }} />
          <div style={{ position: 'absolute', left: ux + 26, top: uy - 16, fontFamily: FONT_MONO, fontSize: 22, color: C.red, opacity: appear * (1 - out), letterSpacing: 2 }}>DESCONOCIDO</div>
        </>
      ) : null}

      {!threat ? (
        <div style={{ position: 'absolute', left: cx - 130, top: cy + rad + 60, width: 260, display: 'flex', justifyContent: 'center', opacity: seg(p, 0.55, 0.8) }}>
          <Pill text="FUERA DE LA RED" color={C.green} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};






