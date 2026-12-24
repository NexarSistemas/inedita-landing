import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateInputValue, parseDateInput, promotionPayload, promotionStatus, validateImage } from '../admin/promotion-data.js';

test('interpreta las fechas en San Juan y conserva la precisión de fechas preexistentes', () => {
  const timestamp = '2027-05-18T02:15:26.123456+00:00';
  assert.equal(dateInputValue(timestamp), '2027-05-17T23:15');
  assert.equal(parseDateInput('2027-05-17T23:15'), '2027-05-18T02:15:00.000Z');
  assert.equal(parseDateInput('2027-05-17T23:15', timestamp), timestamp);
  assert.equal(parseDateInput(''), null);
  assert.throws(() => parseDateInput('2027-02-30T23:15'), /hora válida/);
});

test('calcula los estados efectivos en ambos límites y respeta is_active', () => {
  const row = {
    status: 'published', is_active: true,
    starts_at: '2027-05-18T12:00:00Z', ends_at: '2027-05-18T13:00:00Z',
  };
  const starts = Date.parse(row.starts_at);
  const ends = Date.parse(row.ends_at);
  assert.equal(promotionStatus(row, starts - 1), 'Programada');
  assert.equal(promotionStatus(row, starts), 'Vigente');
  assert.equal(promotionStatus(row, ends - 1), 'Vigente');
  assert.equal(promotionStatus(row, ends), 'Vencida');
  assert.equal(promotionStatus({ ...row, is_active: false }, starts), 'Deshabilitada');
  assert.equal(promotionStatus({ ...row, status: 'paused' }, ends), 'Pausada');
  assert.equal(promotionStatus({ ...row, status: 'draft' }, ends), 'Borrador');
});

test('normaliza los campos y valida orden, longitud y ventana temporal', () => {
  const fields = {
    title: ' Oferta ', description: ' Descripción ', status: 'published',
    is_active: 'on', sort_order: '3', starts_at: '2027-05-18T10:00', ends_at: '2027-05-18T11:00',
    image_alt: ' Texto ',
  };
  const original = { is_active: false };
  assert.deepEqual(promotionPayload(fields, original, true), {
    title: 'Oferta', description: 'Descripción', status: 'published', sort_order: 3,
    is_active: true, starts_at: '2027-05-18T13:00:00.000Z', ends_at: '2027-05-18T14:00:00.000Z',
    image_alt: 'Texto',
  });
  assert.equal(promotionPayload(fields, null, false).image_alt, null);
  assert.equal(promotionPayload({ ...fields, is_active: undefined }, original, true).is_active, false);
  assert.throws(() => promotionPayload({ ...fields, status: 'otro' }, null, false), /estado/);
  assert.throws(() => promotionPayload({ ...fields, title: ' ' }, null, false), /título/);
  assert.throws(() => promotionPayload({ ...fields, sort_order: '2147483648' }, null, false), /orden/);
  assert.throws(() => promotionPayload({ ...fields, ends_at: fields.starts_at }, null, false), /vencimiento/);
  assert.throws(() => promotionPayload({ ...fields, image_alt: 'a'.repeat(251) }, null, true), /texto alternativo/);
});

test('valida firmas de JPG, PNG y WebP y el límite exacto de 5 MiB', async () => {
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff);
  const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const webp = new TextEncoder().encode('RIFF0000WEBP');
  const limit = 5 * 1024 * 1024;
  assert.equal(await validateImage(new Blob([jpeg], { type: 'image/jpeg' })), 'jpg');
  assert.equal(await validateImage(new Blob([png, new Uint8Array(limit - png.length)], { type: 'image/png' })), 'png');
  assert.equal(await validateImage(new Blob([webp], { type: 'image/webp' })), 'webp');
  await assert.rejects(validateImage(new Blob([png], { type: 'image/svg+xml' })), /Elegí una imagen/);
  await assert.rejects(validateImage(new Blob([jpeg], { type: 'image/png' })), /no corresponde/);
  await assert.rejects(validateImage(new Blob([png, new Uint8Array(limit - png.length + 1)], { type: 'image/png' })), /5 MiB/);
});
