import assert from 'node:assert/strict';
import test from 'node:test';
import { customerContact, consentText, consentVersion } from '../supabase/functions/shared/customer-data.js';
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
  assert.match(consentText, /novedades y promociones/);
  assert.equal(consentVersion, 'landing-clientas-v1');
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
    ...contact, first_name: ' =1+1', last_name: 'Ana, "Luz"', phone: '+54 264 555-1234', subscribed: false,
  }]);
  assert.ok(csv.startsWith('\uFEFF"Nombre"'));
  assert.ok(csv.includes(`"' =1+1","Ana, ""Luz"""," MARIA@Example.org ","'+54 264 555-1234"`));
  assert.match(csv, /"No","\",\"\",\"\"\r\n$/);
});
