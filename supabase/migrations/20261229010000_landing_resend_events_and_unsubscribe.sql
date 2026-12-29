begin;

alter table public.landing_campaign_email_deliveries
  add column email_consent_at timestamptz,
  add column provider_event text,
  add column provider_event_at timestamptz,
  add column unsubscribed_at timestamptz,
  add constraint landing_campaign_email_deliveries_attempt_key unique (attempt_id);

create unique index landing_campaign_email_deliveries_resend_idx
  on public.landing_campaign_email_deliveries (resend_id) where resend_id is not null;

-- Solo se guardan los datos necesarios para deduplicar y proyectar el estado.
create table landing_private.resend_events (
  event_id text primary key,
  resend_id text not null,
  event_type text not null check (event_type in (
    'email.delivered', 'email.bounced', 'email.complained', 'email.suppressed',
    'email.failed', 'email.delivery_delayed'
  )),
  occurred_at timestamptz not null,
  permanent_bounce boolean not null check (not permanent_bounce or event_type = 'email.bounced')
);

create index resend_events_delivery_idx on landing_private.resend_events (resend_id, occurred_at desc);

create table landing_private.email_suppressions (
  email text primary key,
  event_id text not null references landing_private.resend_events (event_id),
  occurred_at timestamptz not null
);

alter table landing_private.resend_events enable row level security;
alter table landing_private.email_suppressions enable row level security;
revoke all on landing_private.resend_events, landing_private.email_suppressions
  from public, anon, authenticated, service_role;

create function landing_private.apply_resend_events(p_resend_id text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  latest landing_private.resend_events;
  blocked landing_private.resend_events;
  delivery public.landing_campaign_email_deliveries;
  display_event text;
begin
  select * into delivery from public.landing_campaign_email_deliveries where resend_id = p_resend_id;
  if not found then return; end if;

  select * into latest from landing_private.resend_events where resend_id = p_resend_id
  order by occurred_at desc,
    case event_type
      when 'email.complained' then 6 when 'email.suppressed' then 5
      when 'email.bounced' then case when permanent_bounce then 4 else 2 end
      when 'email.delivered' then 3 when 'email.failed' then 1 else 0
    end desc, event_id desc
  limit 1;

  if not found then return; end if;
  display_event := case when latest.event_type = 'email.bounced' and not latest.permanent_bounce
    then 'email.bounced_temporary' else latest.event_type end;

  update public.landing_campaign_email_deliveries
  set provider_event = display_event, provider_event_at = latest.occurred_at
  where resend_id = p_resend_id
    and (provider_event, provider_event_at) is distinct from (display_event, latest.occurred_at);

  -- Una entrega posterior no levanta una supresión técnica.
  select * into blocked from landing_private.resend_events where resend_id = p_resend_id
    and (permanent_bounce or event_type in ('email.complained', 'email.suppressed'))
  order by occurred_at desc, event_id desc limit 1;
  if found then
    insert into landing_private.email_suppressions as suppression (email, event_id, occurred_at)
    values (delivery.email, blocked.event_id, blocked.occurred_at)
    on conflict (email) do update
    set event_id = excluded.event_id, occurred_at = excluded.occurred_at
    where (suppression.occurred_at, suppression.event_id) < (excluded.occurred_at, excluded.event_id);
  end if;
end;
$$;
revoke all on function landing_private.apply_resend_events(text) from public, anon, authenticated, service_role;

create function public.landing_record_resend_event(
  p_event_id text, p_resend_id text, p_event_type text, p_occurred_at timestamptz,
  p_permanent_bounce boolean, p_attempt_id uuid, p_email text
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  -- El webhook y el guardado de la respuesta de Resend se serializan por ID.
  perform pg_advisory_xact_lock(hashtextextended('landing-resend:' || p_resend_id, 0));
  insert into landing_private.resend_events (event_id, resend_id, event_type, occurred_at, permanent_bounce)
  values (p_event_id, p_resend_id, p_event_type, p_occurred_at, p_permanent_bounce)
  on conflict (event_id) do nothing;
  if not found then return; end if;

  -- Cuando Resend incluye la etiqueta, puede confirmar un envío cuya respuesta se perdió.
  if p_attempt_id is not null and p_email is not null and not exists (
    select from public.landing_campaign_email_deliveries where resend_id = p_resend_id
  ) then
    update public.landing_campaign_email_deliveries
    set resend_id = p_resend_id, status = 'accepted', reason = null
    where attempt_id = p_attempt_id and email = p_email and status in ('pending', 'uncertain');
  end if;
  perform landing_private.apply_resend_events(p_resend_id);
end;
$$;

create function public.landing_finish_campaign_email(
  p_attempt_id uuid, p_status text, p_reason text, p_resend_id text
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  delivery public.landing_campaign_email_deliveries;
begin
  if p_resend_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('landing-resend:' || p_resend_id, 0));
  end if;

  update public.landing_campaign_email_deliveries
  set status = p_status, reason = p_reason, resend_id = p_resend_id
  where attempt_id = p_attempt_id and status = 'pending';

  if p_resend_id is not null then
    perform landing_private.apply_resend_events(p_resend_id);
  end if;

  select * into strict delivery from public.landing_campaign_email_deliveries where attempt_id = p_attempt_id;
  return jsonb_build_object('attempt_id', delivery.attempt_id, 'status', delivery.status,
    'reason', delivery.reason, 'resend_id', delivery.resend_id, 'provider_event', delivery.provider_event,
    'provider_event_at', delivery.provider_event_at, 'unsubscribed_at', delivery.unsubscribed_at);
end;
$$;

create function public.landing_campaign_email_block(p_email text, p_customer_id uuid, p_consent_at timestamptz)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when not exists (select from public.landing_customers
      where id = p_customer_id and email = p_email and subscribed and consent_at = p_consent_at)
      then 'not_subscribed'
    when exists (select from landing_private.email_suppressions where email = p_email) then 'suppressed'
  end;
$$;

alter table landing_private.customer_consent_events
  drop constraint customer_consent_events_source_check,
  add column email_attempt_id uuid,
  add constraint customer_consent_events_source_check check (
    (source in ('landing', 'admin') and email_attempt_id is null)
    or (source in ('email_link', 'email_one_click') and channel = 'email' and action = 'withdrawn'
      and email_attempt_id is not null and admin_id is null)
  );

create index customer_consent_email_withdrawals_idx
  on landing_private.customer_consent_events (customer_id, contact, occurred_at desc)
  where source in ('email_link', 'email_one_click');

create or replace function landing_private.record_customer_consent()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  preference record;
  unsubscribe_attempt uuid := nullif(current_setting('landing.email_unsubscribe_attempt', true), '')::uuid;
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
    if preference.channel = 'email' and unsubscribe_attempt is not null and preference.was_active
       and not preference.active and not preference.contact_changed then
      insert into landing_private.customer_consent_events
        (customer_id, channel, action, contact, occurred_at, source, version, email_attempt_id)
      values (new.id, 'email', 'withdrawn', old.email, statement_timestamp(),
        current_setting('landing.email_unsubscribe_source'), 'email-unsubscribe-v1', unsubscribe_attempt);
    elsif preference.was_active and (not preference.active or preference.contact_changed) then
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

create function public.landing_unsubscribe_campaign_email(p_attempt_id uuid, p_source text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  delivery public.landing_campaign_email_deliveries;
begin
  if p_source is null or p_source not in ('email_link', 'email_one_click') then
    raise exception 'Origen de baja inválido.' using errcode = '22023';
  end if;

  select * into delivery from public.landing_campaign_email_deliveries where attempt_id = p_attempt_id;
  if not found or delivery.email_consent_at is null then return; end if;

  -- Bajo concurrencia, solo la primera actualización del consentimiento genera evidencia.
  -- Un enlace de otra dirección u otro otorgamiento no revoca el permiso actual.
  perform set_config('landing.email_unsubscribe_attempt', p_attempt_id::text, true);
  perform set_config('landing.email_unsubscribe_source', p_source, true);
  update public.landing_customers set subscribed = false
  where id = delivery.customer_id and email = delivery.email and subscribed
    and consent_at = delivery.email_consent_at;
  if found then
    update public.landing_campaign_email_deliveries set unsubscribed_at = statement_timestamp()
    where attempt_id = p_attempt_id;
  end if;
  perform set_config('landing.email_unsubscribe_attempt', '', true);
  perform set_config('landing.email_unsubscribe_source', '', true);
end;
$$;

create function public.landing_email_contact_status(customer public.landing_customers)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when not landing_private.is_active_admin() then null
    when not customer.subscribed and exists (
      select from landing_private.customer_consent_events
      where customer_id = customer.id and contact = customer.email
        and source in ('email_link', 'email_one_click') and occurred_at >= customer.consent_at
    ) then 'unsubscribed'
    when exists (select from landing_private.email_suppressions where email = customer.email)
      then 'suppressed'
  end;
$$;

revoke all on function public.landing_email_contact_status(public.landing_customers)
  from public, anon, authenticated, service_role;
grant execute on function public.landing_email_contact_status(public.landing_customers) to authenticated;

revoke all on function
  public.landing_record_resend_event(text, text, text, timestamptz, boolean, uuid, text),
  public.landing_finish_campaign_email(uuid, text, text, text),
  public.landing_campaign_email_block(text, uuid, timestamptz),
  public.landing_unsubscribe_campaign_email(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.landing_record_resend_event(text, text, text, timestamptz, boolean, uuid, text),
  public.landing_finish_campaign_email(uuid, text, text, text),
  public.landing_campaign_email_block(text, uuid, timestamptz),
  public.landing_unsubscribe_campaign_email(uuid, text)
  to service_role;

commit;
