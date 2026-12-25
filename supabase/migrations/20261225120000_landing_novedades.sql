begin;

-- Mantener el mismo contrato que src/image-path.js.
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
    when directory in ('promotions', 'hero', 'news') then
      path collate "C" ~ ('^' || directory || '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$')
    when directory = 'products' then path collate "C" ~* '[.](jpe?g|png|webp)$'
    else false
  end;

create table public.landing_news (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 2000),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused')),
  starts_at timestamptz,
  ends_at timestamptz,
  sort_order integer not null default 0 check (sort_order >= 0),
  image_path text unique check (public.landing_image_path_valid(image_path, 'news')),
  image_alt text check (image_alt is null or (
    image_path is not null and char_length(image_alt) between 1 and 250 and image_alt = btrim(image_alt)
  )),
  external_url text check (
    char_length(external_url) <= 2048
    and external_url collate "C" ~* '^https?://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([/?#][^[:space:][:cntrl:]]*)?$'
    and external_url !~ U&'[\00a0\1680\2000-\200a\2028\2029\202f\205f\3000\feff]'
    and strpos(external_url, chr(92)) = 0
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landing_news_valid_window check (
    starts_at is null or ends_at is null or starts_at < ends_at
  )
);

create index landing_news_public_order_idx on public.landing_news (sort_order, id)
  where status = 'published';
create index landing_news_next_start_idx on public.landing_news (starts_at)
  where status = 'published' and starts_at is not null;

alter table public.landing_news enable row level security;
revoke all on table public.landing_news from public, anon, authenticated, service_role;
grant select on table public.landing_news to anon, authenticated;
grant insert, update, delete on table public.landing_news to authenticated;

create trigger landing_news_timestamps before insert or update on public.landing_news
  for each row execute function landing_private.set_timestamps();

create policy landing_news_public_read on public.landing_news
  for select to anon, authenticated
  using (
    status = 'published'
    and (starts_at is null or starts_at <= statement_timestamp())
    and (ends_at is null or ends_at > statement_timestamp())
  );
create policy landing_news_admin_manage on public.landing_news
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));

-- Se expone sólo el próximo inicio, sin revelar las novedades programadas.
create function landing_private.next_news_start()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select min(starts_at) from public.landing_news
  where status = 'published' and starts_at > statement_timestamp();
$$;
revoke all on function landing_private.next_news_start() from public, anon, authenticated, service_role;
grant execute on function landing_private.next_news_start() to anon, authenticated;

create function public.landing_public_news()
returns jsonb
language sql
stable
security invoker
set search_path = ''
return (
  select jsonb_build_object(
    'server_now', statement_timestamp(),
    'next_start_at', landing_private.next_news_start(),
    'news', coalesce(jsonb_agg(jsonb_build_object(
      'title', title, 'description', description, 'image_path', image_path, 'image_alt', image_alt,
      'external_url', external_url, 'starts_at', starts_at, 'ends_at', ends_at
    ) order by sort_order, id), '[]'::jsonb)
  )
  from public.landing_news
  where status = 'published'
    and (starts_at is null or starts_at <= statement_timestamp())
    and (ends_at is null or ends_at > statement_timestamp())
);
revoke all on function public.landing_public_news() from public, anon, authenticated, service_role;
grant execute on function public.landing_public_news() to anon, authenticated;

commit;
