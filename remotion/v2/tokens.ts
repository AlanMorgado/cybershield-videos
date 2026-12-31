/** Tokens del ADN visual v2 (seccion 4). Todo el sistema de plantillas sale de aqui. */
export const T = {
  bg: '#020A16',
  grid: 'rgba(255,255,255,0.03)',
  gridStep: 48,
  panel: '#0B1621',
  panelBorder: 'rgba(255,255,255,0.10)',
  radius: 12,
  compareSin: '#0F1114',
  compareCon: '#02131F',
  text: '#FFFFFF',
  support: '#8FA3B8',
  orange: '#F89810',
  cyan: '#00D8E8',
};

export const W = 1080;
export const H = 1920;
export const SAFE = { top: 220, bottom: 450, left: 120, right: 140 };
export const AREA = {
  left: SAFE.left,
  right: W - SAFE.right,
  top: SAFE.top,
  bottom: H - SAFE.bottom,
  width: W - SAFE.left - SAFE.right,
};

export const FONT_TITLE = "'Space Grotesk', 'Segoe UI', system-ui, sans-serif";
export const FONT_MONO = "'Space Mono', 'Cascadia Mono', Consolas, monospace";

export const MOTION = {
  spring: { stiffness: 180, damping: 22, mass: 1 },
  offsetY: 24,
  staggerMs: [150, 250],
  pushFrom: 1.0,
  pushTo: 1.04,
  parallax: 8,
  scanBand: 240,
  scanCycleSeconds: 6,
};

export const TIPO = {
  titular: { fontFamily: FONT_TITLE, fontWeight: 700, fontSize: 92, lineHeight: 0.92 },
  cifra: { fontFamily: FONT_TITLE, fontWeight: 700, fontSize: 168, lineHeight: 0.9 },
  etiqueta: { fontFamily: FONT_MONO, fontWeight: 700, fontSize: 26, letterSpacing: '0.12em', textTransform: 'uppercase' as const },
  apoyo: { fontFamily: FONT_TITLE, fontWeight: 500, fontSize: 38, lineHeight: 1.35 },
  subtitulo: { fontFamily: FONT_MONO, fontWeight: 700, fontSize: 34, lineHeight: 1.2 },
};

export const acentoDe = (nombre: string): string => (nombre === 'cyan' ? T.cyan : T.orange);
