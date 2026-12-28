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
    when directory in ('promotions', 'hero', 'news', 'instagram') then
      path collate "C" ~ ('^' || directory || '/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$')
    when directory = 'products' then path collate "C" ~* '[.](jpe?g|png|webp)$'
    else false
  end;


create table public.landing_instagram_posts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  post_url text not null check (
    char_length(post_url) <= 2048
    and post_url collate "C" ~ '^https://www[.]instagram[.]com/(p|reel)/[A-Za-z0-9_-]+/$'
  ),
  status text not null default 'draft' check (status in ('draft', 'published', 'paused')),
  sort_order integer not null default 0 check (sort_order >= 0),
  image_path text not null unique check (public.landing_image_path_valid(image_path, 'instagram')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index landing_instagram_public_order_idx on public.landing_instagram_posts (sort_order, id)
  where status = 'published';

alter table public.landing_instagram_posts enable row level security;
revoke all on table public.landing_instagram_posts from public, anon, authenticated, service_role;
grant select on table public.landing_instagram_posts to anon, authenticated;
grant insert, update, delete on table public.landing_instagram_posts to authenticated;

create trigger landing_instagram_timestamps before insert or update on public.landing_instagram_posts
  for each row execute function landing_private.set_timestamps();

create policy landing_instagram_public_read on public.landing_instagram_posts
  for select to anon, authenticated using (status = 'published');
create policy landing_instagram_admin_manage on public.landing_instagram_posts
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));

commit;
