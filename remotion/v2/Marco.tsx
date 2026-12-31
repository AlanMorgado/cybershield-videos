import type { FC, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { AbsoluteFill, continueRender, delayRender, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { AREA, FONT_MONO, MOTION, T, TIPO } from './tokens';

/** Carga Space Grotesk y Space Mono vendorizadas (OFL) antes de capturar fotogramas. */
export const FuentesV2: FC = () => {
  const [handle] = useState(() => delayRender('fuentes v2'));
  useEffect(() => {
    const css = [
      "@font-face{font-family:'Space Grotesk';src:url(" + staticFile('work/fuentes/space-grotesk-700.woff2') + ") format('woff2');font-weight:700;font-style:normal;font-display:block;}",
      "@font-face{font-family:'Space Mono';src:url(" + staticFile('work/fuentes/space-mono-700.woff2') + ") format('woff2');font-weight:700;font-style:normal;font-display:block;}",
    ].join('\n');
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    Promise.all([document.fonts.load('700 92px "Space Grotesk"'), document.fonts.load('700 26px "Space Mono"')])
      .then(() => continueRender(handle))
      .catch(() => continueRender(handle));
  }, [handle]);
  return null;
};

/** Fondo base: #020A16 + cuadricula de 1 px cada 48 px al 3% de blanco, con parallax de 8 px. */
export const Fondo: FC<{ progreso: number; acento: string }> = ({ progreso, acento }) => {
  const { fps } = useVideoConfig();
  const frame = useCurrentFrame();
  const paralaje = (progreso - 0.5) * MOTION.parallax;
  const ciclo = (frame / fps / MOTION.scanCycleSeconds) % 1;
  const scanTop = interpolate(ciclo, [0, 1], [-MOTION.scanBand, 1920]);
  return (
    <AbsoluteFill style={{ backgroundColor: T.bg, overflow: 'hidden' }}>
      <AbsoluteFill
        style={{
          transform: `translateY(${paralaje.toFixed(2)}px)`,
          backgroundImage: `linear-gradient(${T.grid} 1px, transparent 1px), linear-gradient(90deg, ${T.grid} 1px, transparent 1px)`,
          backgroundSize: `${T.gridStep}px ${T.gridStep}px`,
          backgroundPosition: `0 ${(paralaje * 0.5).toFixed(2)}px`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: scanTop,
          width: '100%',
          height: MOTION.scanBand,
          background: `linear-gradient(180deg, transparent 0%, ${acento}14 45%, ${acento}22 50%, ${acento}14 55%, transparent 100%)`,
        }}
      />
    </AbsoluteFill>
  );
};

/** Entrada con opacidad 0 a 1 y desplazamiento de 24 px (resorte 180/22), escalonada. */
export const Entrada: FC<{ delayFrames?: number; children: ReactNode; style?: React.CSSProperties }> = ({ delayFrames = 0, children, style }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: frame - delayFrames, fps, config: MOTION.spring });
  const y = (1 - s) * MOTION.offsetY;
  return <div style={{ opacity: s, transform: `translateY(${y.toFixed(2)}px)`, ...style }}>{children}</div>;
};

/** Pastilla de etiqueta (mono, mayusculas, tracking 0.12em) con icono de escudo o alerta. */
export const Etiqueta: FC<{ texto: string; acento: string; icono?: 'escudo' | 'alerta' }> = ({ texto, acento, icono = 'escudo' }) => (
  <div
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 14,
      border: `1px solid ${acento}55`,
      borderRadius: 999,
      padding: '14px 26px',
      backgroundColor: 'rgba(11,22,33,0.9)',
      color: acento,
      ...TIPO.etiqueta,
    }}
  >
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {icono === 'escudo' ? (
        <path d="M12 2 20 5v7c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V5l8-3Z" stroke={acento} strokeWidth="1.8" />
      ) : (
        <>
          <path d="M12 3 2.5 20h19L12 3Z" stroke={acento} strokeWidth="1.8" />
          <path d="M12 10v4.5M12 17.2v.6" stroke={acento} strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}
    </svg>
    {texto}
  </div>
);

/** Chip de cifra: EJEMPLO DEL SITIO o SIMULACION (mono, dentro de la zona segura). */
export const Chip: FC<{ texto: string }> = ({ texto }) => (
  <div
    style={{
      display: 'inline-block',
      marginTop: 22,
      border: `1px dashed ${T.support}88`,
      borderRadius: 8,
      padding: '10px 18px',
      color: T.support,
      ...TIPO.etiqueta,
      fontSize: 22,
    }}
  >
    {texto}
  </div>
);

/** Titular de 2 lineas maximo: la ultima linea siempre va en el color de acento.
 *  Si una linea pasa de 16 caracteres, se encoge para no salir de la zona segura. */
export const Titular: FC<{ lineas: string[]; acento: string; escala?: number }> = ({ lineas, acento, escala = 1 }) => {
  const recorte = lineas.slice(0, 2);
  const largo = Math.max(...recorte.map((l) => l.length), 1);
  const ajuste = largo > 16 ? Math.max(0.72, 16 / largo) : 1;
  return (
    <div style={{ ...TIPO.titular, fontSize: TIPO.titular.fontSize * escala * ajuste, color: T.text, overflowWrap: 'anywhere' }}>
      {recorte.map((linea, i) => (
        <div key={i} style={{ color: i === recorte.length - 1 ? acento : T.text }}>
          {linea}
        </div>
      ))}
    </div>
  );
};

/** Divisor fino entre bloques. */
export const Divisor: FC<{ acento?: string }> = ({ acento }) => (
  <div style={{ height: 1, width: '100%', backgroundColor: acento ? `${acento}55` : 'rgba(255,255,255,0.10)' }} />
);

/** Pie: marca y sitio, siempre dentro de la zona segura. */
export const Pie: FC<{ sitio: string }> = ({ sitio }) => (
  <div
    style={{
      position: 'absolute',
      left: AREA.left,
      bottom: MOTION.offsetY + 24,
      color: T.support,
      ...TIPO.etiqueta,
      fontSize: 22,
      letterSpacing: '0.1em',
    }}
  >
    {sitio}
  </div>
);

export const Panel: FC<{ children: ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div
    style={{
      backgroundColor: T.panel,
      border: `1px solid ${T.panelBorder}`,
      borderRadius: T.radius,
      padding: 34,
      ...style,
    }}
  >
    {children}
  </div>
);

export const mono = (extra: React.CSSProperties = {}): React.CSSProperties => ({ fontFamily: FONT_MONO, ...extra });
