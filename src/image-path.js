const managedImagePath = /^(promotions|hero|news|instagram|campaigns)\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const invalidCharacter = /[^A-Za-z0-9 ._()\u00a1-\u{10ffff}-]|[\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/u;

// Las campañas validan su carpeta en landing_campaigns. Las demás usan landing_image_path_valid.
export function isLandingImagePath(path, directory) {
  if (typeof path !== 'string' || [...path].length > 512 ||
      !path.split('/').every((part) => part && part === part.trim() &&
        part !== '.' && part !== '..' && !invalidCharacter.test(part))) return false;
  return ['promotions', 'hero', 'news', 'instagram', 'campaigns'].includes(directory)
    ? path.startsWith(directory + '/') && managedImagePath.test(path)
    : directory === 'products' && /\.(jpe?g|png|webp)$/i.test(path);
}

