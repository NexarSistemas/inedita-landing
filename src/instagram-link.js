// Se aceptan enlaces directos HTTPS a publicaciones y reels, no perfiles ni redirecciones.
const permalink = /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel)\/[A-Za-z0-9_-]+\/?(?:\?[^\s\u0000-\u001f\u007f\\#]*)?(?:#[^\s\u0000-\u001f\u007f\\]*)?$/u;

export function instagramPostUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 ||
      /[\s\u0000-\u001f\u007f\\]/u.test(value) || !permalink.test(value)) return null;
  const url = new URL(value);
  return 'https://www.instagram.com' + url.pathname.replace(/\/$/, '') + '/';
}
