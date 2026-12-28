begin;

-- Las columnas de suscripción existentes representan exclusivamente correo.
drop trigger landing_customers_consent on public.landing_customers;
drop function landing_private.guard_customer_consent();

alter table public.landing_customers
  drop constraint landing_customers_consent_evidence,
  add column consent_admin_id uuid,
  add column whatsapp_subscribed boolean not null default false,
  add column whatsapp_consent_at timestamptz,
  add column whatsapp_consent_source text,
  add column whatsapp_consent_version text,
  add column whatsapp_consent_admin_id uuid,
  add constraint landing_customers_email_evidence check (
    (not subscribed and consent_at is null and consent_source is null
      and consent_version is null and consent_admin_id is null)
    or (consent_at is not null and consent_version is not null
      and char_length(consent_version) between 1 and 80 and consent_source is not null
      and ((consent_source = 'landing' and consent_admin_id is null)
        or (consent_source = 'admin' and consent_admin_id is not null)))
  ),
  add constraint landing_customers_whatsapp_evidence check (
    (not whatsapp_subscribed and whatsapp_consent_at is null and whatsapp_consent_source is null
      and whatsapp_consent_version is null and whatsapp_consent_admin_id is null)
    or (whatsapp_consent_at is not null and whatsapp_consent_version is not null
      and char_length(whatsapp_consent_version) between 1 and 80 and whatsapp_consent_source is not null
      and ((whatsapp_consent_source = 'landing' and whatsapp_consent_admin_id is null)
        or (whatsapp_consent_source = 'admin' and whatsapp_consent_admin_id is not null)))
  ),
  add constraint landing_customers_whatsapp_phone check (not whatsapp_subscribed or phone is not null);

-- Se conserva el último otorgamiento en la ficha y los movimientos en el historial.
-- El UUID de la administradora sigue identificando la operación al dar de baja su cuenta.
create table landing_private.customer_consent_events (
  id bigint generated always as identity primary key,
  customer_id uuid not null references public.landing_customers (id) on delete cascade,
  channel text not null check (channel in ('email', 'whatsapp')),
  action text not null check (action in ('granted', 'withdrawn')),
  contact text not null,
  occurred_at timestamptz not null,
  source text not null check (source in ('landing', 'admin')),
  version text not null,
  admin_id uuid
);

create index customer_consent_events_customer_idx on landing_private.customer_consent_events (customer_id);
alter table landing_private.customer_consent_events enable row level security;
revoke all on table landing_private.customer_consent_events from public, anon, authenticated, service_role;

-- Para las bajas anteriores se conserva el otorgamiento disponible. La fecha
-- de la baja no se registraba en el esquema anterior.
insert into landing_private.customer_consent_events
  (customer_id, channel, action, contact, occurred_at, source, version)
select id, 'email', 'granted', email, consent_at, consent_source, consent_version
from public.landing_customers
where consent_at is not null;

create function landing_private.record_customer_consent()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  preference record;
begin
  for preference in
    select * from (values
      ('email', old.subscribed, new.subscribed, old.email, new.email, old.email is distinct from new.email,
        new.consent_at, new.consent_source, new.consent_version, new.consent_admin_id),
      ('whatsapp', old.whatsapp_subscribed, new.whatsapp_subscribed, old.phone, new.phone,
        regexp_replace(old.phone, '[^0-9]', '', 'g') is distinct from regexp_replace(new.phone, '[^0-9]', '', 'g'),
        new.whatsapp_consent_at, new.whatsapp_consent_source, new.whatsapp_consent_version, new.whatsapp_consent_admin_id)
    ) as event(channel, was_active, active, old_contact, new_contact, contact_changed, consent_at, source, version, admin_id)
  loop
    if preference.was_active and (not preference.active or preference.contact_changed) then
      insert into landing_private.customer_consent_events
        (customer_id, channel, action, contact, occurred_at, source, version, admin_id)
      values (new.id, preference.channel, 'withdrawn', preference.old_contact, statement_timestamp(),
        'admin', 'admin-clientas-v2', auth.uid());
    end if;

    if preference.active and (not coalesce(preference.was_active, false) or preference.contact_changed) then
      insert into landing_private.customer_consent_events
        (customer_id, channel, action, contact, occurred_at, source, version, admin_id)
      values (new.id, preference.channel, 'granted', preference.new_contact, preference.consent_at,
        preference.source, preference.version, preference.admin_id);
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function landing_private.record_customer_consent() from public, anon, authenticated, service_role;

create trigger landing_customers_consent_history
after insert or update on public.landing_customers
for each row execute function landing_private.record_customer_consent();

-- RLS sigue protegiendo lectura y eliminación. Los cambios pasan por las RPC
-- para que ningún cliente pueda escribir la evidencia ni saltarse la confirmación.
revoke insert (first_name, last_name, email, phone), update (first_name, last_name, email, phone, subscribed)
  on table public.landing_customers from authenticated;

-- La firma anterior sigue activa para formularios abiertos antes del despliegue.
-- Solo puede registrar correo con su texto original (v1).
create function public.landing_register_customer(
  first_name text, last_name text, email text, phone text, email_consent boolean, whatsapp_consent boolean
)
returns void
language sql volatile security definer
set search_path = ''
as $$
  insert into public.landing_customers
    (first_name, last_name, email, phone, subscribed, consent_at, consent_source, consent_version,
      whatsapp_subscribed, whatsapp_consent_at, whatsapp_consent_source, whatsapp_consent_version)
  values (btrim(first_name), btrim(last_name), lower(btrim(email)), nullif(btrim(phone), ''),
    email_consent,
    case when email_consent then statement_timestamp() end,
    case when email_consent then 'landing' end,
    case when email_consent then 'landing-clientas-v2' end,
    whatsapp_consent,
    case when whatsapp_consent then statement_timestamp() end,
    case when whatsapp_consent then 'landing' end,
    case when whatsapp_consent then 'landing-clientas-v2' end)
  on conflict on constraint landing_customers_email_key do nothing;
$$;
revoke all on function public.landing_register_customer(text, text, text, text, boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_register_customer(text, text, text, text, boolean, boolean) to anon;

create function public.landing_save_customer(
  p_id uuid, p_updated_at timestamptz, p_first_name text, p_last_name text, p_email text, p_phone text,
  p_email_consent boolean, p_whatsapp_consent boolean, p_express_authorization boolean
)
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  previous public.landing_customers;
  email_address text := lower(btrim(p_email));
  phone_number text := nullif(btrim(p_phone), '');
  grant_email boolean;
  grant_whatsapp boolean;
  saved_id uuid;
  admin_id uuid := auth.uid();
  consent_time timestamptz := statement_timestamp();
  version text := 'admin-clientas-v2';
begin
  if not landing_private.is_active_admin() then
    raise exception 'Acceso administrativo requerido.' using errcode = '42501';
  end if;

  if p_id is not null then
    select * into previous from public.landing_customers where id = p_id for update;
    if not found or previous.updated_at is distinct from p_updated_at then
      return null;
    end if;
  end if;

  grant_email := p_email_consent and (not coalesce(previous.subscribed, false)
    or previous.email is distinct from email_address);
  grant_whatsapp := p_whatsapp_consent and (not coalesce(previous.whatsapp_subscribed, false)
    or regexp_replace(previous.phone, '[^0-9]', '', 'g') is distinct from regexp_replace(phone_number, '[^0-9]', '', 'g'));

  if (grant_email or grant_whatsapp) and p_express_authorization is not true then
    raise exception 'Se requiere autorización expresa de la clienta.' using errcode = '23514';
  end if;

  if p_id is null then
    insert into public.landing_customers (first_name, last_name, email, phone)
    values (btrim(p_first_name), btrim(p_last_name), email_address, phone_number)
    returning id into p_id;
  end if;

  update public.landing_customers
  set first_name = btrim(p_first_name), last_name = btrim(p_last_name), email = email_address, phone = phone_number,
    subscribed = p_email_consent,
    consent_at = case when grant_email then consent_time else consent_at end,
    consent_source = case when grant_email then 'admin' else consent_source end,
    consent_version = case when grant_email then version else consent_version end,
    consent_admin_id = case when grant_email then admin_id else consent_admin_id end,
    whatsapp_subscribed = p_whatsapp_consent,
    whatsapp_consent_at = case when grant_whatsapp then consent_time else whatsapp_consent_at end,
    whatsapp_consent_source = case when grant_whatsapp then 'admin' else whatsapp_consent_source end,
    whatsapp_consent_version = case when grant_whatsapp then version else whatsapp_consent_version end,
    whatsapp_consent_admin_id = case when grant_whatsapp then admin_id else whatsapp_consent_admin_id end
  where id = p_id
  returning id into saved_id;

  return saved_id;
end;
$$;
revoke all on function public.landing_save_customer(uuid, timestamptz, text, text, text, text, boolean, boolean, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_save_customer(uuid, timestamptz, text, text, text, text, boolean, boolean, boolean)
  to authenticated;

commit;
