import { instagramPostUrl } from '../src/instagram-link.js';
import { imageEntryRepository, parseOrder } from './promotion-data.js';
import { productStatuses } from './product-data.js';

export function instagramPayload(fields, previous, hasImage) {
  const title = fields.title.trim();
  const postUrl = instagramPostUrl(fields.post_url.trim());
  if (!title || [...title].length > 160) throw new Error('Describí la foto en hasta 160 caracteres.');
  if (!postUrl) throw new Error('Ingresá el enlace HTTPS directo a una publicación o reel de Instagram.');
  if (!hasImage) throw new Error('Cargá una imagen para la publicación.');
  if (!productStatuses.has(fields.status)) throw new Error('Elegí un estado válido.');
  return { title, post_url: postUrl, status: fields.status, sort_order: parseOrder(fields.sort_order) };
}

export function instagramRepository(client) {
  return imageEntryRepository(client, 'landing_instagram_posts',
    'id,title,post_url,status,sort_order,image_path,updated_at', 'instagram', 'la publicación');
}
