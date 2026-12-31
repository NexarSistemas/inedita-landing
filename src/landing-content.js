import { renderUpdateCarousel } from './update-carousel.js';
import { supabaseUrl, supabasePublishableKey } from '../admin/config.js';
import { isGoogleMapsUrl, isTiendanubeUrl } from './channels.js';
import { isLandingImagePath } from './image-path.js';
import { originalProduct, originalProductImage } from './original-products.js';
import { heroContentKey, readHeroConfig } from './hero-config.js';
import { initHeroCarousel } from './hero-carousel.js';
import { renderInstagramGallery } from './instagram-gallery.js';
import { isNewsLink } from './news-link.js';
import { watchPromotions, watchPublicEntries } from './public-promotions.js';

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

async function publicRows(client, table, columns, signal, ordered = false, activeOnly = true) {
  const rows = [];
  const pageSize = 100;

  for (let offset = 0; ; offset += pageSize) {
    signal.throwIfAborted();
    let query = client.from(table).select(columns).eq('status', 'published');
    if (activeOnly) query = query.eq('is_active', true);
    if (ordered) query = query.order('sort_order').order('id').range(offset, offset + pageSize - 1);
    const { data, error } = await query.abortSignal(signal);
    signal.throwIfAborted();
    if (error || !Array.isArray(data)) throw new Error('Respuesta pública inválida.');
    rows.push(...data.filter((row) => row?.status === 'published' && (!activeOnly || row.is_active === true)));
    if (!ordered || data.length < pageSize) return rows;
  }
}

function publicImage(images, directory, path, alt) {
  if (!isLandingImagePath(path, directory)) return null;

  return createImage(images.getPublicUrl(path).data.publicUrl, alt);
}

function createImage(url, alt) {
  const img = document.createElement('img');
  img.alt = alt;
  img.loading = 'lazy';
  img.addEventListener('error', () => img.remove(), { once: true });
  img.src = url;
  return img;
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim() !== '' && [...value].length <= maxLength;
}

function renderText(rows) {
  const values = new Map(rows.map(({ content_key, value }) => [content_key, value]));
  for (const element of document.querySelectorAll('[data-landing-content]')) {
    const value = values.get(element.dataset.landingContent);
    if (element.dataset.landingContent === 'location_note') {
      element.hidden = !isText(value, 2000);
      element.textContent = element.hidden ? '' : value;
    } else if (isText(value, 2000)) element.textContent = value;
  }

  const directions = document.querySelector('#como-llegar');
  const url = values.get('location_maps_url');
  directions.hidden = !isGoogleMapsUrl(url);
  if (directions.hidden) directions.removeAttribute('href');
  else directions.href = url;
}

function renderPromotions(rows, images) {
  const articles = [];
  for (const row of rows) {
    if (!isText(row.title, 160) || !isText(row.description, 2000)) continue;

    const article = document.createElement('article');
    article.className = 'promotion update-item';
    const heading = document.createElement('h3');
    heading.textContent = row.title;
    const description = document.createElement('p');
    description.textContent = row.description;
    const image = publicImage(images, 'promotions', row.image_path, isText(row.image_alt, 250) ? row.image_alt : '');

    if (image) article.append(image);
    article.append(heading, description);
    articles.push(article);
  }

  const section = document.querySelector('#promociones');
  section.hidden = articles.length === 0;
  renderUpdateCarousel(section, articles);
}

function renderNews(rows, images) {
  const articles = [];
  for (const row of rows) {
    if (!isText(row.title, 160) || !isText(row.description, 2000)) continue;

    const article = document.createElement('article');
    article.className = 'news-item update-item';
    const heading = document.createElement('h3');
    heading.textContent = row.title;
    const description = document.createElement('p');
    description.textContent = row.description;

    const image = publicImage(images, 'news', row.image_path, isText(row.image_alt, 250) ? row.image_alt : '');
    if (image) article.append(image);
    article.append(heading, description);
    if (isNewsLink(row.external_url)) {
      const link = document.createElement('a');
      link.className = 'text-link';
      link.textContent = 'Más información';
      link.setAttribute('aria-label', `Más información sobre ${row.title}`);
      link.href = row.external_url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      article.append(link);
    }
    articles.push(article);
  }
  renderUpdateCarousel(document.querySelector('#novedades'), articles);
  document.querySelector('#novedades-instagram').hidden = articles.length > 0;
}

function renderProducts(rows, images) {
  const cards = [];
  const anchors = new Map([...document.querySelectorAll('[data-product-anchor]')]
    .map((element) => [element.dataset.productAnchor, element]));
  for (const [anchor, element] of anchors) element.id = anchor;

  for (const row of rows) {
    if (!isText(row.title, 160)) continue;

    const figure = document.createElement('figure');
    figure.className = 'store-product';
    const original = originalProduct(row.id);
    if (original) {
      anchors.get(original.anchor).removeAttribute('id');
      figure.id = original.anchor;
    }
    const photo = document.createElement('div');
    photo.className = 'store-photo';
    const originalUrl = originalProductImage(row);
    const image = originalUrl ? createImage(originalUrl, original.alt)
      : publicImage(images, 'products', row.image_path, '');
    if (image) photo.append(image);

    const caption = document.createElement('figcaption');
    if (isText(row.category, 80)) {
      const category = document.createElement('span');
      category.textContent = row.category;
      caption.append(category);
    }
    const title = document.createElement('strong');
    title.textContent = row.title;
    caption.append(title);

    if (isTiendanubeUrl(row.tiendanube_url)) {
      const purchase = document.createElement('a');
      purchase.className = 'text-link purchase';
      purchase.textContent = 'Comprar';
      purchase.setAttribute('aria-label', `Comprar ${row.title}`);
      purchase.href = row.tiendanube_url;
      purchase.target = '_blank';
      purchase.rel = 'noopener noreferrer';
      caption.append(purchase);
    }
    figure.append(photo, caption);
    cards.push(figure);
  }

  document.querySelector('#contenido-productos').replaceChildren(...cards);
  document.querySelector('#consulta-productos').hidden = cards.length === 0;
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
        .then((rows) => {
          renderText(rows);
          const config = readHeroConfig(rows.find((row) => row.content_key === heroContentKey)?.value);
          return initHeroCarousel(config, (path) => images.getPublicUrl(path).data.publicUrl);
        }),
      watchPromotions(client, (rows) => renderPromotions(rows, images), signal),
      watchPublicEntries(client, (rows) => renderNews(rows, images), signal, 'landing_public_news', 'news'),
      publicRows(client, 'landing_instagram_posts', 'id,title,post_url,status', signal, true, false)
        .then((rows) => renderInstagramGallery(rows)),
      publicRows(client, 'landing_featured_products',
        'id,title,category,tiendanube_url,image_path,status,is_active', signal, true)
        .then((rows) => renderProducts(rows, images)),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

