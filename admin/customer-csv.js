const columns = [
  ['Nombre', 'first_name'],
  ['Apellido', 'last_name'],
  ['Correo electrónico', 'email'],
  ['Teléfono', 'phone'],
  ['Fecha de registro', 'created_at'],
  ['Correo autorizado', 'subscribed'],
  ['Fecha de consentimiento por correo', 'consent_at'],
  ['Origen del consentimiento por correo', 'consent_source'],
  ['Versión del consentimiento por correo', 'consent_version'],
  ['Administradora del consentimiento por correo', 'consent_admin_id'],
  ['WhatsApp autorizado', 'whatsapp_subscribed'],
  ['Fecha de consentimiento por WhatsApp', 'whatsapp_consent_at'],
  ['Origen del consentimiento por WhatsApp', 'whatsapp_consent_source'],
  ['Versión del consentimiento por WhatsApp', 'whatsapp_consent_version'],
  ['Administradora del consentimiento por WhatsApp', 'whatsapp_consent_admin_id'],
];

function quote(value) {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function customerCsv(rows) {
  const header = columns.map(([label]) => quote(label)).join(',');
  const records = rows.map((row) => columns.map(([, key]) => {
    const value = ['subscribed', 'whatsapp_subscribed'].includes(key) ? (row[key] ? 'Sí' : 'No') : row[key];
    return quote(value);
  }).join(','));
  return '\uFEFF' + [header, ...records].join('\r\n') + '\r\n';
}
