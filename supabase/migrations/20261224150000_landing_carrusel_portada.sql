begin;

-- Mismo contrato que src/image-path.js para las imágenes de Portada.
create or replace function public.landing_image_path_valid(path text, directory text)
returns boolean
language sql
immutable
strict
security invoker
set search_path = ''
return char_length(path) <= 512
  and path collate "C" !~ U&'[^A-Za-z0-9/ ._()\00a1-\+10ffff-]|[\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
  and path collate "C" !~ '(^|/)( |[.]{1,2}(/|$)|/|$)| (/|$)'
  and case
    when directory in ('promotions', 'hero') then
      path collate "C" ~ ('^' || directory || '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$')
    when directory = 'products' then path collate "C" ~* '[.](jpe?g|png|webp)$'
    else false
  end;

-- Una sola clave conserva el orden y el intervalo en la misma revisión.
create function landing_private.hero_config_valid(value text)
returns boolean
language plpgsql
immutable
strict
security invoker
set search_path = ''
as $$
declare
  config jsonb;
  slide jsonb;
  path text;
  used_paths text[] := '{}';
begin
  if char_length(value) > 2000 then return false; end if;
  config := value::jsonb;
  if jsonb_typeof(config) is distinct from 'object' then return false; end if;
  if jsonb_typeof(config->'slides') is distinct from 'array'
     or (config->'interval' is distinct from '5'::jsonb and config->'interval' is distinct from '10'::jsonb)
     or config - array['interval', 'slides'] <> '{}'::jsonb then
    return false;
  end if;
  if jsonb_array_length(config->'slides') > 3 then return false; end if;

  for slide in select jsonb_array_elements(config->'slides') loop
    if jsonb_typeof(slide) is distinct from 'object' then return false; end if;
    if jsonb_typeof(slide->'path') is distinct from 'string'
       or jsonb_typeof(slide->'alt') is distinct from 'string'
       or slide - array['path', 'alt'] <> '{}'::jsonb then
      return false;
    end if;
    path := slide->>'path';
    if not public.landing_image_path_valid(path, 'hero') or path = any(used_paths)
       or char_length(slide->>'alt') > 250 or (slide->>'alt') collate "C" ~ '[[:cntrl:]]' then
      return false;
    end if;
    used_paths := array_append(used_paths, path);
  end loop;
  return true;
exception when invalid_text_representation or untranslatable_character then
  return false;
end;
$$;

revoke all on function landing_private.hero_config_valid(text)
  from public, anon, authenticated, service_role;

alter table public.landing_site_content
  drop constraint landing_site_content_content_key_check,
  add constraint landing_site_content_content_key_check check (content_key in (
    'hero_title', 'hero_description', 'hero_carousel', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
  )),
  add constraint landing_site_content_hero_config check (
    content_key <> 'hero_carousel' or landing_private.hero_config_valid(value)
  );

alter table public.landing_site_content_drafts
  drop constraint landing_site_content_drafts_content_key_check,
  add constraint landing_site_content_drafts_content_key_check check (content_key in (
    'hero_title', 'hero_description', 'hero_carousel', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
  )),
  add constraint landing_site_content_drafts_hero_config check (
    content_key <> 'hero_carousel' or landing_private.hero_config_valid(value)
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
    'hero_title', 'hero_description', 'hero_carousel', 'location_address', 'location_maps_url', 'location_note', 'shipping_note'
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
commit;
