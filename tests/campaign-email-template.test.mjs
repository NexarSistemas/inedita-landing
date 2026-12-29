import assert from 'node:assert/strict';
import test from 'node:test';
import { renderCampaignEmail } from '../src/campaign-email.js';

const unsubscribeUrl = 'https://ineditasanjuan.com.ar/baja/#token-de-prueba';
const imageUrl = 'https://images.example.test/promo.png?width=552&v=2';

test('renderiza la identidad oficial y una campaña anterior sin contenido opcional', () => {
  const { html, text } = renderCampaignEmail({ title: 'Novedades' }, { unsubscribeUrl });
  assert.match(html, /width="600"/);
  assert.match(html, /max-width:600px/);
  assert.match(html, /role="presentation"/);
  for (const asset of ['isotipo', 'logotipo']) {
    assert.ok(html.includes('https://ineditasanjuan.com.ar/assets/identidad/encabezados/escritorio/' + asset + '.png'));
  }
  assert.equal((html.match(/<img /g) ?? []).length, 2);
  assert.doesNotMatch(html, /<br>|mso-padding-alt|<script|<link|<style/);
  assert.ok(html.includes('href="' + unsubscribeUrl + '"'));
  assert.match(html, /Solicitar la baja/);
  assert.match(html, /https:\/\/www\.instagram\.com\/ineditasanjuan\//);
  assert.match(html, /https:\/\/nexarsistemas\.com\.ar\//);
  assert.ok(text.startsWith('Novedades\n\n'));
  assert.ok(text.includes(unsubscribeUrl));
});

test('conserva párrafos, saltos, alternativas de imagen, textos extensos y caracteres especiales', () => {
  const longText = 'á'.repeat(3900);
  const campaign = {
    title: 'Inédita & <amigas> ✨',
    description: '¡Hola!\r\nUna línea\r\n \r\nNuevo párrafo',
    body: "Otro & \"párrafo\"\r<3\n\n" + longText,
    coupon: 'AMIGAS&CO',
    image_alt: 'Foto "especial" & más',
    cta_label: "Ver <más> & 'looks'",
    cta_url: 'https://example.test/?a=1&b=2',
  };
  const { html, text } = renderCampaignEmail(campaign, { imageUrl, unsubscribeUrl });
  assert.match(html, /Inédita &amp; &lt;amigas&gt; ✨/);
  assert.match(html, /¡Hola!<br>Una línea<\/p>\s*<p[^>]*>Nuevo párrafo<\/p>/);
  assert.match(html, /Otro &amp; &quot;párrafo&quot;<br>&lt;3<\/p>/);
  assert.ok(html.includes(longText));
  assert.match(html, /Cupón: AMIGAS&amp;CO/);
  assert.match(html, /src="https:\/\/images\.example\.test\/promo\.png\?width=552&amp;v=2"/);
  assert.match(html, /alt="Foto &quot;especial&quot; &amp; más"/);
  assert.match(html, /href="https:\/\/example\.test\/\?a=1&amp;b=2"/);
  assert.match(html, /Ver &lt;más&gt; &amp; &#39;looks&#39;/);
  assert.equal(text.split('\n\n').slice(0, 5).join('\n\n'),
    [campaign.title, campaign.description, campaign.body].join('\n\n') + '\n\nCupón: AMIGAS&CO');
  assert.ok(text.includes(campaign.cta_label + ': ' + campaign.cta_url));
});

test('escapa atributos y desactiva los enlaces en la vista previa del mismo correo', () => {
  const campaign = {
    title: '</title><script>alert(1)</script>',
    body: '<svg onload="alert(2)">',
    image_alt: '" onerror="alert(3)',
    link_url: 'https://example.test/#"onclick="alert(4)',
    cta_label: '<iframe>',
    cta_url: 'https://example.test/',
  };
  const options = { imageUrl, unsubscribeUrl };
  const { html } = renderCampaignEmail(campaign, options);
  const preview = renderCampaignEmail(campaign, { ...options, preview: true }).html;
  assert.doesNotMatch(html, /<script|<svg|<iframe|" onerror="|"onclick="/);
  assert.doesNotMatch(preview, /<script|<svg|<iframe|\bhref=/);
  assert.match(preview, /Content-Security-Policy/);
  assert.equal(preview.replace(/<meta http-equiv="Content-Security-Policy"[^>]+>/, ''),
    html.replace(/href="[^"]*"/g, 'aria-disabled="true"'));
});

test('omite URLs inseguras o botones incompletos y admite imágenes locales solo en la vista previa', () => {
  for (const invalid of ['javascript:alert(1)', 'http://example.test/', '//example.test/', 'https://example.test@other.test/', 'https://example.test/\\foo']) {
    const campaign = { title: 'Novedades', link_url: invalid, cta_url: invalid, cta_label: 'Acción' };
    const { html } = renderCampaignEmail(campaign, { imageUrl: invalid, unsubscribeUrl });
    assert.doesNotMatch(html, /Acción|other\.test|javascript:|<img[^>]+width="552"/);
  }
  const campaign = { title: 'Novedades', cta_url: 'https://example.test/' };
  const local = 'data:image/png;base64,AA==';
  assert.doesNotMatch(renderCampaignEmail(campaign, { imageUrl: local, unsubscribeUrl }).html, /data:image|example\.test/);
  assert.ok(renderCampaignEmail(campaign, { imageUrl: local, preview: true }).html.includes(local));
  const svg = 'data:image/svg+xml;base64,AA==';
  assert.ok(!renderCampaignEmail(campaign, { imageUrl: svg, preview: true }).html.includes(svg));
  assert.ok(!renderCampaignEmail(campaign, { imageUrl: 'blob:https://example.test/id', preview: true }).html.includes('blob:'));
});
