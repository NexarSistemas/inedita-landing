import assert from 'node:assert/strict';
import test from 'node:test';

test('el registro público valida origen y CAPTCHA, y solo devuelve estados genéricos', async (t) => {
  const env = {
    CUSTOMER_SIGNUP_ORIGINS: 'https://tienda.example',
    TURNSTILE_SECRET_KEY: 'test-turnstile',
    SUPABASE_URL: 'https://database.example',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  };
  const origin = 'https://tienda.example';
  const endpoint = 'https://database.example/functions/v1/landing-register-customer';
  const input = {
    first_name: 'Ana', last_name: 'Pérez', email: 'ANA@example.org',
    phone: '', subscribed: true, challenge: 'test-token', consent_version: 'landing-clientas-v1',
  };
  let handler;
  t.mock.method(globalThis, 'fetch', () => { throw new Error('No debe haber llamadas reales'); });
  globalThis.Deno = {
    env: { get: (name) => env[name] },
    serve: (callback) => { handler = callback; },
  };
  try {
    await import('../supabase/functions/landing-register-customer/index.ts');
  } finally {
    delete globalThis.Deno;
  }

  let verified = { success: true, action: 'landing_customer_signup', hostname: 'tienda.example' };
  let registration = true;
  let calls = [];
  globalThis.fetch.mock.mockImplementation(async (url, init) => {
    calls.push({ url: String(url), ...init });
    if (String(url).startsWith('https://challenges.cloudflare.com/')) return Response.json(verified);
    return Response.json(registration);
  });

  function submit(data = input, headers = {}) {
    return handler(new Request(endpoint, {
      method: 'POST', headers: { origin, 'content-type': 'application/json', ...headers },
      body: JSON.stringify(data),
    }));
  }

  const options = await handler(new Request(endpoint, { method: 'OPTIONS', headers: { origin } }));
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('access-control-allow-origin'), origin);
  const denied = await submit(input, { origin: 'https://otra.example' });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
  assert.equal((await handler(new Request(endpoint, { headers: { origin } }))).status, 405);
  assert.equal((await submit({ ...input, subscribed: 'true' })).status, 400);
  assert.equal((await submit({ ...input, consent_version: 'versión vieja' })).status, 400);
  assert.equal((await submit({ ...input, challenge: 'x'.repeat(5000) })).status, 400);
  assert.equal(calls.length, 0);

  for (const rejected of [
    { ...verified, success: false },
    { ...verified, action: 'otro-formulario' },
    { ...verified, hostname: 'otro.example' },
  ]) {
    verified = rejected;
    const result = await submit();
    assert.equal(result.status, 400);
    assert.deepEqual(await result.json(), { code: 'challenge' });
    assert.equal(calls.length, 1);
    calls = [];
    verified = { success: true, action: 'landing_customer_signup', hostname: 'tienda.example' };
  }

  const response = await submit({ ...input, consent_at: '2000-01-01', consent_source: 'otra' });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { code: 'received' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(calls[0].body.get('response'), 'test-token');
  assert.equal(calls[0].body.has('email'), false);
  assert.equal(calls[1].url, 'https://database.example/rest/v1/rpc/landing_register_customer');
  assert.equal(calls[1].headers.Authorization, 'Bearer test-service');
  assert.deepEqual(JSON.parse(calls[1].body), {
    first_name: 'Ana', last_name: 'Pérez', email: 'ana@example.org', phone: null,
    subscribed: true, consent_version: 'landing-clientas-v1',
  });
  const duplicate = await submit();
  assert.deepEqual(await duplicate.json(), { code: 'received' });

  registration = false;
  const limited = await submit();
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { code: 'limit' });
});
