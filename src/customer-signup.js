import { customerSignupSiteKey, supabaseUrl } from '../admin/config.js';
import { challengeAction, consentText, consentVersion, customerContact } from '../supabase/functions/shared/customer-data.js';

export function mountCustomerSignup() {
  const form = document.querySelector('#customer-signup-form');
  const status = document.querySelector('#customer-signup-status');
  const error = document.querySelector('#customer-signup-error');
  const fields = form.querySelector('fieldset');
  const submit = form.querySelector('button');
  const messages = {
    invalid: 'Revisá los datos e intentá de nuevo.',
    challenge: 'Volvé a completar la verificación para registrarte.',
    limit: 'El registro está recibiendo muchas solicitudes. Intentá más tarde.',
    unavailable: 'No pudimos confirmar el registro. Intentá nuevamente en unos minutos.',
  };
  const showError = (message = '') => {
    error.textContent = message;
    error.hidden = !message;
  };

  if (!customerSignupSiteKey) {
    status.textContent = 'El registro no está disponible en este momento.';
    return;
  }

  let widget;
  let challenge = '';
  let sending = false;

  function updateChallenge(token = '') {
    challenge = token;
    submit.disabled = !token || sending;
  }

  const script = document.createElement('script');
  script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  script.async = true;
  script.onerror = () => {
    status.textContent = '';
    showError('No pudimos cargar la verificación. Recargá la página para reintentar.');
  };
  script.onload = () => {
    try {
      window.turnstile.ready(() => {
        try {
          widget = window.turnstile.render('#customer-challenge', {
            sitekey: customerSignupSiteKey,
            action: challengeAction,
            size: window.matchMedia('(max-width: 420px)').matches ? 'compact' : 'flexible',
            language: 'es',
            'response-field': false,
            callback: (token) => {
              updateChallenge(token);
              if (!sending && error.textContent === messages.challenge) showError();
            },
            'expired-callback': () => {
              updateChallenge();
              window.turnstile.reset(widget);
            },
            'error-callback': () => {
              updateChallenge();
              showError(messages.challenge);
            },
          });
          fields.disabled = false;
          status.textContent = '';
        } catch {
          script.onerror();
        }
      });
    } catch {
      script.onerror();
    }
  };

  document.querySelector('#customer-consent-text').textContent = consentText;
  form.hidden = false;
  status.textContent = 'Cargando verificación…';
  document.head.append(script);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!challenge || sending) return;
    const contact = customerContact(Object.fromEntries(new FormData(form)));
    if (!contact) {
      showError(messages.invalid);
      return;
    }
    const payload = {
      ...contact,
      subscribed: form.elements.subscribed.checked,
      consent_version: consentVersion,
      challenge,
    };
    sending = fields.disabled = true;
    updateChallenge();
    showError();
    status.textContent = 'Enviando registro…';

    try {
      const response = await fetch(new URL('/functions/v1/landing-register-customer', supabaseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        credentials: 'omit',
        signal: AbortSignal.timeout(16000),
      });
      const result = await response.json();
      if (response.ok && result.code === 'received') {
        form.reset();
        form.hidden = true;
        window.turnstile.remove(widget);
        status.textContent = 'Recibimos tu solicitud de registro. ¡Gracias!';
        return;
      }
      showError(Object.hasOwn(messages, result.code) ? messages[result.code] : messages.unavailable);
    } catch {
      showError(messages.unavailable);
    } finally {
      if (!form.hidden) {
        sending = fields.disabled = false;
        updateChallenge();
        status.textContent = '';
        window.turnstile.reset(widget);
      }
    }
  });
}
