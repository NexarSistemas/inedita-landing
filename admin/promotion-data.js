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

export function promotionStatus(promotion, now = Date.now()) {
  if (promotion.status === 'draft') return 'Borrador';
  if (promotion.status === 'paused' || !promotion.is_active) return 'Pausada';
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

export function promotionPayload(fields, previous, hasImage) {
  const title = fields.title.trim();
  const description = fields.description.trim();
  const imageAlt = hasImage ? fields.image_alt.trim() : '';
  const count = (value) => [...value].length;
  if (!title || count(title) > 160) throw new Error('Ingresá un título de hasta 160 caracteres.');
  if (!description || count(description) > 2000) throw new Error('Ingresá una descripción de hasta 2000 caracteres.');
  if (count(imageAlt) > 250) throw new Error('El texto alternativo admite hasta 250 caracteres.');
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
    is_active: fields.status === 'published' ? true : (previous?.is_active ?? true),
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

const columns = 'id,title,description,status,is_active,starts_at,ends_at,sort_order,image_path,image_alt,updated_at';
export const withTimeout = (query) => query.abortSignal(AbortSignal.timeout(12000));

export function promotionRepository(client) {
  return imageEntryRepository(client, 'landing_promotions', columns, 'promotions', 'la promoción');
}

export function imageEntryRepository(client, tableName, columns, directory, entryName) {
  const table = () => client.from(tableName);
  const images = client.storage.from('landing-images');

  async function removeUnused(path) {
    if (!path) return false;
    // Los productos antiguos pueden referenciar imágenes ajenas a este flujo.
    if (directory === 'products' && !/^products\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/.test(path)) return false;
    try {
      const references = await Promise.all([
        withTimeout(client.from('landing_promotions').select('id').eq('image_path', path).limit(1)),
        withTimeout(client.from('landing_featured_products').select('id').eq('image_path', path).limit(1)),
      ]);
      if (references.some(({ error, data }) => error || !data)) return true;
      if (references.some(({ data }) => data.length)) return false;
      const { error } = await images.remove([path]);
      return Boolean(error);
    } catch {
      return true;
    }
  }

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
      return images.getPublicUrl(path).data.publicUrl;
    },

    async save(previous, payload, file, removeImage, isCurrent) {
      let uploadedPath;
      if (file) {
        const extension = await validateImage(file);
        if (!isCurrent()) return {};
        const path = `${directory}/${crypto.randomUUID()}.${extension}`;
        try {
          const { error } = await images.upload(path, file, { contentType: file.type, upsert: false });
          if (error) throw error;
        } catch {
          throw new Error('No pudimos confirmar la carga de la imagen. No se guardaron los cambios.');
        }
        uploadedPath = path;
        payload = { ...payload, image_path: path };
      } else if (removeImage) {
        payload = { ...payload, image_path: null };
      }

      if (!isCurrent()) return {};
      let result;
      try {
        const query = previous
          ? table().update(payload).eq('id', previous.id).eq('updated_at', previous.updated_at)
          : table().insert(payload);
        result = await withTimeout(query.select('id'));
      } catch {
        // Conservar el objeto si el servidor pudo haber guardado la referencia.
      }

      if (!isCurrent()) return {};
      const confirmed = result && !result.error && result.data?.length === 1;
      if (!confirmed) {
        const noMatch = !result?.error && result?.data?.length === 0;
        const rejected = result?.error?.code &&
          result.status >= 400 && result.status < 500 && result.status !== 408;
        if (!noMatch && !rejected) {
          return { refresh: true, error: 'No pudimos confirmar el guardado. Revisá el listado antes de volver a guardar.' };
        }
        const cleanupFailed = await removeUnused(uploadedPath);
        return {
          refresh: noMatch,
          cleanupFailed,
          error: noMatch
            ? 'El registro cambió o ya no está disponible. Volvé a abrirlo para editar.'
            : `No pudimos guardar ${entryName}. Revisá los datos y tus permisos.`,
        };
      }

      return {
        cleanupFailed: (uploadedPath || removeImage) ? await removeUnused(previous?.image_path) : false,
      };
    },

    async remove(promotion, isCurrent) {
      let result;
      try {
        result = await withTimeout(table().delete().eq('id', promotion.id)
          .eq('updated_at', promotion.updated_at).select('id'));
      } catch {
        // Sin una respuesta confirmada, la imagen puede seguir en uso.
      }
      if (result?.error || result?.data?.length !== 1) {
        return { refresh: true, error: 'No pudimos confirmar la eliminación. Revisá el listado y tus permisos.' };
      }
      return { cleanupFailed: isCurrent() && await removeUnused(promotion.image_path) };
    },
  };
}
