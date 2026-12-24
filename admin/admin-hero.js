import { defaultHeroConfig, heroAltLimit, heroContentKey, heroLimit, readHeroConfig } from '../src/hero-config.js';
import { mountContentFields } from './admin-content.js';
import { uploadLandingImage, validateImageFile } from './promotion-data.js';

export function mountHero(client, showNotice) {
  const images = client.storage.from('landing-images');
  return mountContentFields(client, showNotice, 'hero-content', new Map([[heroContentKey, 'Portada']]),
    () => createHeroEditor(images, showNotice));
}

function createHeroEditor(images, showNotice) {
  const element = document.querySelector('#hero-editor').content.firstElementChild.cloneNode(true);
  const rowTemplate = document.querySelector('#hero-slide-editor').content.firstElementChild;
  const interval = element.querySelector('select');
  const list = element.querySelector('ol');
  const add = element.querySelector('#hero-add-image');
  const error = element.querySelector('.hero-upload-error');
  let slides = [];
  let validating = false;
  let disposed = false;

  function release(slide) {
    if (slide.preview) URL.revokeObjectURL(slide.preview);
  }

  function render(focusIndex) {
    element.querySelector('.hero-add').hidden = slides.length >= heroLimit;
    list.replaceChildren();
    slides.forEach((slide, index) => {
      const row = rowTemplate.cloneNode(true);
      const thumb = row.querySelector('img');
      thumb.src = slide.preview ?? images.getPublicUrl(slide.imagePath).data.publicUrl;
      thumb.addEventListener('error', () => { thumb.hidden = true; }, { once: true });

      const alt = row.querySelector('input[type=text]');
      alt.maxLength = heroAltLimit;
      alt.value = slide.alt;
      alt.setAttribute('aria-label', 'Texto alternativo de la imagen ' + (index + 1));
      alt.addEventListener('input', () => { slide.alt = alt.value; });

      const replace = row.querySelector('input[type=file]');
      replace.setAttribute('aria-label', 'Reemplazar imagen ' + (index + 1));
      replace.addEventListener('change', () => void stage(replace, index));

      for (const button of row.querySelectorAll('[data-move]')) {
        const target = index + Number(button.dataset.move);
        button.disabled = target < 0 || target >= slides.length;
        button.setAttribute('aria-label', button.textContent + ' imagen ' + (index + 1));
        button.addEventListener('click', () => {
          if (validating) return;
          slides.splice(index, 1);
          slides.splice(target, 0, slide);
          render(target);
        });
      }

      const remove = row.querySelector('[data-remove]');
      remove.setAttribute('aria-label', 'Quitar imagen ' + (index + 1));
      remove.addEventListener('click', () => {
        if (validating) return;
        release(slide);
        slides.splice(index, 1);
        render(Math.min(index, slides.length - 1));
      });
      list.append(row);
    });

    if (focusIndex !== undefined) {
      (list.children[focusIndex]?.querySelector('input') ?? add).focus();
    }
  }

  async function stage(input, index = slides.length) {
    const file = input.files[0];
    input.value = '';
    if (!file || validating || index >= heroLimit) return;
    validating = true;
    showNotice(error);
    try {
      await validateImageFile(file);
      if (disposed) return;
      const previous = slides[index];
      if (previous) release(previous);
      slides[index] = { file, alt: previous?.alt ?? '', preview: URL.createObjectURL(file) };
      render(index);
    } catch (failure) {
      if (!disposed) {
        showNotice(error, failure instanceof DOMException ? 'No pudimos abrir la imagen.' : failure.message);
      }
    } finally {
      validating = false;
    }
  }

  add.addEventListener('change', () => void stage(add));
  return {
    element,
    set(value) {
      slides.forEach(release);
      const config = readHeroConfig(value) ?? defaultHeroConfig;
      interval.value = String(config.interval);
      slides = config.slides.map(({ path, alt }) => ({ imagePath: path, alt }));
      render();
    },
    async read(_action, isCurrent) {
      if (validating) throw new Error('Esperá a que termine la validación de la imagen.');
      const publishedSlides = [];
      for (const slide of slides) {
        if (slide.file && !await uploadLandingImage(images, 'hero', slide, isCurrent)) {
          throw new Error('No pudimos confirmar la carga. Volvé a guardar para reintentar la misma imagen.');
        }
        if (!isCurrent()) return null;
        publishedSlides.push({ path: slide.imagePath, alt: slide.alt.trim() });
      }
      const value = JSON.stringify({ interval: Number(interval.value), slides: publishedSlides });
      if (!readHeroConfig(value)) throw new Error('Revisá el intervalo, las imágenes y sus textos alternativos.');
      return value;
    },
    dispose() {
      disposed = true;
      slides.forEach(release);
    },
  };
}
