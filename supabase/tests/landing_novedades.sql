-- Ejecutar en una base descartable que ya tenga el esquema de la landing.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000131', 'novedades-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000132', 'novedades-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000131', true),
       ('00000000-0000-4000-a000-000000000132', false);

insert into public.landing_news (title, description, status, starts_at, ends_at, sort_order) values
  ('Sin fechas', 'fixture', 'published', null, null, 2),
  ('Sólo inicio', 'fixture', 'published', now() - interval '1 day', null, 1),
  ('Sólo vencimiento', 'fixture', 'published', null, now() + interval '1 day', 0),
  ('Vencida', 'fixture', 'published', null, now(), 0),
  ('Programada', 'fixture', 'published', now() + interval '1 day', null, 0),
  ('Borrador', 'fixture', 'draft', null, null, 0),
  ('Pausada', 'fixture', 'paused', null, null, 0);

set local role anon;
do $$
declare
  snapshot jsonb := public.landing_public_news();
begin
  if (select count(*) from public.landing_news) <> 3
     or (select array_agg(item->>'title' order by ordinal)
         from jsonb_array_elements(snapshot->'news') with ordinality as n(item, ordinal))
        is distinct from array['Sólo vencimiento', 'Sólo inicio', 'Sin fechas']
     or (snapshot->>'next_start_at')::timestamptz is distinct from now() + interval '1 day' then
    raise exception 'La visibilidad pública, el orden o la próxima fecha son incorrectos';
  end if;
  begin
    insert into public.landing_news (title, description) values ('No autorizada', 'fixture');
    raise exception 'El rol anónimo pudo crear una novedad';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000132","user_metadata":{"is_admin":true}}';
do $$
begin
  if (select count(*) from public.landing_news) <> 3 then
    raise exception 'Un usuario sin permisos pudo leer novedades privadas';
  end if;
  update public.landing_news set title = 'No autorizada';
  if found then raise exception 'Un usuario sin permisos pudo editar'; end if;
  delete from public.landing_news;
  if found then raise exception 'Un usuario sin permisos pudo eliminar'; end if;
  begin
    insert into public.landing_news (title, description) values ('No autorizada', 'fixture');
    raise exception 'Un usuario sin permisos pudo crear una novedad';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000131"}';
do $$
declare
  news_id uuid;
  old_revision timestamptz;
  snapshot jsonb := public.landing_public_news();
begin
  if (select count(*) from public.landing_news) <> 7 or jsonb_array_length(snapshot->'news') <> 3 then
    raise exception 'La lista administrativa o la RPC no respetan su alcance';
  end if;
  insert into public.landing_news (title, description, image_path, image_alt, external_url)
  values ('Nueva', 'fixture', 'news/00000000-0000-4000-a000-000000000131.webp', 'Texto alternativo', 'https://example.org/novedad')
  returning id, updated_at into news_id, old_revision;
  update public.landing_news set title = 'Editada', status = 'published'
    where id = news_id and updated_at = old_revision;
  if not found then raise exception 'El administrador no pudo publicar'; end if;
  if not exists (select from jsonb_array_elements(public.landing_public_news()->'news') as item
                 where item->>'title' = 'Editada') then
    raise exception 'La novedad publicada no aparece';
  end if;
  update public.landing_news set status = 'paused' where id = news_id;
  if exists (select from jsonb_array_elements(public.landing_public_news()->'news') as item
             where item->>'title' = 'Editada') then
    raise exception 'La novedad despublicada sigue visible';
  end if;
  delete from public.landing_news where id = news_id;
  if not found then raise exception 'El administrador no pudo eliminar'; end if;

  begin
    insert into public.landing_news (title, description, external_url)
      values ('Insegura', 'fixture', 'https://user@example.org');
    raise exception 'Se aceptó un enlace inválido';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_news (title, description, image_path)
      values ('Imagen ajena', 'fixture', 'hero/00000000-0000-4000-a000-000000000131.webp');
    raise exception 'Se aceptó una imagen de otra sección';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_news (title, description, starts_at, ends_at)
      values ('Fecha invertida', 'fixture', now(), now() - interval '1 day');
    raise exception 'Se aceptó una ventana de fechas inválida';
  exception when check_violation then null;
  end;
end;
$$;

rollback;
