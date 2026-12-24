import { isTiendanubeUrl } from '../src/channels.js';
import { imageEntryRepository, parseOrder } from './promotion-data.js';

export const productStatuses = new Map([
  ['draft', 'Borrador'],
  ['published', 'Publicado'],
  ['paused', 'Pausado'],
]);

export function productPayload(fields) {
  const title = fields.title.trim();
  const category = fields.category?.trim() || null;
  const url = fields.tiendanube_url || null;
  if (!title || [...title].length > 160) throw new Error('Ingresá un título de hasta 160 caracteres.');
  if (category && [...category].length > 80) throw new Error('La categoría admite hasta 80 caracteres.');
  if (url !== null && !isTiendanubeUrl(url)) {
    throw new Error('Ingresá un enlace HTTPS de una tienda en mitiendanube.com, con la barra después del dominio.');
  }
  if (!productStatuses.has(fields.status)) throw new Error('Elegí un estado válido.');
  return {
    title, category, tiendanube_url: url, status: fields.status,
    is_active: fields.is_active === 'on', sort_order: parseOrder(fields.sort_order),
  };
}

export function productRepository(client) {
  return imageEntryRepository(client, 'landing_featured_products',
    'id,title,category,tiendanube_url,status,is_active,sort_order,image_path,updated_at', 'products', 'el producto');
}
