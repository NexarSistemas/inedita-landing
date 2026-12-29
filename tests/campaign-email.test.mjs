import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignEmailHandler } from '../supabase/functions/send-campaign-email/handler.js';

const campaignId = '37d7bbfd-3e43-4342-9524-efd4ece5fb7c';
const customerId = 'da321c6f-7680-4439-963c-20c64bd98dcd';
const campaignUpdatedAt = '2026-12-29T12:00:00Z';
const expectedEmail = 'clienta@example.com';
const campaignImage = 'promotions/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.webp';
const publicImage = 'https://edge.example.test/storage/v1/object/public/landing-images/' + campaignImage;

function fixture() {
  const state = {
    admin: true, signedIn: true, key: 'test-only',
    customer: { email: expectedEmail, subscribed: true, whatsapp_subscribed: true, consent_at: campaignUpdatedAt },
    campaign: {
      title: 'Novedades <INÉDITA>', description: '', body: '<script>alert(1)</script>', coupon: '',
      link_url: 'javascript:alert(1)', cta_label: 'Tienda', cta_url: 'https://example.com/?a=1&b=2',
      status: 'draft', email_enabled: true, updated_at: campaignUpdatedAt,
    },
    provider: () => Response.json({ id: 'resend-test-id' }),
    sends: [], rows: [], unsubscribeSecret: Buffer.alloc(32, 7).toString('base64'),
  };
  const client = {
    auth: { getUser: async () => ({ data: { user: state.signedIn ? { id: 'admin' } : null } }) },
    rpc: async (name) => {
      assert.equal(name, 'landing_admin_authorized');
      return { data: state.admin };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'landing-images');
        return { getPublicUrl(path) {
          assert.equal(path, campaignImage);
          return { data: { publicUrl: publicImage } };
        } };
      },
    },
    from(table) {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({
            data: table === 'landing_campaigns' ? state.campaign : state.customer,
          }) }),
        }),
      };
    },
  };
  const deliveries = () => ({
    insert(row) {
      return {
        select: () => ({ single: async () => {
          if (state.rows.some((item) => item.campaign_id === row.campaign_id &&
              (item.email === row.email || item.customer_id === row.customer_id))) {
            return { error: { code: '23505' } };
          }
          state.rows.push({ ...row });
          state.afterClaim?.();
          return { data: row };
        } }),
      };
    },
    update(values) {
      const filters = {};
      const write = async () => {
        const row = state.rows.find((item) => Object.entries(filters).every(([key, value]) => item[key] === value));
        if (row) Object.assign(row, values);
        return { data: row ?? null };
      };
      const query = {
        match: (conditions) => { Object.assign(filters, conditions); return query; },
        eq: (key, value) => { filters[key] = value; return query; },
        select: () => ({ single: write, maybeSingle: write }),
      };
      return query;
    },
  });
  const handle = campaignEmailHandler({
    userClient: () => client,
    database: () => ({
      from(name) {
        assert.equal(name, 'landing_campaign_email_deliveries');
        return deliveries();
      },
      async rpc(name, values) {
        if (name === 'landing_campaign_email_block') {
          const customer = state.customer;
          if (!customer?.subscribed || customer.email !== values.p_email ||
              customer.consent_at !== values.p_consent_at) return { data: 'not_subscribed' };
          return { data: state.suppressed ? 'suppressed' : null };
        }
        assert.equal(name, 'landing_finish_campaign_email');
        if (state.failRecording) return { error: { code: 'TEST' } };
        const row = state.rows.find((item) => item.attempt_id === values.p_attempt_id);
        if (row?.status === 'pending') {
          Object.assign(row, { status: values.p_status, reason: values.p_reason, resend_id: values.p_resend_id });
        }
        return { data: row };
      },
    }),
    apiKey: () => state.key,
    unsubscribeConfig: () => ({
      secret: state.unsubscribeSecret, page: 'https://landing.example.test/baja/', supabaseUrl: 'https://edge.example.test',
    }),
    fetcher: async (url, options) => {
      state.sends.push({ url, ...options, body: JSON.parse(options.body) });
      return state.provider();
    },
  });
  return {
    state,
    async request(input = {}, token = 'Bearer test-user') {
      const result = await handle(new Request('https://edge.example.test', {
        method: 'POST', headers: token ? { Authorization: token } : {},
        body: JSON.stringify({ campaignId, customerId, campaignUpdatedAt, expectedEmail, ...input }),
      }));
      return { http: result.status, ...await result.json() };
    },
  };
}

test('requires a signed-in active administrator', async () => {
  const { state, request } = fixture();
  assert.equal((await request({}, null)).http, 401);
  state.signedIn = false;
  assert.equal((await request()).http, 401);
  state.signedIn = true;
  state.admin = false;
  assert.equal((await request()).http, 403);
  assert.deepEqual(state.sends, []);
  assert.deepEqual(state.rows, []);
});

test('requires email consent and excludes stale, deleted, archived or disabled destinations', async () => {
  const { state, request } = fixture();
  state.customer.subscribed = false;
  assert.equal((await request()).code, 'not_subscribed');
  state.customer.subscribed = true;
  state.customer.consent_at = null;
  assert.equal((await request()).code, 'not_subscribed');
  state.customer.consent_at = campaignUpdatedAt;
  assert.equal((await request({ expectedEmail: 'another@example.com' })).code, 'email_changed');
  for (const campaign of [
    { ...state.campaign, status: 'archived' },
    { ...state.campaign, email_enabled: false },
    { ...state.campaign, updated_at: '2026-12-29T13:00:00Z' },
    null,
  ]) {
    state.campaign = campaign;
    assert.equal((await request()).code, 'campaign_changed');
  }
  assert.deepEqual(state.sends, []);
  assert.deepEqual(state.rows, []);
});

test('rechecks consent after reserving the attempt', async () => {
  const { state, request } = fixture();
  state.afterClaim = () => { state.customer.subscribed = false; };
  const result = await request();
  assert.equal(result.status, 'retryable');
  assert.equal(state.rows[0].reason, 'not_subscribed');
  assert.equal((await request({ retryAttemptId: result.attempt_id })).code, 'not_subscribed');
  assert.deepEqual(state.sends, []);
});

test('uses the fixed sender, Reply-To, confirmed address and stored campaign content', async () => {
  const { state, request } = fixture();
  const result = await request({ from: 'other@example.com', reply_to: 'other@example.com', title: 'untrusted' });
  assert.equal(result.status, 'accepted');
  assert.equal(state.rows[0].resend_id, 'resend-test-id');
  const [sent] = state.sends;
  assert.equal(sent.url, 'https://api.resend.com/emails');
  assert.equal(sent.headers['Idempotency-Key'], 'landing-campaign/' + result.attempt_id);
  assert.equal(sent.body.from, 'INÉDITA San Juan <novedades@ineditasanjuan.com.ar>');
  assert.equal(sent.body.reply_to, 'ineditasanjuan@gmail.com');
  assert.deepEqual(sent.body.to, [expectedEmail]);
  assert.equal(sent.body.subject, state.campaign.title);
  const oneClick = new URL(sent.body.headers['List-Unsubscribe'].slice(1, -1));
  assert.equal(oneClick.origin + oneClick.pathname, 'https://edge.example.test/functions/v1/resend-webhook/unsubscribe');
  assert.equal(sent.body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const page = 'https://landing.example.test/baja/#' + oneClick.searchParams.get('token');
  assert.ok(sent.body.html.includes(page));
  assert.ok(sent.body.text.includes(page));
  assert.match(sent.body.html, /&lt;script&gt;.*&lt;\/script&gt;/);
  assert.match(sent.body.html, /a=1&amp;b=2/);
  assert.doesNotMatch(sent.body.html, /javascript:/);
});

test('uses the stored promotional image and preserves the plain-text alternative', async () => {
  const { state, request } = fixture();
  Object.assign(state.campaign, {
    description: '¡Hola!\nConocé la colección.', body: 'Primer párrafo.\n\nSegundo párrafo.',
    coupon: 'ESTRENO', link_url: 'https://example.com/referencia',
    image_path: campaignImage, image_alt: 'Colección & novedades',
  });
  assert.equal((await request()).status, 'accepted');
  const [{ body }] = state.sends;
  assert.ok(body.html.includes('src="' + publicImage + '"'));
  assert.ok(body.html.includes('alt="Colección &amp; novedades"'));
  const endpoint = new URL(body.headers['List-Unsubscribe'].slice(1, -1));
  const page = 'https://landing.example.test/baja/#' + endpoint.searchParams.get('token');
  assert.equal(body.text, [
    state.campaign.title, state.campaign.description, state.campaign.body, 'Cupón: ESTRENO',
    state.campaign.link_url, 'Tienda: ' + state.campaign.cta_url,
    'Podés dejar de recibir los correos de INÉDITA desde este enlace: ' + page,
    'Si el enlace venció, respondé a este mensaje para solicitar la baja.',
  ].join('\n\n'));
});

test('blocks concurrent submissions, a recreated customer and a changed email', async () => {
  const { state, request } = fixture();
  const results = await Promise.all([request(), request()]);
  assert.equal(results.filter((row) => row.status === 'accepted').length, 1);
  assert.equal(results.filter((row) => row.code === 'duplicate_attempt').length, 1);
  assert.equal((await request({ customerId: campaignId })).code, 'duplicate_attempt');
  state.customer.email = 'updated@example.com';
  assert.equal((await request({ expectedEmail: state.customer.email })).code, 'duplicate_attempt');
  assert.equal(state.sends.length, 1);
});

test('allows only a single explicit retry of a definitive temporary rejection', async () => {
  const { state, request } = fixture();
  state.provider = () => new Response(null, { status: 429 });
  const first = await request();
  assert.equal(first.status, 'retryable');
  assert.equal((await request()).code, 'duplicate_attempt');
  const results = await Promise.all([
    request({ retryAttemptId: first.attempt_id }), request({ retryAttemptId: first.attempt_id }),
  ]);
  assert.equal(results.filter((result) => result.status === 'retryable').length, 1);
  assert.equal(results.filter((result) => result.code === 'duplicate_attempt').length, 1);
  assert.equal(state.sends.length, 2);
  assert.notEqual(state.sends[0].headers['Idempotency-Key'], state.sends[1].headers['Idempotency-Key']);
});

test('records provider rejection and blocks automatic retries after uncertain results', async () => {
  for (const [provider, status] of [
    [() => new Response(null, { status: 422 }), 'rejected'],
    [() => new Response(null, { status: 500 }), 'uncertain'],
    [() => { throw new Error('timed out'); }, 'uncertain'],
    [() => Response.json({}), 'uncertain'],
  ]) {
    const { state, request } = fixture();
    state.provider = provider;
    const first = await request();
    assert.equal(state.rows[0].status, status);
    assert.equal((await request({ retryAttemptId: first.attempt_id })).code, 'duplicate_attempt');
    assert.equal(state.sends.length, 1);
  }
});

test('does not reserve without configuration or resend when recording the provider result fails', async () => {
  const { state, request } = fixture();
  state.key = '';
  assert.equal((await request()).code, 'resend_unconfigured');
  assert.deepEqual(state.rows, []);
  state.key = 'test-only';
  state.failRecording = true;
  assert.equal((await request()).code, 'operation_unconfirmed');
  assert.equal(state.rows[0].status, 'pending');
  assert.equal((await request()).code, 'duplicate_attempt');
  assert.equal(state.sends.length, 1);
});

test('suppression blocks both a new send and a retry without changing consent', async () => {
  const { state, request } = fixture();
  state.suppressed = true;
  assert.equal((await request()).code, 'suppressed');
  assert.deepEqual(state.rows, []);
  assert.equal(state.customer.subscribed, true);
  assert.equal(state.customer.whatsapp_subscribed, true);
  state.suppressed = false;
  state.provider = () => new Response(null, { status: 429 });
  const first = await request();
  assert.equal(first.status, 'retryable');
  state.suppressed = true;
  assert.equal((await request({ retryAttemptId: first.attempt_id })).code, 'suppressed');
  assert.equal(state.sends.length, 1);
});

test('blocks a suppression recorded during reservation and requires signing configuration', async () => {
  const { state, request } = fixture();
  const secret = state.unsubscribeSecret;
  state.unsubscribeSecret = 'wrong format';
  assert.equal((await request()).code, 'unsubscribe_unconfigured');
  assert.deepEqual(state.rows, []);
  state.unsubscribeSecret = secret;
  state.afterClaim = () => { state.suppressed = true; };
  const result = await request();
  assert.equal(result.reason, 'suppressed');
  assert.deepEqual(state.sends, []);
});
