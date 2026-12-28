import {
  campaignMessage, campaignPageSize, campaignPayload, campaignRepository, sameWhatsAppDestination,
  whatsappChat, whatsappMessage, whatsappNumber,
} from './campaign-data.js';
import { promotionRepository, validateImageFile } from './promotion-data.js';

const textFields = ['title', 'description', 'body', 'coupon', 'link_url', 'cta_label', 'cta_url', 'image_alt'];
const date = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/San_Juan',
});

function button(label, action) {
  const element = document.createElement('button');
  element.className = 'button secondary';
  element.type = 'button';
  element.textContent = label;
  element.addEventListener('click', action);
  return element;
}

function previewImage(image, url, alt) {
  image.hidden = !url;
  if (url) image.src = url;
  else image.removeAttribute('src');
  image.alt = alt;
}

function option(label, value = '') {
  return new Option(label, value);
}

export function mountCampaigns(client, showNotice) {
  const find = (name) => document.querySelector('#campaign-' + name);
  const root = document.querySelector('#campaigns');
  const browser = find('browser');
  const status = find('status');
  const error = find('error');
  const form = find('form');
  const fields = form.elements;
  const fieldset = find('fields');
  const save = find('save');
  const close = find('close');
  const filter = find('list-status');
  const list = find('list');
  const pages = find('pages');
  const prev = find('prev');
  const next = find('next');
  const promotion = find('promotion');
  const importPromotion = find('import');
  const clearImage = find('clear-image');
  const contact = find('contact');
  const search = find('search');
  const results = find('results');
  const lookup = find('lookup');
  const picked = find('picked');
  const submitSearch = find('search-submit');
  let matches = [];
  const consent = find('consent');
  const waActions = find('wa-actions');
  const copy = find('copy');
  const download = find('download');
  const open = find('open');
  const waMessage = find('wa-message');
  const repository = campaignRepository(client);
  const promotions = promotionRepository(client);

  let page = 0;
  let listVersion = 0;
  let generation = 0;
  let selectionVersion = 0;
  let imageVersion = 0;
  let busy = false;
  let validatingImage = false;
  let preparing = false;
  let previous;
  let retryOperation;
  let source;
  let imagePath;
  let file;
  let objectUrl;
  let selected;
  let sources = new Map();

  function readFields() {
    const result = Object.fromEntries(textFields.map((name) => [name, fields[name].value]));
    return {
      ...result, email_enabled: fields.email_enabled.checked, whatsapp_enabled: fields.whatsapp_enabled.checked,
      status: fields.status.value,
    };
  }

  function updateActions() {
    const available = !busy && !preparing && !retryOperation && !validatingImage &&
      fields.whatsapp_enabled.checked && Boolean(whatsappNumber(selected));
    waActions.hidden = !fields.whatsapp_enabled.checked;
    copy.disabled = open.disabled = !available || !waMessage.value;
    download.disabled = !available || !(file || imagePath);
  }

  function renderPreview() {
    const draft = readFields();
    const message = campaignMessage(draft);
    const url = objectUrl || repository.imageUrl(imagePath);
    clearImage.hidden = !url;
    find('email-preview').hidden = !draft.email_enabled;
    find('wa-preview').hidden = !draft.whatsapp_enabled;
    contact.hidden = !draft.email_enabled && !draft.whatsapp_enabled;

    const content = document.createDocumentFragment();
    message.parts.forEach((text, index) => {
      const part = document.createElement(index === 0 && draft.title.trim() ? 'h4' : 'p');
      part.textContent = text;
      content.append(part);
    });
    if (url) {
      const image = document.createElement('img');
      image.className = 'promotion-preview';
      previewImage(image, url, draft.image_alt);
      content.prepend(image);
    }
    function previewLink(label, href, cta = false) {
      const link = document.createElement('a');
      link.textContent = label;
      link.href = href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      if (cta) link.className = 'button secondary';
      content.append(link);
    }
    if (message.link) previewLink(message.link, message.link);
    if (message.cta && message.label) previewLink(message.label, message.cta, true);
    find('email-message').replaceChildren(content);
    waMessage.value = whatsappMessage(message);
    previewImage(find('wa-image'), url, draft.image_alt);
    renderConsent();
  }

  function renderConsent() {
    const messages = [];
    if (selected && fields.email_enabled.checked) {
      messages.push(selected.subscribed ? 'Correo autorizado.' : 'Correo sin autorización vigente.');
    }
    if (selected && fields.whatsapp_enabled.checked) {
      messages.push(selected.whatsapp_subscribed
        ? (whatsappNumber(selected) ? 'WhatsApp autorizado para ' + selected.phone + '.'
          : 'Ingresá en Clientas un número con prefijo internacional explícito (por ejemplo, +54).')
        : 'WhatsApp sin autorización vigente.');
    }
    consent.textContent = messages.join(' ');
    picked.hidden = !selected;
    lookup.hidden = Boolean(selected);
    if (selected) find('picked-details').replaceChildren(customerDetails(selected));
    updateActions();
  }

  function setBusy(value) {
    busy = value;
    fieldset.disabled = value || Boolean(retryOperation);
    save.disabled = value || validatingImage;
    close.disabled = value;
    updateActions();
  }

  function setImage(nextFile = null, nextPath = null) {
    ++imageVersion;
    validatingImage = false;
    save.disabled = busy;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    file = nextFile;
    imagePath = nextPath;
    objectUrl = file ? URL.createObjectURL(file) : null;
    if (!file) fields.image.value = '';
  }

  function clearContact() {
    ++selectionVersion;
    selected = undefined;
    preparing = false;
    search.reset();
    submitSearch.disabled = false;
    matches = [];
    results.replaceChildren();
    consent.textContent = '';
  }

  function leaveEditor() {
    ++generation;
    retryOperation = previous = source = undefined;
    sources = new Map();
    clearContact();
    setImage();
    form.reset();
    find('email-message').replaceChildren();
    waMessage.value = '';
    previewImage(find('wa-image'), '', '');
    form.hidden = contact.hidden = true;
    browser.hidden = false;
    setBusy(false);
  }

  function renderRow(row) {
    const item = document.createElement('li');
    item.className = 'promotion-item card';
    const title = document.createElement('h3');
    title.textContent = row.title;
    const detail = document.createElement('p');
    const channels = [row.email_enabled && 'Correo', row.whatsapp_enabled && 'WhatsApp'].filter(Boolean);
    detail.textContent = channels.join(' y ') + ' · Actualizada el ' + date.format(new Date(row.updated_at));
    const actions = document.createElement('div');
    actions.className = 'promotion-actions';
    actions.append(button('Editar', () => void edit(row)), button('Eliminar', () => void remove(row)));
    item.append(title, detail, actions);
    return item;
  }

  async function load(message = '') {
    const request = ++listVersion;
    list.replaceChildren();
    pages.hidden = true;
    showNotice(status, 'Cargando campañas…');
    try {
      const rows = await repository.list(filter.value, page);
      if (request !== listVersion) return;
      if (!rows.length && page > 0) {
        page -= 1;
        return await load(message);
      }
      list.replaceChildren(...rows.slice(0, campaignPageSize).map(renderRow));
      prev.disabled = page === 0;
      next.disabled = rows.length <= campaignPageSize;
      pages.hidden = prev.disabled && next.disabled;
      showNotice(status, [message, !rows.length && 'No hay campañas en este listado.'].filter(Boolean).join(' '));
    } catch {
      if (request !== listVersion) return;
      showNotice(status);
      showNotice(error, 'No pudimos leer las campañas. Volvé a abrir la sección para reintentar.');
    }
  }

  async function edit(row) {
    if (busy || !form.hidden) return;
    const current = ++generation;
    previous = row;
    source = row?.source_promotion_id;
    setImage(null, row?.image_path);
    for (const name of textFields) fields[name].value = row?.[name] ?? '';
    fields.email_enabled.checked = row?.email_enabled ?? true;
    fields.whatsapp_enabled.checked = row?.whatsapp_enabled ?? false;
    fields.status.value = row?.status ?? 'draft';
    browser.hidden = true;
    form.hidden = false;
    showNotice(status);
    showNotice(error);
    const heading = find('editor-title');
    heading.textContent = row ? 'Editar campaña' : 'Nueva campaña';
    heading.focus();
    promotion.replaceChildren(option('Cargando promociones…'));
    promotion.disabled = importPromotion.disabled = true;
    renderPreview();

    try {
      const rows = await promotions.list();
      if (current !== generation) return;
      sources = new Map(rows.map((entry) => [entry.id, entry]));
      promotion.replaceChildren(option('Elegí una promoción'), ...rows.map((entry) => option(entry.title, entry.id)));
      promotion.value = sources.has(source) ? source : '';
      promotion.disabled = false;
      importPromotion.disabled = !promotion.value;
    } catch {
      if (current !== generation) return;
      promotion.replaceChildren(option('Promociones no disponibles'));
    }
  }

  async function remove(row) {
    if (busy || !window.confirm('¿Eliminar definitivamente la campaña «' + row.title + '»?')) return;
    busy = true;
    browser.inert = true;
    const current = generation;
    showNotice(error);
    try {
      const result = await repository.remove(row);
      if (current !== generation) return;
      if (result.error) showNotice(error, result.error);
      await load(result.error ? '' : 'Campaña eliminada.');
    } finally {
      if (current === generation) busy = browser.inert = false;
    }
  }

  promotion.addEventListener('change', () => { importPromotion.disabled = !promotion.value; });
  importPromotion.addEventListener('click', () => {
    const entry = sources.get(promotion.value);
    if (!entry) return;
    source = entry.id;
    fields.title.value = entry.title;
    fields.description.value = entry.description;
    fields.image_alt.value = entry.image_alt ?? '';
    setImage(null, entry.image_path);
    renderPreview();
  });
  clearImage.addEventListener('click', () => {
    setImage();
    fields.image_alt.value = '';
    renderPreview();
  });
  form.addEventListener('input', (event) => {
    if (event.target === fields.email_enabled || event.target === fields.whatsapp_enabled) {
      if (selected && !eligible(selected)) selected = undefined;
      renderMatches();
    }
    renderPreview();
  });

  fields.image.addEventListener('change', async () => {
    const candidate = fields.image.files[0];
    if (!candidate) return;
    const current = ++imageVersion;
    validatingImage = save.disabled = true;
    updateActions();
    showNotice(error);
    try {
      await validateImageFile(candidate);
      if (current !== imageVersion) return;
      setImage(candidate, imagePath);
      renderPreview();
    } catch {
      if (current !== imageVersion) return;
      fields.image.value = '';
      showNotice(error, 'Elegí una imagen JPG, PNG o WebP válida de hasta 5 MiB.');
    } finally {
      if (current === imageVersion) {
        validatingImage = save.disabled = false;
        updateActions();
      }
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy || validatingImage) return;
    showNotice(error);
    let operation = retryOperation;
    if (!operation) {
      try {
        const payload = campaignPayload(readFields(), {
          promotionId: source, imagePath, hasImage: Boolean(file || imagePath),
        });
        operation = { id: previous?.id ?? crypto.randomUUID(), previous, payload, file };
      } catch (failure) {
        showNotice(error, failure.message);
        return;
      }
    }
    const current = generation;
    setBusy(true);
    const isCurrent = () => current === generation;
    try {
      const result = await repository.save(operation, isCurrent);
      if (!isCurrent()) return;
      retryOperation = result.error && (operation.uncertain || operation.imagePath) && !result.refresh ? operation : undefined;
      if (result.refresh) {
        leaveEditor();
        await load();
        if (!root.hidden && form.hidden) showNotice(error, result.error);
      } else if (result.error) {
        showNotice(error, result.error);
      } else {
        filter.value = operation.payload.status;
        page = 0;
        leaveEditor();
        await load('Campaña guardada.');
      }
    } catch {
      if (isCurrent()) showNotice(error, 'No pudimos guardar la campaña. Revisá el listado antes de reintentar.');
    } finally {
      if (isCurrent()) setBusy(false);
    }
  });

  find('new').addEventListener('click', () => void edit());
  close.addEventListener('click', () => {
    leaveEditor();
    showNotice(error);
    void load();
    find('new').focus();
  });
  filter.addEventListener('change', () => {
    page = 0;
    showNotice(error);
    void load();
  });
  prev.addEventListener('click', () => { page -= 1; void load(); });
  next.addEventListener('click', () => { page += 1; void load(); });

  function eligible(row) {
    return row && ((fields.email_enabled.checked && row.subscribed) ||
      (fields.whatsapp_enabled.checked && whatsappNumber(row)));
  }

  function customerDetails(row) {
    const details = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = row.first_name + ' ' + row.last_name;
    const destinations = document.createElement('div');
    destinations.textContent = [row.email, row.phone].filter(Boolean).join(' · ');
    const badges = document.createElement('div');
    badges.className = 'campaign-badges';
    for (const [channel, allowed] of [['Correo', row.subscribed], ['WhatsApp', row.whatsapp_subscribed]]) {
      const badge = document.createElement('small');
      badge.className = allowed ? 'campaign-granted' : '';
      badge.textContent = channel + (allowed ? ' autorizado' : ' sin permiso');
      badges.append(badge);
    }
    details.append(name, destinations, badges);
    return details;
  }

  function renderMatches() {
    results.replaceChildren(...matches.map((row) => {
      const item = document.createElement('li');
      item.className = 'campaign-recipient';
      const select = button('Seleccionar', () => void choose(row));
      select.setAttribute('aria-label', 'Seleccionar a ' + row.first_name + ' ' + row.last_name);
      select.disabled = !eligible(row);
      item.append(customerDetails(row), select);
      return item;
    }));
  }

  async function choose(row) {
    const request = ++selectionVersion;
    consent.textContent = 'Verificando permisos…';
    try {
      const current = await repository.customer(row.id);
      if (request !== selectionVersion) return;
      const verified = current && { ...row, ...current };
      if (!eligible(verified)) {
        consent.textContent = 'La clienta ya no tiene autorización utilizable para los canales elegidos.';
        return;
      }
      selected = verified;
      renderConsent();
      find('change').focus();
    } catch {
      if (request === selectionVersion) consent.textContent = 'No pudimos comprobar el permiso. Volvé a seleccionar la clienta.';
    }
  }

  find('change').addEventListener('click', () => {
    ++selectionVersion;
    selected = undefined;
    renderConsent();
    search.elements.term.focus();
  });

  search.addEventListener('submit', async (event) => {
    event.preventDefault();
    const term = search.elements.term.value.trim();
    if (!term) return;
    const request = ++selectionVersion;
    submitSearch.disabled = true;
    matches = [];
    renderMatches();
    consent.textContent = 'Buscando…';
    try {
      const rows = await repository.searchCustomers(term);
      if (request !== selectionVersion) return;
      matches = rows;
      renderMatches();
      consent.textContent = !rows.length ? 'Sin resultados.' :
        rows.length === 25 ? 'Hasta 25 resultados. Acotá la búsqueda si hace falta.' : '';
    } catch {
      if (request === selectionVersion) consent.textContent = 'No se pudo buscar. Reintentá.';
    } finally {
      if (request === selectionVersion) submitSearch.disabled = false;
    }
  });

  async function prepare(action) {
    if (action.disabled) return;
    const popup = action === open ? window.open('about:blank', '_blank') : null;
    if (action === open && !popup) {
      consent.textContent = 'Permití ventanas emergentes para abrir la conversación.';
      return;
    }
    if (popup) popup.opener = null;
    const version = generation;
    const selection = selectionVersion;
    const image = imageVersion;
    const before = selected;
    const message = waMessage.value;
    const blob = file;
    const url = repository.imageUrl(imagePath);
    const active = () => generation === version && selectionVersion === selection &&
      imageVersion === image && fields.whatsapp_enabled.checked && waMessage.value === message;
    let opened = false;
    preparing = true;
    updateActions();
    try {
      const current = await repository.customer(before.id);
      if (!active()) return;
      if (!sameWhatsAppDestination(before, current)) {
        matches = current
          ? matches.map((row) => row.id === current.id ? { ...row, ...current } : row)
          : matches.filter((row) => row.id !== before.id);
        selected = undefined;
        renderMatches();
        renderConsent();
        consent.textContent = 'El permiso o el teléfono cambió. Volvé a seleccionar la clienta antes de continuar.';
        return;
      }
      if (action === open) {
        popup.location.replace(whatsappChat(current, message));
        opened = true;
        consent.textContent = 'Revisá el chat en WhatsApp y confirmá allí el envío.';
        return;
      }
      if (action === copy) {
        try {
          await navigator.clipboard.writeText(message);
          if (active()) consent.textContent = 'Mensaje copiado.';
        } catch {
          if (!active()) return;
          waMessage.focus();
          waMessage.select();
          consent.textContent = 'Copiá el texto seleccionado con el comando de tu dispositivo.';
        }
        return;
      }
      const response = blob ? null : await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (response && !response.ok) throw new Error('Imagen no disponible');
      const imageBlob = blob ?? await response.blob();
      if (!active()) return;
      const object = URL.createObjectURL(imageBlob);
      const link = document.createElement('a');
      link.href = object;
      link.download = blob?.name || url.split('/').at(-1);
      link.click();
      setTimeout(() => URL.revokeObjectURL(object), 30000);
      consent.textContent = 'Imagen preparada para adjuntar en WhatsApp.';
    } catch {
      if (active()) consent.textContent = 'No pudimos preparar la acción. Comprobá la conexión y reintentá.';
    } finally {
      if (popup && !opened) popup.close();
      if (generation === version) {
        preparing = false;
        updateActions();
      }
    }
  }

  for (const action of [copy, download, open]) {
    action.addEventListener('click', () => void prepare(action));
  }

  function reset() {
    ++listVersion;
    leaveEditor();
    root.hidden = true;
    browser.inert = false;
    filter.value = 'draft';
    page = 0;
    list.replaceChildren();
    showNotice(status);
    showNotice(error);
  }

  return {
    reset,
    setVisible(visible) {
      if (!visible && !root.hidden) reset();
      if (!visible || !root.hidden) return;
      root.hidden = false;
      void load();
    },
  };
}
