// Los enlaces de Reels se reconocen solo para editar registros existentes.
const permalink = /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel)\/[A-Za-z0-9_-]+\/?(?:\?[^\s\u0000-\u001f\u007f\\#]*)?(?:#[^\s\u0000-\u001f\u007f\\]*)?$/u;

export function instagramPostUrl(value, { allowReel = false } = {}) {
  if (typeof value !== 'string' || value.length > 2048 ||
      /[\s\u0000-\u001f\u007f\\]/u.test(value) || !permalink.test(value)) return null;
  const url = new URL(value);
  if (!allowReel && !url.pathname.startsWith('/p/')) return null;
  return 'https://www.instagram.com' + url.pathname.replace(/\/$/, '') + '/';
}
