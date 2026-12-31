# Reporte de corrida · 2026-12-31 (America/Mexico_City)

Ejecucion en la nube (GitHub Actions, capa gratuita), en una pasada: direccion visual hibrida, limpieza del repositorio y dos pruebas reales enviadas a Telegram en `dry_run + prueba`.

## 1. Direccion visual hibrida (motor v3)

| Pieza | Que hace |
| --- | --- |
| `remotion/v2/escenas.tsx` | 6 escenas UI simuladas de alto contraste (`accesos_mfa`, `phishing_correo`, `red_mapa`, `respaldo_restauracion`, `servidor_estado`, `escaneo_vulnerabilidades`) + cierre limpio `cta_cierre` |
| `remotion/v2/tokens.ts` + `Marco.tsx` | Paleta `#020A16`, cuadricula 48 px al 3%, banda de escaneo de 240 px cada 6 s, paneles `#0B1621`, zona segura 220/450/120/140, Space Grotesk + Space Mono (OFL), resorte 180/22 y empuje 1.00 a 1.04 |
| Regla anti-guion | La voz narra; en pantalla **no** se escribe el guion ni hay subtitulos. Solo UI simulada, estados, chips `SIMULACIÓN` / `EJEMPLO DEL SITIO` y etiquetas de 1 a 3 palabras literales de la voz (la compuerta rechaza 4 o mas palabras) |
| Acento | Naranja = riesgo en la primera mitad del relato, cian = solucion en la segunda y en el cierre; nunca se invierte |
| Compuertas de desborde | `cta_cierre` solo al final, escenas sin repetir, etiquetas de 1 a 3 palabras, sin punto final, cifras solo de `claims.json`, contadores solo con cifra valida |

## 2. Pruebas enviadas a Telegram (`dry_run=true`, `prueba=true`, sin tocar estado)

| Prueba | Run | Guion | Escenas | Duracion | Audio | Peso |
| --- | --- | --- | --- | --- | --- | --- |
| IAM / MFA / Phishing | 52887171151 | LLM en intento 1 | accesos_mfa, phishing_correo, escaneo_vulnerabilidades, red_mapa, cta_cierre | 32.11 s | -13.98 LUFS, pico -1.65 dBTP | 2.69 MB |
| Firewall / Respaldos / DRP | 52888645866 | respaldo (LLM no paso en 3 intentos) | red_mapa, respaldo_restauracion, accesos_mfa, phishing_correo, cta_cierre | 33.54 s | -14.07 LUFS, pico -1.61 dBTP | 2.63 MB |

Evidencia: `run/2026-12-31/prueba-iam-mfa-phishing.jpg` y `run/2026-12-31/prueba-firewall-respaldo.jpg`.

## 3. Fallos encontrados y corregidos

1. **stat_block sin cifra desbordaba el margen**: la compuerta exige cifra de `claims.json` y la plantilla ya no existe en el catalogo hibrido; el texto en pantalla es etiqueta de 1 a 3 palabras.
2. **Subtitulos**: eliminados del render (eran texto del guion en pantalla).
3. **JSX roto** en `escenas.tsx` (dos bloques sin cerrar en RedMapa y ServidorEstado): corregido.
4. **Guion corto (27 s)**: el LLM escribia un capitulo de una frase; el prompt ahora pide 7 capitulos (6 escenas distintas + cierre) y el reintento indica agregar o quitar capitulos segun la duracion. Si aun asi no cumple en 3 intentos, entra el guion de respaldo (valido, mismo tema y servicio).
5. **Etiquetas inventadas o largas**: el normalizador las recorta a 1 a 3 palabras y las sustituye por un trozo literal de la voz.

## 4. Limpieza del repositorio (codigo muerto eliminado)

- Motor v1: `src/escenas/*`, `remotion/escenas/*`, `assets/efectos/` (grano y destello), golpes de impacto, fuentes Inter/JetBrains.
- Plantillas planas v2 (`remotion/v2/plantillas.tsx`) sustituidas por las escenas UI.
- Stock: `src/stock.mjs`, `src/stock_faces.py`, `stock/`, `stock-semilla.yml`, bloque `stock` de `config.yaml` y su cache en `generar.yml`.
- Catalogo de audio interactivo (`runAudioCatalog`, `src/audio/analyze.py`), `src/prompt.mjs`, `src/content.mjs` recortado a lo que se usa (`buildPosts`, `utmLink`), `speech.mjs` sin `buildSpeechPlan`/`speechSignature`, `.env.example` sin claves de stock.
- Estado local: sin `out/`, `logs/`, `tools/`, `node_modules/` ni `state.sim.json`. Todo corre en Actions.

## 5. Pruebas y verificaciones

- `npm test` en la nube (run 52886122406): **40/40**.
- `publish_mode` no se toco: sigue en **schedule** (confirmado en `origin/main`).
- Pendientes: **0** (2026-12-28, 29 y 30 en PUBLICADO en las 5 redes). No hay avisos ni reprogramaciones pendientes.

## 6. Cuotas y minutos

| Recurso | Limite gratuito | Consumido hoy (2026-12-31) | Estado |
| --- | --- | --- | --- |
| GitHub Actions (repo publico) | ilimitado | 51.4 min en 25 runs (generar 46.7 · muestras 2.6 · muestra-video 2.1) | sin plan de pago |
| Bot de Telegram (aprobar.yml, turno abierto desde el 30/12) | incluido | ~24 h de long polling al dia | alerta si el repo fuera privado |
| RSS (5 feeds) | gratis | 5 peticiones por corrida | WeLiveSecurity ES sin elementos |
| LLM (Google AI Studio) | capa gratuita | 3 intentos por guion (max 2200 tokens) | sin cambios |
| TTS | gratis | 1 peticion por video (perfil J) | sin cambios |
| Telegram Bot API | gratis | 2 videos de prueba + hojas + storyboard | ok |

Proyeccion mensual: 30 videos x ~5 min (gen + bot del dia) = **~150 min/mes** de generacion; el bot de long polling suma ~43,000 min/mes si corriera 24 h. En repo publico los minutos son ilimitados; **si el repo vuelve a privado hay que bajar `bot.minutes`** (alerta > 600 min/mes).

## 6 bis. Correccion del cierre, del audio y auditoria del repositorio (commit cc6428a)

### 1. CTA repetido y audio cortado (causa raiz)

`src/video-v2.mjs` (voz) y `src/tono.mjs` (`vozCompleta`) armaban la narracion como
`[...voces de los capitulos, guion.cta.linea]`, pero el ultimo capitulo (`cta_cierre`) YA es el CTA.
El CTA se decia dos veces: la voz quedaba mas larga que el video y se cortaba al final.

- Corregido: la voz es exactamente lo que dicen los capitulos (`prepararVoz`), y `vozCompleta` / `historial.entradaDeGuion` ya no agregan el CTA otra vez.
- Red de seguridad nueva en `producirVideoV2`: si la voz termina despues que el video, se alarga el hold final (`audio termina en X s y el video en Y s` en el log).
- Prueba nueva: `el CTA se dice una sola vez y el cierre puede llevar la frase de marca`.

### 2. Cierre con frase de marca (y rotacion)

- `src/tono.mjs`: `FRASES_CIERRE` (`Tu información, nuestra prioridad.`, `Cobertura en todo México.`, `Más de 7 años protegiendo la información.`) y `lineaCierre(cta, cfg, fecha)` que agrega UNA frase al final del CTA y rota por fecha entre la frase del sitio (`config.brand.tagline`) y la cobertura.
- La compuerta exige: el capitulo de cierre empieza con el CTA, no lo repite y solo admite una frase de esa lista.
- **Decision conservadora**: no se usa "somos tu mejor opción": es una promesa superlativo que no esta en `claims.json`, y la seccion 6 prohibe afirmaciones no respaldadas.
- Verificado en la ultima prueba: cierre dicho = "Agenda tu diagnóstico gratuito en cybershieldti.net. Cobertura en todo México." (CTA 1 vez, video 34.82 s, -14.04 LUFS).

### 3. Auditoria del repositorio (codigo muerto eliminado)

| Archivo | Eliminado |
| --- | --- |
| `remotion/grain.ts`, `remotion/text.ts`, `remotion/efectos/` | restos del motor v1 (grano, subtitulos viejos, bucles de efectos) |
| `remotion/v2/Marco.tsx`, `tokens.ts`, `escenas.tsx` | `Titular`, `Divisor`, `mono()`, `TIPO.titular/cifra/apoyo/subtitulo`, `FONT_TITLE`, `compareSin/compareCon`, `ESCENAS_RENDER` |
| `src/claims.mjs` | `FACT_MARKERS`, `hasFactMarker`, `esHipotetica`, `validateScriptClaims`, `groundScriptClaims` (validacion del guion v1) |
| `src/inventory.mjs` | `scanOut`, `isDayBusy`, `formatCreatedAt` y los imports de `fs/path/abs` |
| `src/dates.mjs`, `src/schedule.mjs`, `src/state.mjs`, `src/audio/catalog.mjs`, `src/escenas-v2.mjs`, `src/lexicon.mjs` | `todayInTz`, `futureDayPlan`, `getVideo`, `MOODS`, `escenaInfo`, `isKnownAcronym` |
| `src/flujo.mjs`, `src/contact.mjs`, `src/speech.mjs`, `src/cli.mjs` | import sin uso `ensureVideoFile`, `abs`, `ES_STOP`, `checkDeadline`, opciones del CLI del catalogo de audio (`--mood`, `--fuente`, `--licencia`, `--aceptar-sugeridos`) |

Se conservaron a proposito: `guardarClaimsSiValido` (guarda contra un fetch bloqueado), `isPreviousFormat` (etiqueta de pendientes viejos) y `normText` (lo usa `tokensOf`). Todo lo demas del flujo diario, publicacion, pendientes, bot y recordatorios queda intacto.

### 4. Encoding

`config.yaml` y `src/pendientes.mjs` tenian mojibake (la frase de marca con acentos rotos y los emojis de los botones del bot). Reparados: `config.yaml` vuelve a decir `Tu información, nuestra prioridad` y los botones 📤 🗓 🗑 estan enteros. Barrido completo del repo: sin caracteres rotos.

### 5. Verificacion

- `npm test` en la nube (run 52902613144): **41/41**.
- Pruebas a Telegram tras el arreglo (dry-run + prueba): 52900683568 (CTA 1 vez, 33.45 s), 52901813787 (cierre con frase de marca, 35.44 s), 52902839801 (cierre "Cobertura en todo México.", 34.82 s, -14.04 LUFS, pico -1.65 dBTP).
- `publish_mode` sigue en `schedule`; pendientes: 0.

## 7. Que sigue

1. Manana 31/12 a las 08:00 corre el diario con este motor; a las 10:00 llega el aviso previo y la ventana de publicacion es 11:00 a 12:00.
2. Para pedir otra prueba en cualquier momento: Actions > **Generar video del dia** con `fecha_simulada`, `dry_run=true`, `prueba=true`, `forzar=true` (opcional `servicio` y `escenario`).
3. Si quieres endurecer el guion: subir el modelo del LLM (`LLM_MODEL` en secretos) reduce los casos en que entra el respaldo.
