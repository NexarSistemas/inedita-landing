begin;

create schema landing_private;
revoke all on schema landing_private from public, anon, authenticated, service_role;

create table public.landing_admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.landing_promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 2000),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused')),
  is_active boolean not null default true,
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landing_promotions_valid_window check (
    starts_at is null or ends_at is null or starts_at < ends_at
  )
);

create table public.landing_featured_products (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  image_path text check (char_length(btrim(image_path)) between 1 and 512),
  tiendanube_url text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'paused')),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landing_featured_products_tiendanube_url check (
    char_length(tiendanube_url) <= 2048
    and tiendanube_url collate "C" ~ '^https://[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.mitiendanube\.com/[^[:space:][:cntrl:]]*$'
    and strpos(tiendanube_url, chr(92)) = 0
  )
);

create table public.landing_site_content (
  content_key text primary key check (content_key in (
    'hero_title', 'hero_description', 'location_address', 'location_note', 'shipping_note'
  )),
  value text not null check (char_length(btrim(value)) between 1 and 2000),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index landing_promotions_public_order_idx on public.landing_promotions (sort_order, id)
  where status = 'published' and is_active;
create index landing_featured_products_public_order_idx on public.landing_featured_products (sort_order, id)
  where status = 'published' and is_active;

-- La lista de administradores no es accesible a través de la Data API.
-- El propietario de la función y de la tabla puede consultar la lista bajo RLS.
create function landing_private.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.landing_admin_users
    where user_id = (select auth.uid()) and is_active
  );
$$;
revoke all on function landing_private.is_active_admin() from public, anon, authenticated, service_role;
-- La guarda de Storage se evalúa para todos los roles. El esquema sigue cerrado.
grant execute on function landing_private.is_active_admin() to public;

create function landing_private.set_timestamps()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := statement_timestamp();
  else
    new.created_at := old.created_at;
  end if;
  new.updated_at := statement_timestamp();
  return new;
end;
$$;
revoke all on function landing_private.set_timestamps() from public, anon, authenticated, service_role;

alter table public.landing_admin_users enable row level security;
alter table public.landing_promotions enable row level security;
alter table public.landing_featured_products enable row level security;
alter table public.landing_site_content enable row level security;

revoke all on table public.landing_admin_users, public.landing_promotions,
  public.landing_featured_products, public.landing_site_content
  from public, anon, authenticated, service_role;
grant select on table public.landing_promotions, public.landing_featured_products,
  public.landing_site_content to anon, authenticated;
grant insert, update, delete on table public.landing_promotions,
  public.landing_featured_products, public.landing_site_content to authenticated;

create trigger landing_admin_users_timestamps before insert or update on public.landing_admin_users
  for each row execute function landing_private.set_timestamps();
create trigger landing_promotions_timestamps before insert or update on public.landing_promotions
  for each row execute function landing_private.set_timestamps();
create trigger landing_featured_products_timestamps before insert or update on public.landing_featured_products
  for each row execute function landing_private.set_timestamps();
create trigger landing_site_content_timestamps before insert or update on public.landing_site_content
  for each row execute function landing_private.set_timestamps();

create policy landing_promotions_public_read on public.landing_promotions
  for select to anon, authenticated
  using (
    status = 'published' and is_active
    and (starts_at is null or starts_at <= statement_timestamp())
    and (ends_at is null or ends_at > statement_timestamp())
  );
create policy landing_featured_products_public_read on public.landing_featured_products
  for select to anon, authenticated using (status = 'published' and is_active);
create policy landing_site_content_public_read on public.landing_site_content
  for select to anon, authenticated using (status = 'published' and is_active);

create policy landing_promotions_admin_manage on public.landing_promotions
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));
create policy landing_featured_products_admin_manage on public.landing_featured_products
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));
create policy landing_site_content_admin_manage on public.landing_site_content
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-images', 'landing-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

create policy landing_images_admin_manage on storage.objects
  for all to authenticated
  using (bucket_id = 'landing-images' and (select landing_private.is_active_admin()))
  with check (bucket_id = 'landing-images' and (select landing_private.is_active_admin()));

-- Las políticas permisivas de otros buckets pueden coexistir con estas
-- restricciones. Los UPDATE verifican el bucket de origen y de destino.
create policy landing_images_insert_guard on storage.objects as restrictive
  for insert to public
  with check (case
      when bucket_id is distinct from 'landing-images' then true
      when current_user = 'authenticated' then (select landing_private.is_active_admin())
      else false
    end);
create policy landing_images_update_guard on storage.objects as restrictive
  for update to public
  using (case
      when bucket_id is distinct from 'landing-images' then true
      when current_user = 'authenticated' then (select landing_private.is_active_admin())
      else false
    end)
  with check (case
      when bucket_id is distinct from 'landing-images' then true
      when current_user = 'authenticated' then (select landing_private.is_active_admin())
      else false
    end);
create policy landing_images_delete_guard on storage.objects as restrictive
  for delete to public
  using (case
      when bucket_id is distinct from 'landing-images' then true
      when current_user = 'authenticated' then (select landing_private.is_active_admin())
      else false
    end);

commit;
