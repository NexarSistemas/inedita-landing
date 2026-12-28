import { channels } from './channels.js';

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

// La navegación y los textos originales están disponibles mientras carga el contenido.
import('./landing-content.js').then(({ loadLandingContent }) => loadLandingContent()).catch(() => {});

import('./customer-signup.js')
  .then(({ mountCustomerSignup }) => mountCustomerSignup())
  .catch(() => {
    document.querySelector('#customer-signup-status').textContent = 'El registro no está disponible en este momento.';
  });
