import { isNewsLink } from '../src/news-link.js';
import { imageEntryRepository, promotionPayload } from './promotion-data.js';

const columns = 'id,title,description,status,starts_at,ends_at,sort_order,image_path,image_alt,external_url,updated_at';

export function newsPayload(input, previous, hasImage) {
  const { is_active, ...payload } = promotionPayload(input, previous, hasImage);
  const link = input.external_url.trim();
  if (link && !isNewsLink(link)) throw new Error('Ingresá un enlace externo válido con https:// o http://.');
  return { ...payload, external_url: link || null };
}

export function newsRepository(client) {
  return imageEntryRepository(client, 'landing_news', columns, 'news', 'la novedad');
}
