# cybershield-videos

Proyecto **100 % en la nube y gratis** (GitHub Actions + Telegram + Google AI Studio + Buffer + Zernio). No necesita laptop, Ollama, Node ni Python locales: todo corre en `github.com/AlanMorgado/cybershield-videos` (repositorio privado) y se controla desde el celular.

Genera un video vertical de ciberseguridad B2B (CyberShield TI) por día **de martes a sábado** (domingo y lunes descanso), lo manda a Telegram como vista previa y lo programa en LinkedIn, Facebook, Instagram, YouTube y TikTok solo si tocas **Publicar**.

## Uso diario desde el celular

1. **08:00 (hora de México)**: llega a Telegram la **vista previa** con botones **✅ Publicar / ✏️ Editar / 🔄 Regenerar / 🗑 Rechazar**, la hoja de fotogramas y el storyboard. Recordatorios cada 10 min (máx. 4).
2. **✏️ Editar** abre opciones sin salir de Telegram: **Título** (3 opciones del LLM), **Descripción** (3 juegos para todas las redes), **Música** (cambia la pista y regenera) y **Volver**.
3. **Toca ✅ Publicar**: en ≤5 min se sube a Buffer (borrador o programado según `publish_mode`) y a Zernio; te llega el resumen por red. Si el horario de una red ya pasó, se recorre al siguiente múltiplo de 30 min; pasadas las 20:00 esa red queda OMITIDA y te avisa. (Fuera de 08:05–09:35 ejecuta `Aprobar y publicar` a mano desde la app.)
3. **09:30**: si no aprobaste, el video queda OMITIDO y te llega el aviso.
4. **Vigilante**: cada 30 min (10:00–21:00) revisa Buffer y Zernio; si algo no se publicó o falló te avisa por Telegram con el enlace al panel, hasta 8 veces por post.
5. **Domingo**: llega el resumen del consumo mensual de minutos de GitHub Actions.

## Lanzar un video o flujo a mano (app de GitHub)

En la app de GitHub → repo → pestaña **Actions** → elige el flujo → **Run workflow**:

| Flujo | Para qué |
| --- | --- |
| `Generar video del dia` | Generar el video de hoy y mandarlo a Telegram. Opciones: `fecha_simulada` (`"AAAA-MM-DD HH:MM"`, hora de México) y `dry_run` (`true` = no manda Telegram ni publica) |
| `Aprobar y publicar` | Leer botones de Telegram y publicar (normalmente corre solo cada 5 min de 08:05 a 09:35; si apruebas fuera de ese horario, ejecútalo a mano) |
| `Vigilante de publicaciones` | Revisar Buffer/Zernio ahora (`simular = 1` manda un aviso de prueba) |
| `Laboratorio de voz` | Probar voces por Telegram (G Piper, J Gemini TTS, D edge-tts) |

## Cambiar configuración desde el celular

Abre `config.yaml` en la app/web de GitHub → lápiz **Edit** → cambia el valor → **Commit changes**.

- **Programación real**: `publish_mode: schedule` está activo (al aprobar se programa en cada red). `draft` guarda solo borradores en Buffer/Zernio.
- **Horarios**: `slots.weekend` (sábado: LinkedIn 11:00, FB/IG 12:30, YouTube 17:00, TikTok 18:00) y `slots.weekday` (mar–vie: LinkedIn 11:00, Facebook 13:00, Instagram 13:30, YouTube 18:30, TikTok 19:30).
- **Voz**: `voice.profile` (`J` = Gemini TTS Kore, gratis, una petición por video; `G` = Piper local de respaldo; `D` = edge-tts).
- **Calendario/series**: `calendar`, `series`, `pillars`.
- **Modelo de guiones**: secreto `LLM_MODEL` en GitHub (por defecto `gemini-3.5-flash-lite`, gratis).

## Secretos (solo en GitHub)

**Settings → Secrets and variables → Actions**: `BUFFER_API_KEY`, `ZERNIO_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_AI_STUDIO_API_KEY`, `LLM_MODEL` (`gemini-3.5-flash-lite`). Para rotar una llave: **Update** en ese secreto. No hay `.env` ni secretos en el repositorio.

## Estado

Vive en la **rama huérfana `estado`** (`state.json`): días, videos, redes, `file_id` de Telegram, offset del bot, pendientes y voz elegida. No la edites a mano. Los flujos comparten `concurrency: cybershield-estado`.

## Costos y límites gratuitos

- GitHub Actions (repo privado): 2,000 min/mes. Uso proyectado ≈ **1.200 min/mes**; si pasa de 1,500 el reporte dominical lo avisa y sugiere bajar la frecuencia de `Aprobar` a 10 min o hacer público el repo.
- Google AI Studio: `gemini-3.5-flash-lite` (guiones) y `gemini-3.8-flash-lite-tts` (voz) gratis.
- Buffer gratis: 3 canales y 10 publicaciones en cola por canal. Zernio gratis: 2 cuentas.
- Sin tarjeta, sin suscripciones, sin marca de agua.

## Funcionamiento técnico (resumen)

1. Guion JSON (hook, 3 puntos, CTA, descripciones por red, hashtags, título) con `gemini-3.5-flash-lite`; validación por código (claims.json, reglas de marca, storyboard congruente).
2. Voz: Gemini TTS Kore (1 petición, +30 % de ritmo) con léxico (`lexicon.yaml`) y respaldo automático a Piper `es_MX-claude-high`.
3. Música/efectos con licencia en `assets/audio/catalog.json`; mezcla a −14 LUFS.
4. Render Remotion 1080×1920 (motor de escenas propio: 12 escenas, `remotion/escenas`, `src/escenas`), hoja de fotogramas y contraste automático.
5. Aprobación y publicación vía Telegram + Buffer + Zernio; artefacto del video por 3 días.

## Estructura

- `.github/workflows/`: `generar.yml`, `aprobar.yml`, `vigilante.yml`, `voz-lab.yml`.
- `src/`: `flujo.mjs` (generar/aprobar), `generate.mjs`, `llm.mjs`, `tts.py`, `speech.mjs`, `state-branch.mjs`, `minutos.mjs`, `publish.mjs`, `buffer.mjs`, `zernio.mjs`, `escenas/`.
- `remotion/escenas/`: composición y escenas.
- `watcher/`: vigilante (código original sin cambios).
- `assets/`: logo, fuentes, música con licencias, efectos, sonido de marca.
- `config.yaml`, `lexicon.yaml`, `claims.json`, `style-guide.md`.
