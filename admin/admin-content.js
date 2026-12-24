import { isGoogleMapsUrl } from '../src/channels.js';
import { withTimeout } from './promotion-data.js';

const labels = new Map([
  ['hero_title', 'Título principal'],
  ['hero_description', 'Descripción principal'],
  ['location_address', 'Dirección del local'],
  ['location_maps_url', 'Enlace de Google Maps'],
  ['location_note', 'Nota sobre el local'],
  ['shipping_note', 'Nota sobre envíos'],
]);

const actions = new Map([
  ['draft', { label: 'Guardar borrador', is_active: true }],
  ['published', { label: 'Publicar', is_active: true }],
  ['paused', { label: 'Desactivar', is_active: false }],
]);

const publicationColumns = 'content_key,value,status,is_active,updated_at';
const draftColumns = 'content_key,value,updated_at';

function rowMap(rows) {
  return new Map(rows.map((row) => [row.content_key, row]));
}

export function contentPayload(key, value, status) {
  if (!labels.has(key)) throw new Error('Este campo de contenido no está permitido.');
  if (!actions.has(status)) throw new Error('Elegí una acción válida.');
  const text = value.trim();
  if (key === 'location_maps_url' && !isGoogleMapsUrl(text)) {
    throw new Error('Ingresá un enlace HTTPS de Google Maps. Para ocultar el botón, desactivá la publicación.');
  }
  if (!text || [...text].length > 2000) throw new Error('Ingresá un texto de hasta 2000 caracteres.');
  return { value: text, status, is_active: actions.get(status).is_active };
}

export function mountContent(client, showNotice) {
  return mountContentFields(client, showNotice, 'site-content', labels, createTextEditor);
}

function createTextEditor(key, label) {
  const container = document.createElement('div');
  container.className = 'content-field';
  const name = document.createElement('label');
  name.htmlFor = 'content-' + key;
  name.textContent = label;
  const maps = key === 'location_maps_url';
  const input = document.createElement(maps ? 'input' : 'textarea');
  if (maps) input.type = 'url';
  else input.rows = 3;
  input.id = name.htmlFor;
  input.required = true;
  input.maxLength = 2000;
  container.append(name, input);
  return {
    element: container,
    set(value) { input.value = value ?? ''; },
    read(action) { return contentPayload(key, input.value, action).value; },
  };
}

export function mountContentFields(client, showNotice, id, fieldsByKey, createEditor) {
  const root = document.getElementById(id);
  const list = root.querySelector('#' + id + '-list');
  const reload = root.querySelector('#reload-' + id);
  const status = root.querySelector('#' + id + '-status');
  const error = root.querySelector('#' + id + '-error');
  const editors = [];
  let revision = 0;
  let loaded = false;
  let loading = false;
  let pending = 0;

  function clearEditors() {
    for (const editor of editors) editor.dispose?.();
    editors.length = 0;
    list.replaceChildren();
  }

  function renderField(key, label, draft, publication) {
    const form = document.createElement('form');
    form.method = 'post';
    form.className = 'promotion-item card';
    const fields = document.createElement('fieldset');
    const editor = createEditor(key, label);
    editor.set(draft?.value ?? publication?.value);
    editors.push(editor);
    const state = document.createElement('p');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    feedback.hidden = true;
    const buttons = document.createElement('div');
    buttons.className = 'promotion-actions';
    const buttonsByAction = new Map();
    for (const [action, details] of actions) {
      const button = document.createElement('button');
      button.type = 'submit';
      button.value = action;
      button.className = action === 'published' ? 'button' : 'button secondary';
      button.textContent = details.label;
      if (action === 'paused') button.formNoValidate = true;
      buttonsByAction.set(action, button);
      buttons.append(button);
    }
    function updateState() {
      const published = publication?.status === 'published' && publication.is_active;
      const deactivated = publication && publication.status !== 'draft' && !published;
      const states = [];
      if (published) states.push('Publicado');
      if (deactivated) states.push('Desactivado');
      if (draft || publication?.status === 'draft') states.push('Borrador');
      state.textContent = states.join(' · ') || 'Sin guardar';
      buttonsByAction.get('paused').disabled = !published;
    }
    updateState();
    fields.append(editor.element, state, buttons);
    form.append(fields, feedback);
    list.append(form);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (fields.disabled) return;
      const action = event.submitter?.value;
      if (!actions.has(action)) return;
      const current = revision;
      fields.disabled = true;
      pending++;
      reload.disabled = true;
      showNotice(feedback, 'Guardando…');
      try {
        let value = null;
        try {
          if (action !== 'paused') value = await editor.read(action, () => current === revision);
        } catch (failure) {
          if (current === revision) showNotice(feedback, failure.message);
          return;
        }
        if (current !== revision) return;
        const { data, error: failure } = await withTimeout(client.rpc('landing_write_site_content', {
          field_key: key,
          field_value: value,
          action,
          expected_draft: draft?.updated_at ?? null,
          expected_publication: publication?.updated_at ?? null,
        }));
        if (current !== revision) return;
        if (failure?.code === '40001') {
          showNotice(feedback, 'El contenido cambió. Actualizalo antes de volver a guardar.');
          return;
        }
        if (failure || !data) throw failure;
        ({ draft, publication } = data);
        if (action !== 'paused') editor.set(draft?.value ?? publication?.value);
        updateState();
        showNotice(feedback, {
          draft: 'Borrador guardado.', published: 'Contenido publicado.', paused: 'Publicación desactivada.',
        }[action]);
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
      const keys = [...fieldsByKey.keys()];
      const [publications, drafts] = await Promise.all([
        withTimeout(client.from('landing_site_content').select(publicationColumns).in('content_key', keys)),
        withTimeout(client.from('landing_site_content_drafts').select(draftColumns).in('content_key', keys)),
      ]);
      if (current !== revision) return;
      if (publications.error || drafts.error) throw publications.error ?? drafts.error;
      const publicationsByKey = rowMap(publications.data);
      const draftsByKey = rowMap(drafts.data);
      clearEditors();
      for (const [key, label] of fieldsByKey) {
        renderField(key, label, draftsByKey.get(key), publicationsByKey.get(key));
      }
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
      clearEditors();
      showNotice(status);
      showNotice(error);
      root.hidden = true;
    },
  };
}
