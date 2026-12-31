import type { FC } from 'react';
import { Composition } from 'remotion';
import { VideoV2, videoV2Default, type VideoV2Props } from './Video';

export const V2Root: FC = () => (
  <Composition
    id="CybershieldV2"
    component={VideoV2}
    durationInFrames={180}
    fps={30}
    width={1080}
    height={1920}
    defaultProps={videoV2Default}
    calculateMetadata={({ props }) => {
      const p = props as VideoV2Props;
      return {
        durationInFrames: Math.max(1, Math.ceil(p.duracion * p.fps)),
        fps: p.fps,
        width: p.width,
        height: p.height,
      };
    }}
  />
);
