const site = 'https://ineditasanjuan.com.ar/';
const identity = site + 'assets/identidad/encabezados/escritorio/';
const instagram = 'https://www.instagram.com/ineditasanjuan/';
const nexar = 'https://nexarsistemas.com.ar/';
const footer = 'Podés dejar de recibir los correos de INÉDITA desde este enlace:';
const unsubscribeHelp = 'Si el enlace venció, respondé a este mensaje para solicitar la baja.';

const paper = '#f8f5ef';
const linen = '#eee8df';
const ink = '#241e1a';
const cocoa = '#69483b';
const muted = '#675b52';
const line = '#d2c8bc';
const sans = 'Arial, Helvetica, sans-serif';
const wrap = 'word-wrap:break-word;overflow-wrap:anywhere;';
const table = 'role="presentation" border="0" cellspacing="0" cellpadding="0"';
const linkStyle = 'color:' + cocoa + ';text-decoration:underline;';

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

export function httpsLink(value) {
  if (!/^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?(?:[/?#][^\s\p{Cc}\\]*)?$/u.test(value ?? '')) return null;
  try {
    return new URL(value).hostname ? value : null;
  } catch {
    return null;
  }
}

export function renderCampaignEmail(campaign, { imageUrl, unsubscribeUrl, preview = false } = {}) {
  const { title, description, body, coupon, link_url, cta_label, cta_url, image_alt } = campaign;
  const parts = [description, body, coupon && 'Cupón: ' + coupon].filter(Boolean);
  const link = httpsLink(link_url);
  const cta = cta_label && httpsLink(cta_url);
  const unsubscribe = httpsLink(unsubscribeUrl);
  const image = httpsLink(imageUrl) ||
    (preview && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/u.test(imageUrl ?? '') ? imageUrl : null);
  const anchor = (url, label, style = linkStyle) =>
    '<a ' + (preview ? 'aria-disabled="true"' : 'href="' + escapeHtml(url) + '"') +
    ' style="' + style + '">' + escapeHtml(label) + '</a>';
  const paragraphs = parts.flatMap((part) => part.trim().replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/u))
    .filter(Boolean)
    .map((part) => '<p style="margin:0 0 16px;">' + escapeHtml(part).replace(/\n/g, '<br>') + '</p>');
  const message = [...paragraphs, link && '<p style="margin:0 0 16px;">' + anchor(link, link) + '</p>']
    .filter(Boolean).join('\n');
  const unsubscribeLink = (preview || unsubscribe)
    ? ' ' + anchor(unsubscribe, 'Solicitar la baja', linkStyle + 'font-weight:bold;') : '';
  // El iframe de administración permite imágenes, pero bloquea recursos ejecutables.
  const previewPolicy = preview
    ? '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src https: data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'
    : '';

  const html = `<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${previewPolicy}
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${paper};">
<table ${table} width="100%" bgcolor="${paper}" style="width:100%;table-layout:fixed;">
<tr><td align="center" style="padding:24px 10px;">
<!--[if mso]><table ${table} width="600" align="center"><tr><td><![endif]-->
<table ${table} width="100%" align="center" bgcolor="#fffdf9" style="width:100%;max-width:600px;table-layout:fixed;border-collapse:collapse;color:${ink};font-family:${sans};">
<tr><td align="center" bgcolor="${linen}" style="padding:20px 18px;border-top:4px solid ${cocoa};border-bottom:1px solid ${line};">
<table ${table} align="center"><tr>
<td valign="middle" style="padding-right:12px;"><img src="${identity}isotipo.png" width="42" height="42" alt="" style="display:block;border:0;"></td>
<td valign="middle"><img src="${identity}logotipo.png" width="144" height="55" alt="INÉDITA San Juan" style="display:block;border:0;color:${ink};font-family:${sans};font-size:17px;"></td>
</tr></table>
</td></tr>
<tr><td align="center" style="padding:30px 24px 24px;${wrap}">
<h1 style="margin:0;color:${ink};font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:38px;font-weight:normal;">${escapeHtml(title)}</h1>
</td></tr>
${image ? `<tr><td align="center" style="padding:0 24px 24px;">
<img src="${escapeHtml(image)}" width="552" alt="${escapeHtml(image_alt ?? '')}" style="display:block;width:100%;max-width:552px;height:auto;border:0;color:${muted};">
</td></tr>` : ''}
${message ? `<tr><td style="padding:0 24px 8px;color:${ink};font-size:16px;line-height:25px;${wrap}">
${message}
</td></tr>` : ''}
${cta ? `<tr><td align="center" style="padding:0 24px 28px;">
<table ${table} align="center" style="max-width:100%;"><tr>
<td align="center" bgcolor="${cocoa}" style="background-color:${cocoa};border-radius:4px;mso-padding-alt:12px 22px;${wrap}">
${anchor(cta, cta_label, 'display:inline-block;border:1px solid ' + cocoa + ';padding:12px 22px;mso-padding-alt:0;color:#ffffff;text-decoration:none;font-family:' + sans + ';font-size:15px;line-height:20px;font-weight:bold;')}
</td>
</tr></table>
</td></tr>` : ''}
<tr><td align="center" bgcolor="${linen}" style="padding:20px 24px;border-top:1px solid ${line};color:${muted};font-size:13px;line-height:20px;${wrap}">
<p style="margin:0 0 12px;font-weight:bold;">${anchor(site, 'Sitio web')} &nbsp;&middot;&nbsp; ${anchor(instagram, 'Instagram')}</p>
<p style="margin:0 0 4px;">${footer}${unsubscribeLink}</p>
<p style="margin:0 0 12px;">${unsubscribeHelp}</p>
<p style="margin:0;font-size:12px;">${anchor(nexar, 'Nexar Sistemas')}</p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const text = [title, ...parts, link, cta && cta_label + ': ' + cta, unsubscribe && footer + ' ' + unsubscribe, unsubscribeHelp]
    .filter(Boolean).join('\n\n');
  return { html, text };
}
