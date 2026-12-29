import { uuid, verifyResendSignature, verifyUnsubscribe } from '../_shared/resend-security.js';

const eventTypes = new Set([
  'email.delivered', 'email.bounced', 'email.complained', 'email.suppressed',
  'email.failed', 'email.delivery_delayed',
]);

function reply(status, headers = {}) {
  return new Response(null, {
    status,
    headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...headers },
  });
}

async function readBody(request, limit) {
  if (!request.body) return new Uint8Array();
  const buffer = new Uint8Array(limit);
  const reader = request.body.getReader();
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return buffer.subarray(0, length);
    if (length + value.length > limit) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, length);
    length += value.length;
  }
}

export function resendWebhookHandler({ webhookSecret, unsubscribeSecret, unsubscribePage, database, now = Date.now }) {
  return async (request) => {
    const url = new URL(request.url);
    const route = url.pathname.replace(/^\/functions\/v1/, '');
    try {
      if (route === '/resend-webhook/unsubscribe') {
        const origin = request.headers.get('Origin');
        const page = unsubscribePage();
        const cors = { Vary: 'Origin' };
        if (origin && page && origin === new URL(page).origin) cors['Access-Control-Allow-Origin'] = origin;
        if (request.method !== 'POST') return reply(405, { ...cors, Allow: 'POST' });
        const secret = unsubscribeSecret();
        if (!secret) return reply(503, cors);
        const token = url.searchParams.get('token') ?? '';
        if (token.length !== 80) return reply(400, cors);
        const attempt = await verifyUnsubscribe(token, secret);
        if (!attempt) return reply(400, cors);
        const contentType = request.headers.get('Content-Type') ?? '';
        const body = await readBody(request, 4096);
        if (!body) return reply(413, cors);
        const form = await new Response(body, { headers: { 'Content-Type': contentType } }).formData()
          .catch(() => null);
        const oneClick = form?.get('List-Unsubscribe') === 'One-Click';
        const confirmed = cors['Access-Control-Allow-Origin'] && form?.get('confirm') === '1';
        if (!oneClick && !confirmed) return reply(400, cors);
        const { error } = await database().rpc('landing_unsubscribe_campaign_email', {
          p_attempt_id: attempt,
          p_source: oneClick ? 'email_one_click' : 'email_link',
        });
        return reply(error ? 500 : 204, cors);
      }

      if (route !== '/resend-webhook') return reply(404);
      if (request.method !== 'POST') return reply(405, { Allow: 'POST' });
      const secret = webhookSecret();
      if (!secret) return reply(503);
      const body = await readBody(request, 128 * 1024);
      if (!body) return reply(413);
      if (!await verifyResendSignature(request.headers, body, secret, now())) return reply(401);

      let event;
      try {
        event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
      } catch {
        return reply(400);
      }
      if (typeof event?.type !== 'string') return reply(400);
      if (!eventTypes.has(event.type)) return reply(204);
      const data = event.data;
      if (typeof data?.email_id !== 'string' || !data.email_id || data.email_id.length > 200 ||
          typeof event.created_at !== 'string' || !Number.isFinite(Date.parse(event.created_at))) return reply(400);

      const bounceType = typeof data.bounce?.type === 'string' ? data.bounce.type.toLowerCase() : '';
      const { error } = await database().rpc('landing_record_resend_event', {
        p_event_id: request.headers.get('svix-id'),
        p_resend_id: data.email_id,
        p_event_type: event.type,
        p_occurred_at: event.created_at,
        p_permanent_bounce: event.type === 'email.bounced' && bounceType === 'permanent',
        p_attempt_id: uuid.test(data.tags?.campaign_attempt ?? '') ? data.tags.campaign_attempt : null,
        p_email: Array.isArray(data.to) && data.to.length === 1 &&
          typeof data.to[0] === 'string' && data.to[0].length <= 254 ? data.to[0].toLowerCase() : null,
      });
      return reply(error ? 500 : 204);
    } catch {
      return reply(500);
    }
  };
}
