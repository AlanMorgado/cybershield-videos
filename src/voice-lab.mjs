import fs from 'node:fs';
import path from 'node:path';
import { abs, loadConfig } from './config.mjs';
import { UserFacingError } from './errors.mjs';
import { createLogger } from './logger.mjs';
import { planParts, profileFor, voiceLabel } from './speech.mjs';
import { readState, saveState } from './state.mjs';
import { synthesize } from './tts.mjs';
import { answerCallback, clearKeyboard, getUpdates, inlineKeyboard, ownerChatId, sendAudio, sendMessage } from './telegram.mjs';

const log = createLogger('voice-lab');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const LETTERS = ['G', 'J', 'D'];

const DESCRIPTIONS = {
  G: 'Piper local es_MX-claude-high (mujer, sin costo, sin internet)',
  J: 'Gemini TTS (requiere plan de pago segun la documentacion oficial)',
  D: 'edge-tts es-MX-JorgeNeural (voz en la nube de Microsoft)',
};

const SHORT = { G: 'Piper', J: 'Gemini TTS', D: 'edge-tts' };

export const VOICE_LAB_PHRASES = [
  'Protege tu empresa con respaldos probados y contraseñas seguras.',
  'Revisa tu firewall, detecta el phishing y protege tus datos del ransomware con Zero Trust.',
  'Imagina que un lunes tu equipo no puede abrir el correo. ¿Qué harías?',
];

function kbLab(letters) {
  return inlineKeyboard([letters.map((letter) => ({ text: `${letter} · ${SHORT[letter]}`, data: `vl|${letter}` }))]);
}

export async function runVoiceLab({ timeoutMinutes = 15, variants = null } = {}) {
  const cfg = loadConfig();
  const chatId = ownerChatId();
  if (!chatId) throw new UserFacingError('Falta TELEGRAM_CHAT_ID en los secretos.');
  const dir = abs('out/voice-lab');
  fs.mkdirSync(dir, { recursive: true });
  const selected = (Array.isArray(variants) && variants.length ? variants : LETTERS).map((v) => String(v).toUpperCase());
  for (const letter of selected) {
    if (!LETTERS.includes(letter)) throw new UserFacingError(`Variante desconocida: ${letter} (usa ${LETTERS.join(', ')}).`);
  }
  const state = readState();
  log.info(`voice-lab: perfiles ${selected.join(', ')}; perfil actual ${state.voiceProfile ?? cfg.voice?.profile}`);

  const available = [];
  const results = [];
  for (const letter of selected) {
    const profile = profileFor(cfg, letter);
    const plan = planParts({ cfg, parts: VOICE_LAB_PHRASES, profile });
    const mp3Path = path.join(dir, `voz_${letter}.mp3`);
    const wordsPath = path.join(dir, `voz_${letter}.words.json`);
    const started = Date.now();
    try {
      const { stats } = await synthesize({ speech: plan, cfg, mp3Path, wordsPath });
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      log.info(`variante ${letter} lista: ${voiceLabel(profile)} · ${stats?.durationSeconds ?? '?'} s · ${seconds} s de sintesis`);
      await sendAudio(chatId, mp3Path, {
        title: `Voz ${letter} - ${profile.label}`,
        caption: `${letter} · ${profile.label}\n(${DESCRIPTIONS[letter]})\nDuracion ${stats?.durationSeconds ?? '?'} s · sintesis ${seconds} s`,
        duration: stats?.durationSeconds,
      });
      available.push(letter);
      results.push(`${letter}: ${voiceLabel(profile)} · ${stats?.durationSeconds ?? '?'} s de audio en ${seconds} s · ${plan.utterances.length} segmentos`);
    } catch (err) {
      const detail = String(err.message ?? err).slice(0, 300);
      log.warn(`variante ${letter} no disponible: ${detail}`);
      results.push(`${letter}: NO DISPONIBLE · ${detail}`);
      await sendMessage(chatId, `Variante ${letter} (${DESCRIPTIONS[letter]}) no disponible en este ejecutor:\n${detail}`);
    }
  }
  if (!available.length) throw new UserFacingError('Ninguna variante de voz funciono en este ejecutor.');

  const intro = [
    'Laboratorio de voz en GitHub Actions (Linux). Misma muestra en cada variante:',
    '1) Espanol. 2) Espanol con firewall, phishing, ransomware y Zero Trust. 3) Ejemplo hipotetico.',
    '',
    ...results,
    '',
    'La que toques queda como voz oficial del proyecto y se aplica a todos los videos.',
  ].join('\n');
  const msg = await sendMessage(chatId, intro, { keyboard: kbLab(available) });
  state.voiceLab = {
    activeUntil: new Date(Date.now() + timeoutMinutes * 60000).toISOString(),
    letters: available,
    messageId: msg.message_id,
  };
  saveState(state);
  log.info(`audios ${available.join(', ')} enviados; esperando eleccion (${timeoutMinutes} min)`);

  let offset = state.telegramOffset ?? null;
  const deadline = Date.now() + timeoutMinutes * 60000;
  while (Date.now() < deadline) {
    let updates;
    try {
      updates = await getUpdates({ offset, timeoutSeconds: 20 });
    } catch (err) {
      log.warn(`getUpdates: ${err.message}`);
      await sleep(4000);
      continue;
    }
    for (const update of updates ?? []) {
      offset = update.update_id + 1;
      state.telegramOffset = offset;
      saveState(state);
      const cb = update.callback_query;
      if (!cb) continue;
      if (String(cb.message?.chat?.id ?? cb.from?.id ?? '') !== String(chatId)) {
        await answerCallback(cb.id, 'Este bot es privado.');
        continue;
      }
      const [action, letter] = String(cb.data ?? '').split('|');
      if (action !== 'vl' || !available.includes(letter)) {
        await answerCallback(cb.id, 'Opcion no reconocida o variante no disponible.');
        continue;
      }
      state.voiceProfile = letter;
      delete state.voiceLab;
      saveState(state);
      await answerCallback(cb.id, `Perfil ${letter} guardado`);
      await clearKeyboard(chatId, msg.message_id);
      log.info(`perfil de voz elegido: ${letter} (guardado en la rama estado).`);
      await sendMessage(
        chatId,
        `Listo: el perfil ${letter} (${profileFor(cfg, letter).label}) queda como voz oficial de todos los videos. Los videos ya generados se vuelven a doblar con esta voz.`,
      );
      return { profile: letter };
    }
  }
  delete state.voiceLab;
  saveState(state);
  await sendMessage(chatId, 'No recibi tu eleccion en la ventana. La voz actual no cambio; corre voice-lab otra vez o edita voice.profile en config.yaml.');
  return { profile: null };
}

