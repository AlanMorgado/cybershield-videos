import type { FC } from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { MOTION, T, acentoDe } from './tokens';
import { Fondo, FuentesV2, Pie } from './Marco';
import { PLANTILLAS, type CapDatos, type PlantillaId } from './plantillas';

export type CapituloV2 = {
  plantilla: PlantillaId;
  etiqueta: string;
  pantalla: string[];
  chip: string | null;
  acento: 'orange' | 'cyan';
  cta?: string | null;
  inicio: number;
  duracion: number;
};

export type PalabraV2 = { text: string; start: number; end: number };

export type VideoV2Props = {
  fps: number;
  width: number;
  height: number;
  duracion: number;
  tema: string;
  servicio: string;
  sitio: string;
  capitulos: CapituloV2[];
  audioSrc: string;
};

/** Transicion de empuje o fundido entre capitulos (nunca corte duro). El ultimo no se desvanece. */
const Capitulo: FC<{ cap: CapituloV2; indice: number; sitio: string; esUltimo: boolean }> = ({ cap, indice, sitio, esUltimo }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = Math.max(1, Math.round(cap.duracion * fps));
  const p = Math.min(1, frame / total);
  const entrada = interpolate(frame, [0, Math.round(fps * 0.28)], [0, 1], { extrapolateRight: 'clamp' });
  const salida = esUltimo ? 1 : interpolate(frame, [total - Math.round(fps * 0.22), total], [1, 0], { extrapolateLeft: 'clamp' });
  const push = indice % 2 === 0;
  const x = push ? (1 - entrada) * 48 : 0;
  const escala = MOTION.pushFrom + (MOTION.pushTo - MOTION.pushFrom) * p;
  const Plantilla = PLANTILLAS[cap.plantilla];
  const datos: CapDatos = {
    plantilla: cap.plantilla,
    etiqueta: cap.etiqueta,
    pantalla: cap.pantalla,
    chip: cap.chip,
    acento: cap.acento,
    cta: cap.cta ?? null,
    sitio,
  };
  return (
    <AbsoluteFill style={{ opacity: Math.min(entrada, salida) }}>
      <AbsoluteFill style={{ transform: `translateX(${x.toFixed(2)}px) scale(${escala.toFixed(4)})`, transformOrigin: '50% 50%' }}>
        <Plantilla d={datos} />
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

export const VideoV2: FC<VideoV2Props> = ({ capitulos, audioSrc, duracion, sitio }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const total = Math.max(1, Math.round(duracion * fps));
  const tiempo = frame / fps;
  const actual = [...capitulos].reverse().find((c) => tiempo >= c.inicio) ?? capitulos[0];
  const acento = acentoDe(actual?.acento ?? 'cyan');
  return (
    <AbsoluteFill style={{ backgroundColor: T.bg }}>
      <FuentesV2 />
      <Fondo progreso={frame / total} acento={acento} />
      {capitulos.map((cap, i) => (
        <Sequence key={`${cap.plantilla}-${i}`} from={Math.round(cap.inicio * fps)} durationInFrames={Math.max(1, Math.round(cap.duracion * fps))}>
          <Capitulo cap={cap} indice={i} sitio={sitio} esUltimo={i === capitulos.length - 1} />
        </Sequence>
      ))}
      <Pie sitio={sitio} />
      {audioSrc ? <Audio src={staticFile(audioSrc)} /> : null}
    </AbsoluteFill>
  );
};

export const videoV2Default: VideoV2Props = {
  fps: 30,
  width: 1080,
  height: 1920,
  duracion: 6,
  tema: 'muestra',
  servicio: 'Respaldos',
  sitio: 'cybershieldti.net',
  capitulos: [
    {
      plantilla: 'alert_hook',
      etiqueta: 'ALERTA',
      pantalla: ['recibieron un correo', 'nadie lo reportó'],
      chip: null,
      acento: 'orange',
      inicio: 0,
      duracion: 6,
    },
  ],
  audioSrc: '',
};
