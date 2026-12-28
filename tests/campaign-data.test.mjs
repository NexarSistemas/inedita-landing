import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campaignMessage, campaignPayload, campaignRepository, sameWhatsAppDestination, whatsappChat, whatsappMessage,
  whatsappNumber,
} from '../admin/campaign-data.js';
import { isLandingImagePath } from '../src/image-path.js';

const fields = {
  title: ' Nueva colección ', description: 'Descripción', body: 'Hola, te esperamos.',
  link_url: 'https://example.invalid/catalogo', coupon: 'VUELVO',
  cta_label: 'Ver tienda', cta_url: 'https://example.invalid/tienda',
  image_alt: 'Vestido', email_enabled: true, whatsapp_enabled: true, status: 'draft',
};
const promotionImage = 'promotions/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.jpg';
const campaignImage = 'campaigns/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.webp';

test('prepara borradores, historial y una instantánea de texto con la misma imagen de promoción', () => {
  const saved = campaignPayload(fields, { promotionId: 'id', imagePath: promotionImage, hasImage: true });
  assert.equal(saved.title, 'Nueva colección');
  assert.equal(saved.source_promotion_id, 'id');
  assert.equal(saved.image_path, promotionImage);
  assert.equal(saved.image_alt, 'Vestido');
  assert.equal(campaignPayload({ ...fields, status: 'archived' }).status, 'archived');
  assert.equal(campaignPayload(fields).image_alt, null);
  assert.equal(campaignPayload(fields, { imagePath: campaignImage }).image_path, campaignImage);
  assert.ok(!isLandingImagePath(campaignImage, 'promotions'));
  assert.throws(() => campaignPayload(fields, { imagePath: 'campaigns/../other.jpg' }), /ruta/);
});

test('requiere un canal y valida enlaces, botones y longitudes antes de persistir', () => {
  assert.throws(() => campaignPayload({ ...fields, email_enabled: false, whatsapp_enabled: false }), /canal/);
  assert.throws(() => campaignPayload({ ...fields, cta_label: '' }), /botón/);
  assert.throws(() => campaignPayload({ ...fields, title: ' ' }), /título/);
  assert.throws(() => campaignPayload({ ...fields, body: 'ñ'.repeat(4001) }), /longitud/);
  for (const link of ['javascript:alert(1)', 'https://host.invalid@other.invalid/', 'https://x.invalid/\\foo']) {
    assert.throws(() => campaignPayload({ ...fields, link_url: link }), /HTTPS/);
    assert.equal(campaignMessage({ ...fields, link_url: link }).link, null);
  }
});

test('prepara WhatsApp individual con texto codificado, sin inferir números internacionales', () => {
  const message = whatsappMessage(campaignMessage(fields));
  const customer = { id: 'one', phone: '+54 9 (264) 611-2233', whatsapp_subscribed: true, subscribed: false };
  const link = new URL(whatsappChat(customer, message));
  assert.equal(link.origin, 'https://wa.me');
  assert.equal(link.pathname, '/5492646112233');
  assert.equal(link.searchParams.get('text'), message);
  assert.match(message, /Cupón: VUELVO\n\nhttps:\/\/example.invalid\/catalogo\n\nVer tienda:/);
  assert.equal(whatsappChat({ ...customer, subscribed: true, whatsapp_subscribed: false }, message), null);
  assert.equal(whatsappChat({ ...customer, phone: '2646112233' }, message), null);
  assert.equal(whatsappNumber({ ...customer, phone: '+0000000000' }), null);
  assert.equal(whatsappChat(customer, ''), null);
});

test('verifica nuevamente canal, identidad y destino antes de preparar una acción', () => {
  const before = { id: 'one', phone: '+54 9 (264) 611-2233', whatsapp_subscribed: true };
  assert.equal(sameWhatsAppDestination(before, { ...before, phone: '+5492646112233' }), true);
  for (const current of [null, { ...before, id: 'two' }, { ...before, phone: '+5492646112234' },
    { ...before, whatsapp_subscribed: false, subscribed: true }]) {
    assert.equal(sameWhatsAppDestination(before, current), false);
  }
});

test('consulta la ficha vigente con su ID y busca texto literal en las fichas existentes', async () => {
  const calls = [];
  const response = { id: 'one', whatsapp_subscribed: false };
  const query = {};
  for (const method of ['select', 'eq', 'maybeSingle', 'filter', 'order', 'limit']) {
    query[method] = (...args) => { calls.push([method, ...args]); return query; };
  }
  query.abortSignal = () => Promise.resolve({ data: response });
  const repository = campaignRepository({
    from(table) { calls.push(['from', table]); return query; },
    storage: { from() { return {}; } },
  });
  assert.equal(await repository.customer('one'), response);
  assert.deepEqual(calls, [
    ['from', 'landing_customers'], ['select', 'id,subscribed,whatsapp_subscribed,phone'],
    ['eq', 'id', 'one'], ['maybeSingle'],
  ]);
  calls.length = 0;
  await repository.searchCustomers('.*');
  assert.ok(calls.some((call) => call[0] === 'filter' && call[3] === '\\.\\*'));
});
