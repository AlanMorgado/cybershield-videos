import fs from 'node:fs';
import path from 'node:path';
import { ROOT, secretValues } from './config.mjs';

const LOG_FILE = path.join(ROOT, 'logs', 'cybershield.log');
const MAX_LOG_BYTES = 5 * 1024 * 1024;

function rotateIfNeeded() {
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size >= MAX_LOG_BYTES) {
      const backup = `${LOG_FILE}.1`;
      fs.rmSync(backup, { force: true });
      fs.renameSync(LOG_FILE, backup);
    }
  } catch {
    // Si no se puede rotar, seguimos escribiendo en el log actual.
  }
}

function redact(text) {
  let out = String(text);
  for (const secret of secretValues()) out = out.split(secret).join('***');
  return out;
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function createLogger(scope) {
  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  rotateIfNeeded();
  const write = (level, message) => {
    const line = `[${stamp()}] ${level} [${scope}] ${redact(message)}`;
    console.log(line);
    try {
      fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
    } catch {
      // Si no se puede escribir el log, seguimos con la salida en consola.
    }
  };
  return {
    info: (m) => write('INFO ', m),
    warn: (m) => write('WARN ', m),
    error: (m) => write('ERROR', m),
  };
}
