import { isLandingImagePath } from '../src/image-path.js';

const zone = 'America/Argentina/San_Juan';
const localDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const readableDate = new Intl.DateTimeFormat('es-AR', {
  timeZone: zone, dateStyle: 'short', timeStyle: 'short',
});
const imageTypes = new Map([
  ['image/jpeg', { extension: 'jpg', signature: [0xff, 0xd8, 0xff] }],
  ['image/png', { extension: 'png', signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  ['image/webp', { extension: 'webp', signature: [0x52, 0x49, 0x46, 0x46] }],
]);

export function formatDate(timestamp) {
  return timestamp ? readableDate.format(new Date(timestamp)) : 'Sin fecha';
}

function localDateTime(timestamp) {
  return localDate.format(new Date(timestamp)).replace(' ', 'T');
}

export function dateInputValue(timestamp) {
  return timestamp ? localDateTime(timestamp).slice(0, 16) : '';
}

export function parseDateInput(value, previous) {
  if (!value) return null;
  if (value === dateInputValue(previous)) return previous;
  const nominal = Date.parse(value + ':00Z');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !Number.isFinite(nominal)) {
    throw new Error('Ingresá una fecha y hora válidas.');
  }
  // Tomar ambos offsets en la zona permite detectar horas saltadas o repetidas.
  const matches = new Set();
  for (const sample of [nominal - 86400000, nominal + 86400000]) {
    const offset = Date.parse(localDateTime(sample) + 'Z') - sample;
    const candidate = nominal - offset;
    if (dateInputValue(candidate) === value) matches.add(candidate);
  }
  if (matches.size !== 1) {
    throw new Error('Elegí una hora válida y sin ambigüedad para San Juan.');
  }
  return new Date([...matches][0]).toISOString();
}

export function promotionStatus(promotion, now) {
  if (promotion.status === 'draft') return 'Borrador';
  if (!promotion.is_active) return 'Deshabilitada';
  if (promotion.status === 'paused') return 'Pausada';
  if (promotion.ends_at && Date.parse(promotion.ends_at) <= now) return 'Vencida';
  if (promotion.starts_at && Date.parse(promotion.starts_at) > now) return 'Programada';
  return 'Vigente';
}

export async function validateImage(file) {
  const type = imageTypes.get(file.type);
  if (!type) throw new Error('Elegí una imagen JPG, PNG o WebP.');
  if (file.size > 5 * 1024 * 1024) throw new Error('La imagen debe pesar como máximo 5 MiB.');
  const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const matches = (signature, offset = 0) => signature.every((byte, index) => bytes[index + offset] === byte);
  if (!matches(type.signature) || (type.extension === 'webp' && !matches([0x57, 0x45, 0x42, 0x50], 8))) {
    throw new Error('El contenido del archivo no corresponde al formato indicado.');
  }
  return type.extension;
}

export async function validateImageFile(file) {
  const extension = await validateImage(file);
  const bitmap = await createImageBitmap(file);
  bitmap.close();
  return extension;
}

export function promotionPayload(fields, previous, hasImage) {
  const title = fields.title.trim();
  const description = fields.description.trim();
  const imageAlt = hasImage ? fields.image_alt.trim() : '';
  const count = (value) => [...value].length;
  if (!title || count(title) > 160) throw new Error('Ingresá un título de hasta 160 caracteres.');
  if (!description || count(description) > 2000) throw new Error('Ingresá una descripción de hasta 2000 caracteres.');
  if (count(imageAlt) > 250) throw new Error('El texto alternativo admite hasta 250 caracteres.');
  if (!['draft', 'published', 'paused'].includes(fields.status)) throw new Error('Elegí un estado válido.');
  const order = parseOrder(fields.sort_order);
  const startsAt = parseDateInput(fields.starts_at, previous?.starts_at);
  const endsAt = parseDateInput(fields.ends_at, previous?.ends_at);
  if (startsAt && endsAt &&
      (startsAt !== previous?.starts_at || endsAt !== previous?.ends_at) &&
      Date.parse(endsAt) <= Date.parse(startsAt)) {
    throw new Error('El vencimiento debe ser posterior al inicio.');
  }
  return {
    title, description, status: fields.status,
    is_active: fields.is_active === 'on',
    starts_at: startsAt, ends_at: endsAt, sort_order: order, image_alt: imageAlt || null,
  };
}

export function parseOrder(value) {
  const order = Number(value);
  if (!value.trim() || !Number.isInteger(order) || order < 0 || order > 2147483647) {
    throw new Error('El orden debe ser un número entero entre 0 y 2147483647.');
  }
  return order;
}

const mutationTimeout = 12000;

async function confirmUpload(images, path, file) {
  let timer;
  try {
    const { error } = await Promise.race([
      images.upload(path, file, { contentType: file.type, upsert: false }),
      new Promise((_, reject) => { timer = setTimeout(reject, mutationTimeout); }),
    ]);
    if (!error) return true;
  } catch {
    // La respuesta puede perderse después de que Storage haya creado el objeto.
  } finally {
    clearTimeout(timer);
  }

  try {
    const { data, error } = await images.download(path, {}, {
      cache: 'no-store', signal: AbortSignal.timeout(mutationTimeout),
    });
    if (error || data?.size !== file.size) return false;
    const [uploaded, expected] = await Promise.all([data.arrayBuffer(), file.arrayBuffer()]);
    const expectedBytes = new Uint8Array(expected);
    return new Uint8Array(uploaded).every((byte, index) => byte === expectedBytes[index]);
  } catch {
    return false;
  }
}

export async function uploadLandingImage(images, directory, operation, isCurrent) {
  if (!operation.imagePath) {
    const extension = await validateImage(operation.file);
    operation.imagePath = `${directory}/${crypto.randomUUID()}.${extension}`;
  }
  if (!isCurrent()) return false;
  if (!operation.uploaded) {
    operation.uploaded = await confirmUpload(images, operation.imagePath, operation.file);
  }
  return operation.uploaded;
}

function matchesPayload(row, payload) {
  // PostgREST puede devolver el mismo timestamptz con otro offset o formato.
  const subMillisecond = (date) => (date.match(/\.(\d+)/)?.[1] ?? '').padEnd(6, '0').slice(3);
  return Object.entries(payload).every(([key, value]) => {
    const actual = row[key];
    if (actual === value) return true;
    return (key === 'starts_at' || key === 'ends_at') &&
      typeof actual === 'string' && typeof value === 'string' &&
      Date.parse(actual) === Date.parse(value) && subMillisecond(actual) === subMillisecond(value);
  });
}

const columns = 'id,title,description,status,is_active,starts_at,ends_at,sort_order,image_path,image_alt,updated_at';
export const withTimeout = (query) => query.abortSignal(AbortSignal.timeout(mutationTimeout));

export function promotionRepository(client) {
  return imageEntryRepository(client, 'landing_promotions', columns, 'promotions', 'la promoción');
}

export function imageEntryRepository(client, tableName, columns, directory, entryName) {
  const table = () => client.from(tableName);
  const images = client.storage.from('landing-images');

  return {
    async list() {
      const rows = [];
      const pageSize = 100;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await withTimeout(table().select(columns)
          .order('sort_order').order('id').range(offset, offset + pageSize - 1));
        if (error) throw error;
        rows.push(...data);
        if (data.length < pageSize) return rows;
      }
    },

    imageUrl(path) {
      return isLandingImagePath(path, directory) ? images.getPublicUrl(path).data.publicUrl : null;
    },

    async save(operation, isCurrent) {
      const { id, previous, file, removeImage } = operation;
      let { payload } = operation;
      if (file) {
        if (!await uploadLandingImage(images, directory, operation, isCurrent)) {
          if (!isCurrent()) return {};
          return { error: 'No pudimos confirmar la carga. Volvé a guardar para reintentar la misma imagen.' };
        }
        payload = { ...payload, image_path: operation.imagePath };
      } else if (removeImage) {
        payload = { ...payload, image_path: null };
      }

      if (!isCurrent()) return {};
      let result;
      try {
        const query = previous
          ? table().update(payload).eq('id', id).eq('updated_at', previous.updated_at)
          : table().insert({ ...payload, id });
        result = await withTimeout(query.select('id'));
      } catch {
        // La escritura puede haberse confirmado aunque falte la respuesta.
      }

      if (!isCurrent()) return {};
      const saved = { retainedImage: Boolean(previous?.image_path && (file || removeImage)) };
      if (!result?.error && result?.data?.[0]?.id === id) return saved;

      let observed;
      try {
        observed = await withTimeout(table().select(columns).eq('id', id).maybeSingle());
      } catch {
        // Reintentar con la misma clave y, para ediciones, el mismo updated_at.
      }
      if (!isCurrent()) return {};
      if (observed && !observed.error) {
        if (observed.data && matchesPayload(observed.data, payload)) return saved;
        if ((!previous && observed.data) ||
            (previous && observed.data?.updated_at !== previous.updated_at)) {
          return { refresh: true, error: 'El registro cambió o ya no está disponible. Revisá el listado.' };
        }
      }

      const rejected = result?.error?.code && result.status >= 400 && result.status < 500 &&
        result.status !== 408 && result.error.code !== '23505';
      if (rejected && !operation.uncertain) {
        return { error: `No pudimos guardar ${entryName}. Revisá los datos y tus permisos.` };
      }
      operation.uncertain = true;
      return { error: 'No pudimos confirmar el guardado. Volvé a guardar para reintentar la misma operación.' };
    },

    async remove(entry) {
      try {
        const { data, error } = await withTimeout(table().delete().eq('id', entry.id)
          .eq('updated_at', entry.updated_at).select('id'));
        if (!error && data?.length === 1) return { retainedImage: Boolean(entry.image_path) };
      } catch {
        // Una revisión perdida se comprueba en el listado.
      }
      return { refresh: true, error: 'No pudimos confirmar la eliminación. Revisá el listado y tus permisos.' };
    },
  };
}
