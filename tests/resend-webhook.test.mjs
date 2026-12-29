import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { resendWebhookHandler } from '../supabase/functions/resend-webhook/handler.js';
import { signUnsubscribe, unsubscribeLifetimeSeconds } from '../supabase/functions/_shared/resend-security.js';

const now = Date.parse('2026-12-29T12:00:00Z');
const attempt = '37d7bbfd-3e43-4342-9524-efd4ece5fb7c';
const key = Buffer.alloc(32, 3);
const unsubscribeKey = Buffer.alloc(32, 7).toString('base64');
const base = 'https://edge.example.test/functions/v1/resend-webhook';
const page = 'https://landing.example.test/baja/';
const example = {
  type: 'email.bounced', created_at: '2026-12-29T11:59:00Z',
  data: { email_id: 'provider-id', to: ['A@example.invalid'], bounce: { type: 'Permanent' }, tags: {
    campaign_attempt: attempt,
  } },
};

function fixture() {
  const calls = [];
  const state = { databaseError: false };
  const handler = resendWebhookHandler({
    webhookSecret: () => 'whsec_' + key.toString('base64'),
    unsubscribeSecret: () => unsubscribeKey,
    unsubscribePage: () => page,
    database: () => ({
      async rpc(name, args) {
        calls.push({ name, args });
        return { error: state.databaseError ? {} : null };
      },
    }),
    now: () => now,
  });
  return { handler, calls, state };
}

function eventRequest({
  event = example, body = JSON.stringify(event, null, 2),
  sentBody = body, timestamp = String(now / 1000), signingKey = key, id = 'msg_event123',
} = {}) {
  const signature = createHmac('sha256', signingKey).update(id + '.' + timestamp + '.' + body).digest('base64');
  return new Request(base, {
    method: 'POST', body: sentBody,
    headers: {
      'svix-id': id, 'svix-timestamp': timestamp,
      'svix-signature': 'v0,' + signature + ' v1,' + signature,
    },
  });
}

test('verifies the original Svix body and sends the stable event ID and bounce type to the database', async () => {
  const { handler, calls } = fixture();
  assert.equal((await handler(eventRequest())).status, 200);
  assert.deepEqual(calls, [{ name: 'landing_record_resend_event', args: {
    p_event_id: 'msg_event123', p_resend_id: 'provider-id', p_event_type: 'email.bounced',
    p_occurred_at: example.created_at, p_permanent_bounce: true, p_attempt_id: attempt,
    p_email: 'a@example.invalid',
  } }]);
});

test('rejects missing, invalid, altered, expired and future signatures before accessing the database', async () => {
  const { handler, calls } = fixture();
  for (const request of [
    new Request(base, { method: 'POST', body: JSON.stringify(example) }),
    eventRequest({ signingKey: unsubscribeKey }),
    eventRequest({ sentBody: JSON.stringify(example) }),
    eventRequest({ timestamp: String(now / 1000 - 301) }),
    eventRequest({ timestamp: String(now / 1000 + 301) }),
  ]) assert.equal((await handler(request)).status, 401);
  assert.deepEqual(calls, []);
});

test('distinguishes transient bounces, delivery delay, and other supported events', async () => {
  const { handler, calls, state } = fixture();
  for (const type of ['email.bounced', 'email.delivery_delayed', 'email.complained', 'email.suppressed',
    'email.delivered', 'email.failed', 'email.sent']) {
    const event = { ...example, type, data: { ...example.data, bounce: { type: 'Transient' } } };
    assert.equal((await handler(eventRequest({ event }))).status, 200);
  }
  assert.equal(calls.length, 6);
  assert.ok(calls.every(({ args }) => !args.p_permanent_bounce));
  state.databaseError = true;
  assert.equal((await handler(eventRequest())).status, 500);
  state.databaseError = false;
  assert.equal((await handler(eventRequest())).status, 200);
  assert.equal(calls.at(-1).args.p_event_id, calls.at(-2).args.p_event_id);
});

test('honors RFC 8058 and confirmed links without session, while GET does not withdraw consent', async () => {
  const { handler, calls } = fixture();
  const token = await signUnsubscribe(attempt, unsubscribeKey, now);
  const url = base + '/unsubscribe?token=' + token;
  assert.equal((await handler(new Request(url))).status, 405);
  assert.equal(calls.length, 0);
  const multipart = new FormData();
  multipart.set('List-Unsubscribe', 'One-Click');
  for (const body of [new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }), multipart]) {
    assert.equal((await handler(new Request(url, { method: 'POST', body }))).status, 204);
  }
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ name, args }) => name === 'landing_unsubscribe_campaign_email' &&
    args.p_attempt_id === attempt && args.p_source === 'email_one_click'));

  const confirm = await handler(new Request(base + '/unsubscribe', {
    method: 'POST', headers: { Origin: new URL(page).origin }, body: new URLSearchParams({ confirm: '1', token }),
  }));
  assert.equal(confirm.status, 204);
  assert.equal(confirm.headers.get('Access-Control-Allow-Origin'), new URL(page).origin);
  assert.equal(calls[2].args.p_source, 'email_link');
});

test('rejects tampered tokens, ordinary form posts and untrusted confirmation origins', async () => {
  const { handler, calls } = fixture();
  const token = await signUnsubscribe(attempt, unsubscribeKey, now);
  const [id, expiresAt, signature] = token.split('.');
  const url = base + '/unsubscribe';
  for (const tampered of [
    token.replace(/^./, '0'),
    id + '.' + (Number(expiresAt) + 1) + '.' + signature,
    id + '.' + expiresAt + '.' + (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1),
  ]) {
    const request = new Request(url + '?token=' + tampered, {
      method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
    });
    assert.equal((await handler(request)).status, 400);
  }
  const wrongOrigin = new Request(url, {
    method: 'POST', headers: { Origin: 'https://other.example.test' },
    body: new URLSearchParams({ confirm: '1', token }),
  });
  assert.equal((await handler(wrongOrigin)).status, 400);
  const invalidForm = new Request(url + '?token=' + token, {
    method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'wrong' }),
  });
  assert.equal((await handler(invalidForm)).status, 400);
  assert.deepEqual(calls, []);
});

test('a signed unsubscribe token expires at the same instant for the link and one-click POST', async () => {
  const { handler, calls } = fixture();
  const lifetime = unsubscribeLifetimeSeconds * 1000;
  const beforeExpiry = await signUnsubscribe(attempt, unsubscribeKey, now - lifetime + 1000);
  const expired = await signUnsubscribe(attempt, unsubscribeKey, now - lifetime);
  const url = base + '/unsubscribe';
  const origin = new URL(page).origin;

  for (const [token, expected] of [[beforeExpiry, 204], [expired, 400]]) {
    const link = new Request(url, {
      method: 'POST', headers: { Origin: origin }, body: new URLSearchParams({ confirm: '1', token }),
    });
    const oneClick = new Request(url + '?token=' + token, {
      method: 'POST', body: new URLSearchParams({ 'List-Unsubscribe': 'One-Click' }),
    });
    assert.equal((await handler(link)).status, expected);
    assert.equal((await handler(oneClick)).status, expected);
  }
  assert.equal(calls.length, 2);
});
