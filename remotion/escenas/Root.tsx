import type { FC } from 'react';
import { AbsoluteFill, Composition, useCurrentFrame, useVideoConfig } from 'remotion';
import { Montaje, type MontajeProps } from './Montaje';
import { CinematicStage, Fuentes, type CameraMove } from './Stage';
import { SceneById } from './scenes';
import type { SceneMode } from './types';

const defaultMontaje: MontajeProps = {
  width: 1080,
  height: 1920,
  fps: 30,
  durationSeconds: 8,
  shots: [
    { sceneId: 'ransomware_lock', start: 0, duration: 4, mode: 'threat', camera: 'crash_zoom', transition: 'cut', texto: 'Archivos cifrados' },
    { sceneId: 'ransomware_lock', start: 4, duration: 4, mode: 'resolved', camera: 'dolly_in', transition: 'flash', texto: 'Amenaza aislada' },
  ],
  audioSrc: '',
  logoSrc: 'work/logo.png',
  brandName: 'CyberShield TI',
  theme: 'Alerta de la semana',
  hookLine: '¿Tu red está expuesta?',
  site: 'cybershieldti.net',
  cta: 'Agenda tu diagnóstico gratuito',
  tagline: 'Tu información, nuestra prioridad',
  accent: '#00DBDB',
  accentAlt: '#00C47F',
  words: [],
  closingStart: 7,
  taglineStart: 7.6,
  commentQuestion: '¿Por dónde empezarías?',
  loops: null,
};

type PruebaProps = { sceneId: string; mode: SceneMode; camera: CameraMove; seconds: number };

const EscenaPrueba: FC<PruebaProps> = ({ sceneId, mode, camera, seconds }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const p = Math.min(1, Math.max(0, frame / Math.max(1, durationInFrames - 1)));
  const Scene = SceneById(sceneId);
  const ctx = defaultMontaje;
  const sceneCtx = { logoSrc: ctx.logoSrc, brandName: ctx.brandName, cta: ctx.cta, tagline: ctx.tagline, site: ctx.site, accent: ctx.accent, accentAlt: ctx.accentAlt };
  return (
    <AbsoluteFill style={{ backgroundColor: '#000001' }}>
      <Fuentes />
      <CinematicStage camera={camera} p={p} tone={mode} color={mode === 'threat' ? '#FF3B4E' : '#00C47F'} seed={1}>
        <Scene p={p} mode={mode} ctx={sceneCtx} />
      </CinematicStage>
    </AbsoluteFill>
  );
};

export const EscenasRoot: FC = () => (
  <>
    <Composition
      id="CybershieldEscenas"
      component={Montaje}
      durationInFrames={240}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultMontaje}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.max(1, Math.ceil(props.durationSeconds * props.fps)),
        fps: props.fps,
        width: props.width,
        height: props.height,
      })}
    />
    <Composition
      id="EscenaPrueba"
      component={EscenaPrueba}
      durationInFrames={120}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ sceneId: 'ransomware_lock', mode: 'threat', camera: 'crash_zoom', seconds: 4 } as PruebaProps}
      calculateMetadata={({ props }) => ({ durationInFrames: Math.max(1, Math.round(props.seconds * 30)), fps: 30, width: 1080, height: 1920 })}
    />
  </>
);
