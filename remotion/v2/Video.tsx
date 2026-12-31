import type { FC } from 'react';
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import { AREA, MOTION, T, TIPO, acentoDe } from './tokens';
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
  palabras: PalabraV2[];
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

/** Subtitulos palabra por palabra: mono 34 px, blanco al 90%, palabra actual en cian, max 2 lineas. */
const Subtitulos: FC<{ palabras: PalabraV2[]; capitulos: CapituloV2[]; duracion: number }> = ({ palabras, capitulos, duracion }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;
  const capituloDe = (inicio: number) => capitulos.findIndex((c) => inicio >= c.inicio - 0.01 && inicio < c.inicio + c.duracion - 0.01);
  const utiles = palabras.filter((w) => w.start <= duracion - 1.1 && capituloDe(w.start) >= 0);
  const grupos: { text: string; start: number; end: number }[] = [];
  for (let i = 0; i < utiles.length; i += 1) {
    const a = utiles[i];
    const b = utiles[i + 1];
    const mismoCapitulo = b && capituloDe(b.start) === capituloDe(a.start);
    const juntos = Boolean(mismoCapitulo && b.end - a.start <= 1.0 && b.end - a.start >= 0.35);
    const fin = juntos ? b.end : Math.max(a.end, a.start + 0.35);
    grupos.push({ text: juntos ? `${a.text} ${b.text}` : a.text, start: a.start, end: fin });
    if (juntos) i += 1;
  }
  const grupo = grupos.find((g) => t >= g.start - 0.05 && t <= g.end + 0.12);
  if (!grupo) return null;
  const palabrasGrupo = grupo.text.split(' ');
  const actual = utiles.find((w) => t >= w.start && t <= w.end)?.text ?? null;
  return (
    <div
      style={{
        position: 'absolute',
        left: AREA.left,
        width: AREA.width,
        bottom: 450 + 26,
        textAlign: 'center',
        ...TIPO.subtitulo,
      }}
    >
      {palabrasGrupo.map((p, i) => (
        <span key={i} style={{ color: actual && p === actual ? T.cyan : 'rgba(255,255,255,0.9)', marginRight: 12 }}>
          {p}
        </span>
      ))}
    </div>
  );
};

export const VideoV2: FC<VideoV2Props> = ({ capitulos, palabras, audioSrc, duracion, sitio }) => {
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
      <Subtitulos palabras={palabras} capitulos={capitulos} duracion={duracion} />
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
  palabras: [],
  audioSrc: '',
};
