import { isLandingImagePath } from '../src/image-path.js';
import { imageEntryRepository, withTimeout } from './promotion-data.js';

const table = 'landing_campaigns';
const emailDeliveries = 'landing_campaign_email_deliveries';
const deliveryColumns = 'customer_id,email,attempt_id,status,reason,resend_id,updated_at,provider_event,provider_event_at,unsubscribed_at';
const contentColumns = [
  'title', 'description', 'body', 'coupon', 'link_url', 'cta_label', 'cta_url',
  'email_enabled', 'whatsapp_enabled', 'campaign_type', 'source_promotion_id', 'image_path', 'image_alt',
];
const columns = ['id', ...contentColumns, 'status', 'updated_at'].join(',');
export const campaignPageSize = 25;
export const campaignTypes = new Map([
  ['first_purchase', ['Primera compra', 'Para invitar a las clientas a realizar su primera compra.']],
  ['loyalty', ['Fidelización', 'Para agradecer a las clientas y fomentar nuevas compras.']],
  ['special_promotion', ['Promoción especial', 'Para comunicar una novedad, un beneficio puntual o una acción de temporada.']],
]);

function httpsLink(value) {
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s\u0000-\u001f\u007f\\]*)?$/u.test(value)) return null;
  try {
    return new URL(value).hostname ? value : null;
  } catch {
    return null;
  }
}

export function campaignPayload(fields, { promotionId = null, imagePath = null, hasImage = false } = {}) {
  const text = (name, limit) => {
    const value = fields[name].trim();
    if ([...value].length > limit) throw new Error('Revisá la longitud de los campos.');
    return value;
  };
  const title = text('title', 160);
  const link = text('link_url', 2048);
  const ctaLabel = text('cta_label', 80);
  const cta = text('cta_url', 2048);
  const { email_enabled, whatsapp_enabled, status } = fields;
  const campaignType = fields.campaign_type || null;

  if (!title) throw new Error('Ingresá un título.');
  if (!email_enabled && !whatsapp_enabled) throw new Error('Elegí al menos un canal.');
  if (!['draft', 'archived'].includes(status)) throw new Error('Elegí un estado válido.');
  if (campaignType !== null && !campaignTypes.has(campaignType)) throw new Error('Elegí un tipo de campaña válido.');
  if ((link && !httpsLink(link)) || (cta && !httpsLink(cta))) throw new Error('Ingresá enlaces HTTPS válidos.');
  if (Boolean(ctaLabel) !== Boolean(cta)) throw new Error('Ingresá el texto de acción y el destino del botón.');
  if (imagePath && !['campaigns', 'promotions'].some((directory) => isLandingImagePath(imagePath, directory))) {
    throw new Error('La ruta de la imagen no es válida.');
  }

  return {
    title, description: text('description', 2000), body: text('body', 4000), coupon: text('coupon', 80),
    link_url: link || null, cta_label: ctaLabel || null, cta_url: cta || null,
    campaign_type: campaignType,
    email_enabled, whatsapp_enabled, status, source_promotion_id: promotionId, image_path: imagePath,
    image_alt: hasImage ? text('image_alt', 250) || null : null,
  };
}

export function duplicateCampaign(row) {
  return {
    id: crypto.randomUUID(),
    payload: { ...Object.fromEntries(contentColumns.map((name) => [name, row[name] ?? null])), status: 'draft' },
  };
}

export function campaignMessage(fields) {
  const parts = [fields.title, fields.description, fields.body, fields.coupon && 'Cupón: ' + fields.coupon];
  return {
    parts: parts.map((value) => value?.trim()).filter(Boolean),
    link: httpsLink(fields.link_url?.trim() ?? ''),
    cta: httpsLink(fields.cta_url?.trim() ?? ''),
    label: fields.cta_label?.trim(),
  };
}

export function whatsappMessage({ parts, link, cta, label }) {
  return [...parts, link, cta && label && label + ': ' + cta].filter(Boolean).join('\n\n');
}

export function whatsappNumber(customer) {
  const phone = customer?.phone ?? '';
  if (customer?.whatsapp_subscribed !== true || !/^\+[0-9 ().-]+$/u.test(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  return /^[1-9][0-9]{7,14}$/u.test(digits) ? digits : null;
}

export function whatsappChat(customer, message) {
  const number = whatsappNumber(customer);
  return number && message.trim() ? 'https://wa.me/' + number + '?text=' + encodeURIComponent(message) : null;
}

export function sameWhatsAppDestination(previous, current) {
  const number = whatsappNumber(previous);
  return Boolean(number && previous.id === current?.id && number === whatsappNumber(current));
}

export function campaignRepository(client) {
  const repository = imageEntryRepository(client, table, columns, 'campaigns', 'la campaña');
  const images = client.storage.from('landing-images');

  async function read(query) {
    const { data, error } = await withTimeout(query);
    if (error) throw error;
    return data;
  }

  return {
    save: repository.save,
    remove: repository.remove,
    list(status, page, type = '') {
      const offset = page * campaignPageSize;
      let query = client.from(table).select(columns).eq('status', status);
      if (type === 'unclassified') query = query.is('campaign_type', null);
      else if (campaignTypes.has(type)) query = query.eq('campaign_type', type);
      return read(query.order('updated_at', { ascending: false }).order('id').range(offset, offset + campaignPageSize));
    },
    async count(status) {
      const { count, error } = await withTimeout(client.from(table)
        .select('id', { count: 'exact', head: true }).eq('status', status));
      if (error || count == null) throw error ?? new Error('Conteo no disponible');
      return count;
    },
    imageUrl(path) {
      return isLandingImagePath(path, 'promotions') ? images.getPublicUrl(path).data.publicUrl : repository.imageUrl(path);
    },
    async searchCustomers(term) {
      const literal = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const digits = /^\+?[0-9 ().-]+$/u.test(term) ? term.replace(/\D/g, '') : '';
      const pattern = digits ? literal + '|\n[0-9]*' + digits + '[0-9]*$' : literal;
      return read(client.from('landing_customers').select('id,first_name,last_name,email,phone,subscribed,whatsapp_subscribed,landing_email_contact_status')
        .filter('search_text', 'imatch', pattern).order('first_name').order('last_name').order('id').limit(25));
    },
    customer(id) {
      return read(client.from('landing_customers')
        .select('id,email,subscribed,whatsapp_subscribed,phone,landing_email_contact_status').eq('id', id).maybeSingle());
    },
    emailDelivery(campaignId, customerId) {
      return read(client.from(emailDeliveries).select(deliveryColumns)
        .eq('campaign_id', campaignId).eq('customer_id', customerId).maybeSingle());
    },
    emailHistory(campaignId, page) {
      const offset = page * campaignPageSize;
      return read(client.from(emailDeliveries).select(deliveryColumns).eq('campaign_id', campaignId)
        .order('created_at', { ascending: false }).order('customer_id').range(offset, offset + campaignPageSize));
    },
    async sendEmail(body) {
      const { data, error } = await client.functions.invoke('send-campaign-email', {
        body, signal: AbortSignal.timeout(16000),
      });
      if (!error) return data;
      if (error.context instanceof Response) {
        const result = await error.context.json().catch(() => null);
        if (result?.code) return result;
      }
      throw error;
    },
  };
}
