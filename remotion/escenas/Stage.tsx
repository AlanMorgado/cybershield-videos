import type { FC, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { AbsoluteFill, Loop, OffthreadVideo, continueRender, delayRender, staticFile } from 'remotion';
import { C, H, W, easeInOut, easeOutExpo, rgba } from './kit';

export type CameraMove = 'crash_zoom' | 'dolly_in' | 'orbit' | 'tilt' | 'whip_pan' | 'push_through' | 'rack_focus' | 'speed_ramp' | 'shake';

/** Camara virtual: transforma el plano en 3D (CSS) segun el movimiento y el progreso. */
export function cameraTransform(camera: CameraMove, p: number, seed = 1): { transform: string; blur: number; opacity: number } {
  switch (camera) {
    case 'crash_zoom': {
      const fast = easeOutExpo(Math.min(1, p / 0.32));
      const scale = 1 + 0.2 * fast + 0.05 * p;
      return { transform: `scale(${scale.toFixed(3)}) translateY(${((0.5 - fast) * 1.6).toFixed(2)}%) rotate(${(0.5 * fast).toFixed(2)}deg)`, blur: 0, opacity: 1 };
    }
    case 'dolly_in': {
      const e = easeInOut(p);
      return { transform: `scale(${(1.05 + 0.17 * e).toFixed(3)}) translateY(${((p - 0.5) * -2.2).toFixed(2)}%)`, blur: 0, opacity: 1 };
    }
    case 'orbit': {
      const e = easeInOut(p);
      return { transform: `rotateY(${(-7 + 14 * e).toFixed(2)}deg) translateX(${(-3.5 + 7 * e).toFixed(2)}%) scale(1.12)`, blur: 0, opacity: 1 };
    }
    case 'tilt': {
      const e = easeInOut(p);
      return { transform: `rotateX(${(5.5 - 9 * e).toFixed(2)}deg) translateY(${(2 - 4 * e).toFixed(2)}%) scale(1.12)`, blur: 0, opacity: 1 };
    }
    case 'whip_pan': {
      const e = easeInOut(p);
      return { transform: `translateX(${(15 - 30 * e).toFixed(2)}%) scale(1.16)`, blur: Math.sin(Math.PI * p) * 7, opacity: 1 };
    }
    case 'push_through': {
      const s = 1 + 1.15 * Math.pow(p, 3.1);
      return { transform: `scale(${s.toFixed(3)})`, blur: 0, opacity: p > 0.92 ? 1 - ((p - 0.92) / 0.08) * 0.75 : 1 };
    }
    case 'rack_focus': {
      const focus = easeOutExpo(Math.min(1, p * 1.7));
      return { transform: `scale(${(1.14 + 0.06 * p).toFixed(3)}) translateX(${(-1.5 + 3 * p).toFixed(2)}%)`, blur: 7 * (1 - focus), opacity: 1 };
    }
    case 'speed_ramp': {
      const fast = easeOutExpo(Math.min(1, p * 2.1));
      return { transform: `scale(${(1.06 + 0.14 * fast + 0.04 * p).toFixed(3)}) translateY(${(-2.4 * fast).toFixed(2)}%)`, blur: 0, opacity: 1 };
    }
    case 'shake':
    default: {
      const decay = Math.exp(-p * 7);
      const dx = Math.sin((p * 40 + seed) * 6.28) * 10 * decay + Math.sin(p * 12) * 2;
      const dy = Math.cos((p * 37 + seed) * 6.28) * 8 * decay + Math.cos(p * 9) * 1.5;
      const rot = Math.sin((p * 33 + seed) * 6.28) * 0.9 * decay;
      return { transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) rotate(${rot.toFixed(2)}deg) scale(${(1.06 + 0.05 * p).toFixed(3)})`, blur: 0, opacity: 1 };
    }
  }
}

/** Capa de lente: luz volumetrica, bloom, destello anamorfico, aberracion cromatica, vinneta y bucles pre-renderizados. */
export const LensLayer: FC<{ color: string; p: number; seed?: number; loops?: { grano: string; destello: string } | null }> = ({ color, p, seed = 1, loops }) => {
  const flareX = 50 + Math.sin((p + seed * 0.13) * 6.28) * 8;
  return (
    <>
      <AbsoluteFill style={{ background: `radial-gradient(58% 38% at ${flareX - 20}% 20%, ${rgba(color, 0.2)} 0%, transparent 64%)`, mixBlendMode: 'screen' }} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, ${rgba(color, 0.07)} 0%, transparent 30%, rgba(0,0,0,0.24) 70%, ${rgba(color, 0.06)} 100%)`, mixBlendMode: 'soft-light' }} />
      <div
        style={{
          position: 'absolute',
          top: `${36 + Math.sin(p * 6.28) * 2}%`,
          left: `${flareX - 46}%`,
          width: '92%',
          height: 3,
          background: `linear-gradient(90deg, transparent 0%, ${rgba(color, 0.45)} 44%, rgba(255,255,255,0.6) 50%, ${rgba(color, 0.45)} 56%, transparent 100%)`,
          boxShadow: `0 0 26px ${rgba(color, 0.42)}`,
          opacity: 0.48,
          transform: `translateX(${(p - 0.5) * 26}px)`,
        }}
      />
      <AbsoluteFill style={{ boxShadow: 'inset 7px 0 14px -7px rgba(255,40,70,0.3), inset -7px 0 14px -7px rgba(0,190,255,0.3)' }} />
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 46%, transparent 48%, rgba(0,0,0,0.62) 100%)' }} />
      {loops?.destello ? (
        <Loop durationInFrames={120}>
          <OffthreadVideo
            src={staticFile(loops.destello)}
            muted
            style={{ position: 'absolute', inset: 0, width: W, height: H, objectFit: 'cover', mixBlendMode: 'screen', opacity: 0.5 }}
          />
        </Loop>
      ) : null}
      {loops?.grano ? (
        <Loop durationInFrames={120}>
          <OffthreadVideo
            src={staticFile(loops.grano)}
            muted
            style={{ position: 'absolute', inset: 0, width: W, height: H, objectFit: 'cover', mixBlendMode: 'overlay', opacity: 0.5 }}
          />
        </Loop>
      ) : null}
    </>
  );
};

/** Escenario cinematografico: plano con perspectiva 3D + capa de lente. */
export const CinematicStage: FC<{ camera: CameraMove; p: number; tone: 'threat' | 'resolved'; color: string; seed?: number; loops?: { grano: string; destello: string } | null; children?: ReactNode; lens?: boolean }> = ({
  camera,
  p,
  color,
  seed = 1,
  loops = null,
  children,
  lens = true,
}) => {
  const cam = cameraTransform(camera, p, seed);
  const blur = cam.blur > 0.05 ? `blur(${cam.blur.toFixed(2)}px)` : undefined;
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg, overflow: 'hidden' }}>
      <AbsoluteFill style={{ perspective: 1500, perspectiveOrigin: '50% 46%' }}>
        <AbsoluteFill style={{ width: W, height: H, transformOrigin: '50% 48%', transform: cam.transform, opacity: cam.opacity, filter: blur }}>
          {children}
        </AbsoluteFill>
      </AbsoluteFill>
      {lens ? <LensLayer color={color} p={p} seed={seed} loops={loops} /> : null}
    </AbsoluteFill>
  );
};

/** Carga las fuentes locales (Inter y JetBrains Mono) antes de capturar fotogramas. */
export const Fuentes: FC = () => {
  const [handle] = useState(() => delayRender('fuentes'));
  useEffect(() => {
    const css = [
      "@font-face{font-family:'Inter';src:url(" + staticFile('work/fuentes/inter.woff2') + ") format('woff2');font-weight:100 900;font-style:normal;font-display:block;}",
      "@font-face{font-family:'JetBrains Mono';src:url(" + staticFile('work/fuentes/jetbrains-mono.woff2') + ") format('woff2');font-weight:100 800;font-style:normal;font-display:block;}",
    ].join('\n');
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    Promise.all([
      document.fonts.load('900 60px Inter'),
      document.fonts.load('700 60px Inter'),
      document.fonts.load('500 30px Inter'),
      document.fonts.load('700 30px "JetBrains Mono"'),
    ])
      .then(() => continueRender(handle))
      .catch(() => continueRender(handle));
  }, [handle]);
  return null;
};

