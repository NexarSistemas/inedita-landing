import {
  dateInputValue, formatDate, promotionPayload, promotionRepository, promotionStatus, validateImageFile,
} from './promotion-data.js';

import { instagramPayload, instagramRepository } from './instagram-data.js';
import { newsPayload, newsRepository } from './news-data.js';
import { originalProductImage } from '../src/original-products.js';
import { serverClock } from '../src/server-clock.js';
import { productPayload, productRepository, productStatuses } from './product-data.js';

export function mountPromotions(client, showNotice) {
  return mountEntries(client, showNotice, 'promotions');
}

export function mountProducts(client, showNotice) {
  return mountEntries(client, showNotice, 'products');
}

export function mountNews(client, showNotice) {
  return mountEntries(client, showNotice, 'news');
}

export function mountInstagram(client, showNotice) {
  return mountEntries(client, showNotice, 'instagram');
}

function mountEntries(client, showNotice, section) {
  const products = section === 'products';
  const news = section === 'news';
  const instagram = section === 'instagram';
  const simple = products || instagram;
  const noun = products ? 'producto' : news ? 'novedad' : instagram ? 'publicación' : 'promoción';
  const selector = (value) => (news || instagram) ? value.replace(/promotions?/, section)
    : products ? value.replace('promotion', 'product') : value;
  const root = document.querySelector('#' + section);
  const find = (value) => root.querySelector(selector(value));
  const form = find('#promotion-form');
  const fields = form.elements;
  const fieldset = find('#promotion-fields');
  const title = find('#promotion-form-title');
  const saveButton = find('[type=submit]');
  const inputs = form.querySelectorAll('input, select, textarea');
  const actions = find('#promotions-actions');
  const list = find('#promotion-list');
  const createButton = find('#new-promotion');
  const reloadButton = find('#reload-promotions');
  const removeImageButton = find('#remove-promotion-image');
  const status = find('#promotions-status');
  const error = find('#promotions-error');
  const warning = find('#promotions-warning');
  const imageError = find('#promotion-image-error');
  const preview = find('#promotion-preview');
  const repository = products ? productRepository(client) : news ? newsRepository(client) : instagram ? instagramRepository(client) : promotionRepository(client);

  let previous = null;
  let operation;
  let file = null;
  let removeImage = false;
  let previewUrl;
  let imageRevision = 0;
  let validatingImage = false;
  let revision = 0;
  let busy = false;
  let loading = false;
  let loaded = false;
  let listRequest;
  let timer;
  let clock;
  let timeRequest;
  let badges = [];
  let editorOpener;

  function setBusy(value) {
    busy = value;
    fieldset.disabled = value;
    actions.inert = value;
    list.inert = value;
    root.setAttribute('aria-busy', String(value));
  }

  function lockPendingInputs() {
    for (const input of inputs) input.disabled = Boolean(operation?.uncertain);
    if (removeImageButton) removeImageButton.disabled = Boolean(operation?.uncertain);
    updatePreview();
  }

  function entryImageUrl(entry) {
    return (products && originalProductImage(entry)) || repository.imageUrl(entry.image_path);
  }

  function updatePreview() {
    if (!preview) return;
    saveButton.disabled = validatingImage;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = file ? URL.createObjectURL(file) : undefined;
    const path = !removeImage && previous?.image_path;
    const url = previewUrl || (path && entryImageUrl(previous));
    preview.hidden = !url;
    if (url) preview.src = url;
    else preview.removeAttribute('src');
    if (removeImageButton) removeImageButton.hidden = !path && !url && !fields.image.value;
    if (simple) {
      preview.alt = fields.title.value.trim() || 'Vista previa de la imagen';
    } else {
      fields.image_alt.disabled = !url || Boolean(operation?.uncertain);
      preview.alt = fields.image_alt.value;
    }
  }

  function closeEditor(restoreFocus = false) {
    imageRevision++;
    validatingImage = false;
    file = null;
    removeImage = false;
    previous = null;
    operation = undefined;
    form.reset();
    fields.image?.setCustomValidity('');
    if (imageError) showNotice(imageError);
    lockPendingInputs();
    form.hidden = true;
    actions.hidden = false;
    list.hidden = false;
    if (restoreFocus) editorOpener?.focus();
    editorOpener = null;
  }

  function openEditor(promotion, opener) {
    editorOpener = opener;
    previous = promotion;
    fields.title.value = promotion?.title ?? '';
    fields.sort_order.value = promotion?.sort_order ?? 0;
    fields.status.value = promotion?.status ?? 'draft';
    if (!news && !instagram) fields.is_active.checked = promotion?.is_active ?? true;
    if (products) {
      fields.tiendanube_url.value = promotion?.tiendanube_url ?? '';
      fields.category.value = promotion?.category ?? '';
    } else if (instagram) {
      fields.post_url.value = promotion?.post_url ?? '';
    } else {
      fields.description.value = promotion?.description ?? '';
      fields.starts_at.value = dateInputValue(promotion?.starts_at);
      fields.ends_at.value = dateInputValue(promotion?.ends_at);
      fields.image_alt.value = promotion?.image_alt ?? '';
    }
    if (news) fields.external_url.value = promotion?.external_url ?? '';
    title.textContent = promotion ? 'Editar ' + noun : (products ? 'Nuevo producto' : 'Nueva ' + noun);
    showNotice(error);
    showNotice(warning);
    showNotice(status);
    updatePreview();
    actions.hidden = true;
    list.hidden = true;
    form.hidden = false;
    title.focus();
  }

  function updateStates() {
    clearTimeout(timer);
    const now = clock?.earliest() ?? NaN;
    let next = Infinity;
    for (const { badge, promotion } of badges) {
      const hasWindow = promotion.status === 'published' && (news || promotion.is_active) &&
        (promotion.starts_at || promotion.ends_at);
      badge.textContent = hasWindow && !clock ? 'Vigencia sin confirmar' : promotionStatus(news ? { ...promotion, is_active: true } : promotion, now);
      if (hasWindow) {
        for (const bound of [promotion.starts_at, promotion.ends_at]) {
          const date = Date.parse(bound);
          if (date > now) next = Math.min(next, date);
        }
      }
    }
    if (Number.isFinite(next) && !root.hidden && !document.hidden) {
      timer = setTimeout(updateStates, Math.min(2147483647, Math.ceil(next - now) + 1));
    }
  }

  async function syncClock() {
    if (root.hidden || document.hidden || timeRequest ||
        !badges.some(({ promotion }) => promotion.status === 'published' && (news || promotion.is_active) &&
          (promotion.starts_at || promotion.ends_at))) return;
    const request = new AbortController();
    timeRequest = request;
    const sent = performance.now();
    try {
      const { data, error } = await client.rpc('landing_server_time')
        .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(12000)]));
      if (error) throw error;
      if (timeRequest === request) clock = serverClock(data, sent);
    } catch {
      if (timeRequest === request) clock = undefined;
    } finally {
      if (timeRequest === request) {
        timeRequest = undefined;
        updateStates();
      }
    }
  }

  function clearClock() {
    timeRequest?.abort();
    timeRequest = undefined;
    clock = undefined;
    updateStates();
  }

  function renderList(promotions) {
    list.replaceChildren();
    badges = [];
    for (const promotion of promotions) {
      const item = document.createElement('li');
      item.className = 'promotion-item card';
      const heading = document.createElement('h2');
      heading.textContent = promotion.title;
      const badge = document.createElement('span');
      badge.className = 'promotion-badge';
      const description = document.createElement('p');
      description.className = 'promotion-description';
      const schedule = document.createElement('p');
      schedule.className = 'promotion-schedule';
      if (instagram) {
        badge.textContent = productStatuses.get(promotion.status);
        description.textContent = promotion.post_url;
        schedule.textContent = 'Orden: ' + promotion.sort_order;
      } else if (products) {
        badge.textContent = productStatuses.get(promotion.status);
        description.textContent = [promotion.category, promotion.tiendanube_url].filter(Boolean).join(' · ');
        const visibility = promotion.is_active ? 'habilitada' : 'deshabilitada';
        schedule.textContent = 'Visibilidad: ' + visibility + ' · Orden: ' + promotion.sort_order;
      } else {
        badges.push({ badge, promotion });
        description.textContent = promotion.description;
        schedule.textContent = `Inicio: ${formatDate(promotion.starts_at)} · Vencimiento: ${formatDate(promotion.ends_at)} · Orden: ${promotion.sort_order}`;
      }

      const imageUrl = entryImageUrl(promotion);
      if (imageUrl) {
        const thumb = document.createElement('img');
        thumb.className = 'entry-thumbnail';
        thumb.src = imageUrl;
        thumb.width = 72;
        thumb.height = 72;
        thumb.loading = 'lazy';
        thumb.alt = '';
        thumb.addEventListener('error', () => thumb.remove(), { once: true });
        item.append(thumb);
      }

      const controls = document.createElement('div');
      controls.className = 'promotion-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'button secondary';
      edit.textContent = 'Editar';
      edit.setAttribute('aria-label', `Editar ${promotion.title}`);
      edit.addEventListener('click', () => openEditor(promotion, edit));
      const publish = document.createElement('button');
      const nextStatus = promotion.status === 'published' ? 'paused' : 'published';
      publish.type = 'button';
      publish.className = 'button secondary';
      publish.textContent = nextStatus === 'published' ? 'Publicar' : 'Despublicar';
      publish.setAttribute('aria-label', `${publish.textContent} ${promotion.title}`);
      publish.dataset.entryStatus = promotion.id;
      publish.addEventListener('click', () => void changeStatus(promotion, nextStatus));
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button secondary error';
      remove.textContent = 'Eliminar';
      remove.setAttribute('aria-label', `Eliminar ${promotion.title}`);
      remove.addEventListener('click', () => void deletePromotion(promotion));
      controls.append(edit, publish, remove);
      item.append(heading, badge);
      if (!news && !simple && promotion.status === 'draft' && !promotion.is_active) {
        const visibility = document.createElement('span');
        visibility.className = 'promotion-badge';
        visibility.textContent = 'Deshabilitada';
        item.append(visibility);
      }
      if (description.textContent) item.append(description);
      item.append(schedule, controls);
      list.append(item);
    }

    updateStates();
    void syncClock();
  }

  function loadList(message = '') {
    if (!loading) listRequest = fetchList(message);
    return listRequest;
  }

  async function fetchList(message) {
    const current = revision;
    loading = true;
    reloadButton.disabled = true;
    createButton.disabled = true;
    renderList([]);
    showNotice(status, message || (products ? 'Cargando productos…' : news ? 'Cargando novedades…' : instagram ? 'Cargando publicaciones…' : 'Cargando promociones…'));
    try {
      const rows = await repository.list();
      if (current !== revision) return;
      loaded = true;
      renderList(rows);
      showNotice(status, [message, rows.length ? '' : (products ? 'Todavía no hay productos destacados.' : news ? 'Todavía no hay novedades.' : instagram ? 'Todavía no hay publicaciones.' : 'Todavía no hay promociones.')].filter(Boolean).join(' '));
    } catch {
      if (current !== revision) return;
      loaded = false;
      showNotice(status, message);
      const loadError = 'No pudimos cargar el listado. Intentá actualizarlo.';
      showNotice(error, error.hidden ? loadError : `${error.textContent} ${loadError}`);
    } finally {
      if (current === revision) {
        loading = false;
        reloadButton.disabled = false;
        createButton.disabled = false;
      }
    }
  }

  function reportResult(result) {
    showNotice(error, result.error);
    showNotice(warning, result.retainedImage
      ? 'El archivo de imagen anterior sigue disponible por su enlace público.'
      : '');
  }

  async function changeStatus(entry, nextStatus) {
    if (busy || loading) return;
    const current = revision;
    const publishing = nextStatus === 'published';
    const change = { id: entry.id, previous: entry, payload: { status: nextStatus } };
    setBusy(true);
    showNotice(error);
    showNotice(warning);
    showNotice(status, (publishing ? 'Publicando ' : 'Despublicando ') + noun + '…');

    let result;
    try {
      result = await repository.save(change, () => current === revision);
    } catch {
      change.uncertain = true;
    }
    if (current !== revision) return;
    setBusy(false);
    if (change.uncertain) {
      showNotice(error, 'No pudimos confirmar el cambio de estado. Revisá el listado antes de reintentar.');
    } else {
      reportResult(result);
    }
    const message = publishing ? 'Publicación actualizada.' : 'Publicación retirada.';
    await loadList(change.uncertain || result.error ? '' : message);
    if (current === revision && !root.hidden) {
      const action = [...list.querySelectorAll('[data-entry-status]')]
        .find((button) => button.dataset.entryStatus === entry.id);
      (action ?? createButton).focus();
    }
  }

  async function deletePromotion(promotion) {
    if (busy || !window.confirm(`¿Eliminar “${promotion.title}”? Esta acción es definitiva.`)) return;
    const current = revision;
    setBusy(true);
    showNotice(status, 'Eliminando ' + noun + '…');
    showNotice(error);
    showNotice(warning);
    const result = await repository.remove(promotion);
    if (current !== revision) return;
    setBusy(false);
    reportResult(result);
    await loadList(result.error ? '' : (products ? 'Producto eliminado.' : news ? 'Novedad eliminada.' : instagram ? 'Publicación eliminada.' : 'Promoción eliminada.'));
    if (current === revision && !root.hidden) createButton.focus();
  }

  fields.image?.addEventListener('change', async () => {
    const currentImage = ++imageRevision;
    const candidate = fields.image.files[0];
    file = null;
    validatingImage = Boolean(candidate);
    fields.image.setCustomValidity('');
    showNotice(imageError);
    updatePreview();
    if (!candidate) return;
    try {
      await validateImageFile(candidate);
      if (currentImage !== imageRevision) return;
      file = candidate;
      removeImage = false;
    } catch (failure) {
      if (currentImage !== imageRevision) return;
      const message = failure instanceof DOMException ? 'No pudimos abrir la imagen.' : failure.message;
      fields.image.setCustomValidity(message);
      showNotice(imageError, message);
    } finally {
      if (currentImage === imageRevision) {
        validatingImage = false;
        updatePreview();
      }
    }
  });

  removeImageButton?.addEventListener('click', () => {
    imageRevision++;
    validatingImage = false;
    file = null;
    removeImage = Boolean(previous?.image_path);
    fields.image.value = '';
    if (!simple) fields.image_alt.value = '';
    fields.image.setCustomValidity('');
    showNotice(imageError);
    updatePreview();
    fields.image.focus();
  });

  if (!simple) {
    fields.image_alt.addEventListener('input', () => { preview.alt = fields.image_alt.value; });
  }
  preview?.addEventListener('error', () => {
    if (!preview.hidden) showNotice(imageError, 'No pudimos mostrar la vista previa de la imagen.');
  });
  createButton.addEventListener('click', () => openEditor(null, createButton));
  find('#cancel-promotion').addEventListener('click', () => {
    const uncertain = operation?.uncertain;
    if (uncertain && !window.confirm('El guardado todavía puede completarse. ¿Cerrar y revisar el listado?')) return;
    closeEditor(true);
    if (uncertain) void loadList();
  });
  reloadButton.addEventListener('click', () => {
    showNotice(error);
    showNotice(warning);
    void loadList();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || validatingImage) return;
    const current = revision;
    if (!operation?.uncertain) {
      const input = Object.fromEntries(new FormData(form));
      try {
        const hasImage = Boolean(file || (!removeImage && previous?.image_path));
        const validate = news ? newsPayload : instagram ? instagramPayload : promotionPayload;
        const payload = products ? productPayload(input) : validate(input, previous, hasImage);
        operation ??= { id: previous?.id ?? crypto.randomUUID(), previous };
        if (operation.file !== file) {
          operation.imagePath = undefined;
          operation.uploaded = false;
        }
        Object.assign(operation, { payload, file, removeImage });
      } catch (failure) {
        showNotice(error, failure.message);
        error.scrollIntoView({ block: 'nearest' });
        return;
      }
    }

    setBusy(true);
    showNotice(error);
    showNotice(warning);
    showNotice(status, 'Guardando ' + noun + '…');
    let result;
    try {
      result = await repository.save(operation, () => current === revision);
    } catch (failure) {
      result = { error: failure.message };
    }
    if (current !== revision) return;
    setBusy(false);
    reportResult(result);
    if (!result.error || result.refresh) {
      closeEditor();
      await loadList(result.error ? '' : (products ? 'Producto guardado.' : news ? 'Novedad guardada.' : instagram ? 'Publicación guardada.' : 'Promoción guardada.'));
      if (current === revision && !root.hidden) createButton.focus();
    } else {
      if (operation.uncertain) lockPendingInputs();
      showNotice(status);
      error.scrollIntoView({ block: 'nearest' });
    }
  });

  closeEditor();
  showNotice(status);
  showNotice(error);
  showNotice(warning);

  if (!simple) {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) clearClock();
    });
    window.addEventListener('pagehide', clearClock);
  }

  return {
    setVisible(visible) {
      root.hidden = !visible;
      if (visible && !loaded && !loading && form.hidden) return loadList();
      else if (visible) void syncClock();
      else if (!simple) clearClock();
      if (visible && loading) return listRequest;
    },
    reset() {
      revision++;
      loading = false;
      loaded = false;
      listRequest = undefined;
      createButton.disabled = true;
      reloadButton.disabled = false;
      setBusy(false);
      renderList([]);
      clearClock();
      closeEditor();
      showNotice(status);
      showNotice(error);
      showNotice(warning);
      root.hidden = true;
    },
  };
}

