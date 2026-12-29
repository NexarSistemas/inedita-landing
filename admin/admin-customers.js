import { customerContact, customerNeedsAuthorization } from '../src/customer-data.js';
import { customerCsv } from './customer-csv.js';

const table = 'landing_customers';
const pageSize = 25;
const columns = [
  'id', 'first_name', 'last_name', 'email', 'phone', 'created_at', 'updated_at',
  'subscribed', 'consent_at', 'consent_source', 'consent_version', 'consent_admin_id',
  'whatsapp_subscribed', 'whatsapp_consent_at', 'whatsapp_consent_source',
  'whatsapp_consent_version', 'whatsapp_consent_admin_id', 'landing_email_contact_status',
].join(',');
const formatDate = new Intl.DateTimeFormat('es-AR', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Argentina/San_Juan',
});

export function mountCustomers(client, showNotice) {
  const find = (selector) => document.querySelector(selector);
  const container = find('#customers');
  const status = find('#customers-status');
  const error = find('#customers-error');
  const search = find('#customer-search');
  const exportButton = find('#customer-export');
  const editor = find('#customer-editor');
  const fields = find('#customer-fields');
  const editorError = find('#customer-editor-error');
  const authorization = find('#customer-express-authorization');
  const { email, phone, email_consent, whatsapp_consent, express_authorization } = editor.elements;
  const choices = () => ({
    email: email.value,
    phone: phone.value,
    email_consent: email_consent.checked,
    whatsapp_consent: whatsapp_consent.checked,
  });
  const list = find('#customer-list');
  const pages = find('#customer-pages');
  const previous = find('#customer-prev');
  const next = find('#customer-next');
  let revision = 0;
  let listRequest;
  let busy = false;
  let exporting = false;
  let editing;
  let filters = {};
  let page = 0;

  function results({ term, emailFilter, whatsappFilter }) {
    const request = client.from(table).select(columns);
    if (emailFilter) request.eq('subscribed', emailFilter);
    if (whatsappFilter) request.eq('whatsapp_subscribed', whatsappFilter);
    if (!term) return request;
    const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const digits = /^\+?[0-9 ().-]+$/.test(term) ? term.replace(/\D/g, '') : '';
    // La última línea de search_text contiene el teléfono sin formato.
    const pattern = digits ? literal + '|\n[0-9]*' + digits + '[0-9]*$' : literal;
    return request.filter('search_text', 'imatch', pattern);
  }

  function closeEditor() {
    editing = undefined;
    editor.reset();
    editor.hidden = true;
    showNotice(editorError);
  }

  function reset() {
    ++revision;
    listRequest?.abort();
    container.hidden = true;
    busy = exporting = false;
    fields.disabled = false;
    search.reset();
    filters = {};
    page = 0;
    list.replaceChildren();
    pages.hidden = true;
    exportButton.disabled = true;
    showNotice(status);
    showNotice(error);
    closeEditor();
  }

  function openEditor(row) {
    if (busy) return;
    closeEditor();
    editing = row;
    const title = find('#customer-editor-title');
    title.textContent = row ? 'Editar clienta' : 'Nueva clienta';
    for (const name of ['first_name', 'last_name', 'email', 'phone']) {
      editor.elements[name].value = row?.[name] ?? '';
    }
    email_consent.checked = Boolean(row?.subscribed);
    whatsapp_consent.checked = Boolean(row?.whatsapp_subscribed);
    syncConsentFields();
    editor.hidden = false;
    title.focus();
  }

  function renderRow(row) {
    const item = document.createElement('li');
    item.className = 'promotion-item card';
    const name = document.createElement('h3');
    name.textContent = row.first_name + ' ' + row.last_name;
    const contact = document.createElement('p');
    contact.textContent = [row.email, row.phone].filter(Boolean).join(' · ');
    const info = document.createElement('p');
    info.textContent = 'Alta: ' + formatDate.format(new Date(row.created_at));
    const actions = document.createElement('div');
    actions.className = 'promotion-actions';
    for (const [label, handler] of [['Editar', () => openEditor(row)], ['Eliminar', () => void remove(row)]]) {
      const button = document.createElement('button');
      button.className = 'button secondary';
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-label', label + ' a ' + name.textContent);
      button.addEventListener('click', handler);
      actions.append(button);
    }
    item.append(name, contact, info);
    for (const [label, active, at, source, version] of [
      ['Correo electrónico', row.subscribed, row.consent_at, row.consent_source, row.consent_version],
      ['WhatsApp', row.whatsapp_subscribed, row.whatsapp_consent_at,
        row.whatsapp_consent_source, row.whatsapp_consent_version],
    ]) {
      const consent = document.createElement('p');
      consent.textContent = label + ' · ' + (active ? 'Autorizado' : 'Sin permiso activo');
      if (at) {
        consent.textContent += ' · Última autorización: ' + formatDate.format(new Date(at))
          + ' · ' + (source === 'landing' ? 'Landing' : 'Panel') + ' · ' + version;
      }
      item.append(consent);
    }
    const emailStatus = {
      suppressed: 'Correo electrónico · Dirección suprimida para envíos',
      unsubscribed: 'Correo electrónico · Baja solicitada',
    }[row.landing_email_contact_status];
    if (emailStatus) {
      const message = document.createElement('p');
      message.textContent = emailStatus;
      item.append(message);
    }
    item.append(actions);
    return item;
  }

  async function load(message = '') {
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    list.replaceChildren();
    pages.hidden = true;
    exportButton.disabled = true;
    showNotice(error);
    showNotice(status, 'Cargando clientas…');
    try {
      const start = page * pageSize;
      const { data, error: failure } = await results(filters)
        .order('created_at', { ascending: false }).order('id')
        .range(start, start + pageSize)
        .abortSignal(AbortSignal.any([request.signal, AbortSignal.timeout(12000)]));
      if (request.signal.aborted) return;
      if (failure) throw failure;
      if (!data.length && page > 0) {
        page -= 1;
        return await load(message);
      }
      list.replaceChildren(...data.slice(0, pageSize).map(renderRow));
      previous.disabled = page === 0;
      next.disabled = data.length <= pageSize;
      pages.hidden = previous.disabled && next.disabled;
      exportButton.disabled = exporting || data.length === 0;
      showNotice(status, [message, data.length ? 'Página ' + (page + 1) + '.' : 'No se encontraron clientas.'].filter(Boolean).join(' '));
    } catch {
      if (request.signal.aborted) return;
      showNotice(status);
      showNotice(error, 'No pudimos cargar las clientas. Volvé a buscar para reintentar.');
    }
  }

  function syncConsentFields() {
    phone.required = whatsapp_consent.checked;
    const needsAuthorization = customerNeedsAuthorization(editing, choices());
    authorization.hidden = !needsAuthorization;
    express_authorization.required = needsAuthorization;
    express_authorization.checked = false;
  }

  for (const field of [email, phone, email_consent, whatsapp_consent]) {
    field.addEventListener('input', syncConsentFields);
  }

  editor.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const contact = customerContact(Object.fromEntries(new FormData(editor)));
    if (!contact) {
      showNotice(editorError, 'Revisá el nombre, el correo y el formato del teléfono.');
      return;
    }
    const preferences = choices();
    if (preferences.whatsapp_consent && !contact.phone) {
      showNotice(editorError, 'Ingresá un teléfono válido para autorizar WhatsApp.');
      return;
    }
    if (customerNeedsAuthorization(editing, preferences) && !express_authorization.checked) {
      showNotice(editorError, 'Confirmá que la clienta dio autorización expresa.');
      return;
    }
    const current = revision;
    const payload = {
      p_id: editing?.id ?? null,
      p_updated_at: editing?.updated_at ?? null,
      p_first_name: contact.first_name,
      p_last_name: contact.last_name,
      p_email: contact.email,
      p_phone: contact.phone,
      p_email_consent: preferences.email_consent,
      p_whatsapp_consent: preferences.whatsapp_consent,
      p_express_authorization: express_authorization.checked,
    };
    busy = fields.disabled = true;
    showNotice(editorError);
    try {
      const { data, error: failure } = await client.rpc('landing_save_customer', payload)
        .abortSignal(AbortSignal.timeout(12000));
      if (current !== revision) return;
      if (failure) throw failure;
      if (!data) {
        showNotice(editorError, 'La ficha cambió o ya no está disponible. Cancelá y volvé a abrirla.');
        await load();
        return;
      }
      closeEditor();
      await load('Clienta guardada.');
      if (current === revision) find('#customer-new').focus();
    } catch (failure) {
      if (current !== revision) return;
      showNotice(editorError, failure?.code === '23505'
        ? 'Ya hay una clienta registrada con ese correo.'
        : 'No pudimos confirmar el guardado. Buscá el registro antes de reintentar.');
    } finally {
      if (current === revision) busy = fields.disabled = false;
    }
  });

  async function remove(row) {
    if (busy || !window.confirm('¿Eliminar definitivamente el registro de ' + row.first_name + ' ' + row.last_name + '?')) return;
    const current = revision;
    busy = true;
    showNotice(error);
    try {
      const { data, error: failure } = await client.from(table).delete()
        .eq('id', row.id).eq('updated_at', row.updated_at)
        .select('id').maybeSingle().abortSignal(AbortSignal.timeout(12000));
      if (current !== revision) return;
      if (failure) throw failure;
      if (editing?.id === row.id) closeEditor();
      await load(data ? 'Clienta eliminada.' : 'La ficha cambió o ya no está disponible.');
      if (current === revision) find('#customer-new').focus();
    } catch {
      if (current === revision) showNotice(error, 'No pudimos confirmar la eliminación. Actualizá el listado antes de reintentar.');
    } finally {
      if (current === revision) busy = false;
    }
  }

  exportButton.addEventListener('click', async () => {
    const current = revision;
    const exportFilters = filters;
    const rows = [];
    let lastId;
    exporting = exportButton.disabled = true;
    showNotice(error);
    try {
      while (current === revision) {
        let batch = results(exportFilters).order('id').limit(250);
        if (lastId) batch = batch.gt('id', lastId);
        const { data, error: failure } = await batch.abortSignal(AbortSignal.timeout(12000));
        if (current !== revision) return;
        if (failure) throw failure;
        if (!data.length) break;
        rows.push(...data);
        lastId = data.at(-1).id;
      }
      if (current !== revision) return;
      const url = URL.createObjectURL(new Blob([customerCsv(rows)], { type: 'text/csv;charset=utf-8' }));
      const download = document.createElement('a');
      download.href = url;
      download.download = 'clientas-inedita.csv';
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (current === revision) showNotice(error, 'No pudimos exportar las clientas. Volvé a intentarlo.');
    } finally {
      if (current === revision) {
        exporting = false;
        exportButton.disabled = !list.children.length;
      }
    }
  });

  search.addEventListener('submit', (event) => {
    event.preventDefault();
    filters = {
      term: search.elements.query.value.trim(),
      emailFilter: search.elements.email_filter.value,
      whatsappFilter: search.elements.whatsapp_filter.value,
    };
    page = 0;
    void load();
  });
  previous.addEventListener('click', () => { page -= 1; void load(); });
  next.addEventListener('click', () => { page += 1; void load(); });
  find('#customer-new').addEventListener('click', () => openEditor());
  find('#customer-cancel').addEventListener('click', () => {
    closeEditor();
    find('#customer-new').focus();
  });

  return {
    reset,
    setVisible(visible) {
      if (visible && container.hidden) {
        container.hidden = false;
        void load();
      } else if (!visible && !container.hidden) {
        reset();
      }
    },
  };
}
