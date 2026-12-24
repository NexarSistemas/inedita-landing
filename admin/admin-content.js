import { withTimeout } from './promotion-data.js';

const labels = new Map([
  ['hero_title', 'Título principal'],
  ['hero_description', 'Descripción principal'],
  ['location_address', 'Dirección del local'],
  ['location_note', 'Nota sobre el local'],
  ['shipping_note', 'Nota sobre envíos'],
]);

const actions = new Map([
  ['draft', { label: 'Guardar borrador', state: 'Borrador', is_active: true }],
  ['published', { label: 'Publicar', state: 'Publicado', is_active: true }],
  ['paused', { label: 'Desactivar', state: 'Desactivado', is_active: false }],
]);

const columns = 'content_key,value,status,is_active,updated_at';

export function contentPayload(key, value, status) {
  if (!labels.has(key)) throw new Error('Este campo de contenido no está permitido.');
  if (!actions.has(status)) throw new Error('Elegí una acción válida.');
  const text = value.trim();
  if (!text || [...text].length > 2000) throw new Error('Ingresá un texto de hasta 2000 caracteres.');
  return { value: text, status, is_active: actions.get(status).is_active };
}

export function mountContent(client, showNotice) {
  const root = document.querySelector('#site-content');
  const list = root.querySelector('#site-content-list');
  const reload = root.querySelector('#reload-site-content');
  const status = root.querySelector('#site-content-status');
  const error = root.querySelector('#site-content-error');
  const table = () => client.from('landing_site_content');
  let revision = 0;
  let loaded = false;
  let loading = false;
  let pending = 0;

  function renderField(key, label, row) {
    const form = document.createElement('form');
    form.method = 'post';
    form.className = 'promotion-item card';
    const fields = document.createElement('fieldset');
    const name = document.createElement('label');
    name.htmlFor = 'content-' + key;
    name.textContent = label;
    const input = document.createElement('textarea');
    input.id = name.htmlFor;
    input.value = row?.value ?? '';
    input.rows = 3;
    input.required = true;
    input.maxLength = 2000;
    const state = document.createElement('p');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    feedback.hidden = true;
    const buttons = document.createElement('div');
    buttons.className = 'promotion-actions';
    function updateState() {
      state.textContent = row
        ? (row.is_active ? actions.get(row.status).state : 'Desactivado')
        : 'Sin guardar';
    }
    updateState();
    for (const [action, details] of actions) {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = action;
      button.className = action === 'published' ? 'button' : 'button secondary';
      button.textContent = details.label;
      buttons.append(button);
    }
    fields.append(name, input, state, buttons);
    form.append(fields, feedback);
    list.append(form);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (fields.disabled) return;
      let payload;
      try {
        payload = contentPayload(key, input.value, event.submitter?.value);
      } catch (failure) {
        showNotice(feedback, failure.message);
        return;
      }

      const current = revision;
      fields.disabled = true;
      pending++;
      reload.disabled = true;
      showNotice(feedback, 'Guardando…');
      try {
        const query = row
          ? table().update(payload).eq('content_key', key).eq('updated_at', row.updated_at)
          : table().insert({ content_key: key, ...payload });
        const { data, error: failure } = await withTimeout(query.select(columns));
        if (current !== revision) return;
        if (failure && failure.code !== '23505') throw failure;
        if (data?.length !== 1) {
          showNotice(feedback, 'El texto cambió. Actualizá el contenido antes de volver a guardar.');
          return;
        }
        [row] = data;
        input.value = row.value;
        updateState();
        showNotice(feedback, 'Cambios guardados.');
      } catch {
        if (current === revision) {
          showNotice(feedback, 'No pudimos confirmar el guardado. Revisá tus permisos y actualizá el contenido antes de reintentar.');
        }
      } finally {
        if (current === revision) {
          fields.disabled = false;
          reload.disabled = --pending > 0;
        }
      }
    });
  }

  async function load() {
    if (loading || pending) return;
    const current = revision;
    loading = true;
    reload.disabled = true;
    list.inert = true;
    showNotice(status, 'Cargando contenido…');
    showNotice(error);
    try {
      const { data, error: failure } = await withTimeout(table().select(columns).in('content_key', [...labels.keys()]));
      if (current !== revision) return;
      if (failure) throw failure;
      const rows = new Map(data.map((row) => [row.content_key, row]));
      list.replaceChildren();
      for (const [key, label] of labels) renderField(key, label, rows.get(key));
      loaded = true;
    } catch {
      if (current === revision) showNotice(error, 'No pudimos cargar el contenido. Intentá actualizarlo.');
    } finally {
      if (current === revision) {
        loading = false;
        reload.disabled = false;
        list.inert = false;
        showNotice(status);
      }
    }
  }

  reload.addEventListener('click', () => void load());
  return {
    setVisible(visible) {
      root.hidden = !visible;
      if (visible && !loaded) void load();
    },
    reset() {
      revision++;
      loading = false;
      loaded = false;
      pending = 0;
      reload.disabled = false;
      list.replaceChildren();
      showNotice(status);
      showNotice(error);
      root.hidden = true;
    },
  };
}
