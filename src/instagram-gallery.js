import { instagramPostUrl } from './instagram-link.js';
import { isLandingImagePath } from './image-path.js';

export function renderInstagramGallery(rows, images, root = document.querySelector('#instagram-galeria')) {
  const track = root.querySelector('.instagram-track');
  const previous = root.querySelector('[data-instagram-prev]');
  const next = root.querySelector('[data-instagram-next]');
  const cards = [];
  for (const row of rows) {
    const url = instagramPostUrl(row.post_url);
    if (row.status !== 'published' || !url || !isLandingImagePath(row.image_path, 'instagram') ||
        typeof row.title !== 'string' || !row.title.trim() || [...row.title].length > 160) continue;
    const link = document.createElement('a');
    link.className = 'instagram-card';
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const img = document.createElement('img');
    img.alt = row.title + ' — Ver en Instagram';
    img.loading = 'lazy';
    img.src = images.getPublicUrl(row.image_path).data.publicUrl;
    img.addEventListener('error', () => {
      link.remove();
      root.hidden = !track.children.length;
      updateControls();
    }, { once: true });
    link.append(img);
    cards.push(link);
  }
  track.replaceChildren(...cards);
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
    track.scrollBy({ left: direction * (card.offsetWidth + gap),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }
  previous.onclick = () => move(-1);
  next.onclick = () => move(1);
  track.onscroll = updateControls;
  // Recalcular cuando cambie la cantidad de tarjetas visibles.
  const observer = new ResizeObserver(updateControls);
  observer.observe(track);
  updateControls();
}
