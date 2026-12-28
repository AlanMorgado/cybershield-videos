export type Word = {
  text: string;
  start: number;
  end: number;
  seg: string;
};

export const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';

export const COLORS = {
  bg: '#00080D',
  panel: 'rgba(0,8,13,0.72)',
  text: '#F2FAFC',
  soft: 'rgba(234,248,250,0.92)',
  cyan: '#00E8E8',
  cyanDim: 'rgba(0,232,232,0.32)',
  cyanLine: 'rgba(0,232,232,0.2)',
  blue: '#2F7BFF',
};

/** Zona segura comun a TikTok, Reels y Shorts (pixeles desde cada borde). */
export const SAFE = { top: 220, bottom: 450, left: 120, right: 140 };

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Mayusculas sin tilde para textos en pantalla. */
export const upper = (s: string) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** Quita puntuacion final para rotulos. */
export const stripPunct = (s: string) => String(s).replace(/[.,;:]+$/g, '');

export type SubtitleGroup = { words: Word[]; start: number; end: number };

export function groupSubtitles(words: Word[], maxWords = 3, maxChars = 26): SubtitleGroup[] {
  const groups: SubtitleGroup[] = [];
  let current: Word[] = [];
  const flush = () => {
    if (current.length) {
      groups.push({ words: current, start: current[0].start, end: current[current.length - 1].end });
      current = [];
    }
  };
  for (const word of words) {
    current.push(word);
    const chars = current.reduce((n, w) => n + w.text.length + 1, -1);
    const endsSentence = /[.,;:!?]$/.test(word.text);
    if (current.length >= maxWords || chars >= maxChars || (endsSentence && current.length >= 2)) flush();
  }
  flush();
  return groups;
}
