import { renderCampaignEmail } from '../src/campaign-email.js';
import {
  campaignMessage, campaignPageSize, campaignPayload, campaignRepository, campaignTypes,
  duplicateCampaign, sameWhatsAppDestination, whatsappChat, whatsappMessage, whatsappNumber,
} from './campaign-data.js';
import { promotionRepository, validateImageFile } from './promotion-data.js';

const textFields = ['title', 'description', 'body', 'coupon', 'link_url', 'cta_label', 'cta_url', 'image_alt'];
const date = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/San_Juan',
});
const emailStatuses = {
  pending: 'Pendiente de confirmación. Revisá Resend antes de continuar.',
  accepted: 'Aceptado por Resend.',
  retryable: 'Correo no enviado. Podés reintentar tras revisar el motivo.',
  rejected: 'Correo rechazado por Resend.',
  uncertain: 'Envío sin confirmación. Revisá Resend antes de continuar.',
};
const providerStatuses = {
  'email.delivered': 'Entregado.',
  'email.bounced': 'Rebotado (definitivo).',
  'email.bounced_temporary': 'Rebotado (temporal o sin clasificación definitiva).',
  'email.complained': 'Suprimido por queja.',
  'email.suppressed': 'Suprimido por Resend.',
  'email.failed': 'Falló la entrega.',
  'email.delivery_delayed': 'Entrega demorada.',
};
const emailErrors = {
  campaign_changed: 'La campaña cambió. Volvé a abrir el borrador guardado.',
  not_subscribed: 'La destinataria ya no tiene autorización vigente por correo.',
  email_changed: 'El correo cambió. Volvé a seleccionar la ficha.',
  duplicate_attempt: 'La campaña ya tiene un intento para esta ficha o dirección. Revisá el historial.',
  suppressed: 'La dirección está suprimida para envíos de correo.',
  unsubscribe_unconfigured: 'La baja automática de correo todavía no está configurada.',
  resend_unconfigured: 'El envío por correo todavía no está configurado.',
  unauthenticated: 'La sesión venció. Volvé a iniciar sesión.',
  forbidden: 'Se requiere una cuenta administrativa activa.',
};

function emailOutcome(row) {
  return [providerStatuses[row.provider_event] ?? emailStatuses[row.status],
    row.unsubscribed_at && 'Baja solicitada el ' + date.format(new Date(row.unsubscribed_at)) + '.', emailErrors[row.reason] ??
    (/^resend_\d+$/.test(row.reason) ? 'Resend HTTP ' + row.reason.slice(7) + '.' : ''),
  row.resend_id && 'ID de Resend ' + row.resend_id + '.'].filter(Boolean).join(' ');
}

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
  const filter = find('list-type');
  const tabs = { draft: find('draft'), archived: find('archived') };
  const tabNames = Object.keys(tabs);
  const empty = find('empty');
  const retry = find('retry');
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
  const emailPreview = find('email-preview');
  const emailFrame = find('email-frame');
  const desktopPreview = find('email-desktop');
  const mobilePreview = find('email-mobile');
  const emailActions = find('email-actions');
  const sendEmail = find('send-email');
  const emailResult = find('email-result');
  const emailHistory = find('email-history');
  const historyStatus = find('email-history-status');
  const historyList = find('email-history-list');
  const historyPrev = find('email-history-prev');
  const historyNext = find('email-history-next');
  const repository = campaignRepository(client);
  const promotions = promotionRepository(client);

  for (const [value, [label]] of campaignTypes) {
    filter.add(option(label, value), filter.options[filter.options.length - 1]);
    fields.campaign_type.add(option(label, value));
  }

  let tab = 'draft';
  let page = 0;
  let listVersion = 0;
  let generation = 0;
  let selectionVersion = 0;
  let imageVersion = 0;
  let busy = false;
  let validatingImage = false;
  let preparing = false;
  let previous;
  let readOnly = false;
  let retryOperation;
  let pendingListSave;
  let source;
  let imagePath;
  let file;
  let objectUrl;
  let draftImageUrl;
  let previewTimer;
  let selected;
  let sources = new Map();
  let savedFields;
  let emailDelivery;
  let historyPage = 0;
  let historyVersion = 0;

  function readFields() {
    const result = Object.fromEntries(textFields.map((name) => [name, fields[name].value]));
    return {
      ...result, email_enabled: fields.email_enabled.checked, whatsapp_enabled: fields.whatsapp_enabled.checked,
      status: fields.status.value, campaign_type: fields.campaign_type.value,
    };
  }

  function emailAllowed(row) {
    return row?.subscribed && row.landing_email_contact_status !== 'suppressed';
  }

  function emailPermission(row) {
    if (row.landing_email_contact_status === 'suppressed') return 'Correo suprimido';
    if (row.landing_email_contact_status === 'unsubscribed') return 'Baja solicitada';
    return row.subscribed ? 'Correo autorizado' : 'Correo sin autorización vigente';
  }

  function updateActions() {
    const available = !busy && !preparing && !retryOperation && !validatingImage &&
      fields.whatsapp_enabled.checked && Boolean(whatsappNumber(selected));
    waActions.hidden = !fields.whatsapp_enabled.checked;
    copy.disabled = open.disabled = !available || !waMessage.value;
    download.disabled = !available || !(file || imagePath);
    emailActions.hidden = !fields.email_enabled.checked || !emailAllowed(selected) || readOnly;
    const clean = previous?.status === 'draft' && !file && imagePath === (previous.image_path ?? null) &&
      source === previous.source_promotion_id && JSON.stringify(readFields()) === savedFields;
    const canRetry = emailDelivery?.status === 'retryable' && emailDelivery.email === selected?.email;
    sendEmail.disabled = busy || !clean || !previous?.email_enabled || preparing || validatingImage ||
      Boolean(retryOperation) || Boolean(emailDelivery && !canRetry);
    sendEmail.textContent = canRetry ? 'Reintentar envío' : 'Enviar correo';
    sendEmail.title = clean ? '' : 'Guardá los cambios y volvé a abrir el borrador.';
  }

  function renderPreview() {
    const draft = readFields();
    const message = campaignMessage(draft);
    const url = objectUrl || repository.imageUrl(imagePath);
    clearImage.hidden = readOnly || !url;
    emailPreview.hidden = !draft.email_enabled;
    find('wa-preview').hidden = !draft.whatsapp_enabled;
    contact.hidden = readOnly || (!draft.email_enabled && !draft.whatsapp_enabled);
    find('type-help').textContent = campaignTypes.get(draft.campaign_type)?.[1] ??
      'El tipo organiza las campañas y es independiente de los permisos y cupones.';

    clearTimeout(previewTimer);
    if (draft.email_enabled) {
      previewTimer = setTimeout(() => {
        const content = Object.fromEntries(textFields.map((name) => [name, draft[name].trim()]));
        content.title ||= 'Título de la campaña';
        const { html } = renderCampaignEmail(content, {
          imageUrl: draftImageUrl ?? (file ? null : url), preview: true,
        });
        if (emailFrame.srcdoc !== html) emailFrame.srcdoc = html;
      }, 150);
    } else {
      emailFrame.removeAttribute('srcdoc');
    }
    waMessage.value = whatsappMessage(message);
    previewImage(find('wa-image'), url, draft.image_alt);
    renderConsent();
  }

  function renderConsent() {
    const messages = [];
    if (selected && fields.email_enabled.checked) {
      messages.push(emailPermission(selected) + '.');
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
    fieldset.disabled = readOnly || value || Boolean(retryOperation);
    save.disabled = value || validatingImage;
    close.disabled = value;
    contact.inert = value;
    updateActions();
  }

  function setImage(nextFile = null, nextPath = null) {
    ++imageVersion;
    validatingImage = false;
    save.disabled = busy;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    draftImageUrl = null;
    file = nextFile;
    imagePath = nextPath;
    objectUrl = file ? URL.createObjectURL(file) : null;
    if (!file) fields.image.value = '';
  }

  function clearContact() {
    ++selectionVersion;
    selected = undefined;
    emailDelivery = undefined;
    emailResult.textContent = '';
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
    readOnly = false;
    ++historyVersion;
    emailHistory.open = false;
    emailHistory.hidden = true;
    historyList.replaceChildren();
    historyStatus.textContent = '';
    sources = new Map();
    clearContact();
    setImage();
    form.reset();
    clearTimeout(previewTimer);
    emailFrame.removeAttribute('srcdoc');
    waMessage.value = '';
    previewImage(find('wa-image'), '', '');
    form.hidden = contact.hidden = true;
    browser.hidden = false;
    setBusy(false);
  }

  function renderRow(row) {
    const item = document.createElement('li');
    item.className = 'promotion-item card campaign-item';
    const summary = document.createElement('div');
    summary.className = 'campaign-summary';
    const imageUrl = repository.imageUrl(row.image_path);
    if (imageUrl) {
      const image = document.createElement('img');
      image.className = 'entry-thumbnail';
      image.loading = 'lazy';
      previewImage(image, imageUrl, row.image_alt ?? '');
      summary.append(image);
    }
    const body = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = row.title;
    const labels = document.createElement('div');
    labels.className = 'campaign-badges';
    const archived = row.status === 'archived';
    for (const label of [campaignTypes.get(row.campaign_type)?.[0] ?? 'Sin clasificar', archived ? 'Archivada' : 'Borrador']) {
      const badge = document.createElement('span');
      badge.className = 'promotion-badge';
      badge.textContent = label;
      labels.append(badge);
    }
    const detail = document.createElement('p');
    const channels = [row.email_enabled && 'Correo', row.whatsapp_enabled && 'WhatsApp'].filter(Boolean);
    const modified = document.createElement('time');
    modified.dateTime = row.updated_at;
    modified.textContent = date.format(new Date(row.updated_at));
    detail.append(channels.join(' y '), ' · Actualizada el ', modified);
    body.append(title, labels, detail);
    summary.append(body);
    const actions = document.createElement('div');
    actions.className = 'promotion-actions campaign-row-actions';
    actions.append(
      button(archived ? 'Ver campaña' : 'Editar', () => void edit(row, archived)),
      button(archived ? 'Duplicar como borrador' : 'Duplicar', () => {
        void saveFromList(duplicateCampaign(row), 'Campaña duplicada como borrador.');
      }),
      button(archived ? 'Restaurar como borrador' : 'Archivar', () => {
        const status = archived ? 'draft' : 'archived';
        void saveFromList({ id: row.id, previous: row, payload: { status } },
          archived ? 'Campaña restaurada como borrador.' : 'Campaña archivada.');
      }),
      button('Eliminar', () => void remove(row)),
    );
    item.append(summary, actions);
    return item;
  }

  function setTab(value) {
    tab = value;
    page = 0;
    for (const name of tabNames) {
      tabs[name].setAttribute('aria-selected', String(name === tab));
      tabs[name].tabIndex = name === tab ? 0 : -1;
    }
    find('list-panel').setAttribute('aria-labelledby', tabs[tab].id);
  }

  async function load(message = '') {
    const request = ++listVersion;
    list.replaceChildren();
    empty.hidden = pages.hidden = true;
    showNotice(status, 'Cargando campañas…');
    try {
      const [rows, ...counts] = await Promise.all([
        repository.list(tab, page, filter.value),
        ...tabNames.map((name) => repository.count(name).catch(() => null)),
      ]);
      if (request !== listVersion) return;
      tabNames.forEach((name, index) => { find(name + '-count').textContent = counts[index] ?? ''; });
      if (!rows.length && page > 0) {
        page -= 1;
        return await load(message);
      }
      list.replaceChildren(...rows.slice(0, campaignPageSize).map(renderRow));
      prev.disabled = page === 0;
      next.disabled = rows.length <= campaignPageSize;
      pages.hidden = prev.disabled && next.disabled;
      const collection = tab === 'draft' ? 'campañas en borradores' : 'campañas en el historial';
      empty.textContent = 'No hay ' + collection + (filter.value ? ' para el tipo seleccionado.' : '.');
      empty.hidden = rows.length > 0;
      showNotice(status, message);
    } catch {
      if (request !== listVersion) return;
      showNotice(status);
      showNotice(error, 'No pudimos leer las campañas. Volvé a abrir la sección para reintentar.');
    }
  }

  async function edit(row, view = false) {
    if (busy || pendingListSave || !form.hidden) return;
    const current = ++generation;
    previous = row;
    readOnly = view;
    source = row?.source_promotion_id;
    setImage(null, row?.image_path);
    for (const name of textFields) fields[name].value = row?.[name] ?? '';
    fields.email_enabled.checked = row?.email_enabled ?? true;
    fields.whatsapp_enabled.checked = row?.whatsapp_enabled ?? false;
    fields.status.value = row?.status ?? 'draft';
    fields.campaign_type.value = row?.campaign_type ?? '';
    fields.campaign_type.required = !row || Boolean(row.campaign_type);
    fields.campaign_type.options[0].textContent = !row ? 'Elegí un tipo' : 'Sin clasificar';
    savedFields = JSON.stringify(readFields());
    emailHistory.hidden = !row;
    historyPage = 0;
    browser.hidden = true;
    form.hidden = false;
    save.hidden = readOnly;
    setBusy(false);
    showNotice(status);
    showNotice(error);
    const heading = find('editor-title');
    heading.textContent = view ? 'Campaña archivada' : row ? 'Editar campaña' : 'Nueva campaña';
    heading.focus();
    promotion.replaceChildren(option('Cargando promociones…'));
    promotion.disabled = importPromotion.disabled = true;
    find('promotion-actions').hidden = find('promotion-label').hidden = view;
    find('save-title').textContent = view ? 'Vistas previas' : 'Guardado y vistas previas';
    renderPreview();
    if (view) return;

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

  async function mutateList(action, message) {
    if (busy) return;
    busy = true;
    browser.inert = true;
    retry.disabled = true;
    const current = generation;
    showNotice(error);
    try {
      const result = await action(() => current === generation);
      if (current !== generation) return;
      retry.hidden = !pendingListSave;
      await load(result.error ? '' : message);
      if (current !== generation) return;
      if (result.error) showNotice(error, result.error);
    } catch {
      if (current === generation) showNotice(error, 'No pudimos confirmar la operación. Revisá el listado y reintentá.');
    } finally {
      if (current === generation) {
        busy = retry.disabled = false;
        browser.inert = Boolean(pendingListSave);
        (pendingListSave ? retry : tabs[tab]).focus();
      }
    }
  }

  async function saveFromList(operation, message) {
    await mutateList(async (isCurrent) => {
      const result = await repository.save(operation, isCurrent);
      if (isCurrent()) {
        pendingListSave = result.error && operation.uncertain && !result.refresh ? { operation, message } : undefined;
        if (pendingListSave) result.error = 'No pudimos confirmar el cambio. Reintentá la misma operación.';
      }
      return result;
    }, message);
  }

  async function remove(row) {
    if (busy || !window.confirm('¿Eliminar definitivamente la campaña «' + row.title + '»?')) return;
    await mutateList(() => repository.remove(row), 'Campaña eliminada.');
  }

  retry.addEventListener('click', () => {
    if (pendingListSave) void saveFromList(pendingListSave.operation, pendingListSave.message);
  });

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
  function setPreviewSize(mobile) {
    desktopPreview.setAttribute('aria-pressed', String(!mobile));
    mobilePreview.setAttribute('aria-pressed', String(mobile));
    emailFrame.classList.toggle('campaign-email-frame-mobile', mobile);
  }

  desktopPreview.addEventListener('click', () => setPreviewSize(false));
  mobilePreview.addEventListener('click', () => setPreviewSize(true));
  clearImage.addEventListener('click', () => {
    setImage();
    fields.image_alt.value = '';
    renderPreview();
  });
  form.addEventListener('input', (event) => {
    if (event.target === fields.email_enabled || event.target === fields.whatsapp_enabled) {
      if (selected && !eligible(selected)) {
        selected = emailDelivery = undefined;
        emailResult.textContent = '';
      }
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
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        if (file !== candidate) return;
        draftImageUrl = reader.result;
        renderPreview();
      });
      reader.readAsDataURL(candidate);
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
    if (readOnly || busy || validatingImage) return;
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
        setTab(operation.payload.status);
        const savedType = operation.payload.campaign_type ?? 'unclassified';
        if (filter.value && filter.value !== savedType) filter.value = '';
        leaveEditor();
        tabs[tab].focus();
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
    const hadCampaign = Boolean(previous);
    leaveEditor();
    showNotice(error);
    void load();
    (hadCampaign ? tabs[tab] : find('new')).focus();
  });
  for (const [index, name] of tabNames.entries()) {
    const activate = (value) => {
      if (value === tab) return;
      setTab(value);
      showNotice(error);
      void load();
    };
    tabs[name].addEventListener('click', () => activate(name));
    tabs[name].addEventListener('keydown', (event) => {
      const target = {
        ArrowLeft: tabNames.at(index - 1), ArrowRight: tabNames[(index + 1) % tabNames.length],
        Home: tabNames[0], End: tabNames.at(-1),
      }[event.key];
      if (!target) return;
      event.preventDefault();
      activate(target);
      tabs[target].focus();
    });
  }
  filter.addEventListener('change', () => {
    page = 0;
    showNotice(error);
    void load();
  });
  prev.addEventListener('click', () => { page -= 1; void load(); });
  next.addEventListener('click', () => { page += 1; void load(); });

  function eligible(row) {
    return row && ((fields.email_enabled.checked && emailAllowed(row)) ||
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
    for (const [channel, allowed] of [['Correo', emailAllowed(row)], ['WhatsApp', row.whatsapp_subscribed]]) {
      const badge = document.createElement('small');
      badge.className = allowed ? 'campaign-granted' : '';
      badge.textContent = channel === 'Correo' ? emailPermission(row) : channel + (allowed ? ' autorizado' : ' sin permiso');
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
      emailDelivery = undefined;
      emailResult.textContent = '';
      renderConsent();
      find('change').focus();
      if (previous && verified.subscribed) {
        const delivery = await repository.emailDelivery(previous.id, verified.id).catch(() => null);
        if (request !== selectionVersion || selected !== verified || busy) return;
        emailDelivery = delivery;
        if (delivery) emailResult.textContent = emailOutcome(delivery);
        updateActions();
      }
    } catch {
      if (request === selectionVersion) consent.textContent = 'No pudimos comprobar el permiso. Volvé a seleccionar la clienta.';
    }
  }

  find('change').addEventListener('click', () => {
    ++selectionVersion;
    selected = undefined;
    emailDelivery = undefined;
    emailResult.textContent = '';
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

  async function loadEmailHistory() {
    if (!previous || !emailHistory.open) return;
    const request = ++historyVersion;
    historyStatus.textContent = 'Cargando envíos…';
    historyPrev.hidden = historyNext.hidden = true;
    historyList.replaceChildren();
    try {
      const rows = await repository.emailHistory(previous.id, historyPage);
      if (request !== historyVersion) return;
      historyList.replaceChildren(...rows.slice(0, campaignPageSize).map((row) => {
        const item = document.createElement('li');
        item.textContent = date.format(new Date(row.provider_event_at ?? row.updated_at)) + ' · ' + row.email + ' · ' + emailOutcome(row) +
          (['pending', 'uncertain'].includes(row.status) ? ' Intento ' + row.attempt_id + '.' : '');
        return item;
      }));
      historyStatus.textContent = rows.length ? '' : 'Todavía no hay intentos de correo.';
      historyPrev.hidden = historyPage === 0;
      historyNext.hidden = rows.length <= campaignPageSize;
    } catch {
      if (request === historyVersion) historyStatus.textContent = 'No pudimos consultar el historial. Volvé a abrirlo para reintentar.';
    }
  }

  emailHistory.addEventListener('toggle', () => void loadEmailHistory());
  historyPrev.addEventListener('click', () => { historyPage -= 1; void loadEmailHistory(); });
  historyNext.addEventListener('click', () => { historyPage += 1; void loadEmailHistory(); });
  sendEmail.addEventListener('click', async () => {
    if (sendEmail.disabled || emailActions.hidden || !selected) return;
    if (!window.confirm('¿Enviar «' + previous.title + '» por correo a ' + selected.email + '?')) return;
    const current = generation;
    const payload = {
      campaignId: previous.id, campaignUpdatedAt: previous.updated_at,
      customerId: selected.id, expectedEmail: selected.email,
      retryAttemptId: emailDelivery?.status === 'retryable' ? emailDelivery.attempt_id : null,
    };
    setBusy(true);
    emailResult.textContent = 'Solicitando envío…';
    try {
      const result = await repository.sendEmail(payload);
      if (current !== generation) return;
      if (result.status) {
        emailDelivery = { ...result, email: payload.expectedEmail };
        emailResult.textContent = emailOutcome(emailDelivery);
      } else {
        emailResult.textContent = emailErrors[result.code] ?? 'No pudimos confirmar el envío. Revisá el historial.';
      }
    } catch {
      if (current === generation) emailResult.textContent = 'No pudimos confirmar el envío. Revisá el historial.';
    } finally {
      if (current === generation) {
        setBusy(false);
        void loadEmailHistory();
      }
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
        selected = emailDelivery = undefined;
        emailResult.textContent = '';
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
    pendingListSave = undefined;
    retry.hidden = true;
    for (const name of tabNames) find(name + '-count').textContent = '';
    filter.value = '';
    setTab('draft');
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
