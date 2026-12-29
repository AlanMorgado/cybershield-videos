import fs from 'node:fs';
import path from 'node:path';
import { env } from './config.mjs';

const API = 'https://api.telegram.org';

export function botToken() {
  const token = env('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('Falta TELEGRAM_BOT_TOKEN en .env.');
  return token;
}

export function ownerChatId() {
  return env('TELEGRAM_CHAT_ID');
}

export function inlineKeyboard(rows) {
  return {
    inline_keyboard: rows.map((row) => row.map((b) => ({ text: b.text, callback_data: b.data }))),
  };
}

const RETRYABLE = /fetch failed|ECONNRESET|ETIMEDOUT|socket|aborted due to timeout|timeout|EAI_AGAIN/i;

async function call(method, { body = null, form = null, timeoutMs = 40000 } = {}) {
  const url = `${API}/bot${botToken()}/${method}`;
  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const payload = body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { body: form };
      const res = await fetch(url, { method: 'POST', ...payload, signal: AbortSignal.timeout(timeoutMs) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(`Telegram ${method}: ${data?.description ?? `HTTP ${res.status}`}`);
      return data.result;
    } catch (err) {
      lastErr = err;
      // Solo se reintenta si fallo la red o vencio el tiempo (no si Telegram respondio con error).
      if (!RETRYABLE.test(err.message)) throw err;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
  throw lastErr;
}

export function getUpdates({ offset, timeoutSeconds, allowed = ['message', 'callback_query'] }) {
  return call('getUpdates', {
    body: { offset, timeout: timeoutSeconds, allowed_updates: allowed },
    timeoutMs: (timeoutSeconds + 15) * 1000,
  });
}

export function sendMessage(chatId, text, { keyboard = null } = {}) {
  const body = { chat_id: chatId, text: text.slice(0, 4000), disable_web_page_preview: true };
  if (keyboard) body.reply_markup = keyboard;
  return call('sendMessage', { body });
}

export async function sendVideo(chatId, videoPath, { caption = '', keyboard = null, duration = null, width = null, height = null } = {}) {
  const size = fs.statSync(videoPath).size;
  if (size > 50 * 1024 * 1024) throw new Error(`El video ${path.basename(videoPath)} pesa mas de 50 MB; la Bot API no lo acepta asi.`);
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('supports_streaming', 'true');
  if (caption) form.append('caption', caption.slice(0, 1024));
  if (duration) form.append('duration', String(Math.round(duration)));
  if (width) form.append('width', String(width));
  if (height) form.append('height', String(height));
  if (keyboard) form.append('reply_markup', JSON.stringify(keyboard));
  form.append('video', new Blob([fs.readFileSync(videoPath)], { type: 'video/mp4' }), path.basename(videoPath));
  return call('sendVideo', { form, timeoutMs: 180000 });
}

export async function sendPhoto(chatId, photoPath, { caption = '' } = {}) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption.slice(0, 1024));
  form.append('photo', new Blob([fs.readFileSync(photoPath)], { type: 'image/jpeg' }), path.basename(photoPath));
  return call('sendPhoto', { form, timeoutMs: 60000 });
}

export async function sendAudio(chatId, audioPath, { caption = '', title = null, duration = null } = {}) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', caption.slice(0, 1024));
  if (title) form.append('title', String(title).slice(0, 64));
  if (duration) form.append('duration', String(Math.round(duration)));
  form.append('audio', new Blob([fs.readFileSync(audioPath)], { type: 'audio/mpeg' }), path.basename(audioPath));
  return call('sendAudio', { form, timeoutMs: 120000 });
}

export async function answerCallback(callbackQueryId, text = '', { alert = false } = {}) {
  const body = { callback_query_id: callbackQueryId };
  if (text) body.text = text.slice(0, 200);
  if (alert) body.show_alert = true;
  try {
    return await call('answerCallbackQuery', { body });
  } catch (err) {
    // Si el usuario toco el boton hace rato, Telegram ya no acepta el acuse; la accion se procesa igual.
    if (/query is too old|query ID is invalid/i.test(err.message)) return null;
    throw err;
  }
}

export function clearKeyboard(chatId, messageId) {
  return call('editMessageReplyMarkup', { body: { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } } });
}

export function editKeyboard(chatId, messageId, keyboard) {
  return call('editMessageReplyMarkup', { body: { chat_id: chatId, message_id: messageId, reply_markup: keyboard } });
}

export function editCaption(chatId, messageId, caption, keyboard = null) {
  const body = { chat_id: chatId, message_id: messageId, caption: String(caption).slice(0, 1024) };
  if (keyboard) body.reply_markup = keyboard;
  return call('editMessageCaption', { body });
}

/** Descarga un archivo de Telegram por file_id (limite de la Bot API: 20 MB). */
export async function downloadFile(fileId, destPath, { attempts = 4 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const info = await call('getFile', { body: { file_id: fileId }, timeoutMs: 60000 });
      const filePath = info?.file_path;
      if (!filePath) throw new Error('Telegram getFile no devolvio la ruta del archivo.');
      const url = `${API}/file/bot${botToken()}/${filePath}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
      if (!res.ok) throw new Error(`Telegram getFile: HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length) throw new Error('Telegram devolvio el archivo vacio.');
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.writeFileSync(destPath, buffer);
      return { path: destPath, size: buffer.length };
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 2500 * attempt));
    }
  }
  throw new Error(`No se pudo descargar el video de Telegram tras ${attempts} intentos: ${lastErr?.message ?? 'sin detalle'}`);
}

/** Reenvia un video ya subido usando su file_id (sin volver a subir el archivo). */
export async function sendVideoByFileId(chatId, fileId, { caption = '', keyboard = null, duration = null, width = null, height = null } = {}) {
  const body = { chat_id: chatId, video: fileId, supports_streaming: true };
  if (caption) body.caption = caption.slice(0, 1024);
  if (duration) body.duration = Math.round(duration);
  if (width) body.width = width;
  if (height) body.height = height;
  if (keyboard) body.reply_markup = keyboard;
  return call('sendVideo', { body, timeoutMs: 60000 });
}
