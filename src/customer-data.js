export function customerContact(input) {
  if (!input || typeof input !== 'object') return null;
  const clean = (name) => typeof input[name] === 'string' ? input[name].trim() : '';
  const first_name = clean('first_name');
  const last_name = clean('last_name');
  const email = clean('email').toLowerCase();
  const phone = clean('phone') || null;
  const hasControls = (value) => /[\u0000-\u001f\u007f]/u.test(value);

  if ([first_name, last_name].some((name) => !name || name.length > 80 || hasControls(name))) return null;
  if (email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) return null;
  if (input.phone != null && typeof input.phone !== 'string') return null;
  if (phone && (!/^\+?[0-9 ().-]{7,30}$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, '')))) return null;
  return { first_name, last_name, email, phone };
}

export function customerNeedsAuthorization(row, { email, phone, email_consent, whatsapp_consent }) {
  const digits = (value) => (value ?? '').replace(/\D/g, '');
  return (email_consent && (!row?.subscribed || row.email !== email.trim().toLowerCase()))
    || (whatsapp_consent && (!row?.whatsapp_subscribed || digits(row.phone) !== digits(phone)));
}
