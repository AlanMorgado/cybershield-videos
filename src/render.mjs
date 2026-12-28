import { parseMedia } from '@remotion/media-parser';
import { nodeReader } from '@remotion/media-parser/node';

export async function probeMedia(filePath) {
  const info = await parseMedia({
    src: filePath,
    reader: nodeReader,
    acknowledgeRemotionLicense: true,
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

// La composicion y el render viven en src/cinema/render.mjs (CybershieldCinema).
// Este modulo solo conserva la lectura de media para validar el MP4 final.
