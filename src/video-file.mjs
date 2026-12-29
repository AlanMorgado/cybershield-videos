import fs from 'node:fs';
import path from 'node:path';
import { abs } from './config.mjs';
import { downloadFile } from './telegram.mjs';

/**
 * Devuelve la ruta local del video. Si no esta en este ejecutor, lo descarga de Telegram
 * por su file_id (cada ejecutor de GitHub Actions empieza con el disco vacio).
 */
export async function ensureVideoFile(video, log = null) {
  const file = abs(video.video);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  const fileId = video.fileId ?? video.approval?.fileId;
  if (!fileId) throw new Error('El video no esta en este ejecutor y no hay file_id de Telegram para descargarlo.');
  await downloadFile(fileId, file);
  log?.info?.(`video descargado de Telegram por file_id (${path.basename(file)}).`);
  return file;
}
