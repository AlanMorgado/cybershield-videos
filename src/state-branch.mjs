import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './config.mjs';
import { createLogger } from './logger.mjs';

const log = createLogger('estado');
const WORKTREE = path.join(os.tmpdir(), 'cybershield-estado-wt');
const BRANCH = 'estado';
const STATE_FILE = 'state.json';

let ready = false;
let cached = null;
let cachedLoaded = false;

export function remoteEnabled() {
  return process.env.GITHUB_ACTIONS === 'true' || process.env.STATE_BACKEND === 'git';
}

function git(args, { cwd = ROOT, allowFail = false } = {}) {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (res.status !== 0 && !allowFail) {
    const detail = (res.stderr || res.stdout || '').trim().split('\n').slice(-2).join(' ').replace(/https:\/\/[^\s'"]+/g, '<url>');
    throw new Error(`git ${args[0]} fallo: ${detail}`);
  }
  return res;
}

/** Prepara un worktree temporal con la rama huerfana "estado" (o la crea vacia). */
function ensureWorktree() {
  if (ready) return;
  fs.rmSync(WORKTREE, { recursive: true, force: true });
  git(['worktree', 'prune'], { allowFail: true });
  const fetched = git(['fetch', '--depth=1', 'origin', BRANCH], { allowFail: true });
  if (fetched.status === 0) {
    git(['worktree', 'add', '--detach', '--force', WORKTREE, 'FETCH_HEAD']);
  } else {
    git(['worktree', 'add', '--detach', '--force', WORKTREE, 'HEAD']);
    git(['checkout', '--orphan', BRANCH], { cwd: WORKTREE });
    git(['rm', '-rf', '--cached', '.'], { cwd: WORKTREE, allowFail: true });
    for (const name of fs.readdirSync(WORKTREE)) {
      if (name === '.git') continue;
      fs.rmSync(path.join(WORKTREE, name), { recursive: true, force: true });
    }
  }
  ready = true;
}

function readLocal() {
  ensureWorktree();
  const file = path.join(WORKTREE, STATE_FILE);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

export function loadRemoteState() {
  if (cachedLoaded) return cached;
  cached = readLocal();
  cachedLoaded = true;
  return cached;
}

/** Fuerza releer la rama estado (lo usa el bot en su bucle para ver cambios de otros flujos). */
export function resetRemoteState() {
  ready = false;
  cached = null;
  cachedLoaded = false;
}

export function saveRemoteState(state) {
  ensureWorktree();
  const file = path.join(WORKTREE, STATE_FILE);
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n', 'utf8');
  const stamp = new Date().toISOString();
  const author = ['-c', 'user.name=cybershield-videos', '-c', 'user.email=cybershield-videos@users.noreply.github.com'];
  git([...author, 'add', STATE_FILE], { cwd: WORKTREE });
  git([...author, 'commit', '-m', `estado ${stamp}`, '--allow-empty'], { cwd: WORKTREE });
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const push = git(['push', 'origin', `HEAD:refs/heads/${BRANCH}`], { cwd: WORKTREE, allowFail: true });
    if (push.status === 0) {
      cached = state;
      cachedLoaded = true;
      return;
    }
    log.warn(`estado: push rechazado (intento ${attempt}/3); se reaplica sobre el ultimo estado remoto.`);
    const fetched = git(['fetch', '--depth=1', 'origin', BRANCH], { cwd: WORKTREE, allowFail: true });
    if (fetched.status === 0) {
      git(['reset', '--soft', 'FETCH_HEAD'], { cwd: WORKTREE });
      git([...author, 'commit', '-m', `estado ${stamp} (reintento ${attempt})`, '--allow-empty'], { cwd: WORKTREE });
    }
  }
  throw new Error('No se pudo guardar el estado en la rama estado.');
}
