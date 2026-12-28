import { loadEnv } from './config.mjs';
import { UserFacingError } from './errors.mjs';
import { createLogger } from './logger.mjs';
import { sendTelegram } from './notify.mjs';

loadEnv();
const log = createLogger('cli');
const USAGE = [
  'Uso: node src/cli.mjs generar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"] [--forzar]',
  '     node src/cli.mjs aprobar [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]',
  '     node src/cli.mjs generate [--dry-run] [--fecha-simulada "AAAA-MM-DD HH:MM"]',
  '     node src/cli.mjs voice-lab [--timeout-min 15] [--variants G,J,D]',
  '     node src/cli.mjs audio catalog [--aceptar-sugeridos] [--fuente X] [--licencia X] [--url-licencia X] [--mood "archivo=mood"]',
  '     node src/cli.mjs audio sfx',
  '     node src/cli.mjs channels',
  '     node src/cli.mjs remotos [--timeout-min 15] [--solo-enviar] [--escuchar]',
  '     node src/cli.mjs descartar [--dry-run]',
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
    timeScale: 1,
    timeoutMinutes: 30,
    variants: null,
    acceptSuggested: false,
    fuente: null,
    licencia: null,
    urlLicencia: null,
    moods: [],
    only: null,
    force: false,
    soloEnviar: false,
    escuchar: false,
    forzar: false,
  };
  let sub = null;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--aceptar-sugeridos') opts.acceptSuggested = true;
    else if (arg === '--fecha-simulada') opts.fechaSimulada = valueOf(rest, ++i, arg);
    else if (arg === '--time-scale') opts.timeScale = Number(valueOf(rest, ++i, arg));
    else if (arg === '--timeout-min') opts.timeoutMinutes = Number(valueOf(rest, ++i, arg));
    else if (arg === '--variants') opts.variants = valueOf(rest, ++i, arg).split(',').map((v) => v.trim()).filter(Boolean);
    else if (arg === '--only') opts.only = valueOf(rest, ++i, arg).split(',').map((v) => v.trim()).filter(Boolean);
    else if (arg === '--force') opts.force = true;
    else if (arg === '--solo-enviar') opts.soloEnviar = true;
    else if (arg === '--escuchar') opts.escuchar = true;
    else if (arg === '--forzar') opts.forzar = true;
    else if (arg === '--fuente') opts.fuente = valueOf(rest, ++i, arg);
    else if (arg === '--licencia') opts.licencia = valueOf(rest, ++i, arg);
    else if (arg === '--url-licencia') opts.urlLicencia = valueOf(rest, ++i, arg);
    else if (arg === '--mood') opts.moods.push(valueOf(rest, ++i, arg));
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
  if (command === 'generate') {
    const { runGenerate } = await import('./generate.mjs');
    await runGenerate(opts);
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
  if (command === 'voice-lab') {
    const { runVoiceLab } = await import('./voice-lab.mjs');
    await runVoiceLab({ timeoutMinutes: opts.timeoutMinutes, variants: opts.variants });
    return;
  }
  if (command === 'remotos') {
    const { runRemotos } = await import('./remotos.mjs');
    await runRemotos({ timeoutMinutes: opts.timeoutMinutes, soloEnviar: opts.soloEnviar, escuchar: opts.escuchar });
    return;
  }
  if (command === 'descartar') {
    const { runDescartar } = await import('./limpieza.mjs');
    await runDescartar({ dryRun: opts.dryRun });
    return;
  }
  if (command === 'channels') {
    const { runChannels } = await import('./channels.mjs');
    await runChannels();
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

