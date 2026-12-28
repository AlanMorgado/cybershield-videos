# Style guide — ADN visual de cybershieldti.net

Medido sobre el HTML y los dos CSS reales del sitio (113 KB de CSS, 2 archivos) y sobre la grabación del reproductor de la videoteca. Fecha: 2026-12-23.

## 1. Paleta real (variables `:root` convertidas de `lab()` a sRGB)

| Token | Hex | Uso |
| --- | --- | --- |
| `--background` | `#000001` | fondo base (negro casi puro) |
| `--card` | `#010203` | tarjetas |
| `--secondary` | `#040609` | superficies secundarias |
| `--muted` | `#080C0F` | superficie atenuada |
| `--border` | `#0B121A` | bordes finos |
| `--border-strong` | `#303942` | bordes activos |
| `--foreground` | `#F8F8F8` | texto principal |
| `--muted-foreground` | `#8F8F8F` | texto secundario |
| `--cyan` | `#00DBDB` | acento primario (botón, enlaces, iconos) |
| `--cyan-glow` | `#00CFD1` | brillo cian |
| `--accent` | `#00C9D3` | acento (focus, ring) |
| `--emerald` | `#00C47F` | acento verde (titulares en degradado) |
| `--emerald-glow` | `#00BB6B` | brillo verde |
| `--gold` | `#EAB532` | acento cálido (remate del degradado y detalles) |
| `--gold-glow` | `#E1A200` | brillo dorado |
| `--blue` | `#4E82E5` | azul de apoyo |
| `--destructive` | `#E7000B` | alertas/errores |
| `--chart-4` | `#AD46FF` | morado de gráficos |
| `--chart-5` | `#FF2357` | rojo-rosa de gráficos |

Colores literales recurrentes en CSS: `#22d3ee` (cian tailwind con alfa), `#00ebeb` con alfas 0.6/0.7/0.8, `#00c380`, `#eab532`, `#ff2357`.
**Lectura de cine**: negro `#000001` de base, cian `#00DBDB` como luz principal, verde `#00C47F` en degradados de titular y oro `#EAB532` solo como remate.

## 2. Tipografía
- **Inter** variable (pesos 100–900), sans principal: titulares `font-bold tracking-tight`, cuerpo en `muted-foreground`, `text-balance`/`text-pretty`.
- **JetBrains Mono** variable (pesos 100–800): etiquetas en mayúsculas con `tracking-[0.3em]` y `text-xs`, números tabulares, créditos de pie («Hecho con seguridad en México», «Fuente cartográfica: INEGI»).
- `@font-face` del sitio: 7 woff2 de Inter y 6 de JetBrains Mono.
- Radios: `--radius: .75rem`. Movimiento: `--motion-hover .2s`, `--motion-fast .16s`, `--motion-base .28s`, `--motion-slow .45s`, `--ease-out cubic-bezier(.22, 1, .36, 1)`.

## 3. Botones y componentes
- **Primario**: píldora cian `#00DBDB` a ancho completo en móvil, texto casi negro `#000001` en negrita, icono a la izquierda («Agendar diagnóstico»).
- **Secundario**: contorno con borde `--border`, fondo translúcido, texto blanco y flecha a la derecha («Ver servicios y precios →»).
- **Etiquetas**: mono mayúsculas cian con icono de escudo, borde redondeado.
- **Tarjetas**: `rounded-2xl`, fondo `glass` (translúcido sobre negro), borde `cyan/20`, sombra `0 0 60px rgba(34,211,238,0.12)`.
- **Línea de acento**: barra corta cian/verde sobre los títulos de tarjeta.
- **Chatbot**: botón flotante circular cian abajo a la derecha.

## 4. Animación del mapa de México (hero)
- Tres SVG de fondo a pantalla completa en el hero: `svg.mapa-fondo-svg` (mapa de México con **64 trazos**, 540×960 en móvil), `svg.mapa-fondo-svg.mapa-fondo-foco` (foco/brillo sobre Tlajomulco) y `svg.mapa-fondo-svg.mapa-fondo-paquetes` (**6 círculos** = paquetes de datos).
- Keyframes del sitio: `cycle-packet` 4.5 s lineal infinito (paquetes recorriendo rutas), `line-draw` / `line-draw-y` (trazado de rutas), `ring-spin` 9 s, `scan` 4 s, `pulse-glow` 3 s, `gradient-shift` 15 s, `card-sweep` 2.8 s, `reveal-in` `.45s ease-out both`.
- En móvil el mapa se ve tenue detrás del titular; el texto «Cobertura: México · Base en Tlajomulco de Zúñiga, Jalisco» aparece en mono. Crédito «Fuente cartográfica: INEGI» al pie.

## 5. Videoteca del sitio: lo medido
- La sección Videos **no publica archivos MP4**: usa reproductores Remotion embebidos (componentes dinámicos `FirewallVideo`, `BackupVideo`, `RedAsistidaVideo`), con controles propios (pausar, reiniciar, pantalla completa y saltos de capítulo).
- Duraciones rotuladas en el sitio: **0:50** (Firewall Empresarial, sep 2026), **0:53** (Respaldo Empresarial, sep 2026), **0:53** (Red Asistida con IA, oct 2026).
- Medición propia (grabación del reproductor «Red Asistida con IA»): **55.7 s reales**, relación 16:9 (grabado a 1280×720), **30 fps**; **sin cortes duros**: el detector de escenas de ffmpeg no encontró ningún pico > 0.28 y el máximo puntaje fue 0.07 → transiciones suaves tipo fundido; **5 capítulos** (El problema, Solo lectura, El agente en vivo, Varias sedes, Cierre); escena de ejemplo con consola de red y contadores (48, 190, 214, 12… datos de ejemplo del propio video).
- **Paleta medida** (palettegen, 12 colores): `#000000`, `#000201`, `#010605`, `#010D0A`, `#051612`, `#0F211C`, `#20332E`, `#354B46`, `#3A736F`, `#4FC6C3` y acento `#00FF00` (verde brillante sobre negro-verde).
- **Tipografía en pantalla**: Inter para titulares grandes y subtítulos; JetBrains Mono para etiquetas mayúsculas y datos. Kinética sobria con aparición por palabras y resaltado en cian/verde.
- Artefactos: `logs/sitio/videoteca/red-asistida.mp4` (grabación), `logs/sitio/videoteca/hoja.jpg` (hoja de contacto de 15 fotogramas), `logs/sitio/videoteca/paleta.png`, `logs/sitio/videoteca/medicion.json`.

## 6. Grabaciones propias del sitio (`assets/sitio/`)
Grabadas en móvil real (viewport 540×960 @2x) con Chrome headless por CDP, screencast a ~55 fps y codificación 1080×1920 a 30 fps (H.264, CRF 20, sin audio). Cada una muestra la sección real con su animación, scroll o interacción:

| Archivo | Sección real | Duración | 1080×1920 30 fps |
| --- | --- | --- | --- |
| `mapa.mp4` | Hero con mapa de México, Tlajomulco, paquetes y tres áreas | 8.6 s | sí |
| `servicios.mp4` | /servicios: catálogo por áreas | 8.7 s | sí |
| `simulador.mp4` | /cotizador: Simulador interactivo (tamaño + módulos, simulación en vivo) | 9.8 s | sí |
| `analitica.mp4` | /servicios: Analítica con Power BI (escenarios, trimestres, costos) | 9.2 s | sí |
| `cotizador.mp4` | /cotizador: cotizador interactivo de servicios | 9.7 s | sí |
| `planes.mp4` | /planes: Plan Básico, Profesional y Empresarial | 8.7 s | sí |
| `como-trabajamos.mp4` | Portada: Tres pasos, sin sorpresas | 8.1 s | sí |
| `red-asistida.mp4` | /red-asistida: seis etapas y ciclo completo | 9.2 s | sí |

Sin datos personales: solo textos y gráficos públicos del sitio. Extracto visual de verificación: `logs/sitio/check/hoja-sitio.jpg`.

## 7. Traducción al video vertical (capa cinematográfica)
- Base negra `#000001`; acentos cian `#00DBDB`, verde `#00C47F` y oro `#EAB532` (solo remates).
- Tipografía: Inter (titulares y subtítulos) y JetBrains Mono (etiquetas, datos). En la app se usan pilas equivalentes: `Inter, 'Segoe UI', system-ui, sans-serif` y `'JetBrains Mono', 'Cascadia Mono', Consolas, monospace`.
- Luz: bloom suave, destello anamórfico horizontal muy sutil, aberración cromática leve en bordes, viñeta y grano fino.
- Cámara: crash zoom, dolly-in, órbita suave, whip pan, push-through, rack focus y rampas de velocidad sobre el material real del sitio, nunca video generado por IA.
- Cierre: logo, CTA «Agenda tu diagnóstico gratuito» y lema «Tu información, nuestra prioridad».

