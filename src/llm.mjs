import { env } from './config.mjs';
import { UserFacingError } from './errors.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('llm');
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class ModelUnavailable extends UserFacingError {}

function settings(cfg) {
  const llm = cfg.llm ?? {};
  return {
    baseUrl: (env('LLM_BASE_URL') || llm.base_url || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    model: env('LLM_MODEL') || llm.model || 'gemma-4-26b-a4b-it',
    fallbackModel: llm.fallback_model || 'gemini-3.5-flash-lite',
    apiKey: env('GOOGLE_AI_STUDIO_API_KEY') || env('GEMINI_API_KEY'),
    temperature: llm.temperature ?? 1.0,
    topP: llm.top_p ?? 0.95,
    maxTokens: llm.max_tokens ?? 900,
    timeoutMs: (llm.timeout_seconds ?? 120) * 1000,
    attempts: Math.max(1, llm.request_attempts ?? 3),
    baseDelayMs: (llm.retry_base_seconds ?? 2) * 1000,
    maxDelayMs: (llm.retry_max_seconds ?? 20) * 1000,
    jsonMode: llm.json_mode !== false,
  };
}

export function llmLabel(cfg) {
  const s = settings(cfg);
  return `${s.model} (respaldo ${s.fallbackModel}) en Google AI Studio`;
}

function parseJsonLoose(text) {
  const cleaned = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new UserFacingError('El modelo no devolvio un JSON valido.');
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    throw new UserFacingError('El modelo devolvio un JSON invalido.');
  }
}

function errorDetail(text) {
  try {
    return String(JSON.parse(text)?.error?.message ?? '').slice(0, 300);
  } catch {
    return '';
  }
}

function retryAfterMs(res) {
  const header = res.headers?.get?.('retry-after');
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.min(Math.max(0, seconds * 1000), 60000);
  const at = Date.parse(header);
  if (Number.isFinite(at)) return Math.min(Math.max(0, at - Date.now()), 60000);
  return null;
}

async function postChat(s, { model, body }) {
  const url = `${s.baseUrl}/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.apiKey}` },
    body: JSON.stringify({ ...body, model }),
    signal: AbortSignal.timeout(s.timeoutMs),
  });
  return { status: res.status, ok: res.ok, text: await res.text(), retryAfter: retryAfterMs(res) };
}

function baseBody(s, { system, user, temperature }) {
  return {
    stream: false,
    temperature,
    top_p: s.topP,
    max_tokens: s.maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
}

async function requestModel(s, model, input) {
  let body = baseBody(s, input);
  if (s.jsonMode) body.response_format = { type: 'json_object' };
  let droppedFormat = false;
  let lastError = null;

  for (let attempt = 1; attempt <= s.attempts; attempt += 1) {
    const started = Date.now();
    let res;
    try {
      res = await postChat(s, { model, body });
    } catch (err) {
      const why = err?.name === 'TimeoutError' ? 'tiempo agotado' : 'sin conexion';
      lastError = new UserFacingError(`No se pudo conectar con Google AI Studio (${why}).`);
      if (attempt < s.attempts) {
        const wait = Math.min(s.maxDelayMs, s.baseDelayMs * 2 ** (attempt - 1));
        log.warn(`LLM ${model}: ${why}; reintento ${attempt + 1}/${s.attempts} en ${Math.round(wait / 1000)} s.`);
        await sleep(wait);
        continue;
      }
      throw lastError;
    }

    if (res.ok) {
      let payload;
      try {
        payload = JSON.parse(res.text);
      } catch {
        throw new UserFacingError('La respuesta del modelo esta ilegible.');
      }
      const content = payload?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new UserFacingError('El modelo no devolvio contenido.');
      const seconds = Math.max(0.001, (Date.now() - started) / 1000);
      const tokens = payload?.usage?.completion_tokens ?? null;
      const metrics = {
        model,
        tokens,
        seconds: Number(seconds.toFixed(2)),
        tokensPerSecond: tokens ? Number((tokens / seconds).toFixed(2)) : null,
      };
      if (metrics.tokensPerSecond) {
        log.info(`LLM ${model}: ${metrics.tokensPerSecond} tokens/s (${metrics.tokens} tokens en ${metrics.seconds} s)`);
      }
      return { data: parseJsonLoose(content), metrics };
    }

    const detail = errorDetail(res.text);
    if (res.status === 400 && body.response_format && !droppedFormat) {
      droppedFormat = true;
      const { response_format: _omit, ...rest } = body;
      body = rest;
      attempt -= 1;
      continue;
    }
    if (res.status === 404 || (res.status === 400 && /model/i.test(detail))) {
      throw new ModelUnavailable(`Modelo ${model} no disponible (${detail || `HTTP ${res.status}`}).`);
    }
    if ([408, 409, 425, 429, 500, 502, 503, 504].includes(res.status)) {
      lastError = new UserFacingError(`El modelo ${model} respondio HTTP ${res.status}${detail ? `: ${detail}` : ''}.`);
      if (attempt < s.attempts) {
        const wait = res.retryAfter ?? Math.min(s.maxDelayMs, s.baseDelayMs * 2 ** (attempt - 1));
        log.warn(`LLM ${model}: HTTP ${res.status}; reintento ${attempt + 1}/${s.attempts} en ${Math.round(wait / 1000)} s.`);
        await sleep(wait);
        continue;
      }
      throw lastError;
    }
    if (res.status === 401 || res.status === 403) {
      throw new UserFacingError(`Google AI Studio rechazo la llave (HTTP ${res.status}). Revisa GOOGLE_AI_STUDIO_API_KEY y su cuota gratuita.`);
    }
    throw new UserFacingError(`El modelo ${model} respondio HTTP ${res.status}${detail ? `: ${detail}` : ''}.`);
  }
  throw lastError ?? new UserFacingError('No se pudo obtener respuesta del modelo.');
}

/**
 * Pide un JSON al modelo. Usa el endpoint compatible con OpenAI de Google AI Studio
 * (Gemma 4 por defecto) con reintentos y respaldo a un modelo Flash-Lite gratuito.
 */
export async function chatJson(cfg, { system, user, temperature = null, maxTokens = null }) {
  const s = settings(cfg);
  if (!s.apiKey) throw new UserFacingError('Falta GOOGLE_AI_STUDIO_API_KEY en los secretos.');
  if (maxTokens) s.maxTokens = Number(maxTokens);
  const input = { system, user, temperature: temperature ?? s.temperature };
  const models = [s.model, s.fallbackModel].filter((m, i, arr) => m && arr.indexOf(m) === i);
  let lastError = null;
  for (const model of models) {
    try {
      return await requestModel(s, model, input);
    } catch (err) {
      lastError = err;
      if (model === models[models.length - 1]) break;
      log.warn(`LLM ${model}: ${err.message} Se intenta el respaldo ${s.fallbackModel}.`);
    }
  }
  throw lastError ?? new UserFacingError('No se pudo obtener respuesta del modelo.');
}

