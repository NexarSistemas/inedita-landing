import { imageEntryRepository, parseOrder } from './promotion-data.js';

const storeUrl = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.mitiendanube\.com\/[^\s\u0000-\u001f\u007f\\]*$/u;

export const productStatuses = new Map([
  ['draft', 'Borrador'],
  ['published', 'Publicado'],
  ['paused', 'Pausado'],
]);

export function productPayload(fields) {
  const title = fields.title.trim();
  const url = fields.tiendanube_url;
  if (!title || [...title].length > 160) throw new Error('Ingresá un título de hasta 160 caracteres.');
  if ([...url].length > 2048 || !storeUrl.test(url) || url !== url.trim()) {
    throw new Error('Ingresá un enlace HTTPS de una tienda en mitiendanube.com, con la barra después del dominio.');
  }
  if (!productStatuses.has(fields.status)) throw new Error('Elegí un estado válido.');
  return {
    title, tiendanube_url: url, status: fields.status,
    is_active: fields.is_active === 'on', sort_order: parseOrder(fields.sort_order),
  };
}

export function productRepository(client) {
  return imageEntryRepository(client, 'landing_featured_products',
    'id,title,tiendanube_url,status,is_active,sort_order,image_path,updated_at', 'products', 'el producto');
}
