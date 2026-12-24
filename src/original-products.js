const originals = new Map([
  ['df7753fa-074e-4b20-9912-81dca56efe01', {
    anchor: 'rayas',
    alt: 'Prendas a rayas en tonos neutros y azules en el perchero',
  }],
  ['df7753fa-074e-4b20-9912-81dca56efe02', {
    anchor: 'denim',
    alt: 'Prendas claras y un short de jean en un perchero',
  }],
  ['df7753fa-074e-4b20-9912-81dca56efe03', {
    anchor: 'chocolate',
    alt: 'Modelo con un look marrón oscuro junto al logo de INÉDITA',
  }],
]);

export function originalProduct(id) {
  return originals.get(id);
}

export function originalProductImage({ id, image_path }) {
  const original = originalProduct(id);
  if (original && image_path === `inedita-originales/${original.anchor}.webp`) {
    return new URL(`../assets/img/${original.anchor}.webp`, import.meta.url).href;
  }
  return null;
}
