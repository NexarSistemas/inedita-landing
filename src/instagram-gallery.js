import { instagramPostUrl } from './instagram-link.js';

const embedWidth = 326;
let scriptReady;
let disconnectGallery;

function loadInstagramEmbeds() {
  if (window.instgrm?.Embeds) return Promise.resolve();
  scriptReady ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://www.instagram.com/embed.js';
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  return scriptReady;
}

export function renderInstagramGallery(rows, root = document.querySelector('#instagram-galeria')) {
  disconnectGallery?.();
  const track = root.querySelector('.instagram-track');
  const previous = root.querySelector('[data-instagram-prev]');
  const next = root.querySelector('[data-instagram-next]');
  const cards = [];
  for (const row of rows) {
    const url = instagramPostUrl(row.post_url);
    if (row.status !== 'published' || !url ||
        typeof row.title !== 'string' || !row.title.trim() || [...row.title].length > 160) continue;
    const card = document.createElement('article');
    card.className = 'instagram-card';
    const embed = document.createElement('div');
    embed.className = 'instagram-embed';
    embed.style.width = embedWidth + 'px';
    const post = document.createElement('blockquote');
    post.className = 'instagram-media';
    post.dataset.instgrmPermalink = url;
    post.dataset.instgrmVersion = '14';
    embed.append(post);

    const link = document.createElement('a');
    link.className = 'text-link';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Ver en Instagram';
    link.setAttribute('aria-label', row.title + ' — Ver en Instagram');
    card.append(embed, link);
    cards.push(card);
  }
  track.replaceChildren(...cards);
  track.scrollLeft = 0;
  root.hidden = cards.length === 0;

  function updateControls() {
    const max = track.scrollWidth - track.clientWidth;
    previous.disabled = track.scrollLeft <= 1;
    next.disabled = track.scrollLeft >= max - 1;
    previous.hidden = next.hidden = max <= 1;
  }
  function move(direction) {
    const card = track.firstElementChild;
    if (!card) return;
    const gap = parseFloat(getComputedStyle(track).columnGap) || 0;
    track.scrollBy({ left: direction * (card.getBoundingClientRect().width + gap),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  function fitEmbeds() {
    for (const card of cards) {
      const width = card.getBoundingClientRect().width;
      if (width) card.firstElementChild.style.zoom = Math.min(1, width / embedWidth);
    }
  }

  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  track.onscroll = updateControls;
  fitEmbeds();
  updateControls();
  if (!cards.length) {
    disconnectGallery = undefined;
    return;
  }

  const resize = new ResizeObserver(() => {
    fitEmbeds();
    updateControls();
  });
  resize.observe(track);
  let active = true;
  const proximity = new IntersectionObserver(async (entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    proximity.disconnect();
    try {
      await loadInstagramEmbeds();
      if (active) window.instgrm?.Embeds.process();
    } catch {
      // Cada tarjeta conserva su enlace aunque falle el script de Instagram.
    }
  }, { rootMargin: '300px 0px' });
  proximity.observe(root);
  disconnectGallery = () => {
    active = false;
    proximity.disconnect();
    resize.disconnect();
  };
}
