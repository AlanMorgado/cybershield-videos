# cybershield-videos

Genera un video vertical de ciberseguridad B2B (CyberShield TI) por día, **los días que marca `config.calendar`** (sáb, dom, lun, mar y mié; jueves y viernes son descanso), lo envía a Telegram para aprobación y lo programa en LinkedIn, Facebook, Instagram, YouTube y TikTok solo si se aprueba. Todo el material visual es propio y generado por código (motor de escenas `CybershieldEscenas`).

**Estado actual:** portado a Linux/GitHub Actions (Fase 1). `publish_mode: draft`.

## Requisitos (solo para pruebas locales; en la nube lo instalan los workflows)

- Node.js 20 o superior.
- Python 3.10 o superior con `pip install -r requirements.txt` (edge-tts, numpy, soundfile, pillow, piper-tts[alignment]).
- Sin modelos locales de LLM: los guiones los escribe **Google AI Studio** (Gemma 4 con respaldo Flash-Lite).
- Fuentes y efectos ya incluidos en `assets/fuentes` y `assets/efectos`.

## Secretos (solo en GitHub > Settings > Secrets and variables > Actions)

| Secreto | Uso |
| --- | --- |
| `BUFFER_API_KEY` | Buffer (LinkedIn, Facebook Page, Instagram Reels) |
| `ZERNIO_API_KEY` | Zernio API v2 (YouTube, TikTok) |
| `TELEGRAM_BOT_TOKEN` | Bot de Telegram (token de @BotFather) |
| `TELEGRAM_CHAT_ID` | Chat autorizado (solo este chat recibe y controla el bot) |
| `GOOGLE_AI_STUDIO_API_KEY` | Llave gratuita de Google AI Studio (guiones) |

Opcional: `LLM_MODEL` (por defecto `gemma-4-26b-a4b-it`; respaldo `gemini-3.5-flash-lite`). Cambiar de modelo = editar solo ese secreto. En la nube no existe `.env`.

## Estado en la rama `estado`

Sin `state.json` local en la nube: el estado (días, videos, redes, `file_id` de Telegram, offset del bot, pendientes y voz elegida) vive en la **rama huérfana `estado`** del mismo repositorio. `src/state-branch.mjs` la lee y la guarda con un worktree temporal; los flujos comparten `concurrency: cybershield-estado` para no escribir a la vez. En local (sin `GITHUB_ACTIONS`) se usa `state.json` y `state.sim.json` para pruebas.

## Configuración (`config.yaml`)

Todo lo ajustable vive ahí: zona horaria, `publish_mode`, `calendar`, `pillars`, `series`, `slots`, `session` (08:00 a 09:30, sin apagado de laptop), `reminders_in_session`, `watcher`, `audio`, `video` (incluye `max_megabytes: 18` para Telegram), `voice`, `escenas`, `llm` y `publish`.

## Comandos

```
node src/cli.mjs generar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"] [--forzar]
node src/cli.mjs aprobar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]
node src/cli.mjs generate [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]
node src/cli.mjs voice-lab [--timeout-min 15] [--variants G,J,D]
node src/cli.mjs channels
```

- `generar`: si el día está en el calendario, genera guion + storyboard + voz + audio + video, envía a Telegram el video con botones (Aprobar / Rechazar / Regenerar), la hoja de fotogramas y el storyboard, y guarda el `file_id` en la rama `estado`. Antes revisa pendientes (resumen + botones Publicar / Ya está publicado / Descartar). Jueves y viernes no genera nada.
- `aprobar`: lee los botones con `getUpdates` (offset en `estado`), publica en Buffer/Zernio al aprobar (descarga el video por `file_id`), aplica la hora límite 09:30 (OMITIDO + aviso) y manda recordatorios cada 10 min (máx. 4).
- `voice-lab`: sintetiza la misma muestra con **G Piper** (perfil actual), **J Gemini TTS** (solo si la cuenta tiene acceso) y **D edge-tts**, las manda como audios con botones y guarda la elegida en `estado` (`voiceProfile`). Respaldo automático a Piper (`voice.fallback_profile`).
- `--dry-run`: no llama a Buffer ni Zernio; en `generar` tampoco envía Telegram ni escribe estado.
- `--fecha-simulada "AAAA-MM-DD HH:MM"`: prueba cualquier día y hora. Jueves/viernes = descanso.

## Voz

- Perfil por defecto: **G** (Piper `es_MX-claude-high`, local, sin costo). Modelos en `tools/piper/voices` (se bajan con `node scripts/fetch-piper.mjs`).
- Léxico (`lexicon.yaml`): términos en inglés con su forma hablada o sintetizados con voz inglesa.
- Posproceso: pasa-altos 80 Hz, compresión suave y normalización; subtítulos por palabra con las marcas de tiempo del motor.
- Respaldo automático a Piper si otra voz falla en la nube.

## Motor de escenas

12 escenas propias (`remotion/escenas/` + `src/escenas/`), storyboard con LLM y reglas + control de congruencia (máx. 30% genéricas), montaje con cambios cada 1.5–3 s, zona segura 220/450/120/140, contraste automático y efectos de sonido propios. Muestras y scripts auxiliares en `scripts/escenas/`.

## Flujo de trabajo

1. **Workflows** (Fases 2 y 4): `generar.yml`, `aprobar.yml`, `vigilante.yml` y `voz-lab.yml` (manual).
2. **Pruebas locales**: `node src/cli.mjs generar --dry-run --fecha-simulada "2026-12-26 08:00"`.
3. **Threads** no forma parte del proyecto.

## Archivos clave

- `src/flujo.mjs` (`generar` / `aprobar`), `src/generate.mjs` (pipeline), `src/llm.mjs` (Google AI Studio), `src/tts.py`/`src/tts.mjs` (voz), `src/state-branch.mjs` (rama `estado`), `src/telegram.mjs`, `src/publish.mjs` + `buffer.mjs` + `zernio.mjs`, `src/escenas/`, `remotion/escenas/`.

