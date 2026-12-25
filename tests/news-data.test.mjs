import assert from 'node:assert/strict';
import test from 'node:test';
import { newsPayload } from '../admin/news-data.js';
import { isLandingImagePath } from '../src/image-path.js';
import { isNewsLink } from '../src/news-link.js';

const fields = {
  title: '  Nueva colección ', description: ' Ya disponible ', status: 'draft',
  sort_order: '3', starts_at: '', ends_at: '', image_alt: 'Foto de la colección',
  external_url: '',
};

test('permite novedades sin fechas, imagen ni enlace', () => {
  assert.deepEqual(newsPayload(fields, null, false), {
    title: 'Nueva colección', description: 'Ya disponible', sort_order: 3,
    status: 'draft', starts_at: null, ends_at: null, image_alt: null, external_url: null,
  });
});

test('normaliza el enlace y conserva las fechas en hora de San Juan', () => {
  const result = newsPayload({
    ...fields, starts_at: '2027-02-01T09:00', external_url: ' https://example.org/coleccion#nueva ',
  }, null, true);
  assert.equal(result.starts_at, '2027-02-01T12:00:00.000Z');
  assert.equal(result.ends_at, null);
  assert.equal(result.external_url, 'https://example.org/coleccion#nueva');
  assert.equal(result.image_alt, fields.image_alt);
  assert.throws(() => newsPayload({
    ...fields, starts_at: '2027-02-01T09:00', ends_at: '2027-02-01T09:00',
  }, null, false), /posterior/);
});

test('rechaza enlaces inseguros o malformados en la edición y en la lectura', () => {
  for (const link of ['javascript:alert(1)', '//example.org', 'https://', 'https://a..org',
    'https://user@example.org', 'https://example.org\\test', 'https://example.org/a b',
    'https://example.org/a\u00a0b', 'https://example.org/' + 'x'.repeat(2048)]) {
    assert.equal(isNewsLink(link), false, link);
    assert.throws(() => newsPayload({ ...fields, external_url: link }, null, false), /enlace externo/);
  }
  assert.equal(isNewsLink('http://example.org?coleccion=nueva'), true);
});

test('las imágenes de novedades usan su propia carpeta en el bucket existente', () => {
  const path = 'news/00000000-0000-4000-a000-000000000001.webp';
  assert.equal(isLandingImagePath(path, 'news'), true);
  assert.equal(isLandingImagePath(path, 'promotions'), false);
  assert.equal(isLandingImagePath(path.replace('news/', 'hero/'), 'news'), false);
});
