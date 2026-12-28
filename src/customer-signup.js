import { supabasePublishableKey, supabaseUrl } from '../admin/config.js';
import { customerContact } from './customer-data.js';

export function mountCustomerSignup() {
  const form = document.querySelector('#customer-signup-form');
  const status = document.querySelector('#customer-signup-status');
  const error = document.querySelector('#customer-signup-error');
  const fields = form.querySelector('fieldset');

  const showError = (message = '') => {
    error.textContent = message;
    error.hidden = !message;
  };

  const { email_consent, whatsapp_consent, phone } = form.elements;
  whatsapp_consent.addEventListener('change', () => {
    phone.required = whatsapp_consent.checked;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (fields.disabled || form.hidden) return;
    const contact = customerContact(Object.fromEntries(new FormData(form)));
    if (!contact) {
      showError('Revisá el nombre, el correo y el formato del teléfono.');
      return;
    }

    if (whatsapp_consent.checked && !contact.phone) {
      showError('Ingresá un teléfono válido para autorizar WhatsApp.');
      return;
    }

    const payload = {
      ...contact,
      email_consent: email_consent.checked,
      whatsapp_consent: whatsapp_consent.checked,
    };
    fields.disabled = true;
    showError();
    status.textContent = 'Enviando registro…';

    try {
      const response = await fetch(new URL('/rest/v1/rpc/landing_register_customer', supabaseUrl), {
        method: 'POST',
        headers: { apikey: supabasePublishableKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error('No se pudo registrar la clienta.');
      form.reset();
      form.hidden = true;
      status.textContent = 'Recibimos tu solicitud de registro. ¡Gracias!';
    } catch {
      status.textContent = '';
      showError('No pudimos confirmar el registro. Intentá nuevamente en unos minutos.');
    } finally {
      fields.disabled = false;
    }
  });

  fields.disabled = false;
  form.hidden = false;
}
