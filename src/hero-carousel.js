async function decodeSlide(slide, imageUrl, priority) {
  const img = new Image();
  img.alt = slide.alt;
  img.decoding = 'async';
  img.fetchPriority = priority;
  img.className = 'hero-slide';
  img.setAttribute('aria-hidden', 'true');
  img.src = imageUrl(slide.path);

  let timer;
  try {
    await Promise.race([
      img.decode(),
      new Promise((_, reject) => { timer = setTimeout(reject, 5000); }),
    ]);
    return img;
  } catch {
    img.removeAttribute('src');
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function initHeroCarousel(config, imageUrl) {
  if (!config?.slides.length) return;
  const root = document.querySelector('.hero-carousel');
  const fallback = document.querySelector('.hero-photo');
  const controls = root.querySelector('.hero-carousel-controls');
  const toggle = controls.querySelector('.hero-rotation');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Mantener la foto original visible hasta que haya un reemplazo decodificado.
  let first;
  let index = 0;
  for (; index < config.slides.length; index++) {
    first = await decodeSlide(config.slides[index], imageUrl, 'high');
    if (first) break;
  }
  if (!first) return;
  first.classList.add('is-active');
  first.removeAttribute('aria-hidden');
  root.prepend(first);
  root.hidden = false;
  fallback.classList.add('hero-photo-fallback');
  fallback.setAttribute('aria-hidden', 'true');

  const rest = await Promise.all(config.slides.slice(index + 1).map((slide) => decodeSlide(slide, imageUrl, 'low')));
  const slides = [first, ...rest.filter(Boolean)];
  if (slides.length < 2) return;
  root.prepend(...slides.slice(1));

  let active = 0;
  let previous;
  let timer;
  let paused = false;
  let hovering = false;

  function show(position) {
    if (position !== active) {
      previous?.classList.remove('is-previous');
      previous = slides[active];
      previous.classList.remove('is-active', 'is-entering');
      previous.classList.add('is-previous');
      previous.setAttribute('aria-hidden', 'true');
      active = position;
      slides[active].classList.add('is-active', 'is-entering');
      slides[active].removeAttribute('aria-hidden');
    }
    schedule();
  }

  function schedule() {
    clearTimeout(timer);
    toggle.hidden = motion.matches;
    toggle.textContent = paused ? '▶' : 'Ⅱ';
    toggle.setAttribute('aria-label', paused ? 'Reanudar rotación' : 'Pausar rotación');
    if (!paused && !hovering && !document.hidden && !motion.matches) {
      timer = setTimeout(() => show((active + 1) % slides.length), 5000);
    }
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    schedule();
  });
  root.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'mouse') return;
    hovering = true;
    schedule();
  });
  root.addEventListener('pointerleave', () => {
    hovering = false;
    schedule();
  });
  motion.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  controls.hidden = false;
  show(0);
}
