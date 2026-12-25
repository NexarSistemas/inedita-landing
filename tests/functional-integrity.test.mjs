import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promotionRepository } from '../admin/promotion-data.js';
import { newsRepository } from '../admin/news-data.js';
import { instagramRepository } from '../admin/instagram-data.js';
import { productRepository } from '../admin/product-data.js';
import { isLandingImagePath } from '../src/image-path.js';

const firstPath = 'promotions/00000000-0000-4000-a000-000000000035.webp';
const image = new Blob([Uint8Array.of(0xff, 0xd8, 0xff)], { type: 'image/jpeg' });
const current = () => true;

function fixture(repository) {
  const files = new Map();
  const rows = new Map();
  const uploads = [];
  const inserts = [];
  const failures = {};
  let revision = 0;

  function query() {
    const filters = {};
    let method = 'read';
    let payload;
    let single = false;
    return {
      select() { return this; },
      insert(value) { method = 'insert'; payload = value; return this; },
      update(value) { method = 'update'; payload = value; return this; },
      delete() { method = 'delete'; return this; },
      eq(key, value) { filters[key] = value; return this; },
      maybeSingle() { single = true; return this; },
      async abortSignal() {
        let row = rows.get(filters.id);
        if (method === 'read') {
          if (failures.read) throw new Error('Red interrumpida');
          return { data: single ? row ?? null : [row].filter(Boolean) };
        }
        if (method === 'insert') {
          inserts.push(payload.id);
          if (rows.has(payload.id)) return { status: 409, error: { code: '23505' } };
          row = { ...payload, updated_at: String(++revision) };
          rows.set(row.id, row);
          if (failures.insert) throw new Error('Respuesta perdida después del commit');
          return { data: [{ id: row.id }] };
        }
        if (row?.updated_at !== filters.updated_at) return { data: [] };
        if (method === 'delete') {
          rows.delete(row.id);
          failures.afterDelete?.();
        } else {
          rows.set(row.id, { ...row, ...payload, updated_at: String(++revision) });
          if (failures.update) throw new Error('Respuesta perdida después del commit');
        }
        return { data: [{ id: row.id }] };
      },
    };
  }

  const api = repository({
    from: query,
    storage: { from: () => ({
      async upload(path, body, { upsert }) {
        uploads.push(path);
        assert.equal(upsert, false);
        if (files.has(path)) return { error: { code: 'ResourceAlreadyExists' } };
        files.set(path, body);
        if (failures.upload) throw new Error('Respuesta perdida después de crear el objeto');
        return {};
      },
      async download(path) {
        if (failures.download) throw new Error('Red interrumpida');
        return { data: files.get(path) };
      },
      remove() { assert.fail('El administrador no debe borrar objetos'); },
    }) },
  });

  return { api, files, rows, uploads, inserts, failures };
}

test('valida rutas de promociones y productos y conserva rutas antiguas seguras', () => {
  assert.equal(isLandingImagePath(firstPath, 'promotions'), true);
  assert.equal(isLandingImagePath(firstPath, 'products'), true);
  assert.equal(isLandingImagePath('colección/Talle 1 (único).JPEG', 'products'), true);
  assert.equal(isLandingImagePath('colección/Talle 1 (único).JPEG', 'promotions'), false);
  for (const path of [
    '/foto.png', 'f/', './foto.png', '../foto.png', 'x//foto.png', 'x /foto.png',
    'x/ foto.png', 'x/../foto.png', 'x/./foto.png', 'x /foto.png', 'x/foto.png\n',
    'https://ejemplo.com/foto.png', 'x\\foto.png', '%2e%2e/foto.png', 'x/foto?foo.png',
    'x/foto#foo.png', 'foto.svg', 'x'.repeat(509) + '.png',
  ]) assert.equal(isLandingImagePath(path, 'products'), false, path);
});

for (const [directory, repository] of [
  ['promotions', promotionRepository], ['products', productRepository], ['news', newsRepository], ['instagram', instagramRepository],
]) {
  test(`${directory} reconcilia carga e inserción confirmadas con respuestas perdidas`, async () => {
    const { api, files, rows, uploads, inserts, failures } = fixture(repository);
    Object.assign(failures, { upload: true, download: true, insert: true, read: true });
    const id = crypto.randomUUID();
    const operation = { id, payload: { title: 'Alta' }, file: image };
    assert.match((await api.save(operation, current)).error, /carga/);
    assert.equal(rows.size, 0);
    failures.download = false;
    assert.match((await api.save(operation, current)).error, /guardado/);
    assert.equal(rows.size, 1);
    failures.read = false;
    assert.equal((await api.save(operation, current)).error, undefined);
    assert.deepEqual(inserts, [id, id]);
    assert.equal(rows.size, 1);
    assert.equal(files.size, 1);
    assert.deepEqual(uploads, [rows.get(id).image_path, rows.get(id).image_path]);
    assert.match(uploads[0], new RegExp('^' + directory + '/'));
  });
}

test('una ruta ocupada por otros bytes no se acepta ni se sobrescribe', async () => {
  const { api, files, rows } = fixture(promotionRepository);
  const other = new Blob([Uint8Array.of(0xff, 0xd8, 0x00)], { type: 'image/jpeg' });
  files.set(firstPath, other);
  const operation = { id: crypto.randomUUID(), imagePath: firstPath, payload: { title: 'Alta' }, file: image };
  assert.match((await api.save(operation, current)).error, /carga/);
  assert.equal(rows.size, 0);
  assert.equal(files.get(firstPath), other);
});

test('un alta repetida no sobrescribe la fila si otro administrador la editó', async () => {
  const { api, rows, failures } = fixture(promotionRepository);
  failures.insert = true;
  failures.read = true;
  const id = crypto.randomUUID();
  const operation = { id, payload: { title: 'Alta' } };
  assert.match((await api.save(operation, current)).error, /guardado/);
  rows.set(id, { id, title: 'Edición posterior', updated_at: '2' });
  failures.read = false;
  assert.equal((await api.save(operation, current)).refresh, true);
  assert.equal(rows.get(id).title, 'Edición posterior');
});

test('las ediciones respetan updated_at y las referencias concurrentes conservan el archivo', async () => {
  const { api, files, rows, failures } = fixture(promotionRepository);
  files.set(firstPath, image);
  const previous = { id: crypto.randomUUID(), updated_at: '0', image_path: firstPath };
  const product = { id: crypto.randomUUID(), updated_at: '1', image_path: firstPath };
  rows.set(previous.id, previous);
  failures.update = true;
  assert.equal((await api.save({ id: previous.id, previous, payload: { title: 'Primero' } }, current)).error, undefined);
  assert.equal((await api.save({ id: previous.id, previous, payload: { title: 'Tarde' } }, current)).refresh, true);
  assert.equal(rows.get(previous.id).title, 'Primero');
  failures.afterDelete = () => rows.set(product.id, product);
  assert.equal((await api.remove(rows.get(previous.id))).retainedImage, true);
  assert.equal(rows.get(product.id).image_path, firstPath);
  assert.equal(files.get(firstPath), image);
});

