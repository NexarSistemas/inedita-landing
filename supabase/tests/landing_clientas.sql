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
  perform public.landing_register_customer('Otra', 'Persona', 'ana@example.invalid', null, false);
  perform public.landing_register_customer('Luz', 'Díaz', 'luz@example.invalid', ' ', false);
  perform public.landing_register_customer('Otra', 'Persona', 'LUZ@example.invalid', null, true);
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'correo-inválido', null, false);
    raise exception 'La base aceptó un correo inválido';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'valido@example.invalid', '123', false);
    raise exception 'La base aceptó un teléfono inválido';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer(' ', 'Pérez', 'valido@example.invalid', null, false);
    raise exception 'La base aceptó un nombre vacío';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'valido@example.invalid', null, null);
    raise exception 'La base aceptó un consentimiento nulo';
  exception when not_null_violation then null;
  end;
  begin
    perform id from public.landing_customers;
    raise exception 'El visitante pudo leer clientas';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.landing_customers (first_name, last_name, email) values ('A', 'B', 'anon@example.invalid');
    raise exception 'El visitante pudo insertar directamente';
  exception when insufficient_privilege then null;
  end;
  assert not has_any_column_privilege(current_user, 'public.landing_customers', 'UPDATE');
  assert not has_table_privilege(current_user, 'public.landing_customers', 'DELETE');
  assert has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean)', 'EXECUTE');
end;
$$;

set local role service_role;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_customers', 'SELECT');
  assert not has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean)', 'EXECUTE');
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000042', true);
do $$
begin
  assert (select count(*) from public.landing_customers) = 0;
  assert not has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean)', 'EXECUTE');
  update public.landing_customers set last_name = 'Prueba';
  assert not found;
  delete from public.landing_customers;
  assert not found;
  begin
    insert into public.landing_customers (first_name, last_name, email) values ('A', 'B', 'no-admin@example.invalid');
    raise exception 'Una cuenta sin membresía pudo insertar';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000043', true);
do $$ begin
  assert (select count(*) from public.landing_customers) = 0;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000041', true);
do $$
declare
  customer public.landing_customers;
begin
  insert into public.landing_customers (first_name, last_name, email)
  values ('Mar', 'Sosa', 'mar@example.invalid') returning * into customer;
  assert not customer.subscribed and customer.consent_at is null and customer.created_at is not null;

  select * into strict customer from public.landing_customers where search_text ~* 'PÉREZ ANA';
  assert customer.email = 'ana@example.invalid' and customer.first_name = 'Ana' and customer.last_name = 'Pérez'
    and customer.phone = '+54 264 111 1111' and customer.subscribed
    and customer.consent_at = customer.created_at
    and customer.consent_source = 'landing' and customer.consent_version = 'landing-clientas-v1';
  assert (select count(*) from public.landing_customers where search_text ~ E'\n[0-9]*2641111[0-9]*$') = 1;
  assert (select count(*) from public.landing_customers where search_text ~* '@EXAMPLE[.]INVALID') = 3;
  assert (select count(*) from public.landing_customers where search_text ~ '%') = 0;
  assert (select count(*) from public.landing_customers where email = 'luz@example.invalid' and first_name = 'Luz'
    and phone is null and not subscribed and consent_at is null) = 1;

  begin
    insert into public.landing_customers (first_name, last_name, email, subscribed)
    values ('A', 'B', 'manual@example.invalid', true);
    raise exception 'El alta manual pudo activar la suscripción';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.landing_customers (first_name, last_name, email) values ('A', 'B', 'ana@example.invalid');
    raise exception 'El alta manual creó un duplicado';
  exception when unique_violation then null;
  end;
  begin
    update public.landing_customers set subscribed = true where email = 'mar@example.invalid';
    raise exception 'El panel pudo atribuir consentimiento';
  exception when check_violation then null;
  end;
  begin
    update public.landing_customers set consent_at = now() where email = 'mar@example.invalid';
    raise exception 'El panel pudo falsificar la fecha de consentimiento';
  exception when insufficient_privilege then null;
  end;

  update public.landing_customers set subscribed = false where id = customer.id;
  assert (select not subscribed and consent_at = customer.consent_at from public.landing_customers where id = customer.id);
  update public.landing_customers set email = 'ana-nueva@example.invalid' where id = customer.id;
  assert (select not subscribed and consent_at is null and consent_source is null and consent_version is null
    from public.landing_customers where id = customer.id);
  delete from public.landing_customers where id = customer.id and updated_at = customer.updated_at - interval '1 second';
  assert not found;
  delete from public.landing_customers where id = customer.id;
  assert found;
  assert (select count(*) from public.landing_customers) = 2;
end;
$$;

rollback;
