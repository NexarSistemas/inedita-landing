export const channels = {
  tiendanube: {
    label: 'Tiendanube',
    url: null,
    pending: 'El enlace a Tiendanube está pendiente de configuración.',
  },
  whatsapp: {
    label: 'WhatsApp',
    url: 'https://wa.me/5492646719461',
  },
};

export function isTiendanubeUrl(value) {
  return typeof value === 'string' && [...value].length <= 2048 &&
    /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.mitiendanube\.com\/[^\s\u0000-\u001f\u007f\\]*$/u.test(value) &&
    value === value.trim();
}

export function isGoogleMapsUrl(value) {
  if (typeof value !== 'string' || [...value].length > 2000 ||
      /[\s\u0000-\u001f\u007f\\]/u.test(value)) return false;

  const route = value.split(/[?#]/, 1)[0];
  if (/\/(?:\.|%2e){1,2}(?:\/|$)/i.test(route)) return false;

  return /^https:\/\/(?:share\.google|maps\.app\.goo\.gl|goo\.gl\/maps)\/[A-Za-z0-9_-]+\/?(?:[?#].*)?$/u.test(value) ||
    /^https:\/\/(?:www\.)?google\.com(?:\.ar)?\/maps(?:\/|[?#]|$)/u.test(value) ||
    /^https:\/\/maps\.google\.com(?:\.ar)?\/(?:maps(?:\/|[?#]|$)|\?)/u.test(value);
}
