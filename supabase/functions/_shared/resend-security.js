const encoder = new TextEncoder();
export const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const signatureAlgorithm = { name: 'HMAC', hash: 'SHA-256' };
export const unsubscribeLifetimeSeconds = 365 * 24 * 60 * 60;

function base64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function decodeBase64(value) {
  const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  if (base64(bytes) !== value) throw new Error('Invalid base64');
  return bytes;
}

export async function verifyResendSignature(headers, body, secret, now = Date.now()) {
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const signatures = headers.get('svix-signature');
  if (!/^msg_[A-Za-z0-9_-]{1,150}$/.test(id ?? '') || !/^\d{1,12}$/.test(timestamp ?? '') ||
      Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300 || !signatures ||
      !secret?.startsWith('whsec_')) return false;
  const prefix = encoder.encode(id + '.' + timestamp + '.');
  const message = new Uint8Array(prefix.length + body.length);
  message.set(prefix);
  message.set(body, prefix.length);

  const secretBytes = Uint8Array.from(atob(secret.slice(6)), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', secretBytes, signatureAlgorithm, false, ['verify']);
  for (const signature of signatures.split(' ')) {
    if (!/^v1,[A-Za-z0-9+/]{43}=$/.test(signature)) continue;
    const bytes = Uint8Array.from(atob(signature.slice(3)), (char) => char.charCodeAt(0));
    if (await crypto.subtle.verify('HMAC', key, bytes, message)) return true;
  }
  return false;
}

async function unsubscribeKey(secret, usage) {
  if (!secret) throw new Error('Missing unsubscribe signing key');
  const bytes = decodeBase64(secret);
  if (bytes.length !== 32) throw new Error('Expected a 32-byte unsubscribe signing key');
  return crypto.subtle.importKey('raw', bytes, signatureAlgorithm, false, [usage]);
}

function tokenMessage(attemptId, expiresAt) {
  return encoder.encode('inedita:email-unsubscribe:v2:' + attemptId + ':' + expiresAt);
}

export async function signUnsubscribe(attemptId, secret, now = Date.now()) {
  const expiresAt = Math.floor(now / 1000) + unsubscribeLifetimeSeconds;
  const key = await unsubscribeKey(secret, 'sign');
  const signature = await crypto.subtle.sign('HMAC', key, tokenMessage(attemptId, expiresAt));
  const encoded = base64(new Uint8Array(signature)).replace(/\+/g, '-').replace(/\//g, '_').slice(0, -1);
  return attemptId + '.' + expiresAt + '.' + encoded;
}

export async function verifyUnsubscribe(token, secret, now = Date.now()) {
  if (typeof token !== 'string' || token.length !== 91) return null;
  const [attemptId, expiresAt, signature, extra] = token.split('.');
  if (extra !== undefined || !uuid.test(attemptId) || !/^\d{10}$/.test(expiresAt ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/.test(signature ?? '') || Number(expiresAt) <= Math.floor(now / 1000)) return null;
  let bytes;
  try {
    bytes = decodeBase64(signature.replace(/-/g, '+').replace(/_/g, '/') + '=');
  } catch {
    return null;
  }
  const key = await unsubscribeKey(secret, 'verify');
  return await crypto.subtle.verify('HMAC', key, bytes, tokenMessage(attemptId, expiresAt)) ? attemptId : null;
}
