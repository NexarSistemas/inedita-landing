-- Ejecutar con psql -v ON_ERROR_STOP=1 en una base descartable, después de migrar.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000001', 'landing-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000002', 'landing-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000001', true);

insert into public.landing_promotions (title, description, status, is_active, starts_at, ends_at) values
  ('visible', 'fixture', 'published', true, now() - interval '1 day', now() + interval '1 day'),
  ('open', 'fixture', 'published', true, null, null),
  ('future', 'fixture', 'published', true, now() + interval '1 day', null),
  ('expired', 'fixture', 'published', true, null, now()),
  ('inactive', 'fixture', 'published', false, null, null),
  ('draft', 'fixture', 'draft', true, null, null),
  ('paused', 'fixture', 'paused', true, null, null);

insert into public.landing_featured_products (title, tiendanube_url, status, is_active) values
  ('visible', 'https://ejemplo.mitiendanube.com/productos/ejemplo/', 'published', true),
  ('hidden', 'https://ejemplo.mitiendanube.com/', 'published', false),
  ('draft', 'https://ejemplo.mitiendanube.com/', 'draft', true);
insert into public.landing_site_content (content_key, value, status, is_active) values
  ('hero_title', 'visible', 'published', true),
  ('hero_description', 'hidden', 'published', false),
  ('location_address', 'draft', 'draft', true);

-- Simula una política permisiva adicional de Storage en el proyecto aislado.
-- Comprueba que las guardas protegen landing-images sin bloquear otros buckets.
insert into storage.buckets (id, name) values ('landing-test-other', 'landing-test-other');
create policy landing_test_legacy_storage on storage.objects for all to public
  using (true) with check (true);

set local role anon;
do $$
begin
  if (select array_agg(title order by title) from public.landing_promotions)
     is distinct from array['open', 'visible']
     or (select array_agg(title) from public.landing_featured_products)
        is distinct from array['visible']
     or (select array_agg(value) from public.landing_site_content)
        is distinct from array['visible'] then
    raise exception 'Lectura pública incorrecta';
  end if;
  begin
    delete from public.landing_promotions;
    raise exception 'Anon pudo borrar promociones';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('landing-images', 'anon.png');
    raise exception 'Anon pudo subir una imagen';
  exception when insufficient_privilege then null;
  end;
  insert into storage.objects (bucket_id, name) values ('landing-test-other', 'other.png');
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000002","user_metadata":{"is_admin":true}}';
do $$
declare
  target text;
  affected bigint;
begin
  foreach target in array array['landing_promotions', 'landing_featured_products', 'landing_site_content']
  loop
    execute format('update public.%I set is_active = false', target);
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Actualización inesperada en %', target; end if;
    execute format('delete from public.%I', target);
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Borrado inesperado en %', target; end if;
  end loop;
  begin
    insert into public.landing_promotions (title, description) values ('injerto', 'fixture');
    raise exception 'Usuario común pudo crear una promoción';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.landing_admin_users (user_id, is_active)
      values ('00000000-0000-4000-a000-000000000002', true);
    raise exception 'Usuario común pudo autoasignarse permisos';
  exception when insufficient_privilege then null;
  end;
  begin
    update storage.objects set bucket_id = 'landing-images' where name = 'other.png';
    raise exception 'Usuario común pudo mover un objeto al bucket público';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000001"}';
do $$
begin
  if (select count(*) from public.landing_promotions) <> 7 then
    raise exception 'El administrador no ve todos los estados';
  end if;
  insert into public.landing_promotions (title, description) values ('admin', 'fixture');
  update public.landing_featured_products set status = 'paused' where title = 'draft';
  if not found then raise exception 'El administrador no pudo editar un producto'; end if;
  delete from public.landing_site_content where content_key = 'location_address';
  if not found then raise exception 'El administrador no pudo borrar contenido'; end if;
  begin
    update public.landing_admin_users set is_active = true;
    raise exception 'El administrador pudo editar la lista de acceso';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.landing_featured_products (title, tiendanube_url)
      values ('host falso', 'https://ejemplo.mitiendanube.com.evil.invalid/producto');
    raise exception 'Se aceptó un host inválido';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_site_content (content_key, value) values ('clave_invalida', 'fixture');
    raise exception 'Se aceptó una clave desconocida';
  exception when check_violation then null;
  end;

  insert into storage.objects (bucket_id, name) values ('landing-images', 'admin.png');
  update storage.objects set name = 'renamed.png' where bucket_id = 'landing-images';
  if not found then raise exception 'El administrador no pudo actualizar el objeto'; end if;
  insert into storage.objects (bucket_id, name) values ('landing-images', 'delete.png');
  delete from storage.objects where bucket_id = 'landing-images' and name = 'delete.png';
  if not found then raise exception 'El administrador no pudo borrar el objeto'; end if;
  begin
    insert into public.landing_promotions (title, description, starts_at, ends_at)
      values ('ventana inválida', 'fixture', now(), now());
    raise exception 'Se aceptó un intervalo vacío';
  exception when check_violation then null;
  end;
end;
$$;

reset role;
update public.landing_admin_users set is_active = false;
set local role authenticated;
do $$
begin
  if (select count(*) from public.landing_promotions) <> 2 then
    raise exception 'La sesión dejó de respetar la baja administrativa';
  end if;
  delete from storage.objects where bucket_id = 'landing-images';
  if found then raise exception 'El administrador inactivo pudo borrar un objeto'; end if;
end;
$$;

reset role;
do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'landing-images' and public and file_size_limit = 5242880
      and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
  ) then raise exception 'Configuración incorrecta del bucket'; end if;
end;
$$;

rollback;
