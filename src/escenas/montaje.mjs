import { CAMARAS, escenaInfo } from './catalogo.mjs';
import { rand01, seedOf } from '../stock.mjs';

const PARTE_OBJETIVO = 2.5;

const SFX = {
  cifrado: { file: 'assets/audio/sfx/tecleo.wav', frac: 0.25 },
  restauracion: { file: 'assets/audio/sfx/barrido_escaneo.wav', frac: 0.3 },
  alerta: { file: 'assets/audio/sfx/blip_1.wav', frac: 0.35 },
  clic: { file: 'assets/audio/sfx/blip_2.wav', frac: 0.4 },
  whoosh: { file: 'assets/audio/sfx/whoosh.wav', frac: 0.2 },
  golpe: { file: 'assets/audio/sfx/golpe_grave.wav', frac: 0.05 },
};

/** Parte las palabras del timeline en frases (por signo final o cambio de segmento). */
export function spansFromTimeline(timeline) {
  const words = timeline.words ?? [];
  const spans = [];
  let cur = null;
  const flush = () => {
    if (cur) {
      spans.push(cur);
      cur = null;
    }
  };
  for (const w of words) {
    if (cur && w.seg !== cur.seg) flush();
    if (!cur) cur = { text: '', start: w.start, end: w.end, seg: w.seg };
    cur.text += `${cur.text ? ' ' : ''}${w.text}`;
    cur.end = w.end;
    if (/[.!?…]$/.test(w.text)) flush();
  }
  flush();
  return spans;
}

/**
 * Montaje: frases -> tomas. Gancho de 0 a 2 s con el peor escenario, escalada, giro con la
 * misma escena en modo protegido, resultado y cierre con cta_card.
 */
export function buildMontaje({ cfg, timeline, storyboard, music, dateStr }) {
  const seed = seedOf(dateStr ?? 'x');
  const MAX_VISUAL = Number(cfg.escenas?.max_cambio_visual_seconds ?? 3.0);
  const MIN_VISUAL = Number(cfg.escenas?.min_cambio_visual_seconds ?? 1.5);
  const totalEnd = Number((timeline.durationSeconds + (cfg.video.hold_seconds ?? 0.7)).toFixed(2));
  const closingStart = Number(Math.min(totalEnd - 0.8, timeline.closingStart).toFixed(2));
  const spans = spansFromTimeline(timeline);
  const byKind = {};
  for (const s of spans) {
    byKind[s.seg] = byKind[s.seg] ?? [];
    byKind[s.seg].push(s);
  }

  const entries = (storyboard?.escenas ?? []).filter((e) => e.kind !== 'closing');
  const used = {};
  const raw = entries.map((e, idx) => {
    const list = byKind[e.kind] ?? [];
    const k = used[e.kind] ?? 0;
    used[e.kind] = k + 1;
    const span = list[k] ?? list[list.length - 1] ?? null;
    const start = span ? span.start : 0;
    const end = span ? span.end : start + 1.6;
    return { ...e, start, end, first: idx === 0 };
  });

  raw.sort((a, b) => a.start - b.start);
  let cursor = 0;
  const continuos = raw.map((s, i) => {
    const start = i === 0 ? 0 : cursor;
    const end = i === raw.length - 1 ? closingStart : Math.max(start + 0.9, Math.min(closingStart, s.end));
    cursor = end;
    return { ...s, start, end };
  });
  if (continuos.length) continuos[continuos.length - 1].end = closingStart;

  const unidas = [];
  for (const s of continuos) {
    const dur = s.end - s.start;
    if (dur < MIN_VISUAL && unidas.length) {
      const prev = unidas[unidas.length - 1];
      prev.end = s.end;
      if (!prev.texto && s.texto) prev.texto = s.texto;
      continue;
    }
    unidas.push({ ...s });
  }
  const tomas = [];
  for (const s of unidas) {
    const dur = s.end - s.start;
    if (dur > MAX_VISUAL) {
      const partes = Math.max(2, Math.round(dur / PARTE_OBJETIVO));
      const camaras = escenaInfo(s.escena)?.camaras ?? CAMARAS;
      // Cortes internos con variacion de +/-0.3 s sembrada por fecha (menos robotico).
      const bounds = [];
      for (let k = 0; k <= partes; k += 1) {
        let b = s.start + (dur * k) / partes;
        if (k > 0 && k < partes) {
          b += (rand01(seed + k * 3.7 + s.start * 1.3) - 0.5) * 0.6;
          b = Math.max(s.start + 0.9, Math.min(s.end - 0.9, b));
        }
        bounds.push(b);
      }
      for (let k = 0; k < partes; k += 1) {
        const a = bounds[k];
        const b = bounds[k + 1];
        tomas.push({ ...s, start: a, end: b, camara: camaras[(k + 1) % camaras.length], texto: k === 0 ? s.texto : '' });
      }
    } else {
      tomas.push({ ...s });
    }
  }

  // Giro: la primera toma protegida repite la escena de la amenaza, ahora resuelta.
  const escenaAmenaza = tomas.find((t) => t.modo === 'threat')?.escena ?? null;
  let giroHecho = false;
  for (const t of tomas) {
    if (!giroHecho && t.modo === 'resolved' && escenaAmenaza) {
      t.escena = escenaAmenaza;
      giroHecho = true;
    }
  }

  const transiciones = ['flash', 'whip', 'zoom', 'push'];
  let camAnterior = null;
  const shots = tomas.map((t, i) => {
    let cam = t.camara;
    if (!CAMARAS.includes(cam) || cam === camAnterior) {
      const lista = escenaInfo(t.escena)?.camaras ?? CAMARAS;
      cam = lista[(i + 1) % lista.length];
      if (cam === camAnterior) cam = CAMARAS[(i + 2) % CAMARAS.length];
    }
    camAnterior = cam;
    return {
      sceneId: t.escena,
      start: Number(t.start.toFixed(2)),
      duration: Number((t.end - t.start).toFixed(2)),
      mode: t.modo,
      camera: cam,
      transition: i === 0 ? 'cut' : transiciones[Math.floor(rand01(seed + i * 7.7 + 0.31) * transiciones.length) % transiciones.length],
      texto: t.texto || '',
      frase: t.frase,
    };
  });

  const cierreDur = Math.max(1.4, totalEnd - closingStart);
  shots.push({
    sceneId: 'cta_card',
    start: closingStart,
    duration: Number(cierreDur.toFixed(2)),
    mode: 'resolved',
    camera: 'dolly_in',
    transition: 'flash',
    texto: '',
    frase: 'cierre',
  });

  const extraCues = [];
  shots.forEach((s, i) => {
    if (i > 0) extraCues.push({ file: 'assets/audio/sfx/whoosh.wav', at: Math.max(0, s.start - 0.17) });
    const info = escenaInfo(s.sceneId);
    const base = SFX[info?.sfx] ?? SFX.clic;
    extraCues.push({ file: base.file, at: s.start + s.duration * base.frac });
    if (s.mode === 'threat' && (s.sceneId === 'ransomware_lock' || s.sceneId === 'server_down')) {
      extraCues.push({ file: 'assets/audio/sfx/golpe_grave.wav', at: s.start + s.duration * 0.55 });
    }
    if (s.sceneId === 'cta_card') extraCues.push({ file: 'assets/audio/sfx/golpe_grave.wav', at: s.start + 0.05 });
  });

  return {
    shots,
    sequence: shots.map((s) => `${s.sceneId}:${s.mode}`),
    durationSeconds: totalEnd,
    closingStart,
    fps: cfg.video.fps ?? 30,
    bpm: music?.bpm ?? null,
    extraCues,
    distinctScenes: new Set(shots.filter((s) => s.sceneId !== 'cta_card').map((s) => s.sceneId)).size,
  };
}

