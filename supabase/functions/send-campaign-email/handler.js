import { signUnsubscribe, uuid } from '../_shared/resend-security.js';

const from = 'INÉDITA San Juan <novedades@ineditasanjuan.com.ar>';
const replyTo = 'ineditasanjuan@gmail.com';
const footer = 'Podés dejar de recibir los correos de INÉDITA desde este enlace:';
const unsubscribeHelp = 'Si el enlace venció, respondé a este mensaje para solicitar la baja.';
const address = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const imagePath = /^(campaigns|promotions)\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(status, body) {
  return Response.json(body, { status, headers: { ...cors, 'Cache-Control': 'no-store' } });
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function httpsLink(value) {
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s\p{Cc}\\]*)?$/u.test(value ?? '')) return null;
  try {
    return new URL(value).hostname ? value : null;
  } catch {
    return null;
  }
}

function emailPayload(client, campaign, email, attemptId, unsubscribe) {
  const { title, description, body, coupon, link_url, cta_label, cta_url, image_path, image_alt } = campaign;
  const paragraphs = [description, body, coupon && 'Cupón: ' + coupon].filter(Boolean);
  const link = httpsLink(link_url);
  const cta = httpsLink(cta_url);
  const anchor = (url, label) => '<a href="' + escapeHtml(url) + '">' + escapeHtml(label) + '</a>';
  const imageUrl = imagePath.test(image_path ?? '')
    ? client.storage.from('landing-images').getPublicUrl(image_path).data.publicUrl : null;
  const html = [
    '<html lang="es-AR"><body><h1>' + escapeHtml(title) + '</h1>',
    imageUrl && '<img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(image_alt ?? '') +
      '" style="max-width:100%;height:auto">',
    ...paragraphs.map((part) => '<p>' + escapeHtml(part).replace(/\r?\n/g, '<br>') + '</p>'),
    link && '<p>' + anchor(link, link) + '</p>',
    cta && cta_label && '<p>' + anchor(cta, cta_label) + '</p>',
    '<p>' + footer + ' ' + anchor(unsubscribe.page, 'Solicitar la baja') + '</p><p>' + unsubscribeHelp + '</p></body></html>',
  ].filter(Boolean).join('\n');
  return {
    from, reply_to: replyTo, to: [email], subject: title.replace(/\p{Cc}+/gu, ' ').trim(),
    html, text: [title, ...paragraphs, link, cta && cta_label && cta_label + ': ' + cta, footer + ' ' + unsubscribe.page, unsubscribeHelp]
      .filter(Boolean).join('\n\n'),
    headers: {
      'List-Unsubscribe': '<' + unsubscribe.endpoint + '>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: [{ name: 'campaign_attempt', value: attemptId }],
  };
}

async function inspect(client, input) {
  const [campaign, customer] = await Promise.all([
    client.from('landing_campaigns')
      .select('title,description,body,coupon,link_url,cta_label,cta_url,image_path,image_alt,status,email_enabled,updated_at')
      .eq('id', input.campaignId).maybeSingle(),
    client.from('landing_customers').select('email,subscribed,consent_at')
      .eq('id', input.customerId).maybeSingle(),
  ]);
  if (campaign.error || customer.error) throw new Error('Unable to verify campaign or customer');
  if (campaign.data?.status !== 'draft' || campaign.data.email_enabled !== true ||
      campaign.data.updated_at !== input.campaignUpdatedAt) return { problem: 'campaign_changed' };
  if (customer.data?.subscribed !== true || !customer.data.consent_at) return { problem: 'not_subscribed' };
  if (customer.data.email !== input.expectedEmail) return { problem: 'email_changed' };
  return { campaign: campaign.data, email: customer.data.email, consentAt: customer.data.consent_at };
}

async function send(fetcher, apiKey, attemptId, payload) {
  try {
    // La región la determina el dominio emisor verificado en Resend.
    const result = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': 'landing-campaign/' + attemptId,
      },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (result.ok) {
      const { id } = await result.json();
      if (typeof id === 'string' && id) return { status: 'accepted', resend_id: id };
    }
    if ([401, 403, 429].includes(result.status)) {
      return { status: 'retryable', reason: 'resend_' + result.status };
    }
    if ([400, 404, 422].includes(result.status)) {
      return { status: 'rejected', reason: 'resend_' + result.status };
    }
  } catch {
    // Un corte de red puede ocurrir después de que el proveedor acepte el correo.
  }
  return { status: 'uncertain', reason: 'resend_unconfirmed' };
}

export function campaignEmailHandler({ userClient, database, apiKey, unsubscribeConfig, fetcher = fetch }) {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return response(405, { code: 'method_not_allowed' });
    const token = /^Bearer (\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!token) return response(401, { code: 'unauthenticated' });

    try {
      const client = userClient(token);
      const { data: auth, error: authError } = await client.auth.getUser(token);
      if (authError || !auth?.user) return response(401, { code: 'unauthenticated' });
      const { data: admin, error: adminError } = await client.rpc('landing_admin_authorized');
      if (adminError) throw new Error('Unable to verify admin');
      if (admin !== true) return response(403, { code: 'forbidden' });

      const input = await request.json().catch(() => null);
      if (!input || typeof input.campaignId !== 'string' || !uuid.test(input.campaignId) ||
          typeof input.customerId !== 'string' || !uuid.test(input.customerId) ||
          typeof input.campaignUpdatedAt !== 'string' || !Number.isFinite(Date.parse(input.campaignUpdatedAt)) ||
          typeof input.expectedEmail !== 'string' || input.expectedEmail.length > 254 || !address.test(input.expectedEmail) ||
          (input.retryAttemptId != null && (typeof input.retryAttemptId !== 'string' || !uuid.test(input.retryAttemptId)))) {
        return response(400, { code: 'invalid_request' });
      }

      const first = await inspect(client, input);
      if (first.problem) return response(409, { code: first.problem });
      const key = apiKey();
      if (!key) return response(503, { code: 'resend_unconfigured' });

      const attemptId = crypto.randomUUID();
      const config = unsubscribeConfig();
      if (!config.secret || !httpsLink(config.page) || !httpsLink(config.supabaseUrl)) {
        return response(503, { code: 'unsubscribe_unconfigured' });
      }
      const unsubscribeToken = await signUnsubscribe(attemptId, config.secret).catch(() => null);
      if (!unsubscribeToken) return response(503, { code: 'unsubscribe_unconfigured' });
      const page = new URL(config.page);
      page.hash = unsubscribeToken;
      const endpoint = new URL('/functions/v1/resend-webhook/unsubscribe', config.supabaseUrl);
      endpoint.searchParams.set('token', unsubscribeToken);
      const unsubscribe = { page: page.href, endpoint: endpoint.href };
      const store = database();
      const deliveries = store.from('landing_campaign_email_deliveries');
      const eligibility = async () => {
        const { data, error } = await store.rpc('landing_campaign_email_block', {
          p_email: first.email, p_customer_id: input.customerId, p_consent_at: first.consentAt,
        });
        if (error) throw new Error('Unable to verify email eligibility');
        return data;
      };

      const blocked = await eligibility();
      if (blocked) return response(409, { code: blocked });

      const recipient = { campaign_id: input.campaignId, customer_id: input.customerId, email: first.email };
      const pending = { attempt_id: attemptId, status: 'pending', reason: null, email_consent_at: first.consentAt };
      const claim = input.retryAttemptId
        ? await deliveries.update(pending).match(recipient)
          .eq('status', 'retryable').eq('attempt_id', input.retryAttemptId).select('attempt_id').maybeSingle()
        : await deliveries.insert({ ...recipient, ...pending }).select('attempt_id').single();
      if (claim.error?.code === '23505' || (!claim.error && !claim.data)) {
        return response(409, { code: 'duplicate_attempt' });
      }
      if (claim.error) throw new Error('Unable to reserve delivery');

      // Comprobar el borrador y volver a verificar autorización y supresión antes de la llamada externa.
      const current = await inspect(client, input);
      const problem = current.problem ?? await eligibility();
      const outcome = problem ? { status: 'retryable', reason: problem }
        : await send(fetcher, key, attemptId, emailPayload(client, current.campaign, current.email, attemptId, unsubscribe));

      const { data: saved, error } = await store.rpc('landing_finish_campaign_email', {
        p_attempt_id: attemptId, p_status: outcome.status, p_reason: outcome.reason ?? null,
        p_resend_id: outcome.resend_id ?? null,
      });
      if (error || !saved) throw new Error('Unable to record delivery');

      return response(200, saved);
    } catch {
      return response(500, { code: 'operation_unconfirmed' });
    }
  };
}
