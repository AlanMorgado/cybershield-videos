# Reporte de corrida · 2026-12-30 (America/Mexico_City)

Modo: **draft** durante toda la prueba. `publish_mode` se restauro a **schedule** al cerrar (commit `55b8ca5`, confirmado en `origin/main`).
El video de hoy (2026-12-30) quedo intacto: `PENDIENTE_APROBACION`, las 5 redes en `NO_SUBIDO`.

## Que cambie

| Archivo | Cambio |
| --- | --- |
| `claims.json` | Esquema de la seccion 6: `id, texto_exacto, seccion, url, fecha_lectura, tipo`. 75 entradas (antes 55). 4 de tipo `ejemplo` con chip `EJEMPLO DEL SITIO`. Semilla verificada §16 agregada. Aditivo: ningun id ni texto previo se perdio. |
| `src/claims.mjs` | Lee las dos formas (`texto_exacto`/`text`), resuelve chips, `cifrasDe`, `cifrasSinClaim`, `claimDeCifra` (numero completo + contexto), `guardarClaimsSiValido` (un fetch 403/429/451 o vacio nunca sobrescribe). |
| `src/tono.mjs` | **Nuevo.** Compuerta bloqueante: 8 a 14 palabras por frase, promedio <= 11, max 2 clausulas, un adjetivo por sustantivo, lista prohibida (§7 + equivalentes de 24/7), cifras solo de `claims.json` con chip correcto (1 cada 2 frases, max 2 por capitulo), jerga explicada, anclaje de riesgo, pantalla = subcadena literal de la voz, CTA permitido, precios solo con `mostrar_precio`. |
| `src/utm.mjs` | **Nuevo.** Mapa de las 17 landings, `utm_medium=social`, `utm_campaign` con slug del tema, `utm_content` con id del video, `?mx=1`, y QA que rechaza rutas fuera del mapa. |
| `src/historial.mjs` | **Nuevo.** Anti-repeticion: pareja servicio+escenario 60 dias, 6 primeras palabras del gancho, similitud de 3-gramas <= 0.35, secuencia de plantillas y apertura del dia anterior; normaliza sin puntuacion, sin stopwords y sin CTA. |
| `src/temas.mjs` | **Nuevo.** Banco de 17 servicios x 3 escenarios = 51 (seguridad, infraestructura, nube, soporte, consultoria, analitica) y lectura de los 5 feeds RSS de los ultimos 14 dias (solo titulo, fuente, fecha y enlace). |
| `src/estado-run.mjs` | **Nuevo.** `run/{fecha}/estado.json`: pasos idempotentes, reintento con backoff solo en fallos de red (max 2), fallo de validacion no se reintenta. |
| `src/muestras.mjs` + `src/muestras-guiones.mjs` | **Nuevos.** Las 4 muestras de §14 con storyboard, metricas, UTM por red y vista previa por Telegram. |
| `src/content.mjs` | `utmLink`/`buildPosts` ahora usan el mapa de landings y `utm_medium=social`. Si el servicio no esta en el mapa, el destino es `/diagnostico-gratuito` (ruta valida). |
| `config.yaml` | `mostrar_precio: false`. |
| `.github/workflows/muestras.yml` | **Nuevo.** Corre `npm test` + las 4 muestras en la nube y manda la vista previa a Telegram. No renderiza ni publica. |
| `tests/*.test.mjs` | **Nuevos.** 28 pruebas con `node --test` (stdlib, sin dependencias nuevas). |

## Que elimine

Nada del codigo existente. No se borro ningun modulo, escena, audio, stock ni flujo; el motor v1 sigue igual (`generate.mjs` y `flujo.mjs` importan sin error). Lo que si se retiro del camino vivo es el `utm_medium=video` y las rutas fuera del mapa en los enlaces de publicacion.

## Ejecucion real

| Paso | Donde | Resultado |
| --- | --- | --- |
| `npm test` (28 pruebas) | local y nube | 28/28 |
| 4 muestras + compuertas | local | 4/4 pasan |
| `muestras.yml` run 52861854395 | GitHub Actions | fallo: `node --test` no expande globos en Node 20 → corregido |
| `muestras.yml` run 52861967603 | GitHub Actions | ok, 28/28 pruebas, 4/4 muestras |
| `muestras.yml` run 52862162062 | GitHub Actions | ok, **4 vistas previas enviadas a Telegram** (2135/2119/2066/2135 caracteres) |
| Tendencias reales | local | 85 titulares en 14 dias; WeLiveSecurity ES sin elementos → saltado y registrado |
| Tema del dia | local/nube | `correo falso que si abrio el equipo` (Ciberseguridad empresarial), origen tendencia: BleepingComputer 2026-12-30 |

Tiempos: `generar.yml` de hoy 12.2 min (render 231 s, total 263.7 s, video de 26.8 s, -14.1 LUFS, pico -1.59 dBTP). Las 3 corridas de muestras: 0.4 + 0.5 + 0.4 min.

## Metricas de tono de las 4 muestras

| Muestra | Palabras/frase prom. (min-max) | Adjetivos/sustantivo | Lista prohibida | Anclaje riesgo | Pantalla = voz | Duracion | Compuerta |
| --- | --- | --- | --- | --- | --- | --- | --- |
| alerta con contador | 9.0 (8-10) | 0 | 0 | 1/1 | 9/9 | 28.5 s | OK |
| solucion con ficha y lista | 8.63 (8-10) | 0 | 0 | 0/0 | 9/9 | 28.5 s | OK |
| comparativa | 8.5 (8-10) | 0 | 0 | 1/1 | 9/9 | 28.5 s | OK |
| confianza con CTA | 8.88 (8-10) | 0 | 0 | 0/0 | 9/9 | 28.5 s | OK |

## Tabla de cuotas (2026-12-30)

| Recurso | Limite gratuito | Consumido hoy | Estado |
| --- | --- | --- | --- |
| GitHub Actions (repo publico) | ilimitado | 1,729.5 min en 12 runs (bot 1,714.9 · generar 13.3 · muestras 1.3) | sin plan de pago |
| GitHub Actions si el repo fuera privado | 2,000 min/mes | proyeccion ~51,885 min/mes | **alerta**: el bot de long polling es el 99% del consumo |
| RSS (5 feeds) | gratis | 5 peticiones, 85 titulares de 14 dias | WeLiveSecurity ES sin elementos |
| LLM (Google AI Studio) | capa gratuita | 825 tokens, 11.5 s en el guion de hoy | sin cambios |
| TTS | gratis | 1 peticion (perfil J) | sin cambios |
| Telegram Bot API | gratis | 4 mensajes de vista previa + los del flujo diario | ok |
| Sitio y fuentes | HTTP directo | sin proxies ni planes de pago | ok |

No se activo ningun plan de pago ni se pidio tarjeta.

## Anexo 2026-12-30 (segunda corrida): muestra visual v2 y recordatorios

### Recordatorios y pendientes (nuevo horario)

| Momento | Que pasa ahora |
| --- | --- |
| 08:00 y antes de 10:00 | **silencio**: no se avisa nada de pendientes |
| 10:00 | un solo aviso previo con botones |
| 11:00 a 12:00 | ventana de publicacion: **no hay recordatorios** (la vista previa ya trae botones) |
| 12:00, 14:00, 16:00 | 3 recordatorios, uno cada 2 h, con el conteo (1/3, 2/3, 3/3) |
| 18:00 si sigue sin publicarse | pasa solo al siguiente dia de publicacion a las 11:30 y el contador se reinicia |
| siempre | lo aprobado, programado a futuro o publicado deja de ser pendiente: no genera avisos |

Codigo: `planAviso` en `src/schedule.mjs`, `remindPending` en `src/pendientes.mjs`, `networkPendingReason` en `src/inventory.mjs`, bloque `pendientes` en `config.yaml`. Pruebas: `tests/recordatorios.test.mjs` (7).

### Muestra visual v2 (entregada por Telegram, 2026-12-31 00:12 UTC)

| Dato | Valor |
| --- | --- |
| Guion | `muestra_alerta` (alerta con contador) |
| Plantillas | alert_hook 0 s · stat_block 6.9 s · bridge_rings 13.8 s · product_card 20.83 s · cta_button 30 s |
| Duracion | 34.88 s · 1080x1920 · 30 fps · H.264+AAC 128k · 2.98 MB |
| Audio | voz Gemini TTS (perfil J) · musica del catalogo · -14.15 LUFS · pico -1.67 dBTP · 13 efectos suaves a -18 dBFS |
| QA | 0 problemas: resolucion, duracion 28 a 38 s, peso <= 18 MB, audio presente |
| Contraste de tokens | texto/fondo 19.86 · apoyo/panel 7.04 · apoyo/fondo 7.66 · naranja/fondo 8.97 · cian/fondo 11.33 |
| Render | 43.2 s en Actions (local 166 s) |
| Evidencia | `run/2026-12-30/muestra-visual/hoja-fotogramas.jpg` + `muestra.json` |

Codigo nuevo: `remotion/v2/` (tokens, Marco, 8 plantillas, Video, Root), `src/muestra-video.mjs`, `scripts/fetch-fuentes-v2.mjs`, `.github/workflows/muestra-video.yml`, `assets/fuentes/v2/` (Space Grotesk 700 y Space Mono 700 con sus dos OFL).

## Anexo 3 (tercera corrida): video diario con motor v2, sin subtitulos y limpieza local

### Motor v2 conectado al flujo diario (corre en la nube)

- `src/guion-v2.mjs` + `src/prompt-v2.mjs`: tema del dia (cruce de los 5 feeds RSS con el banco de 17 servicios; si los feeds caen, banco por cobertura), guion de 7 capitulos (6 narrativos + cierre) con el LLM, compuerta de tono y anti-repeticion. El chip EJEMPLO DEL SITIO lo decide el sistema por las cifras reales, no el LLM.
- `src/video-v2.mjs`: voz (perfil J y respaldos), mezcla a -14 LUFS con efectos suaves a -18 dBFS, render con las 8 plantillas, QA y hoja de fotogramas. **Sin subtitulos** (el texto narrado en pantalla se elimino por ser ruido visual).
- `src/generate.mjs`: flujo diario completo con motor v2; `generar.yml` a las 08:00 no cambio de disparo. El historial anti-repeticion vive en `state.historialV2` (rama estado), no en la laptop.
- Ensayo general en la nube (dry-run, run `52874637731`, commit `6138b97`): tema por tendencia (BleepingComputer 30/12), guion 7 capitulos en el intento 1, 9.5 palabras/frase, 0 similitud con el historial, voz Gemini TTS, **32.09 s**, 1080x1920, **2.73 MB**, **-14.04 LUFS**, pico -1.69 dBTP, render **42.1 s**, total 72.2 s, 0 problemas de QA. Hoja de fotogramas en `run/2026-12-31/muestra-diaria-contacto.jpg`.
- Para que ese ensayo pasara hicieron falta 4 ajustes, todos ya en el repo: chip automatico, `max_tokens` 2200 por llamada, prompt con ejemplo de longitudes y guion de 7 capitulos con reintento que pide agregar o quitar capitulos segun la duracion.

### Eliminado (codigo muerto del v1 y efectos prohibidos)

`src/escenas/*`, `remotion/escenas/*`, `src/prompt.mjs`, `scripts/escenas/*`, `assets/efectos/` (grano y destello), `assets/audio/sfx/golpe_grave.wav`, `assets/audio/sfx/barrido_escaneo.wav`, `buildCues` en `src/audio/mix.mjs` y las funciones de impacto en `src/audio/make_sfx.py`. El bloque `escenas` de `config.yaml` se sustituyo por `motor_v2`. Se conserva la biblioteca de stock (`src/stock.mjs`, `stock/manifest.json`, `stock-semilla.yml`) porque la seccion 5 pide mantenerla.

### Limpieza de la laptop (todo corre en GitHub Actions)

Borrado en local: `out/` (66 MB de renders de prueba), `logs/` (6 MB), `tools/`, `node_modules/` (788 MB con el navegador de Remotion) y `src/__pycache__`. La carpeta del proyecto queda solo con el codigo y el estado versionado; si algun dia hace falta correr algo local, `npm ci` y `python -m pip install -r requirements.txt` lo reconstruyen.

### Anexo 4: red de seguridad del guion (motor v2 listo para el diario)

El LLM es irregular con las longitudes (a veces escribe frases de 7 palabras o pantallas que no son literales). Por eso el flujo diario ahora tiene dos redes deterministas:

1. **Reparacion de pantalla**: si un fragmento no es literal de su linea de voz, se sustituye por un pedazo literal de 2 a 6 palabras de la misma frase.
2. **Guion de respaldo**: si los 3 intentos del LLM fallan la compuerta, se usa un guion validado con el mismo tema, servicio, anclas y CTA (aperturas de 8 palabras rotadas por fecha). Pasa por la misma compuerta de tono y el mismo anti-repeticion.

Ensayos en la nube con el commit final (`dd59325`):

| Run | Resultado |
| --- | --- |
| `52874637731` | LLM en el intento 1: 7 capitulos, 32.09 s, 2.73 MB, -14.04 LUFS, render 42.1 s |
| `52876718008` | `npm test` en la nube: **43/43** (incluye el guion de respaldo para los 17 servicios del banco) |
| `52876941700` | LLM fallo 3 intentos → **guion de respaldo**: 5 capitulos, 35.05 s, 2.61 MB, -14.05 LUFS, pico -1.63 dBTP, contraste de tokens min 7.04, render 68 s, total 118 s |

Con esto el video diario sale siempre: con LLM cuando cumple, con el respaldo cuando no. Lo unico que cambia en el respaldo es que es mas generico que un guion escrito por el LLM.

### Estado de publicacion (corregido 2026-12-31 01:35 UTC)

- `scripts/marcar-publicado.mjs 2026-12-30` cerro ese video como **PUBLICADO** en las 5 redes dentro de la rama `estado` (nota: publicado desde el boton de Telegram; el bot no lo registro). Los 3 dias (28, 29 y 30) quedan PUBLICADO y **ningun pendiente abierto**: no habra aviso previo a las 10:00 ni reprogramacion.
- Causa del fallo original: el bot no corrio entre las 06:20 y las 11:45 (hora de Mexico) del 30/12 (hueco entre turnos), asi que el toque quedo en la cola de Telegram y se perdio al confirmarse actualizaciones mas nuevas. El script de cierre manual queda para cualquier caso igual.
- `scripts/marcar-publicado.mjs AAAA-MM-DD "nota"` sirve para cerrar a mano cualquier video publicado fuera del bot (desde el panel de Buffer/Zernio).

### Defecto encontrado y corregido en la prueba

La primera prueba (run `52879013145`) salio con el capitulo `stat_block` **sin cifra** (el LLM lo uso con texto normal) y el contador de 168 px desbordaba el margen derecho. Corregido:

1. Compuerta: `stat_block` exige una cifra de `claims.json` en su linea de voz; si no, se rechaza y el LLM reintenta (y el prompt dice que use `slogan_stack` cuando el tema no tiene cifra).
2. Plantilla: la cifra se encoge si pasa de 7 caracteres y el titular si una linea pasa de 16, con corte de palabra, para no salir nunca de la zona segura 220/450/120/140.
3. Pruebas: **44/44** en la nube (run `52880524100`), incluida la nueva de `stat_block sin cifra`.

### Prueba enviada a Telegram (run `52880502198`, commit `9f2dbe1`)

| Dato | Valor |
| --- | --- |
| Guion | LLM en el intento 1: 7 capitulos (alert_hook, bridge_rings, slogan_stack, product_card, trust_cards, split_compare, cta_button) |
| Duracion / formato | **31.87 s** · 1080x1920 · 30 fps · **2.61 MB** |
| Voz | Gemini TTS (Kore) |
| Audio | **-14.05 LUFS** · pico -1.47 dBTP · 17 efectos suaves a -18 dBFS |
| Contraste de tokens | minimo 7.04 (umbral 7) |
| Texto en pantalla | sin subtitulos; cada fragmento es literal de su linea de voz |
| Estado | sin cambios (dry-run + `--prueba`): no se registro nada ni se publico |

El modo prueba es nuevo: `generar.yml` con `prueba=true` y `dry_run=true` manda el video a Telegram con la etiqueta **PRUEBA (no se publica)**, la hoja de fotogramas y el storyboard, y no toca el estado.

### Estado de publicacion

- 2026-12-28 y 2026-12-29: PUBLICADO en las 5 redes.
- 2026-12-30: la rama `estado` sigue marcandolo `PENDIENTE_APROBACION` con las 5 redes en `NO_SUBIDO` (ultima escritura 14:13 UTC). El bot solo confirma por API lo que el mismo subio (necesita `postId`), asi que una publicacion hecha a mano desde el panel de Buffer no se refleja. Con la cadencia nueva, el 31 a las 10:00 llegaria el aviso previo y a las 18:00 se reprogramaria solo: si ya esta publicado, hay que tocar **🗑 Descartar** en ese pendiente para que no se duplique.

## Decisiones tomadas por mi cuenta

1. `claims.json`: migracion **aditiva** (nada se borro) y `fecha_lectura` 2026-12-23 para lo previo y 2026-12-30 para la semilla §16.
2. Gancho: una frase de 8 palabras dura ~3.1 s a 2.6 palabras/s, asi que el tope de 3 s se aplica con 0.3 s de holgura; documentado en `src/tono.mjs`.
3. CTA: la linea de cierre (6 palabras) queda exenta del rango 8 a 14 palabras y del promedio; se mide contra su capitulo (4 a 5 s).
4. Adjetivos: heuristica de lexico (lista cerrada + sustantivo vecino, primero hacia atras como en espanol). No es un analizador morfologico.
5. Chip `SIMULACIÓN`: no se uso en las muestras porque las cifras usadas son del sitio (chip `EJEMPLO DEL SITIO`); no se inventaron contadores simulados sin claim.
6. Tendencias: WeLiveSecurity ES no devolvio elementos en 14 dias; se salto y quedo registrado como incidente (no detuvo el flujo).
7. `muestras.yml` no renderiza video: las muestras son guion + storyboard + metricas + UTM (degradacion registrada, sin gasto de cuota de render).
8. La ruta de cada enlace de publicacion sale del mapa §12; si el pilar del dia no esta en el mapa, cae a `/diagnostico-gratuito`.

## Lo que falta y no se puede hacer sin tocar el motor visual

- **Plantillas y tokens v2 en Remotion** (`alert_hook`, `stat_block`, `bridge_rings`, `slogan_stack`, `product_card`, `split_compare`, `trust_cards`, `cta_button`; Space Grotesk y Space Mono vendorizadas con su OFL; paleta, zona segura, movimiento). Hoy el motor usa Inter/JetBrains Mono, escenas de simulacion y conserva crash zoom, orbita, whip pan, rack focus, grano y destello, que la seccion 4 manda eliminar.
- **Render de las 4 muestras en video**: depende de lo anterior. Las 4 muestras de hoy son guion validado + storyboard; no hay MP4 nuevo (la hoja de fotogramas del video de hoy ya existe: `out/2026-12-30/contacto.jpg`, generada por el flujo diario).
- **Integrar la compuerta de tono al `generar.yml` diario**: el guion v1 (hook + 3 puntos + CTA) no es un guion por capitulos, asi que la compuerta v2 no se puede enchufar sin rehacer el guion.
- **QA de video (§13)**: `ffprobe`, `ebur128`, `silencedetect`, `blackdetect` ya existen en el flujo diario; el contraste de hoy dio minimo 5.3 (umbral actual 4.5; la seccion 4 pide 7:1) y la duracion de hoy 26.8 s queda por debajo de los 28 a 38 s del nuevo minimo.

## Lo que tienes que hacer tu

1. Nada urgente: todo el codigo nuevo es aditivo y `publish_mode` volvio a `schedule`.
2. Decide si apruebas el video de hoy en Telegram (sigue pendiente) y si quieres que ataque despues el motor visual v2 (plantillas + tokens + fuentes OFL), que es el bloque pendiente mas grande.
3. Si el repo vuelve a privado, el bot de long polling se come la cuota de 2,000 min/mes: habria que bajar `bot.minutes` o mover el sondeo a intervalos.


