import { narrationParts } from './content.mjs';
import { UserFacingError } from './errors.mjs';
import { loadLexicon, normKey } from './lexicon.mjs';

export { loadLexicon, normKey };
const splitWords = (s) => String(s).trim().split(/\s+/).filter(Boolean);

const ES_STOP = new Set([
  'el', 'la', 'los', 'las', 'de', 'que', 'y', 'en', 'un', 'una', 'para', 'con', 'por', 'es', 'su', 'se', 'del', 'al',
  'no', 'mas', 'lo', 'como', 'pero', 'si', 'tu', 'tus', 'sus', 'este', 'esta', 'eso', 'son', 'sin',
]);

export function profileFor(cfg, letter = null) {
  const voice = cfg.voice ?? {};
  const key = String(letter ?? voice.profile ?? 'G').toUpperCase();
  const profile = voice.profiles?.[key];
  if (!profile) {
    throw new UserFacingError(`Perfil de voz desconocido: ${key}. Revisa voice.profiles en config.yaml.`);
  }
  return {
    letter: key,
    ...profile,
    engine: profile.engine ?? 'edge',
    rate: profile.rate ?? voice.rate ?? '-5%',
    pitch: profile.pitch ?? voice.pitch ?? '+0Hz',
    sentencePauseMs: voice.sentence_pause_ms ?? 220,
    ideaPauseMs: voice.idea_pause_ms ?? 450,
    highpassHz: voice.highpass_hz ?? 80,
    targetLufs: voice.target_lufs ?? -16,
  };
}

export function voiceProfile(cfg, letter = null) {
  return profileFor(cfg, letter);
}

export function voiceLabel(profile) {
  const base =
    profile.engine === 'piper'
      ? `piper ${profile.model}`
      : profile.engine === 'gemini'
        ? `gemini ${profile.model} (${profile.voiceName})`
        : profile.es;
  return `${profile.letter}: ${profile.label} (${base}${profile.en ? ' + ' + profile.en : ''})`;
}

function matchTermAt(words, index, terms, skip) {
  const keys = words.slice(index).map((w) => normKey(w.word));
  for (const term of terms) {
    if (keys.length < term.keys.length) continue;
    let ok = true;
    for (let k = 0; k < term.keys.length; k += 1) {
      if (skip.has(index + k)) {
        ok = false;
        break;
      }
      const want = term.keys[k];
      const got = keys[k];
      const plural = k === term.keys.length - 1 && (got === `${want}s` || got === `${want}es`);
      if (got !== want && !plural) {
        ok = false;
        break;
      }
    }
    if (ok) return term;
  }
  return null;
}

function findMatches(words, terms) {
  const matches = new Map();
  const skip = new Set();
  for (let i = 0; i < words.length; i += 1) {
    if (skip.has(i)) continue;
    const term = matchTermAt(words, i, terms, skip);
    if (!term) continue;
    matches.set(i, term);
    for (let k = i + 1; k < i + term.keys.length; k += 1) skip.add(k);
  }
  return matches;
}

function sentenceEndPunct(words) {
  if (!words.length) return '.';
  const m = /[.!?…]+$/.exec(words[words.length - 1].word);
  return m ? m[0] : '.';
}

function spokenTokensFor(term, origs) {
  const sayTokens = splitWords(term.say);
  return sayTokens.map((text, j) => ({ text, orig: origs[Math.min(j, origs.length - 1)] }));
}

function sentencePieces({ words, matches, profile }) {
  const pieces = [];
  let buffer = [];
  const flush = () => {
    if (!buffer.length) return;
    pieces.push({ lang: 'es', voice: profile.es, text: buffer.map((t) => t.text).join(' '), tokens: buffer.map((t) => ({ text: t.text, orig: t.orig })) });
    buffer = [];
  };
  for (let i = 0; i < words.length; i += 1) {
    const term = matches.get(i);
    if (term) {
      const taken = words.slice(i, i + term.keys.length);
      const origs = taken.map((w) => w.orig);
      buffer.push(...spokenTokensFor(term, origs));
      i += term.keys.length - 1;
      continue;
    }
    buffer.push({ text: words[i].word, orig: words[i].orig });
  }
  flush();
  return pieces;
}

/** Plan de habla: utterances (cada una se sintetiza aparte) + joins (silencio o mezcla tras cada una). */
export function buildSpeechPlan({ cfg, script, letter = null }) {
  return planParts({ cfg, parts: narrationParts(script, cfg), profile: voiceProfile(cfg, letter) });
}

export function planParts({ cfg, parts, profile }) {
  const lexicon = loadLexicon(cfg);
  const terms = profile.lexicon ? lexicon.terms : [];
  const narration = parts.join(' ');
  const signature = `${profile.letter}|${profile.rate}|${profile.pitch}|${profile.lexicon ? lexicon.fingerprint : 'x'}`;

  // Gemini TTS: una sola peticion por video (la cuota gratuita limita peticiones por minuto).
  if (profile.engine === 'gemini') {
    let orig = 0;
    const words = [];
    for (const part of parts) for (const word of splitWords(part)) words.push({ word, orig: orig++ });
    const matches = profile.lexicon ? findMatches(words, terms) : new Map();
    const tokens = [];
    for (let i = 0; i < words.length; i += 1) {
      const term = matches.get(i);
      if (term) {
        const taken = words.slice(i, i + term.keys.length);
        tokens.push(...spokenTokensFor(term, taken.map((w) => w.orig)));
        i += term.keys.length - 1;
        continue;
      }
      tokens.push({ text: words[i].word, orig: words[i].orig });
    }
    const text = tokens.map((t) => t.text).join(' ');
    return {
      narration,
      signature,
      profile,
      utterances: [{ lang: 'es', voice: profile.voiceName ?? profile.es, text, tokens }],
      joins: [],
    };
  }

  // Perfil "directo" (sin lexico, pausas ni hibrido): un solo bloque, como antes.
  if (!profile.lexicon && !profile.pauses) {
    let orig = 0;
    const tokens = [];
    for (const part of parts) for (const word of splitWords(part)) tokens.push({ text: word, orig: orig++ });
    return { narration, signature, profile, utterances: [{ lang: 'es', voice: profile.es, text: narration, tokens }], joins: [] };
  }

  const utterances = [];
  const joins = [];
  let orig = 0;
  parts.forEach((part, ideaIndex) => {
    void ideaIndex;
    const sentences = part.match(/[^.!?…]+[.!?…]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [part];
    sentences.forEach((sentence, sentenceIndex) => {
      const words = splitWords(sentence).map((word) => ({ word, orig: orig++ }));
      const pieces = sentencePieces({ words, matches: findMatches(words, terms), profile });
      const endPunct = sentenceEndPunct(words);
      const last = pieces[pieces.length - 1];
      if (last && !/[.!?…]$/.test(last.text)) last.text += endPunct;
      pieces.forEach((piece, pieceIndex) => {
        if (utterances.length) {
          if (pieceIndex > 0) joins.push({ silenceMs: 0, crossfadeMs: profile.crossfadeMs });
          else if (sentenceIndex === 0) joins.push({ silenceMs: profile.ideaPauseMs, crossfadeMs: 0 });
          else joins.push({ silenceMs: profile.sentencePauseMs, crossfadeMs: 0 });
        }
        utterances.push(piece);
      });
    });
  });
  return { narration, signature, profile, utterances, joins };
}

export function speechSignature(cfg, letter = null) {
  const profile = voiceProfile(cfg, letter);
  const lexicon = loadLexicon(cfg);
  return `${profile.letter}|${profile.rate}|${profile.pitch}|${profile.lexicon ? lexicon.fingerprint : 'x'}`;
}
