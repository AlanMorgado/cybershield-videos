import { spawnSync } from 'node:child_process';
import { ROOT } from '../config.mjs';
import { UserFacingError } from '../errors.mjs';
import { pythonBin } from '../osutil.mjs';

export function runAudioSfx() {
  const res = spawnSync(
    pythonBin(),
    ['src/audio/make_sfx.py', '--sfx-dir', 'assets/audio/sfx', '--firma-dir', 'assets/audio/firma'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  if (res.status !== 0) {
    const detail = (res.stderr || '').trim().split('\n').pop() || 'sin detalle';
    throw new UserFacingError(`Fallo la sintesis de efectos: ${detail}`);
  }
  console.log(res.stdout.trim());
}
