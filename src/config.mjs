import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const SECRET_KEYS = [
  'BUFFER_API_KEY',
  'ZERNIO_API_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID',
  'GOOGLE_AI_STUDIO_API_KEY',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'PIXABAY_API_KEY',
  'COVERR_API_KEY',
];

export function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
}

export function env(name) {
  return (process.env[name] ?? '').trim();
}

export function secretValues() {
  return SECRET_KEYS.map((key) => env(key)).filter(Boolean);
}

export function loadConfig() {
  const file = path.join(ROOT, 'config.yaml');
  return loadYaml(fs.readFileSync(file, 'utf8'));
}

export function abs(relativePath) {
  return path.join(ROOT, relativePath);
}
