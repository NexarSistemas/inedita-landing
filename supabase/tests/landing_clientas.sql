-- Ejecutar en una base descartable después de aplicar las migraciones.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000041', 'clientas-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000042', 'clientas-no-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000043', 'clientas-admin-inactiva@example.invalid');
insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000041', true),
  ('00000000-0000-4000-a000-000000000043', false);

set local role anon;
do $$
begin
  perform public.landing_register_customer(' Ana ', ' Pérez ', ' ANA@Example.Invalid ', ' +54 264 111 1111 ', true);
  perform public.landing_register_customer('Eva', 'Ruiz', 'eva@example.invalid', '+54 264 222 2222', false, true);
  perform public.landing_register_customer('Mar', 'Sol', 'mar-sol@example.invalid', '+54 264 333 3333', true, true);
  perform public.landing_register_customer('Luz', 'Díaz', 'luz@example.invalid', ' ', false, false);
  perform public.landing_register_customer('Otra', 'Persona', 'ana@example.invalid', '2645551111', true, true);
  perform public.landing_register_customer('Otra', 'Persona', 'LUZ@example.invalid', null, true, false);
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'correo-inválido', null, false, false);
    raise exception 'La base aceptó un correo inválido';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'valido@example.invalid', '123', false, true);
    raise exception 'La base aceptó un teléfono inválido';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'valido@example.invalid', null, false, true);
    raise exception 'La base aceptó WhatsApp sin teléfono';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer(' ', 'Pérez', 'valido@example.invalid', null, false, false);
    raise exception 'La base aceptó un nombre vacío';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'valido@example.invalid', null, false, null);
    raise exception 'La base aceptó un consentimiento nulo';
  exception when not_null_violation then null;
  end;
  begin
    perform id from public.landing_customers;
    raise exception 'El visitante pudo leer clientas';
  exception when insufficient_privilege then null;
  end;
  assert not has_any_column_privilege(current_user, 'public.landing_customers', 'INSERT, UPDATE');
  assert not has_table_privilege(current_user, 'public.landing_customers', 'DELETE');
  assert not has_function_privilege(current_user,
    'public.landing_save_customer(uuid,timestamptz,text,text,text,text,boolean,boolean,boolean)', 'EXECUTE');
end;
$$;

set local role service_role;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_customers', 'SELECT');
  assert not has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean,boolean)', 'EXECUTE');
end;
$$;

set local role authenticated;
do $$
declare
  member_id uuid;
begin
  foreach member_id in array array['00000000-0000-4000-a000-000000000042', '00000000-0000-4000-a000-000000000043']::uuid[] loop
    perform set_config('request.jwt.claim.sub', member_id::text, true);
    assert (select count(*) from public.landing_customers) = 0;
    assert not has_function_privilege(current_user,
      'public.landing_register_customer(text,text,text,text,boolean,boolean)', 'EXECUTE');
    delete from public.landing_customers;
    assert not found;
    begin
      perform public.landing_save_customer(null, null, 'A', 'B', 'no-admin@example.invalid', null, true, false, true);
      raise exception 'Una cuenta sin membresía activa pudo registrar una clienta';
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000041', true);
do $$
declare
  customer public.landing_customers;
  customer_id uuid;
  first_admin uuid := '00000000-0000-4000-a000-000000000041';
begin
  select * into strict customer from public.landing_customers where search_text ~* 'PÉREZ ANA';
  assert customer.email = 'ana@example.invalid' and customer.first_name = 'Ana' and customer.last_name = 'Pérez'
    and customer.phone = '+54 264 111 1111' and customer.subscribed and not customer.whatsapp_subscribed
    and customer.consent_at = customer.created_at and customer.consent_admin_id is null
    and customer.consent_source = 'landing' and customer.consent_version = 'landing-clientas-v1';
  assert (select count(*) from public.landing_customers where search_text ~ E'\n[0-9]*2641111[0-9]*$') = 1;
  assert (select count(*) from public.landing_customers where search_text ~* '@EXAMPLE[.]INVALID') >= 4;
  assert (select not subscribed and whatsapp_subscribed and whatsapp_consent_at = created_at
    and whatsapp_consent_source = 'landing' and whatsapp_consent_version = 'landing-clientas-v2'
    and whatsapp_consent_admin_id is null from public.landing_customers where email = 'eva@example.invalid');
  assert (select subscribed and whatsapp_subscribed and consent_version = 'landing-clientas-v2'
    from public.landing_customers where email = 'mar-sol@example.invalid');
  assert (select first_name = 'Luz' and phone is null and not subscribed and consent_at is null
    and not whatsapp_subscribed and whatsapp_consent_at is null
    from public.landing_customers where email = 'luz@example.invalid');

  begin
    update public.landing_customers set consent_at = now() where id = customer.id;
    raise exception 'El panel pudo falsificar la fecha de consentimiento';
  exception when insufficient_privilege then null;
  end;
  assert not has_any_column_privilege(current_user, 'public.landing_customers', 'INSERT, UPDATE');
  begin
    perform id from landing_private.customer_consent_events;
    raise exception 'El panel pudo leer el historial privado directamente';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.landing_save_customer(null, null, 'A', 'B', 'ana@example.invalid', null, false, false, false);
    raise exception 'El alta manual creó un duplicado';
  exception when unique_violation then null;
  end;
  begin
    perform public.landing_save_customer(null, null, 'Mar', 'Sosa', 'manual@example.invalid', '2642224444', true, true, false);
    raise exception 'El alta manual activó permisos sin autorización expresa';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_save_customer(null, null, 'Mar', 'Sosa', 'manual@example.invalid', null, false, true, true);
    raise exception 'El alta manual activó WhatsApp sin teléfono';
  exception when check_violation then null;
  end;
  assert not exists (select from public.landing_customers where email = 'manual@example.invalid');

  customer_id := public.landing_save_customer(null, null, 'Mar', 'Sosa', 'manual@example.invalid', '264 222 4444', true, true, true);
  select * into strict customer from public.landing_customers where id = customer_id;
  assert customer.subscribed and customer.whatsapp_subscribed
    and customer.consent_at = customer.created_at and customer.whatsapp_consent_at = customer.created_at
    and customer.consent_source = 'admin' and customer.whatsapp_consent_source = 'admin'
    and customer.consent_admin_id = first_admin and customer.whatsapp_consent_admin_id = first_admin
    and customer.consent_version = 'admin-clientas-v2' and customer.whatsapp_consent_version = 'admin-clientas-v2';

  assert public.landing_save_customer(customer_id, customer.updated_at - interval '1 second',
    'Mar', 'Sosa', 'manual@example.invalid', null, false, false, false) is null;
  assert public.landing_save_customer(customer_id, customer.updated_at,
    'Mar', 'Sosa', 'manual@example.invalid', '264-222-4444', true, true, false) = customer_id;
  begin
    perform public.landing_save_customer(customer_id, customer.updated_at,
      'Mar', 'Sosa', 'manual@example.invalid', '2642229999', true, true, false);
    raise exception 'El panel pudo transferir el consentimiento al teléfono nuevo';
  exception when check_violation then null;
  end;
  assert public.landing_save_customer(customer_id, customer.updated_at,
    'Mar', 'Sosa', 'manual@example.invalid', '2642229999', false, true, true) = customer_id;
  assert (select not subscribed and consent_at = customer.consent_at and consent_admin_id = first_admin
    and whatsapp_subscribed and phone = '2642229999' from public.landing_customers where id = customer_id);
  assert public.landing_save_customer(customer_id, customer.updated_at,
    'Mar', 'Sosa', 'manual-nuevo@example.invalid', null, false, false, false) = customer_id;
  assert (select not subscribed and not whatsapp_subscribed and phone is null
    and consent_version = 'admin-clientas-v2' and whatsapp_consent_version = 'admin-clientas-v2'
    from public.landing_customers where id = customer_id);
end;
$$;

reset role;
do $$
declare
  test_customer_id uuid := (select id from public.landing_customers where email = 'manual-nuevo@example.invalid');
begin
  assert (select array_agg(channel || '/' || action order by id)
    from landing_private.customer_consent_events where customer_consent_events.customer_id = test_customer_id) =
    array['email/granted', 'whatsapp/granted', 'email/withdrawn', 'whatsapp/withdrawn', 'whatsapp/granted', 'whatsapp/withdrawn'];
  assert (select array_agg(contact order by id) from landing_private.customer_consent_events
    where customer_consent_events.customer_id = test_customer_id and channel = 'whatsapp') =
    array['264 222 4444', '264-222-4444', '2642229999', '2642229999'];
  assert (select bool_and(admin_id = '00000000-0000-4000-a000-000000000041' and source = 'admin'
    and version = 'admin-clientas-v2') from landing_private.customer_consent_events
    where customer_consent_events.customer_id = test_customer_id);
end;
$$;

set local role authenticated;
delete from public.landing_customers where email = 'manual-nuevo@example.invalid';
reset role;
do $$
begin
  assert not exists (select from landing_private.customer_consent_events where contact = 'manual@example.invalid');
end;
$$;

rollback;
