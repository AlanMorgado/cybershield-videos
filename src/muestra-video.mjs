/**
 * Muestra visual v2: renderiza uno de los guiones de muestra (seccion 14) con el mismo motor
 * que usa el video diario y lo manda a Telegram. Uso: node src/cli.mjs muestra-video [--muestra X]
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, abs, loadConfig } from './config.mjs';
import { loadClaims } from './claims.mjs';
import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';
import { ownerChatId, sendVideo } from './telegram.mjs';
import { MUESTRAS } from './muestras-guiones.mjs';
import { analizarGuion } from './tono.mjs';
import { rutaDeServicio } from './utm.mjs';
import { contraste, contrasteTokens, producirVideoV2, repartirPalabras, buildProps } from './video-v2.mjs';

export { contraste, contrasteTokens, repartirPalabras, buildProps };
const log = createLogger('muestra-video');

export async function runMuestraVideo({ muestraId = 'muestra_alerta', enviarTelegram = true, renderizar = true } = {}) {
  const cfg = loadConfig();
  const guion = MUESTRAS.find((m) => m.id === muestraId) ?? MUESTRAS[0];
  const gate = analizarGuion(guion, { claimData: loadClaims(), cfg });
  if (!gate.ok) throw new Error(`La muestra ${guion.id} no pasa la compuerta de tono: ${gate.problemas.join('; ')}`);

  const outDir = abs(path.join('out', `muestra-v2-${guion.id}`));
  log.info(`muestra visual ${guion.id} · motor v2 · tono OK`);
  const produccion = await producirVideoV2({ cfg, guion, outDir, videoName: `muestra-v2-${guion.id}.mp4`, log, renderizar });

  const metadata = {
    muestra: guion.id,
    nombre: guion.nombre,
    tema: guion.tema,
    servicio: guion.servicio,
    landing: rutaDeServicio(guion.servicio),
    escenario: guion.escenario,
    plantillas: produccion.reparto.capitulos.map((c) => c.cap.plantilla),
    duracion: produccion.duracion,
    tono: gate.metricas,
    voz: produccion.voz,
    audio: produccion.audio,
    capitulos: produccion.props.capitulos,
    contrasteTokens: produccion.contrasteTokens ?? contrasteTokens(),
    video: produccion.videoPath ? path.relative(ROOT, produccion.videoPath).split(path.sep).join('/') : null,
    pesoMb: produccion.pesoMb ?? null,
    renderSeconds: produccion.renderSeconds ?? null,
    validacion: produccion.validacion ?? null,
    hoja: produccion.hoja ?? null,
  };
  fs.writeFileSync(path.join(outDir, 'muestra.json'), JSON.stringify(metadata, null, 2) + '\n', 'utf8');

  if (enviarTelegram && produccion.videoPath) {
    const caption = [
      `MUESTRA VISUAL v2 · ${guion.nombre}`,
      `${metadata.capitulos.length} capítulos · ${metadata.duracion} s · ${metadata.pesoMb} MB · sin subtítulos`,
      `Plantillas: ${metadata.plantillas.join(' → ')}`,
      `Voz ${metadata.voz.etiqueta} · ${metadata.audio.lufs} LUFS · pico ${metadata.audio.truePeakDb} dBTP`,
      `Tono: ${gate.metricas.palabrasPorFrase.promedio} palabras/frase · ${gate.metricas.coincidenciasListaProhibida} en lista prohibida · pantalla=voz ${gate.metricas.congruenciaPantalla}/${gate.metricas.textosEnPantalla}`,
      `Tema de muestra: ${guion.tema} · ${guion.servicio}`,
    ]
      .join('\n')
      .slice(0, 1024);
    let enviado = false;
    try {
      const chatId = ownerChatId();
      if (chatId) {
        await sendVideo(chatId, produccion.videoPath, { caption, duration: metadata.duracion, width: 1080, height: 1920 });
        enviado = true;
      }
    } catch (err) {
      log.warn(`no se pudo mandar el video a Telegram: ${err.message}`);
    }
    if (!enviado) {
      await sendTelegram(`${caption}\n\nEl MP4 queda en el artefacto de esta corrida.`);
      log.warn('Telegram no recibio el video: se avisa por texto y queda en el artefacto.');
    } else {
      log.info('muestra enviada a Telegram.');
    }
    metadata.telegram = enviado;
  }

  log.info(`listo: ${metadata.video ?? 'sin render'}`);
  return metadata;
}
