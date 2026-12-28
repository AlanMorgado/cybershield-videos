import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from '../../src/config.mjs';
import { loadCatalog, pickTrack } from '../../src/audio/catalog.mjs';
import { mixAudio } from '../../src/audio/mix.mjs';
import { buildTimeline, normalizeScript, scriptProblems } from '../../src/content.mjs';
import { buildSpeechPlan } from '../../src/speech.mjs';
import { synthesize } from '../../src/tts.mjs';
import { buildStoryboard } from '../../src/escenas/storyboard.mjs';
import { buildMontaje } from '../../src/escenas/montaje.mjs';
import { bundleEscenas, LOOPS, prepareRunAssets, renderEscenas } from '../../src/escenas/render.mjs';
import { probeMedia } from '../../src/render.mjs';

const OUT = abs('out/muestras');
const PUBLIC = path.join(OUT, '_public');
const TAGS = ['#ciberseguridad', '#empresas', '#respaldo', '#soporte', '#mexico'];

const log = { info: (m) => console.log(`[muestras] ${m}`), warn: (m) => console.warn(`[muestras] WARN ${m}`), error: (m) => console.error(`[muestras] ERROR ${m}`) };

const DESCR = (a, b, c) => ({
  linkedin: `${a} ${b} ${c}`,
  facebook: `${a} ${c}`,
  instagram: `${b} ${c}`,
  youtube: `${a} ${b}`,
  tiktok: `${b}`,
});

const PREGUNTAS = {
  alerta: '¿Qué revisarías primero en tu red?',
  tip: '¿Cuál de estos pasos aplicarías hoy?',
  red_asistida: '¿Revisarías tu red con IA?',
  diagnostico: '¿Por dónde empezarías?',
  mito_realidad: '¿Conocías este riesgo?',
  pregunta_semana: '¿Cómo lo resuelves en tu empresa?',
};

const SAMPLES = [
  {
    slug: 'ransomware',
    spec: { seriesId: 'alerta', theme: 'Alerta de la semana', label: 'LUNES', pillar: 'Seguridad Informática', mood: 'tenso' },
    script: {
      title: 'Ransomware: cuando tus archivos amanecen bloqueados',
      hookLine: '¿Tus archivos están a salvo?',
      hook: 'Imagina que un lunes abres tu carpeta y todo está cifrado. ¿Qué harías?',
      points: [
        'Los archivos quedan secuestrados y el atacante pide un pago.',
        'Con CyberShield TI, el respaldo verificado permite restaurar sin pagar.',
        'Revisamos tu operación y te decimos qué riesgos hay, sin tocar nada.',
      ],
      cta: 'Agenda tu diagnóstico gratuito',
      claims: { hook: ['C02'], points: [['C02'], ['I03'], ['B19']], cta: ['B04'] },
      hashtags: TAGS,
      descriptions: DESCR(
        'Un lunes cualquiera tus archivos pueden amanecer cifrados. La diferencia está en tener un respaldo verificado y un plan claro.',
        'Revisamos tu operación y te decimos qué riesgos hay, sin tocar nada.',
        'Antes de cualquier cambio, autorizas por escrito.',
      ),
    },
  },
  {
    slug: 'phishing',
    spec: { seriesId: 'pregunta_semana', theme: 'Pregunta de la semana', label: 'SÁBADO', pillar: 'Seguridad Informática', mood: 'ligero' },
    script: {
      title: 'Phishing: el correo que parece real',
      hookLine: '¿Ese correo es real?',
      hook: '¿Sabes distinguir un correo falso de uno real?',
      points: [
        'Por ejemplo, imagina que llega un aviso de tu banco con un enlace.',
        'Filtramos el correo falso y lo bloqueamos antes de que hagas clic.',
        'Red Asistida con IA revisa tu red y ordena los riesgos por prioridad.',
      ],
      cta: 'Agenda tu diagnóstico gratuito',
      claims: { hook: ['C02'], points: [['C02'], ['C01'], ['R02']], cta: ['B04'] },
      hashtags: TAGS,
      descriptions: DESCR(
        'Un correo que parece de tu banco puede ser un intento de phishing. Filtramos el correo falso antes de que hagas clic.',
        'Red Asistida con IA revisa tu red y ordena los riesgos por prioridad.',
        'Un consultor valida cada recomendación y nada cambia sin tu autorización por escrito.',
      ),
    },
  },
  {
    slug: 'respaldo',
    spec: { seriesId: 'tip', theme: 'Tip práctico', label: 'MARTES', pillar: 'Soluciones en la Nube', mood: 'ligero' },
    script: {
      title: 'Respaldo: recupera tu información cuando más importa',
      hookLine: '¿Tu respaldo funciona?',
      hook: '¿Tu respaldo funciona cuando de verdad lo necesitas?',
      points: [
        'Imagina que un lunes tu servidor falla y nadie puede trabajar.',
        'Respaldos automáticos, validación de recuperación y monitoreo continuo de tu información.',
        'Así podemos restaurar tu operación completa y seguir trabajando sin depender de un rescate.',
      ],
      cta: 'Agenda tu diagnóstico gratuito',
      claims: { hook: ['I03'], points: [['I04'], ['I03'], ['I03']], cta: ['B04'] },
      hashtags: TAGS,
      descriptions: DESCR(
        'Un respaldo que nunca pruebas no es un respaldo. Respaldos automáticos, validación de recuperación y monitoreo continuo.',
        'Así podemos restaurar tu operación completa sin depender de un rescate.',
        'Revisamos tu operación y te decimos qué riesgos hay, sin tocar nada.',
      ),
    },
  },
  {
    slug: 'diagnostico-gratuito',
    spec: { seriesId: 'diagnostico', theme: 'Diagnóstico gratuito', label: 'DOMINGO', pillar: 'Soporte y Consultoría', mood: 'confiable' },
    script: {
      title: 'Diagnóstico gratuito: revisa tu operación sin tocar nada',
      hookLine: '¿Por dónde empezar?',
      hook: '¿Por dónde empiezas si no sabes qué revisar primero?',
      points: [
        'Por ejemplo, imagina que tu equipo no puede abrir el correo un lunes.',
        'Revisamos tu operación y te decimos qué riesgos hay, sin tocar nada.',
        'Recibes una propuesta por escrito y el diagnóstico queda claro, sin compromiso.',
      ],
      cta: 'Agenda tu diagnóstico gratuito',
      claims: { hook: ['B18'], points: [['B05'], ['B19'], ['B20']], cta: ['B04'] },
      hashtags: TAGS,
      descriptions: DESCR(
        'El diagnóstico gratuito te da orden: revisamos tu operación y te decimos qué riesgos hay, sin tocar nada.',
        'Después recibes una propuesta con alcance y precio por escrito, sin compromiso.',
        'Un consultor valida cada recomendación y nada cambia sin tu autorización por escrito.',
      ),
    },
  },
];

function escenasProps({ cfg, spec, script, timeline, montaje, audioSrc }) {
  return {
    width: cfg.video.width,
    height: cfg.video.height,
    fps: cfg.video.fps,
    durationSeconds: montaje.durationSeconds,
    shots: montaje.shots.map((s) => ({ sceneId: s.sceneId, start: s.start, duration: s.duration, mode: s.mode, camera: s.camera, transition: s.transition, texto: s.texto, frase: s.frase })),
    audioSrc,
    logoSrc: 'work/logo.png',
    brandName: cfg.brand.name,
    theme: spec.theme,
    hookLine: script.hookLine,
    site: cfg.brand.site,
    cta: script.cta,
    tagline: cfg.brand.tagline,
    accent: '#00DBDB',
    accentAlt: '#00C47F',
    words: timeline.words,
    closingStart: timeline.closingStart,
    taglineStart: timeline.taglineStart,
    commentQuestion: PREGUNTAS[spec.seriesId] ?? '¿Por dónde empezarías?',
    loops: LOOPS,
  };
}

async function runSample(cfg, catalog, sample, serveUrl) {
  const dir = path.join(OUT, sample.slug);
  const workDir = path.join(dir, 'work');
  const workVideoDir = path.join(workDir, 'video_1');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(workVideoDir, { recursive: true });

  const t0 = Date.now();
  const script = normalizeScript(sample.script);
  const problems = scriptProblems(script, cfg);
  if (problems.length) throw new Error(`guion invalido (${sample.slug}): ${problems.join('; ')}`);
  log.info(`${sample.slug}: guion valido (claims ${JSON.stringify(script.claims)})`);

  const tSb = Date.now();
  const storyboard = await buildStoryboard({ cfg, script });
  if (!storyboard.ok) throw new Error(`storyboard no congruente (${sample.slug}): ${storyboard.motivo}`);
  log.info(`${sample.slug}: storyboard ok (${((Date.now() - tSb) / 1000).toFixed(1)} s) · ${storyboard.escenas.map((e) => `${e.escena}:${e.modo}`).join(' > ')}`);

  const tVoice = Date.now();
  const speech = buildSpeechPlan({ cfg, script });
  const mp3Path = path.join(workVideoDir, 'voice.mp3');
  const wordsPath = path.join(workVideoDir, 'words.json');
  const { words } = await synthesize({ speech, cfg, mp3Path, wordsPath });
  const voiceSeconds = (Date.now() - tVoice) / 1000;
  const timeline = buildTimeline(script, cfg, words);

  const { track: music } = pickTrack(catalog, { mood: sample.spec.mood, lastUsed: [], noRepeat: 0 });
  const montaje = buildMontaje({ cfg, timeline, storyboard, music, dateStr: `muestra-${sample.slug}` });
  log.info(`${sample.slug}: montaje ${montaje.shots.length} tomas · ${montaje.sequence.join(' > ')} · ${montaje.durationSeconds} s`);

  const tAudio = Date.now();
  const audio = await mixAudio({ cfg, workVideoDir, timeline, music, log, extraCues: montaje.extraCues });
  const audioSeconds = (Date.now() - tAudio) / 1000;

  fs.mkdirSync(path.join(PUBLIC, 'work', 'video_1'), { recursive: true });
  fs.copyFileSync(abs('assets/logo.png'), path.join(PUBLIC, 'work', 'logo.png'));
  prepareRunAssets(path.join(PUBLIC, 'work'));
  fs.copyFileSync(path.join(workVideoDir, 'mix.wav'), path.join(PUBLIC, 'work', 'video_1', 'mix.wav'));

  const outputLocation = path.join(dir, 'video.mp4');
  const tRender = Date.now();
  await renderEscenas({
    serveUrl,
    inputProps: escenasProps({ cfg, spec: sample.spec, script, timeline, montaje, audioSrc: 'work/video_1/mix.wav' }),
    outputLocation,
    cfg,
    log,
  });
  const renderSeconds = (Date.now() - tRender) / 1000;
  const info = await probeMedia(outputLocation);
  const frames = Math.ceil(montaje.durationSeconds * cfg.video.fps);
  const total = (Date.now() - t0) / 1000;

  const video = {
    slug: sample.slug,
    spec: sample.spec,
    title: script.title,
    hookLine: script.hookLine,
    narration: speech.narration,
    claims: script.claims,
    storyboard: {
      escenas: storyboard.escenas.map((e) => ({ frase: e.frase, escena: e.escena, modo: e.modo, camara: e.camara, texto: e.texto })),
      genericas: storyboard.genericas,
      distintas: storyboard.distintas,
      ratioGenericas: storyboard.ratio,
    },
    montaje: { shots: montaje.shots, sequence: montaje.sequence, durationSeconds: montaje.durationSeconds, bpm: montaje.bpm },
    audio: { voice: speech.profile.es ?? speech.profile.model, profile: speech.profile.letter, music: music.file, license: music.license, lufs: audio.stats.lufs },
    video: `out/muestras/${sample.slug}/video.mp4`,
    durationSeconds: info.durationSeconds,
    validation: info,
    times: {
      storyboardSeconds: Number(((Date.now() - tSb) / 1000).toFixed(1)),
      voiceSeconds: Number(voiceSeconds.toFixed(1)),
      audioSeconds: Number(audioSeconds.toFixed(1)),
      renderSeconds: Number(renderSeconds.toFixed(1)),
      totalSeconds: Number(total.toFixed(1)),
      frames,
      msPerFrame: Math.round((renderSeconds * 1000) / frames),
    },
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify(video, null, 2) + '\n', 'utf8');
  log.info(`muestra ${sample.slug}: ${info.durationSeconds?.toFixed(1)} s (${info.width}x${info.height}, audio=${info.hasAudio}) · render ${renderSeconds.toFixed(1)} s (${video.times.msPerFrame} ms/fotograma) · total ${total.toFixed(1)} s`);
  return video;
}

async function main() {
  const cfg = loadConfig();
  const catalog = loadCatalog(cfg);
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const only = onlyArg ? onlyArg.split('=')[1].split(',').map((s) => s.trim()) : null;
  const list = only ? SAMPLES.filter((s) => only.includes(s.slug)) : SAMPLES;
  fs.mkdirSync(PUBLIC, { recursive: true });
  prepareRunAssets(path.join(PUBLIC, 'work'));
  const tBundle = Date.now();
  const serveUrl = await bundleEscenas(PUBLIC);
  log.info(`bundle en ${((Date.now() - tBundle) / 1000).toFixed(1)} s`);
  const results = [];
  for (const sample of list) results.push(await runSample(cfg, catalog, sample, serveUrl));
  const summaryPath = path.join(OUT, 'muestras.json');
  let prev = [];
  try {
    prev = JSON.parse(fs.readFileSync(summaryPath, 'utf8'));
  } catch {
    prev = [];
  }
  const fresh = results.map((r) => ({ slug: r.slug, durationSeconds: r.durationSeconds, escenas: r.montaje.sequence, claims: r.claims, times: r.times }));
  const bySlug = new Map([...(Array.isArray(prev) ? prev : []), ...fresh].map((e) => [e.slug, e]));
  const merged = SAMPLES.map((s) => bySlug.get(s.slug)).filter(Boolean);
  fs.writeFileSync(summaryPath, JSON.stringify(merged, null, 2) + '\n', 'utf8');
}

await main();



