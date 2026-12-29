import { supabaseUrl } from '../admin/config.js';

const token = window.location.hash.slice(1);
window.history.replaceState(null, '', window.location.pathname);
const button = document.querySelector('button');
const status = document.querySelector('[role="status"]');

if (/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/i.test(token)) {
  button.disabled = false;
} else {
  status.textContent = 'Abrí el enlace de baja incluido en el correo.';
}

button.addEventListener('click', async () => {
  button.disabled = true;
  status.textContent = 'Procesando la solicitud…';
  try {
    const url = new URL('/functions/v1/resend-webhook/unsubscribe', supabaseUrl);
    url.searchParams.set('token', token);
    const response = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams({ confirm: '1' }),
      credentials: 'omit',
    });
    if (response.status === 400) {
      status.textContent = 'El enlace de baja no es válido. Solicitá la baja a ineditasanjuan@gmail.com.';
    } else if (response.ok) {
      status.textContent = 'Solicitud de baja procesada.';
    } else {
      throw new Error('Request failed');
    }
  } catch {
    status.textContent = 'No pudimos confirmar la baja. Volvé a intentar.';
    button.disabled = false;
  }
});
