import { supabaseUrl, supabasePublishableKey } from '../admin/config.js';
import { isTiendanubeUrl } from './channels.js';

const sdkUrl = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js';
const sdkIntegrity = 'sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p';

function loadSdk(signal) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = sdkUrl;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.integrity = sdkIntegrity;
    script.onload = resolve;
    script.onerror = reject;
    signal.addEventListener('abort', () => {
      script.remove();
      reject(signal.reason);
    }, { once: true });
    document.head.append(script);
  });
}

async function publicRows(client, table, columns, signal, ordered = false) {
  const rows = [];
  const pageSize = 100;

  for (let offset = 0; ; offset += pageSize) {
    signal.throwIfAborted();
    let query = client.from(table).select(columns).eq('status', 'published').eq('is_active', true);
    if (ordered) query = query.order('sort_order').order('id').range(offset, offset + pageSize - 1);
    const { data, error } = await query.abortSignal(signal);
    signal.throwIfAborted();
    if (error || !Array.isArray(data)) throw new Error('Respuesta pública inválida.');
    rows.push(...data.filter((row) => row?.status === 'published' && row.is_active === true));
    if (!ordered || data.length < pageSize) return rows;
  }
}

function publicImage(images, path, alt) {
  // Storage recibe una ruta relativa sin codificar, incluso para objetos antiguos.
  if (typeof path !== 'string' || path.length > 512 ||
      !/\.(?:jpe?g|png|webp)$/i.test(path) ||
      !path.split('/').every((part) => /^[\p{L}\p{M}\p{N} ._()-]+$/u.test(part) &&
        part === part.trim() && part !== '.' && part !== '..')) return null;

  const img = document.createElement('img');
  img.alt = alt;
  img.loading = 'lazy';
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = images.getPublicUrl(path).data.publicUrl;
  return img;
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= maxLength;
}

function renderText(rows) {
  const values = new Map(rows.map(({ content_key, value }) => [content_key, value]));
  for (const element of document.querySelectorAll('[data-landing-content]')) {
    const value = values.get(element.dataset.landingContent);
    if (isText(value, 2000)) element.textContent = value;
  }
}

function dateBound(value, unbounded) {
  if (value === null) return unbounded;
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

function renderPromotions(rows, images) {
  const now = Date.now();
  const articles = [];
  for (const row of rows) {
    if (!isText(row.title, 160) || !isText(row.description, 2000)) continue;

    // RLS determina la vigencia en el servidor. Descartar fechas inválidas o
    // promociones fuera de vigencia al momento de dibujar la sección.
    const start = dateBound(row.starts_at, -Infinity);
    const end = dateBound(row.ends_at, Infinity);
    if (!(start <= now && now < end)) continue;

    const article = document.createElement('article');
    article.className = 'promotion';
    const heading = document.createElement('h3');
    heading.textContent = row.title;
    const description = document.createElement('p');
    description.textContent = row.description;
    const image = publicImage(images, row.image_path, isText(row.image_alt, 250) ? row.image_alt : '');

    article.append(heading, description);
    if (image) article.append(image);
    articles.push(article);
  }

  if (!articles.length) return;
  document.querySelector('#contenido-promociones').replaceChildren(...articles);
  document.querySelector('#promociones').hidden = false;
}

function renderProducts(rows, images) {
  const cards = [];
  for (const row of rows) {
    if (!isText(row.title, 160) || !isTiendanubeUrl(row.tiendanube_url)) continue;

    const link = document.createElement('a');
    link.className = 'store-product';
    link.href = row.tiendanube_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';

    const figure = document.createElement('figure');
    const photo = document.createElement('div');
    photo.className = 'store-photo';
    const image = publicImage(images, row.image_path, '');
    if (image) photo.append(image);

    const caption = document.createElement('figcaption');
    const title = document.createElement('strong');
    title.textContent = row.title;
    caption.append(title);
    figure.append(photo, caption);
    link.append(figure);
    cards.push(link);
  }

  if (!cards.length) return;
  document.querySelector('#contenido-productos').replaceChildren(...cards);
  document.querySelector('#productos-tienda').hidden = false;
}

export async function loadLandingContent() {
  const deadline = new AbortController();
  const { signal } = deadline;
  const timer = setTimeout(() => deadline.abort(), 5000);

  try {
    await loadSdk(signal);
    const client = window.supabase.createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        storageKey: 'inedita-landing-public-auth',
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    const images = client.storage.from('landing-images');

    await Promise.allSettled([
      publicRows(client, 'landing_site_content', 'content_key,value,status,is_active', signal)
        .then(renderText),
      publicRows(client, 'landing_promotions',
        'title,description,image_path,image_alt,starts_at,ends_at,status,is_active', signal, true)
        .then((rows) => renderPromotions(rows, images)),
      publicRows(client, 'landing_featured_products',
        'title,tiendanube_url,image_path,status,is_active', signal, true)
        .then((rows) => renderProducts(rows, images)),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
