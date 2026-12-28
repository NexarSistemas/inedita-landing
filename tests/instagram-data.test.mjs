import assert from 'node:assert/strict';
import test from 'node:test';
import { instagramPostUrl } from '../src/instagram-link.js';
import { instagramPayload } from '../admin/instagram-data.js';
import { isLandingImagePath } from '../src/image-path.js';

const fields = { title: '  Look de verano ', post_url: 'https://instagram.com/p/Ab_12-/?igsh=xyz', status: 'draft', sort_order: '2' };
test('normaliza enlaces directos de fotos y carruseles', () => {
  assert.equal(instagramPostUrl(fields.post_url), 'https://www.instagram.com/p/Ab_12-/');
});
test('rechaza perfiles, enlaces de otros sitios y URLs manipuladas', () => {
  for (const url of ['http://instagram.com/p/a/', 'https://instagram.com/ineditasanjuan/',
    'https://instagram.com.evil.test/p/a/', 'https://instagram.com@evil.test/p/a/',
    'https://instagram.com/p/../', 'https://instagram.com/p/a/b', 'https://instagram.com/p/a%2Fb',
    'https://instagram.com/p/a/\n', 'https://instagram.com:443/p/a/', 'javascript:alert(1)',
    'https://www.instagram.com/reel/abc/#foo', '<iframe src="https://instagram.com/p/a/"></iframe>']) {
    assert.equal(instagramPostUrl(url), null, url);
    if (url === url.trim()) assert.throws(() => instagramPayload({...fields, post_url: url}), /enlace/);
  }
});
test('valida título, orden y estado sin imagen', () => {
  assert.deepEqual(instagramPayload(fields), {
    title: 'Look de verano', post_url: 'https://www.instagram.com/p/Ab_12-/', status: 'draft', sort_order: 2,
  });
  assert.throws(() => instagramPayload({...fields, title: ''}), /publicación/);
  assert.throws(() => instagramPayload({...fields, sort_order: '-1'}), /orden/);
  assert.throws(() => instagramPayload({...fields, status: 'x'}), /estado/);
});
test('sólo acepta rutas UUID de la galería en su propio directorio', () => {
  const path = 'instagram/00000000-0000-4000-a000-000000000001.webp';
  assert.equal(isLandingImagePath(path, 'instagram'), true);
  assert.equal(isLandingImagePath(path, 'news'), false);
  assert.equal(isLandingImagePath(path.replace('instagram/', 'hero/'), 'instagram'), false);
});

test('permite editar un Reel almacenado y reemplazarlo por una publicación', () => {
  const previous = { post_url: 'https://www.instagram.com/reel/abc/' };
  assert.equal(instagramPayload({ ...fields, post_url: previous.post_url }, previous).post_url, previous.post_url);
  assert.equal(instagramPayload(fields, previous).post_url, 'https://www.instagram.com/p/Ab_12-/');
  assert.throws(() => instagramPayload({ ...fields, post_url: 'https://www.instagram.com/reel/xyz/' }, previous), /enlace/);
});
