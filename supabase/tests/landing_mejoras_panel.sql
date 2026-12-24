-- Ejecutar después de las migraciones en una base descartable.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000071', 'mejoras-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000072', 'mejoras-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000071', true);
insert into public.landing_promotions (id, title, description, starts_at, ends_at, is_active)
values ('00000000-0000-4000-a000-000000000073', 'Programada', 'Prueba', now() + interval '1 day', now() + interval '2 days', false);
insert into public.landing_featured_products (id, title, category)
values ('00000000-0000-4000-a000-000000000074', 'Producto sin enlace', 'Prueba');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000072"}';
do $$
begin
  update public.landing_promotions set status = 'published'
  where id = '00000000-0000-4000-a000-000000000073';
  if found then raise exception 'Un usuario común publicó una promoción'; end if;

  update public.landing_featured_products set status = 'paused'
  where id = 'df7753fa-074e-4b20-9912-81dca56efe01';
  if found then raise exception 'Un usuario común despublicó un producto'; end if;

  begin
    perform public.landing_write_site_content('location_maps_url', 'https://maps.app.goo.gl/example', 'draft', null, null);
    raise exception 'Un usuario común guardó un enlace';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000071"}';
do $$
declare
  publication_revision timestamptz;
  draft_revision timestamptz;
  result jsonb;
  candidate text;
begin
  select updated_at into publication_revision from public.landing_site_content where content_key = 'location_maps_url';
  foreach candidate in array array[
    'http://share.google/abc', 'https://share.google.example.com/abc',
    'https://www.google.com/url?x=1', 'https://www.google.com/maps/%2e./url',
    'https://maps.app.goo.gl/abc' || chr(160), E'https://www.google.com/maps/\\otro'
  ] loop
    begin
      perform public.landing_write_site_content('location_maps_url', candidate, 'draft', null, publication_revision);
      raise exception 'Se aceptó el enlace inválido %', candidate;
    exception when check_violation then null;
    end;
  end loop;

  result := public.landing_write_site_content('location_maps_url', 'https://maps.app.goo.gl/example', 'draft', null, publication_revision);
  draft_revision := (result #>> '{draft,updated_at}')::timestamptz;
  if result #>> '{publication,value}' is distinct from 'https://share.google/RT0bpZEu5XotXWArx' then
    raise exception 'El borrador modificó la publicación';
  end if;
  begin
    perform public.landing_write_site_content('location_maps_url', 'https://maps.app.goo.gl/example', 'published', null, publication_revision);
    raise exception 'Se publicó con una versión de borrador anterior';
  exception when serialization_failure then null;
  end;
  result := public.landing_write_site_content('location_maps_url', 'https://maps.app.goo.gl/example', 'published', draft_revision, publication_revision);
  if result #>> '{publication,value}' is distinct from 'https://maps.app.goo.gl/example'
     or result->'draft' is distinct from 'null'::jsonb then
    raise exception 'El enlace publicado no reemplazó el valor y su borrador';
  end if;

  update public.landing_promotions set status = 'published'
  where id = '00000000-0000-4000-a000-000000000073'
    and starts_at = now() + interval '1 day' and ends_at = now() + interval '2 days' and not is_active;
  if not found then raise exception 'No se conservó la promoción programada y deshabilitada'; end if;

  update public.landing_featured_products set status = 'published' where id = '00000000-0000-4000-a000-000000000074';
  update public.landing_featured_products set status = 'paused' where id = 'df7753fa-074e-4b20-9912-81dca56efe01';
end;
$$;

set local role anon;
do $$
begin
  if not exists (select 1 from public.landing_featured_products
                   where id = '00000000-0000-4000-a000-000000000074' and tiendanube_url is null)
     or exists (select 1 from public.landing_featured_products where id = 'df7753fa-074e-4b20-9912-81dca56efe01')
     or exists (select 1 from public.landing_promotions where id = '00000000-0000-4000-a000-000000000073')
     or (select value from public.landing_site_content where content_key = 'location_maps_url')
        is distinct from 'https://maps.app.goo.gl/example' then
    raise exception 'Lectura pública incorrecta tras los cambios de estado';
  end if;
end;
$$;

rollback;
