import { parseMedia } from '@remotion/media-parser';
import { nodeReader } from '@remotion/media-parser/node';

/** Lee duracion, resolucion, fps y si hay pista de audio (sin ffmpeg). */
export async function probeMedia(filePath) {
  const info = await parseMedia({
    src: filePath,
    reader: nodeReader,
    fields: { durationInSeconds: true, dimensions: true, fps: true, tracks: true, audioCodec: true },
  });
  const tracks = Array.isArray(info.tracks) ? info.tracks : [];
  return {
    durationSeconds: typeof info.durationInSeconds === 'number' ? info.durationInSeconds : null,
    width: info.dimensions?.width ?? null,
    height: info.dimensions?.height ?? null,
    fps: info.fps ?? null,
    audioCodec: info.audioCodec ?? null,
    hasAudio: tracks.some((track) => track.type === 'audio'),
  };
}
