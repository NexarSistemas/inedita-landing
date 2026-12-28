begin;

create table public.landing_customers (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (first_name = btrim(first_name) and char_length(first_name) between 1 and 80 and first_name !~ '[[:cntrl:]]'),
  last_name text not null check (last_name = btrim(last_name) and char_length(last_name) between 1 and 80 and last_name !~ '[[:cntrl:]]'),
  email text not null unique check (email = lower(email) and char_length(email) <= 254
    and email ~ '^[a-z0-9.!#$%&''*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  phone text check (phone is null or (phone ~ '^\+?[0-9 ().-]{7,30}$'
    and char_length(regexp_replace(phone, '[^0-9]', '', 'g')) between 7 and 15)),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  subscribed boolean not null default false,
  consent_at timestamptz,
  consent_source text,
  consent_version text,
  search_text text generated always as (
    first_name || ' ' || last_name || E'\n' || last_name || ' ' || first_name || E'\n'
      || email || E'\n' || coalesce(phone, '') || E'\n'
      || regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g')
  ) stored,
  constraint landing_customers_consent_evidence check (
    (consent_at is null and consent_source is null and consent_version is null and not subscribed)
    or (consent_at is not null and consent_source is not null and consent_source = 'landing'
      and consent_version is not null and char_length(consent_version) between 1 and 80)
  )
);

create index landing_customers_created_idx on public.landing_customers (created_at desc, id);

alter table public.landing_customers enable row level security;
revoke all on table public.landing_customers from public, anon, authenticated, service_role;
grant select, delete on table public.landing_customers to authenticated;
grant insert (first_name, last_name, email, phone) on public.landing_customers to authenticated;
grant update (first_name, last_name, email, phone, subscribed) on public.landing_customers to authenticated;

create policy landing_customers_admin_manage on public.landing_customers
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));

create trigger landing_customers_timestamps
before insert or update on public.landing_customers
for each row execute function landing_private.set_timestamps();

create function landing_private.guard_customer_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.email <> old.email then
    new.subscribed := false;
    new.consent_at := null;
    new.consent_source := null;
    new.consent_version := null;
  elsif new.subscribed and not old.subscribed then
    raise exception 'Se requiere consentimiento en el registro público.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function landing_private.guard_customer_consent() from public, anon, authenticated, service_role;

create trigger landing_customers_consent
before update on public.landing_customers
for each row execute function landing_private.guard_customer_consent();

-- La Data API solo concede al visitante esta inserción, con respuesta vacía.
create function public.landing_register_customer(
  first_name text, last_name text, email text, phone text, commercial_consent boolean
)
returns void
language sql volatile security definer
set search_path = ''
as $$
  insert into public.landing_customers
    (first_name, last_name, email, phone, subscribed, consent_at, consent_source, consent_version)
  values (btrim(first_name), btrim(last_name), lower(btrim(email)), nullif(btrim(phone), ''),
    commercial_consent,
    case when commercial_consent then statement_timestamp() end,
    case when commercial_consent then 'landing' end,
    case when commercial_consent then 'landing-clientas-v1' end)
  on conflict on constraint landing_customers_email_key do nothing;
$$;
revoke all on function public.landing_register_customer(text, text, text, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_register_customer(text, text, text, text, boolean) to anon;

commit;
