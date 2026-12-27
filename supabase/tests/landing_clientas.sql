-- Ejecutar en una base descartable después de aplicar las migraciones.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000041', 'clientas-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000042', 'clientas-no-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000043', 'clientas-admin-inactiva@example.invalid');
insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000041', true),
  ('00000000-0000-4000-a000-000000000043', false);

set local role service_role;
do $$
begin
  assert public.landing_register_customer('Ana', 'Pérez', 'ana@example.invalid', '+54 264 111 1111', true, 'landing-clientas-v1');
  assert public.landing_register_customer('Otra', 'Persona', 'ana@example.invalid', null, false, 'landing-clientas-v1');
  assert public.landing_register_customer('Luz', 'Díaz', 'luz@example.invalid', null, false, 'landing-clientas-v1');
  assert public.landing_register_customer('Otra', 'Persona', 'luz@example.invalid', null, true, 'landing-clientas-v1');
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'ANA@example.invalid', null, false, 'landing-clientas-v1');
    raise exception 'La base aceptó un correo sin normalizar';
  exception when check_violation then null;
  end;
  begin
    perform public.landing_register_customer('Ana', 'Pérez', 'otra@example.invalid', null, true, 'versión inválida');
    raise exception 'La función aceptó una versión desconocida';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform id from public.landing_customers;
    raise exception 'El rol de la función pública pudo leer clientas';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role anon;
do $$
begin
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
  assert not has_function_privilege(current_user, 'public.landing_search_customers(text)', 'EXECUTE');
  assert not has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean,text)', 'EXECUTE');
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000042', true);
do $$
begin
  assert (select count(*) from public.landing_customers) = 0;
  assert (select count(*) from public.landing_search_customers('ana')) = 0;
  assert not has_function_privilege(current_user,
    'public.landing_register_customer(text,text,text,text,boolean,text)', 'EXECUTE');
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
  assert (select count(*) from public.landing_search_customers('')) = 0;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000041', true);
do $$
declare
  customer public.landing_customers;
begin
  insert into public.landing_customers (first_name, last_name, email)
  values ('Mar', 'Sosa', 'mar@example.invalid') returning * into customer;
  assert not customer.subscribed and customer.consent_at is null and customer.created_at is not null;

  select * into strict customer from public.landing_search_customers('PÉREZ ANA');
  assert customer.email = 'ana@example.invalid' and customer.subscribed and customer.consent_at is not null
    and customer.consent_source = 'landing' and customer.consent_version = 'landing-clientas-v1';
  assert (select count(*) from public.landing_search_customers('2641111')) = 1;
  assert (select count(*) from public.landing_search_customers('@EXAMPLE.INVALID')) = 3;
  assert (select count(*) from public.landing_search_customers('%')) = 0;
  assert (select count(*) from public.landing_customers where email = 'luz@example.invalid' and not subscribed) = 1;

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

reset role;
update landing_private.customer_registration_quota set attempts = 119;
set local role service_role;
do $$
begin
  assert public.landing_register_customer('Otra', 'Persona', 'luz@example.invalid', null, false, 'landing-clientas-v1');
  assert not public.landing_register_customer('Otra', 'Persona', 'nueva@example.invalid', null, false, 'landing-clientas-v1');
end;
$$;
reset role;
update landing_private.customer_registration_quota set window_start = window_start - interval '1 hour';
set local role service_role;
do $$
begin
  assert public.landing_register_customer('Otra', 'Persona', 'nueva@example.invalid', null, false, 'landing-clientas-v1');
end;
$$;

rollback;
