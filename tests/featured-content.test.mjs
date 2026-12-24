import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentPayload } from '../admin/admin-content.js';
import { productPayload } from '../admin/product-data.js';

test('los productos conservan estado, visibilidad y orden como campos independientes', () => {
  const fields = {
    title: ' Vestido ', tiendanube_url: 'https://inedita.mitiendanube.com/productos/vestido',
    status: 'published', sort_order: '12',
  };
  assert.deepEqual(productPayload(fields), {
    title: 'Vestido', tiendanube_url: fields.tiendanube_url, status: 'published',
    sort_order: 12, is_active: false,
  });
  assert.equal(productPayload({ ...fields, status: 'paused', is_active: 'on' }).is_active, true);
  assert.throws(() => productPayload({ ...fields, sort_order: '2147483648' }), /orden/);
  assert.throws(() => productPayload({ ...fields, status: 'other' }), /estado/);
});

test('se puede guardar y publicar un producto sin enlace a Tiendanube', () => {
  for (const status of ['draft', 'published']) {
    const fields = { title: 'Vestido', status, sort_order: '0', is_active: 'on' };
    for (const tiendanube_url of ['', null, undefined]) {
      const payload = productPayload({ ...fields, tiendanube_url });
      assert.equal(payload.tiendanube_url, null);
      assert.equal(payload.status, status);
      assert.equal(payload.is_active, true);
    }
  }
});

test('sólo se aceptan enlaces HTTPS en subdominios válidos de Tiendanube', () => {
  const fields = { title: 'Vestido', status: 'draft', sort_order: '0' };
  for (const url of [
    'http://a.mitiendanube.com/', 'https://mitiendanube.com/',
    'https://a.mitiendanube.com', 'https://a.mitiendanube.com.ejemplo.com/',
    'https://a.mitiendanube.com@ejemplo.com/', 'https://a.mitiendanube.com:443/',
    'https://-a.mitiendanube.com/', 'https://a.mitiendanube.com/un vestido',
    'https://a.mitiendanube.com/\\otro', 'https://a.mitiendanube.com/\n',
    'https://a.mitiendanube.com/' + 'a'.repeat(2048),
  ]) {
    assert.throws(() => productPayload({ ...fields, tiendanube_url: url }), /enlace HTTPS/, url);
  }
  const url = 'https://a-b.mitiendanube.com/productos/un%20vestido?color=azul#detalle';
  assert.equal(productPayload({ ...fields, tiendanube_url: url }).tiendanube_url, url);
});

test('contenido admite las cinco claves y conserva las etiquetas como texto literal', () => {
  const value = '<b>Envíos</b>\nEn todo el país';
  for (const key of ['hero_title', 'hero_description', 'location_address', 'location_note', 'shipping_note']) {
    assert.deepEqual(contentPayload(key, value, 'draft'), { value, status: 'draft', is_active: true });
    assert.deepEqual(contentPayload(key, value, 'published'), { value, status: 'published', is_active: true });
    assert.deepEqual(contentPayload(key, value, 'paused'), { value, status: 'paused', is_active: false });
  }
  assert.throws(() => contentPayload('otra_clave', value, 'draft'), /no está permitido/);
  assert.throws(() => contentPayload('hero_title', value, 'other'), /acción válida/);
  assert.throws(() => contentPayload('hero_title', ' ', 'draft'), /2000/);
  assert.throws(() => contentPayload('hero_title', 'x'.repeat(2001), 'draft'), /2000/);
});
