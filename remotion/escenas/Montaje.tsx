import type { CSSProperties, FC } from 'react';
import { AbsoluteFill, Audio, Loop, OffthreadVideo, Sequence, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { GRAIN_URI } from '../grain';
import { groupSubtitles, rgba } from '../text';
import { C, FONT_MONO, FONT_SANS, SAFE, clamp, easeOut, seg, toneColor } from './kit';
import { CinematicStage, Fuentes, type CameraMove } from './Stage';
import { SceneById } from './scenes';
import type { SceneMode } from './types';

export type StockRef = {
  id: string;
  file: string;
  seconds: number;
  scale: number;
  posX: number;
  posY: number;
  tint: string;
  flip: boolean;
  offsetSeconds: number;
  opacity: number;
};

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
  stock?: { hero?: StockRef | null; backdrop?: StockRef | null } | null;
};

/** Capa de material de archivo (Pixabay / Coverr): protagonista o fondo tenue teñido en cian/teal. */
const StockClip: FC<{ clip: StockRef; role: 'hero' | 'backdrop'; fps: number }> = ({ clip, role, fps }) => {
  const frames = Math.max(1, Math.round((clip.seconds || 6) * fps));
  const style: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transform: `scale(${(clip.flip ? -clip.scale : clip.scale).toFixed(3)}) translate(${clip.posX}%, ${clip.posY}%)`,
    filter: role === 'hero' ? 'saturate(0.82) brightness(0.72) contrast(1.06)' : 'saturate(0.5) brightness(0.5)',
  };
  return (
    <Loop durationInFrames={frames}>
      <OffthreadVideo src={staticFile(clip.file)} muted style={style} />
    </Loop>
  );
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
  const { durationInFrames, fps } = useVideoConfig();
  const p = clamp(frame / Math.max(1, durationInFrames - 1));
  const t = frame / 30;
  const enter = easeOut(clamp(t / 0.3));
  const transition = shot.transition ?? 'cut';
  let tx = 0;
  let scale = 1;
  let blur = 0;
  if (transition === 'whip') {
    tx = (1 - enter) * 6;
    blur = (1 - enter) * 3;
  } else if (transition === 'zoom') {
    scale = 1.10 - 0.10 * enter;
  } else if (transition === 'push') {
    scale = 1.16 - 0.16 * enter;
  }
  const col = toneColor(shot.mode, index);
  const sceneCtx = { logoSrc: ctx.logoSrc, brandName: ctx.brandName, cta: ctx.cta, tagline: ctx.tagline, site: ctx.site, accent: ctx.accent, accentAlt: ctx.accentAlt };
  const Scene = SceneById(shot.sceneId);
  const stock = shot.stock ?? null;
  const hero = stock?.hero ?? null;
  const backdrop = stock?.backdrop ?? null;
  const tint = (hero ?? backdrop)?.tint ?? '#2CCFCF';
  const underlay = stock ? (
    <>
      {backdrop ? (
        <AbsoluteFill style={{ opacity: backdrop.opacity }}>
          <StockClip clip={backdrop} role="backdrop" fps={fps} />
        </AbsoluteFill>
      ) : null}
      {hero ? (
        <AbsoluteFill style={{ opacity: 0.82 }}>
          <StockClip clip={hero} role="hero" fps={fps} />
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill style={{ background: `linear-gradient(180deg, rgba(2,10,14,0.5) 0%, rgba(2,10,14,0.2) 34%, rgba(2,10,14,0.72) 100%)` }} />
      <AbsoluteFill style={{ background: `radial-gradient(75% 55% at 50% 40%, ${rgba(tint, 0.22)} 0%, transparent 72%)` }} />
    </>
  ) : null;
  return (
    <AbsoluteFill style={{ backgroundColor: C.bg }}>
      <AbsoluteFill style={{ transform: `translateX(${tx}%) scale(${scale.toFixed(3)})`, filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
        <CinematicStage
          camera={shot.camera}
          p={p}
          tone={shot.mode}
          color={col}
          seed={index + 1}
          loops={loops}
          underlay={underlay}
          bg={stock ? 'transparent' : C.bg}
        >
          <Scene p={p} mode={shot.mode} params={shot.params} ctx={sceneCtx} />
        </CinematicStage>
      </AbsoluteFill>
      {transition === 'flash' && enter < 1 ? <AbsoluteFill style={{ backgroundColor: rgba(col, 0.12 * (1 - enter)) }} /> : null}
      {!loops ? <AbsoluteFill style={{ backgroundImage: `url(${GRAIN_URI})`, backgroundSize: '256px 256px', mixBlendMode: 'overlay', opacity: 0.1 }} /> : null}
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
      <div style={{ maxWidth: '100%', boxSizing: 'border-box', padding: '10px 16px 12px', borderRadius: 16, background: 'rgba(2,6,10,0.52)', display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 8px', opacity: appear, transform: `translateY(${(1 - appear) * 8}px)` }}>
        {group.words.map((word, i) => {
          const active = t >= word.start - 0.04 && t <= word.end + 0.06;
          return (
            <span key={i} style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 46, lineHeight: 1.1, letterSpacing: -0.8, padding: active ? '1px 10px 3px' : '1px 3px 3px', borderRadius: 8, background: active ? accent : 'transparent', color: active ? '#04141A' : C.text, textShadow: active ? 'none' : '0 3px 14px rgba(0,0,0,0.7)' }}>
              {word.text.replace(/[.,;:]+$/, '')}
            </span>
          );
        })}
      </div>
    </div>
  );
};

/** Apertura sobria y comun a todos los videos (0.26 s): un barrido de luz. */
const GlitchIntro: FC<{ t: number; color: string }> = ({ t, color }) => {
  if (t > 0.26) return null;
  const k = 1 - t / 0.26;
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <AbsoluteFill style={{ backgroundColor: `rgba(255,255,255,${0.06 * k})` }} />
      <div style={{ position: 'absolute', top: '41%', left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent 0%, ${rgba(color, 0.35 * k)} 42%, rgba(255,255,255,${0.4 * k}) 50%, ${rgba(color, 0.35 * k)} 58%, transparent 100%)` }} />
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

      {/* Velos de cine: arriba para el titular, abajo para subtitulos. */}
      {!hookOn && t < props.closingStart ? (
        <AbsoluteFill style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.34) 13%, rgba(0,0,0,0.10) 26%, rgba(0,0,0,0) 40%)' }} />
      ) : null}
      {t < props.closingStart ? (
        <AbsoluteFill style={{ background: 'linear-gradient(0deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.16) 16%, rgba(0,0,0,0) 30%)' }} />
      ) : null}

      <div style={{ position: 'absolute', top: SAFE.top, left: SAFE.left, right: SAFE.right, display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: hookOn ? 0 : seg(t, 0.45, 0.85) }}>
        <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 26, color: rgba(C.text, 0.92), letterSpacing: -0.4 }}>{props.brandName}</span>
        <span style={{ fontFamily: FONT_MONO, fontSize: 18, letterSpacing: 2.6, color: rgba(props.accent, 0.85), textTransform: 'uppercase' }}>{props.theme}</span>
      </div>

      {hookOn ? (
        <>
          <AbsoluteFill style={{ background: 'radial-gradient(90% 55% at 50% 38%, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.18) 55%, transparent 78%)', opacity: hookOut }} />
          <div style={{ position: 'absolute', top: 600, left: SAFE.left, right: SAFE.right, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 18px', opacity: hookOut }}>
            {hookWords.map((word, i) => {
              const a = easeOut(seg(t, i * 0.07, i * 0.07 + 0.24));
              const last = i === hookWords.length - 1;
              return (
                <span key={i} style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 104, lineHeight: 0.98, letterSpacing: -4, color: last ? props.accent : C.text, textShadow: '0 10px 40px rgba(0,0,0,0.8)', opacity: a, transform: `translateY(${(1 - a) * 24}px) scale(${0.95 + 0.05 * a})`, display: 'inline-block' }}>
                  {word}
                </span>
              );
            })}
          </div>
        </>
      ) : null}

      {shotText ? (
        <div style={{ position: 'absolute', top: SAFE.top + 96, left: SAFE.left, right: SAFE.right, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: seg(t, active.start + 0.06, active.start + 0.28) }}>
          <div style={{ width: 64, height: 4, borderRadius: 2, background: props.accent, opacity: 0.85 }} />
          <div style={{ fontFamily: FONT_SANS, fontWeight: 900, fontSize: 62, lineHeight: 1.02, letterSpacing: -2, color: C.text, textAlign: 'center', maxWidth: 860, textShadow: '0 6px 30px rgba(0,0,0,0.8)' }}>
            {shotText}
          </div>
        </div>
      ) : null}

      <Subtitulos words={props.words} closingStart={props.closingStart} accent={props.accent} />

      {t >= props.closingStart + 0.2 ? (
        <div style={{ position: 'absolute', left: SAFE.left, right: SAFE.right, top: 1290, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, opacity: questionIn, transform: `translateY(${(1 - questionIn) * 14}px)` }}>
          <span style={{ fontFamily: FONT_MONO, fontSize: 20, letterSpacing: 3.5, color: C.muted, textTransform: 'uppercase' }}>Comenta tu respuesta</span>
          <span style={{ fontFamily: FONT_SANS, fontWeight: 800, fontSize: 46, lineHeight: 1.1, color: C.text, textAlign: 'center', letterSpacing: -1 }}>{props.commentQuestion}</span>
        </div>
      ) : null}

      {props.audioSrc ? <Audio src={staticFile(props.audioSrc)} /> : null}
    </AbsoluteFill>
  );
};

