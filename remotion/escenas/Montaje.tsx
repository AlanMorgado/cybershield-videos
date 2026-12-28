import type { FC } from 'react';
import { AbsoluteFill, Audio, Img, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { GRAIN_URI } from '../grain';
import { groupSubtitles, rgba } from '../text';
import { C, FONT_MONO, FONT_SANS, SAFE, clamp, easeOut, seg, toneColor } from './kit';
import { CinematicStage, Fuentes, type CameraMove } from './Stage';
import { SceneById } from './scenes';
import type { SceneMode } from './types';

export type MontajeShot = {
  sceneId: string;
  start: number;
  duration: number;
  mode: SceneMode;
  camera: CameraMove;
  transition?: 'cut' | 'flash' | 'whip' | 'zoom' | 'push';
  texto?: string;
  frase?: string;
  params?: Record<string, unknown>;
};

export type MontajeProps = {
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  shots: MontajeShot[];
  audioSrc: string;
  logoSrc: string;
  brandName: string;
  theme: string;
  hookLine: string;
  site: string;
  cta: string;
  tagline: string;
  accent: string;
  accentAlt: string;
  words: { text: string; start: number; end: number; seg: string }[];
  closingStart: number;
  taglineStart: number;
  commentQuestion: string;
  loops?: { grano: string; destello: string } | null;
};

const ShotView: FC<{ shot: MontajeShot; index: number; loops: MontajeProps['loops']; ctx: MontajeProps }> = ({ shot, index, loops, ctx }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const p = clamp(frame / Math.max(1, durationInFrames - 1));
  const t = frame / 30;
  const enter = easeOut(clamp(t / 0.3));
  const transition = shot.transition ?? 'cut';
  let tx = 0;
  let scale = 1;
  let blur = 0;
  if (transition === 'whip') {
    tx = (1 - enter) * 12;
    blur = (1 - enter) * 6;
  } else if (transition === 'zoom') {
    scale = 1.16 - 0.16 * enter;
  } else if (transition === 'push') {
    scale = 1.28 - 0.28 * enter;
  }
  const col = toneColor(shot.mode, index);
  const sceneCtx = { logoSrc: ctx.logoSrc, brandName: ctx.brandName, cta: ctx.cta, tagline: ctx.tagline, site: ctx.site, accent: ctx.accent, accentAlt: ctx.accentAlt };
  const Scene = SceneById(shot.sceneId);
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <AbsoluteFill style={{ transform: `translateX(${tx}%) scale(${scale.toFixed(3)})`, filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
        <CinematicStage camera={shot.camera} p={p} tone={shot.mode} color={col} seed={index + 1} loops={loops}>
          <Scene p={p} mode={shot.mode} params={shot.params} ctx={sceneCtx} />
        </CinematicStage>
      </AbsoluteFill>
      {transition === 'flash' && enter < 1 ? <AbsoluteFill style={{ backgroundColor: rgba(col, 0.36 * (1 - enter)) }} /> : null}
      {!loops ? <AbsoluteFill style={{ backgroundImage: `url(${GRAIN_URI})`, backgroundSize: '256px 256px', mixBlendMode: 'overlay', opacity: 0.16 }} /> : null}
    </AbsoluteFill>
  );
};

const Subtitulos: FC<{ words: MontajeProps['words']; closingStart: number; accent: string }> = ({ words, closingStart, accent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  if (t > closingStart - 0.1) return null;
  const groups = groupSubtitles(words as any, 3, 26);
  const group = groups.find((g) => t >= g.start - 0.08 && t <= g.end + 0.2);
  if (!group) return null;
  const appear = seg(t, group.start - 0.08, group.start + 0.04);
  return (
    <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.right, bottom: SAFE.bottom, display: 'flex', justifyContent: 'center' }}>
      <div style={{ maxWidth: '100%', boxSizing: 'border-box', padding: '14px 22px 16px', borderRadius: 22, background: 'rgba(0,8,13,0.78)', border: `1.5px solid ${rgba(accent, 0.28)}`, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 10px', opacity: appear, transform: `translateY(${(1 - appear) * 10}px)` }}>
        {group.words.map((word, i) => {
          const active = t >= word.start - 0.04 && t <= word.end + 0.06;
          return (
            <span key={i} style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 54, lineHeight: 1.08, letterSpacing: -1, padding: active ? '2px 14px 4px' : '2px 4px 4px', borderRadius: 12, background: active ? accent : 'transparent', color: active ? '#00131A' : C.text, textShadow: active ? 'none' : '0 4px 16px rgba(0,0,0,0.65)' }}>
              {word.text.replace(/[.,;:]+$/, '')}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/** Apertura glitch comun a todos los videos (0.4 s) para que se reconozcan. */
const GlitchIntro: FC<{ t: number; color: string }> = ({ t, color }) => {
  if (t > 0.42) return null;
  const k = 1 - t / 0.42;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ backgroundColor: `rgba(255,255,255,${0.22 * k})` }} />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} style={{ position: 'absolute', left: 0, right: 0, top: 240 + i * 380 + (i % 2 ? 26 : -18) * k, height: 22 + i * 8, background: i % 2 ? rgba(C.red, 0.55 * k) : rgba(color, 0.5 * k), transform: `translateX(${(i % 2 ? -1 : 1) * 70 * k}px)`, opacity: 0.8 }} />
      ))}
      <AbsoluteFill style={{ boxShadow: `inset 14px 0 22px -14px ${rgba(C.red, 0.7 * k)}, inset -14px 0 22px -14px ${rgba(C.cyan, 0.7 * k)}` }} />
    </AbsoluteFill>
  );
};

export const Montaje: FC<MontajeProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const active = props.shots.find((s) => t >= s.start && t < s.start + s.duration) ?? props.shots[props.shots.length - 1];
  const hookOn = t < 2.0;
  const hookOut = t > 1.8 ? 1 - clamp((t - 1.8) / 0.2) : 1;
  const hookWords = props.hookLine.split(/\s+/).filter(Boolean);
  const shotText = active && active.texto && t >= 2.0 && t < props.closingStart - 0.2 && t < active.start + active.duration - 0.1 ? active.texto : null;
  const questionIn = seg(t, props.closingStart + 0.25, props.closingStart + 0.7);

  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <Fuentes />
      {props.shots.map((shot, i) => (
        <Sequence key={`${shot.sceneId}-${shot.start}-${i}`} from={Math.round(shot.start * fps)} durationInFrames={Math.max(1, Math.round(shot.duration * fps))}>
          <ShotView shot={shot} index={i} loops={props.loops ?? null} ctx={props} />
        </Sequence>
      ))}

      <GlitchIntro t={t} color={props.accent} />

      {/* Velo superior: asegura contraste del texto sobre cualquier escena. */}
      {!hookOn && t < props.closingStart ? (
        <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.62) 12%, rgba(0,0,0,0.32) 26%, rgba(0,0,0,0) 42%)' }} />
      ) : null}

      <div style={{ position: 'absolute', top: SAFE.top, left: SAFE.left, right: SAFE.right, display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: seg(t, 0.35, 0.7) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <Img src={staticFile(props.logoSrc)} style={{ height: 50, width: 'auto', objectFit: 'contain' }} />
          <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 30, color: C.text, letterSpacing: -0.5 }}>{props.brandName}</span>
        </div>
        <span style={{ fontFamily: FONT_MONO, fontSize: 21, letterSpacing: 3, color: props.accent, textTransform: 'uppercase' }}>{props.theme}</span>
      </div>

      {hookOn ? (
        <>
          <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.5) 34%, transparent 62%)', opacity: hookOut }} />
          <div style={{ position: 'absolute', top: SAFE.top + 74, left: SAFE.left, right: SAFE.right, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px 16px', opacity: hookOut }}>
            {hookWords.map((word, i) => {
              const a = easeOut(seg(t, i * 0.07, i * 0.07 + 0.24));
              const last = i === hookWords.length - 1;
              return (
                <span key={i} style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 90, lineHeight: 1.02, letterSpacing: -3, color: last ? props.accent : C.text, textShadow: '0 8px 30px rgba(0,0,0,0.85)', opacity: a, transform: `translateY(${(1 - a) * 26}px) scale(${0.94 + 0.06 * a})`, display: 'inline-block' }}>
                  {word}
                </span>
              );
            })}
          </div>
        </>
      ) : null}

      {shotText ? (
        <div style={{ position: 'absolute', top: SAFE.top + 74, left: SAFE.left, right: SAFE.right, display: 'flex', justifyContent: 'center', opacity: seg(t, active.start + 0.05, active.start + 0.25) }}>
          <div style={{ padding: '12px 26px 14px', borderRadius: 18, background: 'rgba(0,6,9,0.86)', border: `1.5px solid ${rgba(props.accent, 0.35)}`, fontFamily: FONT_SANS, fontWeight: 800, fontSize: 54, lineHeight: 1.08, letterSpacing: -1.5, color: C.text, textAlign: 'center', maxWidth: 900 }}>
            {shotText}
          </div>
        </div>
      ) : null}

      <Subtitulos words={props.words} closingStart={props.closingStart} accent={props.accent} />

      {t >= props.closingStart + 0.2 ? (
        <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.right, top: 1290, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, opacity: questionIn, transform: `translateY(${(1 - questionIn) * 16}px)` }}>
          <span style={{ fontFamily: FONT_MONO, fontSize: 22, letterSpacing: 4, color: C.muted, textTransform: 'uppercase' }}>Comenta tu respuesta</span>
          <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 50, lineHeight: 1.1, color: C.text, textAlign: 'center', letterSpacing: -1 }}>{props.commentQuestion}</span>
        </div>
      ) : null}

      {props.audioSrc ? <Audio src={staticFile(props.audioSrc)} /> : null}
    </AbsoluteFill>
  );
};

