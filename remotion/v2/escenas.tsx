import type { FC, ReactNode } from 'react';
import { interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { AREA, T, TIPO, acentoDe } from './tokens';
import { Chip, Entrada, Panel } from './Marco';

export type EscenaId =
  | 'accesos_mfa'
  | 'phishing_correo'
  | 'red_mapa'
  | 'respaldo_restauracion'
  | 'servidor_estado'
  | 'escaneo_vulnerabilidades'
  | 'cta_cierre';

export type CapDatos = {
  escena: EscenaId;
  etiquetas: string[];
  chip: string | null;
  acento: 'orange' | 'cyan';
  cta?: string | null;
  sitio?: string;
};

/** Escenas del catalogo (debe coincidir con src/escenas-v2.mjs). */
export const ESCENAS_RENDER: EscenaId[] = [
  'accesos_mfa',
  'phishing_correo',
  'red_mapa',
  'respaldo_restauracion',
  'servidor_estado',
  'escaneo_vulnerabilidades',
  'cta_cierre',
];

const Caja: FC<{ children: ReactNode }> = ({ children }) => (
  <div
    style={{
      position: 'absolute',
      left: AREA.left,
      top: AREA.top,
      width: AREA.width,
      height: AREA.bottom - AREA.top,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      gap: 26,
    }}
  >
    {children}
  </div>
);

/** Etiqueta de 1 a 3 palabras: mono, mayusculas, sin punto final. */
const Etiqueta: FC<{ texto: string; color: string }> = ({ texto, color }) => (
  <div
    style={{
      display: 'inline-block',
      border: `1px solid ${color}66`,
      borderRadius: 999,
      padding: '10px 20px',
      color,
      ...TIPO.etiqueta,
      fontSize: 24,
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
    }}
  >
    {texto}
  </div>
);

const Pill: FC<{ texto: string; color: string; solido?: boolean }> = ({ texto, color, solido = false }) => (
  <div
    style={{
      minWidth: 120,
      textAlign: 'center',
      borderRadius: 8,
      padding: '8px 14px',
      border: `1px solid ${color}77`,
      backgroundColor: solido ? color : 'transparent',
      color: solido ? '#020A16' : color,
      ...TIPO.etiqueta,
      fontSize: 22,
      letterSpacing: '0.08em',
    }}
  >
    {texto}
  </div>
);

const Fila: FC<{ nombre: string; children: ReactNode }> = ({ nombre, children }) => (
  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 0', borderBottom: `1px solid ${T.panelBorder}` }}>
    <div style={{ fontFamily: TIPO.etiqueta.fontFamily, fontSize: 30, color: T.text, letterSpacing: '0.04em' }}>{nombre}</div>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>{children}</div>
  </div>
);

const Barra: FC<{ pct: number; color: string }> = ({ pct, color }) => (
  <div style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
    <div style={{ width: `${Math.max(2, Math.min(100, pct))}%`, height: '100%', backgroundColor: color }} />
  </div>
);

const Cabecera: FC<{ etiquetas: string[]; acento: string }> = ({ etiquetas, acento }) => (
  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
    {(etiquetas.length ? etiquetas : ['']).map((e, i) => (e ? <Etiqueta key={i} texto={e} color={i === 0 ? acento : T.support} /> : null))}
  </div>
);

/** 1. Panel de accesos con intentos fallidos y segundo factor que se activa. */
const AccesosMfa: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const usuarios = ['admin', 'contabilidad', 'operaciones', 'invitados'];
  const mfa = frame > fps * 3.2;
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, marginBottom: 8 }}>ACCESOS</div>
          {usuarios.map((u, i) => {
            const fallo = frame > fps * (0.7 + i * 0.4) && !mfa;
            return (
              <Fila key={u} nombre={u}>
                {fallo ? <Pill texto="FALLO" color={T.orange} /> : null}
                <Pill texto={mfa ? 'MFA' : i < 2 ? 'ABIERTO' : 'OK'} color={mfa ? T.cyan : i < 2 ? T.orange : T.support} solido={mfa} />
              </Fila>
            );
          })}
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 2. Correo de phishing inspeccionado: remitente y enlace externo marcados. */
const PhishingCorreo: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const marcado = frame > fps * 1.6;
  const veredicto = frame > fps * 3.0;
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, marginBottom: 18 }}>CORREO</div>
          <Fila nombre="de">
            <div style={{ fontFamily: TIPO.etiqueta.fontFamily, fontSize: 26, color: marcado ? T.orange : T.support }}>facturacion@dominio-externo</div>
          </Fila>
          <Fila nombre="enlace">
            <div
              style={{
                fontFamily: TIPO.etiqueta.fontFamily,
                fontSize: 26,
                color: marcado ? T.orange : T.support,
                borderBottom: marcado ? `2px solid ${T.orange}` : 'none',
                paddingBottom: 4,
              }}
            >
              http://pagos-verificar
            </div>
          </Fila>
          <Fila nombre="adjunto">
            <div style={{ fontFamily: TIPO.etiqueta.fontFamily, fontSize: 26, color: T.support }}>factura.zip</div>
          </Fila>
          <div style={{ marginTop: 26, display: 'flex', justifyContent: 'flex-end' }}>
            <Pill texto={veredicto ? 'ENLACE EXTERNO' : 'REVISANDO'} color={veredicto ? T.orange : T.support} solido={veredicto} />
          </div>
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 3. Mapa de red: internet, firewall y segmentos VLAN. */
const RedMapa: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const bloqueo = frame > fps * 2.6;
  const segmentos = [
    { nombre: 'OFICINA', color: T.cyan },
    { nombre: 'INVITADOS', color: bloqueo ? T.orange : T.support },
    { nombre: 'SERVIDORES', color: T.cyan },
  ];
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, marginBottom: 18 }}>RED</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div style={{ border: `1px solid ${T.panelBorder}`, borderRadius: 8, padding: '12px 26px', fontFamily: TIPO.etiqueta.fontFamily, fontSize: 26, color: T.support }}>
              INTERNET
            </div>
          </div>
          <div style={{ height: 34, width: 2, backgroundColor: T.panelBorder, margin: '0 auto' }} />
          <div style={{ display: 'flex', justifyContent: 'center' }}>
            <div
              style={{
                border: `1px solid ${T.cyan}77`,
                borderRadius: 10,
                padding: '14px 30px',
                fontFamily: TIPO.etiqueta.fontFamily,
                fontSize: 28,
                color: T.cyan,
              }}
            >
              FIREWALL
            </div>
          </div>
          <div style={{ height: 28, width: 2, backgroundColor: T.panelBorder, margin: '0 auto' }} />
          <div style={{ display: 'flex', gap: 16 }}>
            {segmentos.map((seg, i) => (
              <Entrada key={seg.nombre} delayFrames={10 + i * 6} style={{ flex: 1 }}>
                <div
                  style={{
                    border: `1px solid ${seg.color}55`,
                    borderRadius: 10,
                    padding: '16px 12px',
                    textAlign: 'center',
                    fontFamily: TIPO.etiqueta.fontFamily,
                    fontSize: 24,
                    color: seg.color,
                  }}
                >
                  {seg.nombre}
                  <div style={{ ...TIPO.etiqueta, fontSize: 20, color: T.support, marginTop: 8 }}>VLAN</div>
                </div>
              </Entrada>
            ))}
          </div>
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 4. Versiones V1 a V4 y restauracion en curso. */
const RespaldoRestauracion: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const versiones = ['V1', 'V2', 'V3', 'V4'];
  const elegida = frame > fps * 1.4 ? 2 : 3;
  const progreso = interpolate(frame, [fps * 1.8, fps * 4.2], [0, 100], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const listo = progreso >= 100;
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, marginBottom: 22 }}>VERSIONES</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {versiones.map((v, i) => (
              <div key={v} style={{ display: 'flex', alignItems: 'center', flex: i < versiones.length - 1 ? 1 : 0 }}>
                <div
                  style={{
                    minWidth: 86,
                    textAlign: 'center',
                    borderRadius: 10,
                    padding: '14px 0',
                    border: `1px solid ${i === elegida ? T.cyan : T.panelBorder}`,
                    backgroundColor: i === elegida ? `${T.cyan}22` : 'transparent',
                    fontFamily: TIPO.etiqueta.fontFamily,
                    fontSize: 30,
                    color: i === elegida ? T.cyan : T.support,
                  }}
                >
                  {v}
                </div>
                {i < versiones.length - 1 ? <div style={{ flex: 1, height: 2, backgroundColor: T.panelBorder }} /> : null}
              </div>
            ))}
          </div>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, margin: '30px 0 14px' }}>RESTAURACIÓN</div>
          <Barra pct={progreso} color={listo ? T.cyan : T.orange} />
          <div style={{ marginTop: 22, display: 'flex', justifyContent: 'flex-end' }}>
            <Pill texto={listo ? 'LISTO' : 'EN CURSO'} color={listo ? T.cyan : T.orange} solido={listo} />
          </div>
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 5. Estado de servidores y servicios con carga de disco. */
const ServidorEstado: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const servicios = [
    { nombre: 'ERP', estado: 'LENTO', color: T.orange, carga: 78 },
    { nombre: 'ARCHIVOS', estado: 'OK', color: T.cyan, carga: 44 },
    { nombre: 'CORREO', estado: frame > fps * 2.4 ? 'OK' : 'CAIDO', color: frame > fps * 2.4 ? T.cyan : T.orange, carga: frame > fps * 2.4 ? 32 : 91 },
  ];
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24, marginBottom: 8 }}>SERVICIOS</div>
          {servicios.map((s) => (
            <Fila key={s.nombre} nombre={s.nombre}>
              <div style={{ width: 150 }}>
                <Barra pct={s.carga} color={s.color} />
              </div>
              <Pill texto={s.estado} color={s.color} solido={s.estado === 'OK'} />
            </Fila>
          ))}
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 6. Escaneo y hallazgos ordenados por severidad. */
const EscaneoVulnerabilidades: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const barrido = interpolate(frame % (fps * 2), [0, fps * 2], [0, 100]);
  const hallazgos = [
    { nombre: 'puerto 3389 expuesto', sev: 'CRITICO', color: T.orange },
    { nombre: 'parche pendiente', sev: 'ALTO', color: T.orange },
    { nombre: 'sesion sin caducidad', sev: 'MEDIO', color: T.support },
    { nombre: 'registro sin revision', sev: 'BAJO', color: T.support },
  ];
  const ordenado = frame > fps * 2.6;
  return (
    <Caja>
      <Entrada>
        <Cabecera etiquetas={d.etiquetas} acento={acento} />
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 24 }}>HALLAZGOS</div>
            <div style={{ ...TIPO.etiqueta, color: acento, fontSize: 24 }}>{ordenado ? 'POR SEVERIDAD' : 'ESCANEANDO'}</div>
          </div>
          <Barra pct={ordenado ? 100 : barrido} color={ordenado ? T.cyan : acento} />
          <div style={{ marginTop: 18 }}>
            {hallazgos.map((h, i) => (
              <Fila key={h.nombre} nombre={h.nombre}>
                <Pill texto={h.sev} color={h.color} solido={i === 0 && ordenado} />
              </Fila>
            ))}
          </div>
        </Panel>
      </Entrada>
      {d.chip ? (
        <Entrada delayFrames={14}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 7. Cierre limpio: ficha de logo, boton cian y URL sobre navy con cuadricula. */
const CtaCierre: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe('cyan');
  return (
    <Caja>
      <Entrada>
        <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
          <svg width="82" height="82" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2 20 5v7c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V5l8-3Z" stroke={acento} strokeWidth="1.6" />
            <path d="m8.6 12.3 2.5 2.5 4.4-5.2" stroke={acento} strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div style={{ ...TIPO.etiqueta, color: T.support, fontSize: 26 }}>CYBERSHIELD TI</div>
        </div>
      </Entrada>
      <Entrada delayFrames={6}>
        <Panel style={{ borderColor: `${acento}55` }}>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            {(d.etiquetas.length ? d.etiquetas : ['diagnostico gratuito']).map((e, i) => (
              <Etiqueta key={i} texto={e} color={acento} />
            ))}
          </div>
          <div
            style={{
              marginTop: 26,
              backgroundColor: T.cyan,
              color: '#020A16',
              borderRadius: 999,
              padding: '30px 34px',
              textAlign: 'center',
              fontFamily: 'Space Grotesk, sans-serif',
              fontWeight: 700,
              fontSize: 42,
              lineHeight: 1.08,
            }}
          >
            {d.cta ?? 'Agenda tu diagnóstico gratuito'}
          </div>
          <div style={{ ...TIPO.etiqueta, color: T.support, textAlign: 'center', marginTop: 22, fontSize: 24 }}>{d.sitio ?? 'cybershieldti.net'}</div>
        </Panel>
      </Entrada>
    </Caja>
  );
};

export const ESCENAS: Record<EscenaId, FC<{ d: CapDatos }>> = {
  accesos_mfa: AccesosMfa,
  phishing_correo: PhishingCorreo,
  red_mapa: RedMapa,
  respaldo_restauracion: RespaldoRestauracion,
  servidor_estado: ServidorEstado,
  escaneo_vulnerabilidades: EscaneoVulnerabilidades,
  cta_cierre: CtaCierre,
};

