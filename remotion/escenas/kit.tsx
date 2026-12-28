import type { CSSProperties, FC, ReactNode } from 'react';

export const C = {
  bg: '#000001',
  panel: 'rgba(8,14,20,0.82)',
  text: '#F8F8F8',
  muted: '#8F8F8F',
  cyan: '#00DBDB',
  green: '#00C47F',
  gold: '#EAB532',
  red: '#FF3B4E',
  amber: '#FFB020',
  blue: '#4E82E5',
};

export const FONT_SANS = 'Inter, "Segoe UI", system-ui, sans-serif';
export const FONT_MONO = '"JetBrains Mono", "Cascadia Mono", Consolas, monospace';
export const SAFE = { top: 220, bottom: 450, left: 120, right: 140 };
export const W = 1080;
export const H = 1920;

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const easeOut = (t: number) => 1 - Math.pow(1 - clamp(t), 3);
export const easeOutExpo = (t: number) => (clamp(t) >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp(t)));
export const easeInOut = (t: number) => (clamp(t) < 0.5 ? 4 * clamp(t) ** 3 : 1 - Math.pow(-2 * clamp(t) + 2, 3) / 2);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t);
export const seg = (p: number, start: number, end: number) => clamp((p - start) / Math.max(0.0001, end - start));

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgba(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/** Color de acento segun el tono narrativo: amenaza (rojo/ambar) o proteccion (cian/verde). */
export function toneColor(tone: 'threat' | 'resolved' | 'safe', variant = 0): string {
  if (tone === 'threat') return variant % 2 === 0 ? C.red : C.amber;
  return variant % 2 === 0 ? C.cyan : C.green;
}

export const rand = (seed: number) => {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

type GlassProps = {
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  tone?: 'threat' | 'resolved' | 'safe';
  accent?: string;
  appear?: number;
  style?: CSSProperties;
  children?: ReactNode;
};

/** Ventana original de vidrio (sin marcas reales). */
export const Glass: FC<GlassProps> = ({ x, y, w, h, title, tone = 'safe', accent, appear = 1, style, children }) => {
  const col = accent ?? toneColor(tone);
  const t = clamp(appear);
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: y,
        width: w,
        height: h,
        borderRadius: 28,
        background: `linear-gradient(158deg, ${rgba('#101820', 0.92)} 0%, rgba(3,7,10,0.92) 62%, ${rgba(col, 0.07)} 100%)`,
        border: `1.5px solid ${rgba(col, 0.34)}`,
        boxShadow: `0 24px 70px rgba(0,0,0,0.55), 0 0 60px ${rgba(col, 0.12)}, inset 0 1px 0 rgba(255,255,255,0.08)`,
        overflow: 'hidden',
        opacity: t,
        transform: `translateY(${(1 - t) * 26}px) scale(${0.96 + 0.04 * t})`,
        boxSizing: 'border-box',
        ...style,
      }}
    >
      {title ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '18px 24px', borderBottom: `1px solid ${rgba(col, 0.18)}`, background: 'rgba(0,0,0,0.25)' }}>
          {[0, 1, 2].map((i) => (
            <span key={i} style={{ width: 12, height: 12, borderRadius: 6, background: rgba(col, i === 0 ? 0.75 : 0.3) }} />
          ))}
          <span style={{ marginLeft: 10, fontFamily: FONT_MONO, fontSize: 21, letterSpacing: 3, color: rgba(col, 0.92), textTransform: 'uppercase' }}>{title}</span>
        </div>
      ) : null}
      <div style={{ position: 'relative', width: '100%', height: title ? h - 62 : h }}>{children}</div>
    </div>
  );
};

/** Etiqueta mono en pildora. */
export const Pill: FC<{ text: string; color: string; appear?: number; style?: CSSProperties }> = ({ text, color, appear = 1, style }) => (
  <div
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 10,
      padding: '9px 20px',
      borderRadius: 999,
      background: rgba('#000001', 0.62),
      border: `1.5px solid ${rgba(color, 0.55)}`,
      fontFamily: FONT_MONO,
      fontSize: 24,
      letterSpacing: 3,
      textTransform: 'uppercase',
      color,
      opacity: clamp(appear),
      transform: `translateY(${(1 - clamp(appear)) * 12}px)`,
      whiteSpace: 'nowrap',
      ...style,
    }}
  >
    <span style={{ width: 10, height: 10, borderRadius: 5, background: color, boxShadow: `0 0 14px ${color}` }} />
    {text}
  </div>
);

/** Texto que se escribe (efecto terminal). */
export const Typed: FC<{ text: string; p: number; start?: number; end?: number; style?: CSSProperties }> = ({ text, p, start = 0, end = 1, style }) => {
  const t = seg(p, start, end);
  const n = Math.round(text.length * t);
  const caret = t < 1 && Math.floor(p * 60) % 2 === 0;
  return (
    <span style={{ fontFamily: FONT_MONO, ...style }}>
      {text.slice(0, n)}
      {caret ? '▌' : ''}
    </span>
  );
};

/** Barra de progreso con brillo. */
export const Bar: FC<{ p: number; color: string; h?: number; w?: string | number; label?: string; style?: CSSProperties }> = ({ p, color, h = 14, w = '100%', label, style }) => (
  <div style={{ width: w, ...style }}>
    <div style={{ height: h, borderRadius: h, background: 'rgba(255,255,255,0.09)', overflow: 'hidden' }}>
      <div style={{ width: `${clamp(p) * 100}%`, height: '100%', borderRadius: h, background: `linear-gradient(90deg, ${rgba(color, 0.55)}, ${color})`, boxShadow: `0 0 18px ${rgba(color, 0.6)}` }} />
    </div>
    {label ? <div style={{ marginTop: 10, fontFamily: FONT_MONO, fontSize: 20, letterSpacing: 2, color: C.muted }}>{label}</div> : null}
  </div>
);

/** Cursor propio con clic y onda. */
export const Cursor: FC<{ x: number; y: number; click?: number; opacity?: number; color?: string }> = ({ x, y, click = 0, opacity = 1, color = '#F8F8F8' }) => (
  <div style={{ position: 'absolute', left: x, top: y, opacity, zIndex: 60, pointerEvents: 'none' }}>
    {click > 0 && click < 1 ? (
      <div style={{ position: 'absolute', left: -14 - click * 44, top: -14 - click * 44, width: 28 + click * 88, height: 28 + click * 88, borderRadius: '50%', border: `3px solid ${rgba(color, 1 - click)}`, opacity: 1 - click }} />
    ) : null}
    <svg width="46" height="54" viewBox="0 0 23 27" style={{ filter: 'drop-shadow(0 4px 10px rgba(0,0,0,0.7))' }}>
      <path d="M2 2 L2 22 L7.6 16.8 L11 25 L14.8 23.3 L11.4 15.2 L19 15.2 Z" fill={color} stroke="rgba(0,0,0,0.65)" strokeWidth="1.4" />
    </svg>
  </div>
);

/** Particulas deterministas (barato: 18 circulos). */
export const Particulas: FC<{ p: number; color: string; count?: number; seed?: number }> = ({ p, color, count = 18, seed = 1 }) => {
  const items = Array.from({ length: count }, (_, i) => {
    const bx = rand(seed + i * 3.1) * W;
    const speed = 0.4 + rand(seed + i * 7.7) * 0.9;
    const y = ((rand(seed + i * 5.3) * H + p * speed * H * 0.9) % (H + 120)) - 60;
    const r = 2 + rand(seed + i * 9.1) * 5;
    const o = 0.12 + rand(seed + i * 11.3) * 0.3;
    return <circle key={i} cx={bx + Math.sin((p + i) * 6.28) * 18} cy={y} r={r} fill={color} opacity={o} />;
  });
  return (
    <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }} viewBox={`0 0 ${W} ${H}`}>
      {items}
    </svg>
  );
};

/** Fondo base con luz narrativa segun tono. */
export const SceneBackground: FC<{ tone: 'threat' | 'resolved'; p: number; color: string }> = ({ tone, p, color }) => (
  <>
    <div style={{ position: 'absolute', inset: 0, background: tone === 'threat' ? 'radial-gradient(90% 60% at 50% 8%, rgba(60,8,14,0.75) 0%, rgba(0,0,1,1) 70%)' : 'radial-gradient(90% 60% at 50% 8%, rgba(0,42,44,0.6) 0%, rgba(0,0,1,1) 70%)' }} />
    <div style={{ position: 'absolute', inset: 0, background: `radial-gradient(55% 35% at 22% 12%, ${rgba(color, 0.16 + 0.05 * Math.sin(p * 6.28))} 0%, transparent 70%)` }} />
    <div style={{ position: 'absolute', inset: 0, background: 'radial-gradient(120% 80% at 50% 108%, rgba(0,0,0,0.85) 0%, transparent 60%)' }} />
    <Particulas p={p} color={color} seed={tone === 'threat' ? 3 : 7} />
  </>
);

export const IconCheck: FC<{ color: string; size?: number }> = ({ color, size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="none" stroke={color} strokeWidth="1.8" /><path d="M6.5 12.4 L10.6 16.4 L17.6 8.4" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const IconX: FC<{ color: string; size?: number }> = ({ color, size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="none" stroke={color} strokeWidth="1.8" /><path d="M7.6 7.6 L16.4 16.4 M16.4 7.6 L7.6 16.4" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" /></svg>
);
export const IconLock: FC<{ color: string; size?: number; open?: boolean }> = ({ color, size = 72, open = false }) => (
  <svg width={size} height={size} viewBox="0 0 48 48">
    <rect x="10" y="22" width="28" height="21" rx="5" fill="none" stroke={color} strokeWidth="2.6" />
    <path d={open ? 'M17 22 L17 15 C17 9 31 9 31 15' : 'M17 22 L17 15 C17 7 31 7 31 15 L31 22'} fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" />
    <circle cx="24" cy="32" r="3.2" fill={color} />
  </svg>
);
export const IconShield: FC<{ color: string; size?: number; ok?: boolean }> = ({ color, size = 80, ok = true }) => (
  <svg width={size} height={size} viewBox="0 0 48 48">
    <path d="M24 4 L41 10 L41 24 C41 34 33 41 24 44 C15 41 7 34 7 24 L7 10 Z" fill="none" stroke={color} strokeWidth="2.6" strokeLinejoin="round" />
    {ok ? <path d="M16 24.5 L21.5 30 L32.5 18.5" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : <path d="M17 17 L31 31 M31 17 L17 31" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />}
  </svg>
);
export const IconFile: FC<{ color: string; size?: number }> = ({ color, size = 44 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24"><path d="M6 2.5 H14 L19 7.5 V21.5 H6 Z" fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" /><path d="M14 2.5 V7.5 H19" fill="none" stroke={color} strokeWidth="1.8" /></svg>
);
export const IconMail: FC<{ color: string; size?: number }> = ({ color, size = 40 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke={color} strokeWidth="1.8" /><path d="M3.5 7 L12 13 L20.5 7" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" /></svg>
);
export const IconServer: FC<{ color: string; size?: number }> = ({ color, size = 60 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24"><rect x="3" y="3.5" width="18" height="6.5" rx="2" fill="none" stroke={color} strokeWidth="1.7" /><rect x="3" y="14" width="18" height="6.5" rx="2" fill="none" stroke={color} strokeWidth="1.7" /><circle cx="7" cy="6.7" r="1.1" fill={color} /><circle cx="7" cy="17.2" r="1.1" fill={color} /></svg>
);
export const IconCloud: FC<{ color: string; size?: number }> = ({ color, size = 90 }) => (
  <svg width={size} height={size} viewBox="0 0 48 32"><path d="M14 27 C7.5 27 4 22.6 4 18 C4 13.2 7.8 9.4 12.4 9.4 C14.2 5.4 18 3 22.4 3 C28.4 3 33.2 7.2 34.2 12.6 C38.6 12.8 42 16.2 42 20.2 C42 24 39 27 35 27 Z" fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" /></svg>
);


