begin;

create table public.landing_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 2000),
  body text not null default '' check (char_length(body) <= 4000),
  coupon text not null default '' check (char_length(coupon) <= 80),
  link_url text check (
    char_length(link_url) <= 2048
    and link_url collate "C" ~ '^https://[A-Za-z0-9.-]+([:][0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$'
    and strpos(link_url, chr(92)) = 0
  ),
  cta_label text check (char_length(btrim(cta_label)) between 1 and 80),
  cta_url text check (
    char_length(cta_url) <= 2048
    and cta_url collate "C" ~ '^https://[A-Za-z0-9.-]+([:][0-9]+)?([/?#][^[:space:][:cntrl:]]*)?$'
    and strpos(cta_url, chr(92)) = 0
  ),
  email_enabled boolean not null default true,
  whatsapp_enabled boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'archived')),
  source_promotion_id uuid references public.landing_promotions (id) on delete set null,
  image_path text check (
    public.landing_image_path_valid(image_path, 'promotions')
    or image_path collate "C" ~ '^campaigns/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$'
  ),
  image_alt text check (char_length(image_alt) <= 250 and image_path is not null),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint landing_campaign_channels check (email_enabled or whatsapp_enabled),
  constraint landing_campaign_cta check ((cta_label is null) = (cta_url is null))
);

create index landing_campaigns_recent_idx on public.landing_campaigns (status, updated_at desc, id);

alter table public.landing_campaigns enable row level security;
revoke all on table public.landing_campaigns from public, anon, authenticated, service_role;
grant select, insert, update, delete on table public.landing_campaigns to authenticated;

create policy landing_campaigns_admin_manage on public.landing_campaigns
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));

create trigger landing_campaigns_timestamps before insert or update on public.landing_campaigns
  for each row execute function landing_private.set_timestamps();

commit;
