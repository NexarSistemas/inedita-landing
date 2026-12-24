import { isLandingImagePath } from './image-path.js';

export const heroContentKey = 'hero_carousel';
export const heroLimit = 3;
export const heroAltLimit = 250;
export const defaultHeroConfig = { interval: 5, slides: [] };

export function readHeroConfig(value) {
  if (typeof value !== 'string' || [...value].length > 2000) return null;
  try {
    const config = JSON.parse(value);
    const { interval, slides } = config;
    if (Object.keys(config).length !== 2 || ![5, 10].includes(interval) ||
        !Array.isArray(slides) || slides.length > heroLimit) return null;

    const uniquePaths = new Set();
    for (const slide of slides) {
      const { path, alt } = slide;
      if (Object.keys(slide).length !== 2 || !isLandingImagePath(path, 'hero') ||
          uniquePaths.has(path) || typeof alt !== 'string' || [...alt].length > heroAltLimit ||
          /[\u0000-\u001f\u007f]/u.test(alt)) return null;
      uniquePaths.add(path);
    }
    return config;
  } catch {
    return null;
  }
}
