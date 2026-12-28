import { instagramPostUrl } from '../src/instagram-link.js';
import { imageEntryRepository, parseOrder } from './promotion-data.js';
import { productStatuses } from './product-data.js';

export function instagramPayload(fields, previous) {
  const title = fields.title.trim();
  const inputUrl = fields.post_url.trim();
  const legacyUrl = instagramPostUrl(inputUrl, { allowReel: true });
  const postUrl = instagramPostUrl(inputUrl) ?? (legacyUrl === previous?.post_url ? legacyUrl : null);
  if (!title || [...title].length > 160) throw new Error('Identificá la publicación en hasta 160 caracteres.');
  if (!postUrl) throw new Error('Ingresá el enlace HTTPS directo a una foto o carrusel de Instagram (/p/).');
  if (!productStatuses.has(fields.status)) throw new Error('Elegí un estado válido.');
  return { title, post_url: postUrl, status: fields.status, sort_order: parseOrder(fields.sort_order) };
}

export function instagramRepository(client) {
  return imageEntryRepository(client, 'landing_instagram_posts',
    'id,title,post_url,status,sort_order,image_path,updated_at', 'instagram', 'la publicación');
}
