-- Ejecutar después de las migraciones en una base descartable.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000081', 'portada-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000082', 'portada-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000081', true);

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000082"}';
do $$
begin
  begin
    perform public.landing_write_site_content('hero_carousel', '{"interval":5,"slides":[]}', 'published', null, null);
    raise exception 'Un usuario común publicó una portada';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into storage.objects (bucket_id, name)
    values ('landing-images', 'hero/fb79ea84-8dff-4285-9718-6ce1a999a001.webp');
    raise exception 'Un usuario común cargó una imagen';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000081"}';
do $$
declare
  first_slide constant text := 'hero/fb79ea84-8dff-4285-9718-6ce1a999a001.webp';
  next_slide constant text := 'hero/fb79ea84-8dff-4285-9718-6ce1a999a002.webp';
  candidate text;
  config text;
  result jsonb;
begin
  insert into storage.objects (bucket_id, name) values ('landing-images', first_slide);
  if public.landing_image_path_valid(first_slide, 'promotions')
     or not public.landing_image_path_valid(first_slide, 'hero') then
    raise exception 'La ruta de Portada no respeta su directorio';
  end if;

  foreach candidate in array array[
    '{', 'null', '{"interval":6,"slides":[]}', '{"interval":5,"slides":{}}',
    '{"interval":5,"slides":[1]}',
    '{"interval":10,"slides":[{"path":"../f.webp","alt":""}]}',
    format('{"interval":5,"slides":[{"path":"%s","alt":"%s"}]}', first_slide, repeat('x', 251)),
    format('{"interval":5,"slides":[{"path":"%s","alt":"a\nb"}]}', first_slide),
    format('{"interval":10,"slides":[{"path":"%s","alt":""},{"path":"%s","alt":"Duplicada"}]}', first_slide, first_slide)
  ] loop
    begin
      perform public.landing_write_site_content('hero_carousel', candidate, 'draft', null, null);
      raise exception 'Se aceptó una configuración inválida %', candidate;
    exception when check_violation then null;
    end;
  end loop;

  config := format('{"interval":10,"slides":[{"path":"%s","alt":"Primera"},{"path":"%s","alt":"Segunda"}]}',
    next_slide, first_slide);
  result := public.landing_write_site_content('hero_carousel', config, 'draft', null, null);
  if result #>> '{draft,value}' is distinct from config or result->'publication' is distinct from 'null'::jsonb then
    raise exception 'El borrador no conservó el orden de las imágenes';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if exists (select 1 from public.landing_site_content where content_key = 'hero_carousel') then
    raise exception 'El borrador quedó expuesto';
  end if;
  begin
    perform value from public.landing_site_content_drafts where content_key = 'hero_carousel';
    raise exception 'Anon pudo leer borradores';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local role authenticated;
do $$
declare
  draft public.landing_site_content_drafts;
  result jsonb;
begin
  select * into draft from public.landing_site_content_drafts where content_key = 'hero_carousel';
  begin
    perform public.landing_write_site_content('hero_carousel', draft.value, 'published', null, null);
    raise exception 'Se publicó con una revisión desactualizada';
  exception when serialization_failure then null;
  end;
  result := public.landing_write_site_content('hero_carousel', draft.value, 'published', draft.updated_at, null);
  if result #>> '{publication,value}' is distinct from draft.value or result->'draft' is distinct from 'null'::jsonb then
    raise exception 'No se publicó la revisión completa de la portada';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if (select (value::jsonb)->'slides'->0->>'alt' from public.landing_site_content where content_key = 'hero_carousel')
     is distinct from 'Primera' then
    raise exception 'La portada publicada no está disponible en orden';
  end if;
end;
$$;

rollback;
