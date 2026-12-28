const columns = [
  ['Nombre', 'first_name'],
  ['Apellido', 'last_name'],
  ['Correo electrónico', 'email'],
  ['Teléfono', 'phone'],
  ['Fecha de registro', 'created_at'],
  ['Suscripción', 'subscribed'],
  ['Fecha de consentimiento', 'consent_at'],
  ['Origen del consentimiento', 'consent_source'],
  ['Versión del consentimiento', 'consent_version'],
];

function quote(value) {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function customerCsv(rows) {
  const header = columns.map(([label]) => quote(label)).join(',');
  const records = rows.map((row) => columns.map(([, key]) => {
    const value = key === 'subscribed' ? (row.subscribed ? 'Sí' : 'No') : row[key];
    return quote(value);
  }).join(','));
  return '\uFEFF' + [header, ...records].join('\r\n') + '\r\n';
}
