# cybershield-videos

Genera un video vertical de ciberseguridad (1080x1920, 30 fps) por día **de martes a sábado** (domingo y lunes descansan), lo manda a Telegram como vista previa, y solo si lo apruebas lo programa en LinkedIn, Facebook, Instagram, YouTube y TikTok. **Todo corre en GitHub Actions** (gratis): no depende de ninguna laptop.

## Horario (America/Mexico_City, UTC-6 todo el año)

| Hora | Qué pasa |
| --- | --- |
| 08:00 | `generar.yml`: guion (Google AI Studio), storyboard, voz, audio, render y vista previa a Telegram |
| 08:10–11:00 | `aprobar.yml` (cada 10 min): lee botones y comandos, vence a las 11:00 lo no aprobado |
| **11:30** | **hora única de publicación de las 5 redes** (`publish_time`) |
| 11:45–20:15 | `vigilante.yml` (cada 30 min): botones de pendientes, recordatorios (máx. 8 por video al día) |
| 08:00 diario | `vigilante.yml`: resumen de pendientes del día |
| Cualquiera | `stock-semilla.yml` (manual): llena la biblioteca de stock, máx. 8 clips por ejecución y 1 al día |

Nada se avisa entre 21:00 y 07:30, y si no hay pendientes ni mensajes nuevos el vigilante termina en segundos.

## Aprobar desde el celular (Telegram)

La vista previa llega con la línea «Se publica a las 11:30 en las 5 redes», la pista de música, el LUFS y el pico, más la hoja de fotogramas y el storyboard.

- **✅ Publicar**: programa las 5 redes a la hora única (si ya pasó, al siguiente día de publicación).
- **✏️ Editar**: título (3 opciones), descripción (3 opciones) o música (regenera la vista previa).
- **🔄 Regenerar** (máx. 2) y **🗑 Rechazar**.

Sin aprobar antes de las 11:00 el video pasa a **pendientes** (no se publica solo).

## Pendientes

Es pendiente un video no aprobado a tiempo, con una red en error, en borrador o programado que no salió. Cada pendiente llega con el video, las redes afectadas, el motivo y tres botones:

- **📤 Publicar ahora**: reintenta solo las redes que faltan (nunca duplica las publicadas).
- **🗓 Programar mañana 11:30**: lo pasa al siguiente día de publicación del calendario (ese día no se genera video nuevo).
- **🗑 Descartar**.

Los botones no se quitan hasta resolverse; los toques repetidos responden el estado actual y, si sigue pendiente, reenvían los botones. Comandos: **/pendientes** (reenvía todo) y **/estado** (resumen del día + consumo de minutos).

## Cómo lanzar cosas desde la app de GitHub (sin PC)

1. Abre `AlanMorgado/cybershield-videos` → pestaña **Actions**.
2. Elige el flujo y toca **Run workflow**:
   - **Generar video del dia**: opcional `fecha_simulada` ("AAAA-MM-DD HH:MM") y `forzar=true`.
   - **Aprobar y publicar**: ejecuta botones y vencimientos cuando quieras (fuera de 08:10–11:00).
   - **Vigilante de pendientes**: `simular=1` (pendiente falso de prueba), `comando=pendientes|estado`.
   - **Stock semilla**: `max` (clips de esta tanda) — lánzalo hasta llenar la biblioteca (24–32 clips).
3. Para editar `config.yaml`: abre el archivo → lápiz → cambia → *Commit changes*.

Cambiar a programación real: `config.yaml` → `publish_mode: schedule` (en `draft` solo crea borradores).

## Secretos (solo en GitHub > Settings > Secrets and variables > Actions)

`BUFFER_API_KEY`, `ZERNIO_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `GOOGLE_AI_STUDIO_API_KEY`, `LLM_MODEL`, `PIXABAY_API_KEY`, `COVERR_API_KEY`. Ninguno se imprime en los logs (el logger los redacta). `.env.example` es solo referencia.

## Compuertas y muestras (v2)

Modulos que no gastan cuota ni requieren render (solo Node, sin dependencias nuevas):

| Modulo | Que valida |
| --- | --- |
| `src/claims.mjs` | `claims.json` con `id, texto_exacto, seccion, url, fecha_lectura, tipo`; chips EJEMPLO DEL SITIO; un fetch bloqueado nunca sobrescribe la ultima version buena |
| `src/tono.mjs` | compuerta bloqueante de tono y texto: 8 a 14 palabras por frase, promedio <= 11, un adjetivo por sustantivo, lista prohibida, cifras solo de `claims.json`, chip correcto, jerga explicada, anclaje de riesgo, pantalla = subcadena literal de la voz, CTA y precios |
| `src/utm.mjs` | mapa de 17 landings, `utm_medium=social`, `utm_campaign` con el slug del tema, `utm_content` y `?mx=1` |
| `src/historial.mjs` | anti-repeticion: pareja servicio+escenario 60 dias, 6 primeras palabras del gancho, similitud de 3-gramas <= 0.35, secuencia de plantillas y apertura del dia anterior |
| `src/temas.mjs` | banco de temas por servicio y escenario; 5 feeds RSS de los ultimos 14 dias (solo titulo, fuente, fecha y enlace) |
| `src/estado-run.mjs` | `run/{fecha}/estado.json`: pasos idempotentes, reintentos con backoff solo en fallos de red (max 2) |
| `src/muestras.mjs` | las 4 muestras de prueba: compuertas, storyboard y vista previa por Telegram |

```bash
npm test                              # 28 pruebas de las compuertas (node --test, sin dependencias)
node src/cli.mjs muestras --sin-telegram   # corre las 4 muestras y escribe run/{fecha}/
node src/cli.mjs muestras --registrar     # ademas registra las muestras aprobadas en historial.json
```

En GitHub: **Actions > Muestras de prueba (draft) > Run workflow** (corre `npm test` y manda el storyboard con sus metricas a Telegram; no renderiza ni publica). `mostrar_precio` en `config.yaml` esta en `false` por omision.

`node scripts/migrar-claims.mjs` regenera `claims.json` al esquema de la seccion 6 (aditivo, conserva ids y textos).

## Motor visual hibrido (el que genera los videos diarios)

- `remotion/v2/escenas.tsx`: **escenas UI simuladas** de alto contraste (panel de accesos con intentos fallidos y MFA, correo de phishing inspeccionado, mapa internet/firewall/VLAN, versiones V1 a V4 con restauracion, estado de servicios con carga, escaneo de hallazgos por severidad) y **cierre limpio** en navy con ficha de logo y boton cian a cybershieldti.net. Tokens en `remotion/v2/tokens.ts` (paleta `#020A16`, cuadricula 48 px al 3%, banda de escaneo de 240 px cada 6 s, paneles `#0B1621`, naranja `#F89810` = riesgo, cian `#00D8E8` = solucion, zona segura 220/450/120/140, Space Grotesk + Space Mono con su OFL en `assets/fuentes/v2/`).
- **Regla anti-guion**: la voz narra; en pantalla NO se escribe el guion ni hay subtitulos. Solo escenas simuladas, estados, chips `SIMULACIÓN` / `EJEMPLO DEL SITIO` y etiquetas de 1 a 3 palabras literales de la voz (compuerta en `src/tono.mjs`).
- `src/escenas-v2.mjs`: catalogo de escenas y recomendacion por servicio. `src/prompt-v2.mjs` + `src/guion-v2.mjs`: tema del dia (5 feeds RSS cruzados con el banco de 17 servicios; si no hay cruce, banco por cobertura), guion de 7 capitulos con el LLM (3 intentos), compuerta de tono, anti-repeticion y guion de respaldo si el LLM no cumple.
- `src/video-v2.mjs`: voz (perfil J y respaldos), mezcla a -14 LUFS con efectos suaves a -18 dBFS, render, QA (1080x1920, 30 fps, 28 a 38 s, <= 18 MB, LUFS) y hoja de fotogramas. `src/generate.mjs`: flujo diario que dispara `generar.yml` a las 08:00.
- Pruebas: **Actions > Generar video del dia** con `dry_run=true`, `prueba=true`, `forzar=true` (y opcionalmente `servicio` y `escenario`) manda el video real a Telegram marcado como PRUEBA sin tocar el estado. `src/muestra-video.mjs` + **Actions > Muestra visual v2 (render)** hace lo mismo con las dos muestras fijas.
- `scripts/fetch-fuentes-v2.mjs`: baja las dos fuentes OFL y sus licencias (sin costo, sin llaves).

### Recordatorios de publicacion

Horario: ventana de publicacion 11:00 a 12:00. Antes de la ventana solo hay **un aviso previo a las 10:00** (nada a las 08:00). Dentro de la ventana no se mandan recordatorios: la vista previa ya trae sus botones. Si no se autoriza ni se publica: **3 recordatorios, uno cada 2 h**; al agotarse, el pendiente **pasa solo al siguiente dia de publicacion** a las 11:30 y el contador se reinicia. Lo aprobado, programado a futuro o publicado deja de ser pendiente y no genera avisos. Config: `pendientes` en `config.yaml`.

## Estado

`state.json` vive en la rama huérfana **estado** del mismo repositorio (no hay estado local): videos, estado por red, `file_id` de Telegram, offset del bot, pista usada, contadores de recordatorios y consumo. Los flujos comparten el grupo de concurrencia `cybershield-estado` para no escribir a la vez.
