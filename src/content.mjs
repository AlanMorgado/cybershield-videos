/** Textos de publicacion: descripciones por red con su enlace UTM del mapa de landings. */
import { enlaceUtm, rutaSegura } from './utm.mjs';

const NETWORKS = ['linkedin', 'facebook', 'instagram', 'youtube', 'tiktok'];

/**
 * Enlace con UTM de la seccion 12: utm_source por red, utm_medium=social,
 * utm_campaign con el slug del tema y utm_content con el id del video.
 * El destino siempre es una ruta del mapa de landings.
 */
export function utmLink(cfg, network, dateStr, index, { servicio = 'Diagnóstico gratuito', tema = null } = {}) {
  return enlaceUtm({
    red: network,
    tema: tema ?? `cybershield-videos-${dateStr}`,
    videoId: `video_${index}`,
    servicio,
    ruta: rutaSegura(servicio),
  });
}

export function buildPosts(script, cfg, { dateStr, index, servicio = 'Diagnóstico gratuito', tema = null } = {}) {
  const { brand } = cfg;
  const tags = script.hashtags.join(' ');
  const withLink = (network) => `${brand.cta}: ${utmLink(cfg, network, dateStr, index, { servicio, tema })}`;
  const posts = {};
  for (const net of NETWORKS) {
    posts[net] = `${script.descriptions[net]}\n\n${withLink(net)}\n\n${tags}`;
  }
  return posts;
}
