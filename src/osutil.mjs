import { spawnSync } from 'node:child_process';
import { ROOT } from './config.mjs';

/** true cuando corre en GitHub Actions o se pidio usar la rama de estado. */
export function isCloud() {
  return process.env.GITHUB_ACTIONS === 'true' || process.env.STATE_BACKEND === 'git';
}

/** Ejecutable de Python segun el sistema (o variable PYTHON). */
export function pythonBin() {
  return process.env.PYTHON || process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');
}

/** Ejecuta Python con la carpeta del proyecto como directorio de trabajo. */
export function runPython(args, { encoding = 'utf8', maxBuffer = 8 * 1024 * 1024 } = {}) {
  return spawnSync(pythonBin(), args, { cwd: ROOT, encoding, maxBuffer });
}
