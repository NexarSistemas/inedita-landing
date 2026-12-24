-- Ejecutar con psql -v ON_ERROR_STOP=1 en una base descartable con ambas migraciones.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'active@example.invalid'),
  ('00000000-0000-4000-a000-000000000002', 'inactive@example.invalid'),
  ('00000000-0000-4000-a000-000000000003', 'regular@example.invalid');
insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000001', true),
  ('00000000-0000-4000-a000-000000000002', false);

set role anon;
do $$ begin
  begin
    perform public.landing_admin_authorized();
    raise exception 'Anon tiene permiso sobre la RPC';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001"}';
do $$ begin
  if public.landing_admin_authorized() is distinct from true then raise exception 'Admin activo rechazado'; end if;
  begin
    perform public.landing_admin_users.user_id from public.landing_admin_users;
    raise exception 'La lista es accesible';
  exception when insufficient_privilege then null;
  end;
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000002"}';
do $$ begin
  if public.landing_admin_authorized() is distinct from false then raise exception 'Admin inactivo autorizado'; end if;
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000003","user_metadata":{"is_admin":true}}';
do $$ begin
  if public.landing_admin_authorized() is distinct from false then raise exception 'Usuario común autorizado'; end if;
end $$;
reset role;

update public.landing_admin_users set is_active = false
where user_id = '00000000-0000-4000-a000-000000000001';
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001"}';
do $$ begin
  if public.landing_admin_authorized() is distinct from false then
    raise exception 'La baja no afectó la sesión existente';
  end if;
end $$;
reset role;

rollback;
