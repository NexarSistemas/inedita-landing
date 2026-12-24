-- Ejecutar después de la fase 6A.2, en una base descartable.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000061', 'landing-integridad-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000062', 'landing-integridad-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000061', true);

insert into public.landing_site_content (content_key, value, status) values
  ('hero_title', 'Versión visible', 'published');
insert into public.landing_promotions (title, description, status, starts_at, ends_at) values
  ('Vigente', 'Prueba', 'published', null, now() + interval '1 day'),
  ('Programada', 'Prueba', 'published', now() + interval '2 days', null),
  ('Borrador', 'Prueba', 'draft', now() + interval '1 day', null),
  ('Vencida', 'Prueba', 'published', null, now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000061"}';
do $$
declare
  shared_path constant text := 'promotions/00000000-0000-4000-a000-000000000066.webp';
  candidate text;
  saved jsonb;
begin
  if not public.landing_image_path_valid(shared_path, 'promotions')
     or not public.landing_image_path_valid(shared_path, 'products')
     or not public.landing_image_path_valid('colección/Talle 1 (único).JPEG', 'products')
     or public.landing_image_path_valid('colección/Talle 1 (único).JPEG', 'promotions') then
    raise exception 'Contratos de rutas incorrectos';
  end if;
  foreach candidate in array array[
    '/foto.png', 'f/', './foto.png', '../foto.png', 'x//foto.png', 'x /foto.png',
    'x/ foto.png', 'x/../foto.png', 'x/./foto.png', 'x /foto.png', E'x/foto.png\n',
    'https://ejemplo.com/foto.png', E'x\\foto.png', '%2e%2e/foto.png', 'x/foto?foo.png',
    'x/foto#foo.png', 'foto.svg', repeat('x', 509) || '.png'
  ] loop
    if public.landing_image_path_valid(candidate, 'products') then
      raise exception 'Se aceptó una ruta inválida: %', candidate;
    end if;
  end loop;

  insert into public.landing_promotions (title, description, image_path)
    values ('Con imagen', 'Prueba', shared_path);
  insert into public.landing_featured_products (title, tiendanube_url, image_path)
    values ('Con imagen', 'https://ejemplo.mitiendanube.com/', shared_path);
  delete from public.landing_promotions where image_path = shared_path;
  if not exists (select 1 from public.landing_featured_products where image_path = shared_path) then
    raise exception 'Se perdió una referencia existente de producto';
  end if;
  begin
    update public.landing_featured_products set image_path = '../foto.png';
    raise exception 'La tabla aceptó una ruta inválida';
  exception when check_violation then null;
  end;

  saved := public.landing_write_site_content('hero_title', 'Texto reservado', 'draft', null,
    (select updated_at from public.landing_site_content where content_key = 'hero_title'));
  if saved #>> '{draft,value}' is distinct from 'Texto reservado'
     or saved #>> '{publication,value}' is distinct from 'Versión visible' then
    raise exception 'El borrador modificó la publicación';
  end if;
  begin
    update public.landing_site_content set value = 'Escritura directa';
    raise exception 'Se eludió la publicación por RPC';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role anon;
do $$
declare
  snapshot jsonb := public.landing_public_promotions();
begin
  if (snapshot->>'server_now')::timestamptz is distinct from statement_timestamp()
     or (snapshot->>'next_start_at')::timestamptz is distinct from now() + interval '2 days'
     or jsonb_array_length(snapshot->'promotions') <> 1
     or snapshot #>> '{promotions,0,title}' is distinct from 'Vigente' then
    raise exception 'Respuesta pública de promociones incorrecta';
  end if;
  if (select value from public.landing_site_content where content_key = 'hero_title')
     is distinct from 'Versión visible' then
    raise exception 'Se perdió o se cambió la publicación al guardar un borrador';
  end if;
  begin
    perform value from public.landing_site_content_drafts;
    raise exception 'Anon pudo leer un borrador';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.landing_write_site_content('hero_title', 'Intrusión', 'published', null, null);
    raise exception 'Anon pudo invocar la publicación';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000062","user_metadata":{"is_admin":true}}';
do $$
begin
  if exists (select 1 from public.landing_site_content_drafts) then
    raise exception 'Usuario común pudo leer un borrador';
  end if;
  begin
    perform public.landing_write_site_content('hero_title', 'Intrusión', 'published', null, null);
    raise exception 'Usuario común pudo publicar';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000061"}';
do $$
declare
  draft_version timestamptz := (select updated_at from public.landing_site_content_drafts where content_key = 'hero_title');
  publication_version timestamptz := (select updated_at from public.landing_site_content where content_key = 'hero_title');
  saved jsonb;
begin
  begin
    perform public.landing_write_site_content('hero_title', 'Versión atrasada', 'published', null, publication_version);
    raise exception 'Se publicó desde una versión desactualizada';
  exception when serialization_failure then null;
  end;
  begin
    perform public.landing_write_site_content('hero_title', '', 'published', draft_version, publication_version);
    raise exception 'Se publicó un valor inválido';
  exception when check_violation then null;
  end;
  if (select updated_at from public.landing_site_content_drafts where content_key = 'hero_title')
     is distinct from draft_version then
    raise exception 'Se perdió el borrador al fallar la publicación';
  end if;

  saved := public.landing_write_site_content('hero_title', 'Texto reservado', 'published', draft_version, publication_version);
  if saved->'draft' is distinct from 'null'::jsonb
     or saved #>> '{publication,value}' is distinct from 'Texto reservado'
     or exists (select 1 from public.landing_site_content_drafts where content_key = 'hero_title') then
    raise exception 'Publicación incorrecta';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if (select value from public.landing_site_content where content_key = 'hero_title')
     is distinct from 'Texto reservado' then
    raise exception 'Anon no ve la versión publicada explícitamente';
  end if;
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000061"}';
do $$
declare
  version timestamptz := (select updated_at from public.landing_site_content where content_key = 'hero_title');
  saved jsonb;
begin
  saved := public.landing_write_site_content('hero_title', 'Otro borrador', 'draft', null, version);
  saved := public.landing_write_site_content('hero_title', null, 'paused',
    (saved #>> '{draft,updated_at}')::timestamptz, version);
  if saved #>> '{draft,value}' is distinct from 'Otro borrador'
     or saved #>> '{publication,value}' is distinct from 'Texto reservado'
     or saved #>> '{publication,status}' is distinct from 'paused' then
    raise exception 'La desactivación alteró alguno de los textos';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if exists (select 1 from public.landing_site_content where content_key = 'hero_title') then
    raise exception 'Anon ve contenido desactivado';
  end if;
end;
$$;

rollback;
