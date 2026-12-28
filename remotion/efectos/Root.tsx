import type { FC } from 'react';
import { AbsoluteFill, Composition, useCurrentFrame } from 'remotion';
import { GRAIN_URI } from '../grain';

const Grano: FC = () => {
  const frame = useCurrentFrame();
  const x = (frame * 37) % 256;
  const y = (frame * 53) % 256;
  return (
    <AbsoluteFill style={{ backgroundColor: '#808080' }}>
      <AbsoluteFill style={{ backgroundImage: `url(${GRAIN_URI})`, backgroundSize: '256px 256px', backgroundPosition: `${x}px ${y}px`, opacity: 0.95 }} />
    </AbsoluteFill>
  );
};

const Destello: FC = () => {
  const frame = useCurrentFrame();
  const p = frame / 120;
  const x = 50 + Math.sin(p * Math.PI * 2) * 20;
  const pulse = 0.55 + 0.3 * Math.sin(p * Math.PI * 4);
  return (
    <AbsoluteFill style={{ backgroundColor: '#000000' }}>
      <AbsoluteFill style={{ background: `radial-gradient(42% 22% at ${x}% 34%, rgba(0,219,219,0.55) 0%, transparent 70%)` }} />
      <div
        style={{
          position: 'absolute',
          top: '33%',
          left: `${x - 42}%`,
          width: '84%',
          height: 7,
          borderRadius: 4,
          background: 'linear-gradient(90deg, transparent 0%, rgba(0,219,219,0.85) 45%, rgba(255,255,255,0.95) 50%, rgba(0,219,219,0.85) 55%, transparent 100%)',
          boxShadow: '0 0 46px rgba(0,219,219,0.6)',
          opacity: pulse,
        }}
      />
      <div style={{ position: 'absolute', top: '18%', left: '68%', width: 16, height: 16, borderRadius: '50%', background: 'rgba(0,219,219,0.5)', filter: 'blur(6px)', opacity: 0.5 }} />
    </AbsoluteFill>
  );
};

export const EfectosRoot: FC = () => (
  <>
    <Composition id="EfectoGrano" component={Grano} durationInFrames={120} fps={30} width={1080} height={1920} />
    <Composition id="EfectoDestello" component={Destello} durationInFrames={120} fps={30} width={1080} height={1920} />
  </>
);
