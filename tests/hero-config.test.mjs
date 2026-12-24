import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultHeroConfig, readHeroConfig } from '../src/hero-config.js';

const slide = { path: 'hero/fb79ea84-8dff-4285-9718-6ce1a999a001.webp', alt: 'Prenda en tonos neutros' };
const image = (number) => ({ ...slide, path: slide.path.replace('001.webp', '00' + number + '.webp') });

test('admite una lista vacía o hasta tres imágenes en el orden guardado', () => {
  for (const config of [
    defaultHeroConfig,
    { interval: 5, slides: [slide] },
    { interval: 10, slides: [image(3), image(2), { ...slide, alt: '' }] },
  ]) assert.deepEqual(readHeroConfig(JSON.stringify(config)), config);
});

test('rechaza los intervalos, rutas, duplicados y textos inválidos', () => {
  for (const config of [
    null, [],
    { interval: '5', slides: [] },
    { interval: 6, slides: [] },
    { interval: 5, slides: [slide, slide] },
    { interval: 5, slides: [slide, image(2), image(3), image(4)] },
    { interval: 5, slides: [{ ...slide, path: slide.path.replace('hero/', 'promotions/') }] },
    { interval: 5, slides: [{ ...slide, path: 'https://example.com/imagen.webp' }] },
    { interval: 5, slides: [{ ...slide, alt: 'x'.repeat(251) }] },
    { interval: 5, slides: [{ ...slide, alt: 'Una\nlínea' }] },
    { interval: 5, slides: [{ ...slide, url: 'https://example.com/imagen.webp' }] },
  ]) assert.equal(readHeroConfig(JSON.stringify(config)), null);
  assert.equal(readHeroConfig('{malformed'), null);
});
