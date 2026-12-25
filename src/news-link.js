const externalLink = /^https?:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:[/?#][^\s\u0000-\u001f\u007f\\]*)?$/i;

export function isNewsLink(value) {
  return typeof value === 'string' && [...value].length <= 2048 &&
    !/[\s\u0000-\u001f\u007f\\]/u.test(value) && externalLink.test(value) && URL.canParse(value);
}
