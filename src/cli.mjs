import { loadEnv } from './config.mjs';
import { UserFacingError } from './errors.mjs';
import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';

loadEnv();
const log = createLogger('cli');
const USAGE = [
  'Uso: node src/cli.mjs generar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"] [--forzar]',
  '     node src/cli.mjs aprobar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]',
  '     node src/cli.mjs vigilar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"] [--simular N] [--comando pendientes|estado]',
  '     node src/cli.mjs generate [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]',
  '     node src/cli.mjs stock-semilla [--dry-run] [--max N]',
  '     node src/cli.mjs audio catalog [--aceptar-sugeridos] [--fuente X] [--licencia X] [--url-licencia X] [--mood "archivo=mood"]',
  '     node src/cli.mjs audio sfx',
  '     node src/cli.mjs channels',
  '     node src/cli.mjs muestras [--fecha AAAA-MM-DD] [--sin-telegram] [--registrar]',
  '     node src/cli.mjs muestra-video [--muestra muestra_alerta] [--sin-telegram] [--sin-render]',
].join('\n');

function valueOf(rest, index, flag) {
  const value = rest[index];
  if (!value) throw new UserFacingError(`${flag} requiere un valor.`);
  return value;
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {
    dryRun: false,
    fechaSimulada: null,
    acceptSuggested: false,
    fuente: null,
    licencia: null,
    urlLicencia: null,
    moods: [],
    forzar: false,
    simular: 0,
    comando: null,
    accion: null,
    max: null,
    minutes: null,
    musica: null,
    bufferIds: [],
    zernioIds: [],
    dia: null,
    resetContadores: false,
    fecha: null,
    sinTelegram: false,
    registrar: false,
    muestra: null,
    sinRender: false,
    prueba: false,
  };
  let sub = null;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--aceptar-sugeridos') opts.acceptSuggested = true;
    else if (arg === '--fecha-simulada') opts.fechaSimulada = valueOf(rest, ++i, arg);
    else if (arg === '--forzar') opts.forzar = true;
    else if (arg === '--simular') opts.simular = Number(valueOf(rest, ++i, arg));
    else if (arg === '--comando') opts.comando = valueOf(rest, ++i, arg);
    else if (arg === '--accion') opts.accion = valueOf(rest, ++i, arg);
    else if (arg === '--musica') opts.musica = valueOf(rest, ++i, arg);
    else if (arg === '--minutes') opts.minutes = Number(valueOf(rest, ++i, arg));
    else if (arg === '--buffer') opts.bufferIds = valueOf(rest, ++i, arg).split(',').map((v) => v.trim()).filter(Boolean);
    else if (arg === '--zernio') opts.zernioIds = valueOf(rest, ++i, arg).split(',').map((v) => v.trim()).filter(Boolean);
    else if (arg === '--dia') opts.dia = valueOf(rest, ++i, arg);
    else if (arg === '--reset-contadores') opts.resetContadores = true;
    else if (arg === '--max') opts.max = Number(valueOf(rest, ++i, arg));
    else if (arg === '--fuente') opts.fuente = valueOf(rest, ++i, arg);
    else if (arg === '--licencia') opts.licencia = valueOf(rest, ++i, arg);
    else if (arg === '--url-licencia') opts.urlLicencia = valueOf(rest, ++i, arg);
    else if (arg === '--mood') opts.moods.push(valueOf(rest, ++i, arg));
    else if (arg === '--fecha') opts.fecha = valueOf(rest, ++i, arg);
    else if (arg === '--sin-telegram') opts.sinTelegram = true;
    else if (arg === '--registrar') opts.registrar = true;
    else if (arg === '--muestra') opts.muestra = valueOf(rest, ++i, arg);
    else if (arg === '--sin-render') opts.sinRender = true;
    else if (arg === '--prueba') opts.prueba = true;
    else if (!arg.startsWith('--') && command === 'audio' && sub === null) sub = arg;
    else throw new Error(`Argumento no reconocido: ${arg}`);
  }
  return { command, sub, opts };
}

async function main() {
  const { command, sub, opts } = parseArgs(process.argv.slice(2));
  if (command === 'generar') {
    const { runGenerar } = await import('./flujo.mjs');
    await runGenerar(opts);
    return;
  }
  if (command === 'aprobar') {
    const { runAprobar } = await import('./flujo.mjs');
    await runAprobar(opts);
    return;
  }
  if (command === 'bot') {
    const { runBot } = await import('./flujo.mjs');
    await runBot(opts);
    return;
  }
  if (command === 'generate') {
    const { runGenerate } = await import('./generate.mjs');
    await runGenerate(opts);
    return;
  }
  if (command === 'stock-semilla') {
    const { runStockSemilla } = await import('./stock.mjs');
    await runStockSemilla(opts);
    return;
  }
  if (command === 'audio' && sub === 'catalog') {
    const { runAudioCatalog } = await import('./audio/catalog.mjs');
    await runAudioCatalog(opts);
    return;
  }
  if (command === 'audio' && sub === 'sfx') {
    const { runAudioSfx } = await import('./audio/sfx.mjs');
    runAudioSfx();
    return;
  }
  if (command === 'channels') {
    const { runChannels } = await import('./channels.mjs');
    await runChannels();
    return;
  }
  if (command === 'muestra-video') {
    const { runMuestraVideo } = await import('./muestra-video.mjs');
    const meta = await runMuestraVideo({
      muestraId: opts.muestra ?? 'muestra_alerta',
      enviarTelegram: !opts.sinTelegram,
      renderizar: !opts.sinRender,
    });
    console.log(`muestra ${meta.muestra}: ${meta.video ?? 'sin render'} (${meta.duracion} s, ${meta.pesoMb ?? 'n/d'} MB)`);
    if (meta.validacion?.problemas?.length) process.exitCode = 1;
    return;
  }
  if (command === 'muestras') {
    const { runMuestras } = await import('./muestras.mjs');
    const resultados = await runMuestras({
      fechaParam: opts.fecha,
      enviarTelegram: !opts.sinTelegram,
      registrar: opts.registrar,
    });
    const malos = resultados.filter((r) => !r.ok);
    if (malos.length) {
      console.log(`\nMuestras rechazadas por la compuerta: ${malos.map((r) => r.id).join(', ')}`);
      process.exitCode = 1;
    }
    return;
  }
  if (command === 'limpiar') {
    const { limpiar } = await import('./mantenimiento.mjs');
    await limpiar({ bufferIds: opts.bufferIds, zernioIds: opts.zernioIds, dia: opts.dia, resetContadores: opts.resetContadores });
    return;
  }
  console.log(USAGE);
  process.exitCode = 1;
}

main().catch(async (err) => {
  log.error(err.message);
  if (/^Argumento no reconocido|requiere un valor/.test(err.message)) {
    console.log(USAGE);
    process.exitCode = 1;
    return;
  }
  const sent = await sendTelegram(`[cybershield-videos] Error en ${process.argv[2] ?? 'cli'}: ${err.message}`);
  if (!sent) log.warn('No se pudo avisar por Telegram (revisa TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID).');
  process.exitCode = 1;
});
