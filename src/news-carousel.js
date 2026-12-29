let carousel;

function initNewsCarousel() {
  const root = document.querySelector('.news-carousel');
  const track = root.querySelector('.news-track');
  const previous = root.querySelector('.news-previous');
  const next = root.querySelector('.news-next');

  function updateControls() {
    const max = track.scrollWidth - track.clientWidth;
    previous.hidden = track.scrollLeft <= 1;
    next.hidden = track.scrollLeft >= max - 1;
    track.tabIndex = max > 1 ? 0 : -1;
  }

  function move(direction) {
    const [first, second] = track.children;
    if (!second) return;
    const step = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
    track.scrollBy({ left: direction * step });
  }

  for (const [button, direction] of [[previous, -1], [next, 1]]) {
    button.addEventListener('click', () => {
      track.focus({ preventScroll: true });
      move(direction);
    });
  }

  track.addEventListener('keydown', (event) => {
    if (event.target !== track || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    move(event.key === 'ArrowLeft' ? -1 : 1);
  });
  track.addEventListener('scroll', updateControls, { passive: true });
  new ResizeObserver(updateControls).observe(track);

  return { root, track, updateControls };
}

export function renderNewsCarousel(articles) {
  carousel ??= initNewsCarousel();
  const { root, track, updateControls } = carousel;
  track.replaceChildren(...articles);
  root.hidden = articles.length === 0;
  updateControls();
}
