const carousels = new WeakMap();

function initCarousel(root) {
  const track = root.querySelector('.update-track');
  const previous = root.querySelector('.update-previous');
  const next = root.querySelector('.update-next');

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

  return { track, updateControls };
}

export function renderUpdateCarousel(section, articles) {
  const root = section.querySelector('.update-carousel');
  if (!carousels.has(root)) carousels.set(root, initCarousel(root));
  const { track, updateControls } = carousels.get(root);
  track.replaceChildren(...articles);
  root.hidden = articles.length === 0;
  updateControls();
}
