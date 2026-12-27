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
  constraint landing_customers_consent_evidence check (
    (consent_at is null and consent_source is null and consent_version is null and not subscribed)
    or (consent_at is not null and consent_source is not null and consent_source = 'landing'
      and consent_version is not null and char_length(consent_version) between 1 and 80)
  )
);

create index landing_customers_created_idx on public.landing_customers (created_at desc, id);
create index landing_customers_subscribed_idx on public.landing_customers (id) where subscribed;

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

create function public.landing_search_customers(search_text text default '')
returns setof public.landing_customers
language sql stable security invoker
set search_path = ''
as $$
  select customer.*
  from public.landing_customers as customer
  cross join lateral (
    select lower(btrim(coalesce(search_text, ''))) as term,
           regexp_replace(coalesce(search_text, ''), '[^0-9]', '', 'g') as digits
  ) as search
  where char_length(coalesce(search_text, '')) <= 254
    and (strpos(lower(customer.first_name || ' ' || customer.last_name), search.term) > 0
      or strpos(lower(customer.last_name || ' ' || customer.first_name), search.term) > 0
      or strpos(customer.email, search.term) > 0
      or strpos(customer.phone, search.term) > 0
      or (search.term ~ '^\+?[0-9 ().-]+$' and search.digits <> ''
        and strpos(regexp_replace(customer.phone, '[^0-9]', '', 'g'), search.digits) > 0));
$$;
revoke all on function public.landing_search_customers(text) from public, anon, authenticated, service_role;
grant execute on function public.landing_search_customers(text) to authenticated;

-- Contador global acotado. Solo consume cupo tras una verificación válida de Turnstile.
create table landing_private.customer_registration_quota (
  singleton boolean primary key default true check (singleton),
  window_start timestamptz not null,
  attempts integer not null check (attempts between 1 and 120)
);
alter table landing_private.customer_registration_quota enable row level security;
revoke all on table landing_private.customer_registration_quota from public, anon, authenticated, service_role;

-- Único punto de escritura pública indirecta, invocado por la Edge Function con su secreto.
create function public.landing_register_customer(
  first_name text, last_name text, email text, phone text, subscribed boolean, consent_version text
)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  hour_start timestamptz := date_trunc('hour', statement_timestamp(), 'UTC');
begin
  if subscribed is null or consent_version is distinct from 'landing-clientas-v1' then
    raise exception 'Versión de consentimiento inválida.' using errcode = '22023';
  end if;

  insert into landing_private.customer_registration_quota as quota (window_start, attempts)
  values (hour_start, 1)
  on conflict (singleton) do update
  set window_start = greatest(quota.window_start, excluded.window_start),
      attempts = case when quota.window_start < excluded.window_start then 1 else quota.attempts + 1 end
  where quota.window_start < excluded.window_start or quota.attempts < 120;

  if not found then
    return false;
  end if;

  insert into public.landing_customers
    (first_name, last_name, email, phone, subscribed, consent_at, consent_source, consent_version)
  values ($1, $2, $3, $4, $5,
    case when $5 then statement_timestamp() end,
    case when $5 then 'landing' end,
    case when $5 then $6 end)
  on conflict on constraint landing_customers_email_key do nothing;

  return true;
end;
$$;
revoke all on function public.landing_register_customer(text, text, text, text, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_register_customer(text, text, text, text, boolean, text) to service_role;

commit;
