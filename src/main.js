import { channels } from './channels.js';
import { listPromotions } from './promotions.js';

const dialog = document.querySelector('#canal-pendiente');
const dialogTitle = document.querySelector('#titulo-dialogo');
const dialogDescription = document.querySelector('#texto-dialogo');

for (const link of document.querySelectorAll('[data-channel]')) {
  const { label, url, pending } = channels[link.dataset.channel];

  if (url) {
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const status = document.querySelector(`[data-channel-status="${link.dataset.channel}"]`);
    if (status) status.hidden = true;
    continue;
  }

  if (typeof dialog.showModal !== 'function') continue;

  link.setAttribute('aria-haspopup', 'dialog');
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    dialogTitle.textContent = label;
    dialogDescription.textContent = pending;
    dialog.showModal();
  });
}

dialog.addEventListener('click', (event) => {
  if (event.target !== dialog) return;

  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
    dialog.close();
  }
});

async function renderPromotions() {
  const promotions = await listPromotions();
  if (promotions.length === 0) return;

  const articles = promotions.map(({ title, description, isDemo }) => {
    const article = document.createElement('article');
    article.className = 'promotion';

    if (isDemo) {
      const badge = document.createElement('p');
      badge.className = 'kicker';
      badge.textContent = 'Demostración';
      article.append(badge);
    }

    const heading = document.createElement('h3');
    heading.textContent = title;
    const detail = document.createElement('p');
    detail.textContent = description;

    article.append(heading, detail);
    return article;
  });

  document.querySelector('#contenido-promociones').replaceChildren(...articles);
}

renderPromotions().catch((error) => {
  // Se conserva el texto HTML si la fuente de promociones no está disponible.
  console.error('No se pudieron cargar las promociones.', error);
});
