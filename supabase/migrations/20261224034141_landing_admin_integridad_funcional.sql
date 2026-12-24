begin;

-- Mantener el mismo contrato que src/image-path.js.
create function public.landing_image_path_valid(path text, directory text)
returns boolean
language sql
immutable
strict
security invoker
set search_path = ''
return char_length(path) <= 512
  and path collate "C" !~ U&'[^A-Za-z0-9/ ._()\00a1-\+10ffff-]|[\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
  and path collate "C" !~ '(^|/)( |[.]{1,2}(/|$)|/|$)| (/|$)'
  and case directory
    when 'promotions' then
      path collate "C" ~ '^promotions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$'
    when 'products' then path collate "C" ~* '[.](jpe?g|png|webp)$'
    else false
  end;

revoke all on function public.landing_image_path_valid(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_image_path_valid(text, text) to authenticated;

alter table public.landing_promotions
  drop constraint landing_promotions_image_path_format,
  add constraint landing_promotions_image_path_format check (
    public.landing_image_path_valid(image_path, 'promotions')
  );

-- Una edición ajena a la imagen sigue siendo posible si hay una ruta antigua
-- inválida. Las rutas nuevas o reemplazadas sí pasan por la misma validación.
create function landing_private.check_product_image_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.image_path is not distinct from old.image_path then
    return new;
  end if;
  if not public.landing_image_path_valid(new.image_path, 'products') then
    raise exception 'Ruta de imagen de producto inválida' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function landing_private.check_product_image_path()
  from public, anon, authenticated, service_role;

create trigger landing_product_image_path before insert or update of image_path
on public.landing_featured_products for each row
execute function landing_private.check_product_image_path();

create index landing_promotions_next_start_idx on public.landing_promotions (starts_at)
  where status = 'published' and is_active and starts_at is not null;

-- Sólo se revela el próximo límite de inicio de una promoción publicada y
-- activa. La función privada nunca devuelve títulos, identificadores ni filas.
create function landing_private.next_promotion_start()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select min(starts_at)
  from public.landing_promotions
  where status = 'published' and is_active and starts_at > statement_timestamp();
$$;
revoke all on function landing_private.next_promotion_start()
  from public, anon, authenticated, service_role;
grant execute on function landing_private.next_promotion_start() to anon, authenticated;

create function public.landing_public_promotions()
returns jsonb
language sql
stable
security invoker
set search_path = ''
return (
  select jsonb_build_object(
    'server_now', statement_timestamp(),
    'next_start_at', landing_private.next_promotion_start(),
    'promotions', coalesce(jsonb_agg(jsonb_build_object(
      'title', title, 'description', description, 'image_path', image_path,
      'image_alt', image_alt, 'starts_at', starts_at, 'ends_at', ends_at
    ) order by sort_order, id), '[]'::jsonb)
  )
  from public.landing_promotions
  where status = 'published' and is_active
    and (starts_at is null or starts_at <= statement_timestamp())
    and (ends_at is null or ends_at > statement_timestamp())
);
revoke all on function public.landing_public_promotions()
  from public, anon, authenticated, service_role;
grant execute on function public.landing_public_promotions() to anon, authenticated;

create function public.landing_server_time()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
return statement_timestamp();
revoke all on function public.landing_server_time()
  from public, anon, authenticated, service_role;
grant execute on function public.landing_server_time() to authenticated;

create table public.landing_site_content_drafts (
  content_key text primary key check (content_key in (
    'hero_title', 'hero_description', 'location_address', 'location_note', 'shipping_note'
  )),
  value text not null check (char_length(btrim(value)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.landing_site_content_drafts enable row level security;
revoke all on table public.landing_site_content_drafts
  from public, anon, authenticated, service_role;
grant select on table public.landing_site_content_drafts to authenticated;
create policy landing_site_content_drafts_admin_read on public.landing_site_content_drafts
  for select to authenticated using ((select landing_private.is_active_admin()));

-- Los borradores anteriores nunca fueron públicos. Conservar también su fila
-- original oculta facilita la compatibilidad y la reversión.
insert into public.landing_site_content_drafts (content_key, value, created_at, updated_at)
select content_key, value, created_at, updated_at
from public.landing_site_content where status = 'draft';

create trigger landing_site_content_drafts_timestamps
before insert or update on public.landing_site_content_drafts
for each row execute function landing_private.set_timestamps();

drop policy landing_site_content_admin_manage on public.landing_site_content;
create policy landing_site_content_admin_read on public.landing_site_content
  for select to authenticated using ((select landing_private.is_active_admin()));
revoke insert, update, delete on table public.landing_site_content from authenticated;

-- Se serializan las operaciones de una misma clave, incluida su primera alta.
-- Los dos timestamps permiten detectar cambios en cualquiera de las versiones.
create function landing_private.write_site_content(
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
    'hero_title', 'hero_description', 'location_address', 'location_note', 'shipping_note'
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
revoke all on function landing_private.write_site_content(text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function landing_private.write_site_content(text, text, text, timestamptz, timestamptz)
  to authenticated;

create function public.landing_write_site_content(
  field_key text, field_value text, action text, expected_draft timestamptz, expected_publication timestamptz
)
returns jsonb
language sql
security invoker
set search_path = ''
return landing_private.write_site_content(field_key, field_value, action, expected_draft, expected_publication);
revoke all on function public.landing_write_site_content(text, text, text, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_write_site_content(text, text, text, timestamptz, timestamptz)
  to authenticated;

commit;
