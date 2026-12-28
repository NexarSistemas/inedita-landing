import assert from 'node:assert/strict';
import test from 'node:test';
import { customerContact, customerNeedsAuthorization } from '../src/customer-data.js';
import { customerCsv } from '../admin/customer-csv.js';

const contact = {
  first_name: ' María ',
  last_name: 'Pérez',
  email: ' MARIA@Example.org ',
  phone: ' +54 264 555-1234 ',
};

test('normaliza el contacto e ignora campos de consentimiento ajenos', () => {
  assert.deepEqual(customerContact({ ...contact, consent_at: '2000-01-01', subscribed: true }), {
    first_name: 'María', last_name: 'Pérez', email: 'maria@example.org', phone: '+54 264 555-1234',
  });
  assert.equal(customerContact({ ...contact, phone: '' }).phone, null);
});

test('rechaza nombres, correos o teléfonos inválidos', () => {
  for (const input of [
    null, { ...contact, first_name: ' ' }, { ...contact, last_name: 'A\nB' },
    { ...contact, email: 'ana@example' }, { ...contact, email: 'a@example.org\u0000' },
    { ...contact, email: 'a'.repeat(255) + '@example.org' },
    { ...contact, phone: '()-     ' }, { ...contact, phone: 123456789 },
    { ...contact, phone: '1 2 3 4 5 6' }, { ...contact, phone: '0000000000000000' },
  ]) assert.equal(customerContact(input), null);
});

test('el CSV conserva comillas y neutraliza fórmulas al abrirse en planillas', () => {
  const csv = customerCsv([{
    ...contact, first_name: ' =1+1', last_name: 'Ana, "Luz"', phone: '+54 264 555-1234',
    subscribed: false, consent_version: 'landing-clientas-v1',
    whatsapp_subscribed: true, whatsapp_consent_source: 'admin',
    whatsapp_consent_version: 'admin-clientas-v2', whatsapp_consent_admin_id: 'uuid-admin',
  }]);
  assert.ok(csv.startsWith('\uFEFF"Nombre"'));
  assert.ok(csv.includes(`"' =1+1","Ana, ""Luz"""," MARIA@Example.org ","'+54 264 555-1234"`));
  assert.match(csv, /"Correo autorizado",.*"WhatsApp autorizado"/);
  assert.match(csv, /"No","","","landing-clientas-v1","","Sí","","admin","admin-clientas-v2","uuid-admin"\r\n$/);
});

test('exige una nueva autorización solo al activar un canal o cambiar su destino', () => {
  const row = { ...customerContact(contact), subscribed: true, whatsapp_subscribed: true };
  const both = { ...contact, email_consent: true, whatsapp_consent: true };
  assert.equal(customerNeedsAuthorization(undefined, { ...both, email_consent: false, whatsapp_consent: false }), false);
  assert.equal(customerNeedsAuthorization(undefined, both), true);
  assert.equal(customerNeedsAuthorization(row, both), false);
  assert.equal(customerNeedsAuthorization(row, { ...both, phone: '54-264-555-1234' }), false);
  assert.equal(customerNeedsAuthorization(row, { ...both, email: 'otra@example.org' }), true);
  assert.equal(customerNeedsAuthorization(row, { ...both, phone: '2642229999' }), true);
  assert.equal(customerNeedsAuthorization(row, { ...both, phone: '', whatsapp_consent: false }), false);
  assert.equal(customerNeedsAuthorization({ ...row, whatsapp_subscribed: false }, both), true);
});
