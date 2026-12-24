begin;

alter table public.landing_featured_products
  add column category text check (category is null or char_length(btrim(category)) between 1 and 80);

-- Las imágenes originales siguen en el repositorio. La aplicación reconoce
-- estas rutas únicamente en sus filas originales y usa Storage para el resto.
-- Si ya existe un título equivalente, se conserva la fila de la administradora.
insert into public.landing_featured_products (id, title, category, image_path, sort_order, status)
select original.id::uuid, original.title, original.category, original.image_path, original.sort_order, 'published'
from (values
  ('df7753fa-074e-4b20-9912-81dca56efe01', 'Rayas y tonos neutros', 'Estampados', 'inedita-originales/rayas.webp', 0),
  ('df7753fa-074e-4b20-9912-81dca56efe02', 'Claros y denim', 'Básicos', 'inedita-originales/denim.webp', 1),
  ('df7753fa-074e-4b20-9912-81dca56efe03', 'Look chocolate', 'Inspiración', 'inedita-originales/chocolate.webp', 2)
) as original(id, title, category, image_path, sort_order)
where not exists (
  select 1 from public.landing_featured_products existing
  where lower(btrim(existing.title)) = lower(original.title)
);

-- Mismo contrato de URL que src/channels.js para borradores y publicaciones.
create function landing_private.google_maps_url_valid(url text)
returns boolean
language sql
immutable
strict
security invoker
set search_path = ''
return char_length(url) <= 2000
  and url collate "C" !~ U&'[[:space:][:cntrl:]\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
  and strpos(url, chr(92)) = 0
  and split_part(split_part(url, '?', 1), '#', 1) collate "C" !~* '/([.]|%2e){1,2}(/|$)'
  and (
    url collate "C" ~ '^https://(share[.]google|maps[.]app[.]goo[.]gl|goo[.]gl/maps)/[A-Za-z0-9_-]+/?([?#].*)?$'
    or url collate "C" ~ '^https://(www[.])?google[.]com([.]ar)?/maps(/|[?#]|$)'
    or url collate "C" ~ '^https://maps[.]google[.]com([.]ar)?/(maps(/|[?#]|$)|[?])'
  );

revoke all on function landing_private.google_maps_url_valid(text)
  from public, anon, authenticated, service_role;

alter table public.landing_site_content
  drop constraint landing_site_content_content_key_check,
  add constraint landing_site_content_content_key_check check (content_key in (
    'hero_title', 'hero_description', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
  )),
  add constraint landing_site_content_google_maps_url check (
    content_key <> 'location_maps_url' or landing_private.google_maps_url_valid(value)
  );

alter table public.landing_site_content_drafts
  drop constraint landing_site_content_drafts_content_key_check,
  add constraint landing_site_content_drafts_content_key_check check (content_key in (
    'hero_title', 'hero_description', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
  )),
  add constraint landing_site_content_drafts_google_maps_url check (
    content_key <> 'location_maps_url' or landing_private.google_maps_url_valid(value)
  );

create or replace function landing_private.write_site_content(
  field_key text, field_value text, action text, expected_draft timestamptz, expected_publication timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  draft public.landing_site_content_drafts;
  publication public.landing_site_content;
begin
  if auth.uid() is null or not landing_private.is_active_admin() then
    raise exception 'Acceso administrativo requerido' using errcode = '42501';
  end if;
  if field_key is null or field_key not in (
    'hero_title', 'hero_description', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
  ) or action is null or action not in ('draft', 'published', 'paused') then
    raise exception 'Campo o acción inválidos' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('inedita:landing_site_content:' || field_key, 0));
  select * into draft from public.landing_site_content_drafts where content_key = field_key;
  select * into publication from public.landing_site_content where content_key = field_key;
  if draft.updated_at is distinct from expected_draft
     or publication.updated_at is distinct from expected_publication then
    raise exception 'El contenido cambió' using errcode = '40001';
  end if;

  if action = 'draft' then
    insert into public.landing_site_content_drafts (content_key, value)
      values (field_key, field_value)
    on conflict (content_key) do update set value = excluded.value
    returning * into draft;
  elsif action = 'published' then
    insert into public.landing_site_content (content_key, value, status, is_active)
      values (field_key, field_value, 'published', true)
    on conflict (content_key) do update
      set value = excluded.value, status = 'published', is_active = true
    returning * into publication;
    delete from public.landing_site_content_drafts where content_key = field_key;
    draft := null;
  elsif publication.status = 'published' and publication.is_active then
    update public.landing_site_content set status = 'paused', is_active = false
      where content_key = field_key returning * into publication;
  end if;

  return jsonb_build_object(
    'draft', case when draft.content_key is not null then to_jsonb(draft) end,
    'publication', case when publication.content_key is not null then to_jsonb(publication) end
  );
end;
$$;
insert into public.landing_site_content (content_key, value, status)
values ('location_maps_url', 'https://share.google/RT0bpZEu5XotXWArx', 'published')
on conflict (content_key) do nothing;

commit;
