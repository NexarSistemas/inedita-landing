-- Ejecutar en una base descartable después de aplicar las migraciones.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000091', 'resend-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000092', 'resend-usuaria@example.invalid'),
  ('00000000-0000-4000-a000-000000000093', 'resend-inactiva@example.invalid');
insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000091', true),
  ('00000000-0000-4000-a000-000000000093', false);

insert into public.landing_customers
  (id, first_name, last_name, email, subscribed, consent_at, consent_source, consent_version,
   phone, whatsapp_subscribed, whatsapp_consent_at, whatsapp_consent_source, whatsapp_consent_version)
values
  ('00000000-0000-4000-a000-000000000094', 'Ana', 'Prueba', 'ana@example.invalid',
   true, '2026-01-01Z', 'landing', 'prueba-v1', '+542644444444', true, '2026-01-01Z', 'landing', 'prueba-v1'),
  ('00000000-0000-4000-a000-000000000095', 'Eva', 'Prueba', 'eva@example.invalid',
   true, '2026-01-01Z', 'landing', 'prueba-v1', null, false, null, null, null);

set local role service_role;
insert into public.landing_campaign_email_deliveries
  (campaign_id, customer_id, email, attempt_id, status, resend_id, email_consent_at)
values
  ('00000000-0000-4000-a000-000000000096', '00000000-0000-4000-a000-000000000094',
   'ana@example.invalid', '00000000-0000-4000-a000-000000000097', 'pending', null, '2026-01-01Z'),
  ('00000000-0000-4000-a000-000000000096', '00000000-0000-4000-a000-000000000095',
   'eva@example.invalid', '00000000-0000-4000-a000-000000000098', 'accepted', 'resend-eva', '2026-01-01Z');

do $$
declare
  ana uuid := '00000000-0000-4000-a000-000000000094';
  eva uuid := '00000000-0000-4000-a000-000000000095';
  ana_attempt uuid := '00000000-0000-4000-a000-000000000097';
  eva_attempt uuid := '00000000-0000-4000-a000-000000000098';
  result jsonb;
begin
  perform public.landing_record_resend_event('msg_delay', 'resend-ana', 'email.delivery_delayed',
    '2026-01-02 01:00Z', false, null, null);
  result := public.landing_finish_campaign_email(ana_attempt, 'accepted', null, 'resend-ana');
  assert result ->> 'provider_event' = 'email.delivery_delayed';
  assert public.landing_campaign_email_block('ana@example.invalid', ana, '2026-01-01Z') is null;

  perform public.landing_record_resend_event('msg_temp', 'resend-ana', 'email.bounced',
    '2026-01-02 02:00Z', false, null, null);
  assert (select provider_event = 'email.bounced_temporary' from public.landing_campaign_email_deliveries
    where attempt_id = ana_attempt);
  assert public.landing_campaign_email_block('ana@example.invalid', ana, '2026-01-01Z') is null;

  perform public.landing_record_resend_event('msg_delivered', 'resend-ana', 'email.delivered',
    '2026-01-02 04:00Z', false, null, null);
  perform public.landing_record_resend_event('msg_old_failure', 'resend-ana', 'email.failed',
    '2026-01-02 03:00Z', false, null, null);
  perform public.landing_record_resend_event('msg_delivered', 'resend-ana', 'email.suppressed',
    '2026-01-02 06:00Z', false, null, null);
  assert (select provider_event = 'email.delivered' from public.landing_campaign_email_deliveries
    where attempt_id = ana_attempt);
  assert public.landing_campaign_email_block('ana@example.invalid', ana, '2026-01-01Z') is null;

  perform public.landing_record_resend_event('msg_perm', 'resend-ana', 'email.bounced',
    '2026-01-02 03:30Z', true, null, null);
  assert (select provider_event = 'email.delivered' from public.landing_campaign_email_deliveries
    where attempt_id = ana_attempt);
  assert public.landing_campaign_email_block('ana@example.invalid', ana, '2026-01-01Z') = 'suppressed';

  perform public.landing_record_resend_event('msg_complaint', 'resend-eva', 'email.complained',
    '2026-01-02 01:00Z', false, null, null);
  assert public.landing_campaign_email_block('eva@example.invalid', eva, '2026-01-01Z') = 'suppressed';
  perform public.landing_record_resend_event('msg_suppressed', 'resend-eva', 'email.suppressed',
    '2026-01-02 02:00Z', false, null, null);
  assert (select provider_event = 'email.suppressed' from public.landing_campaign_email_deliveries
    where attempt_id = eva_attempt);

  perform public.landing_unsubscribe_campaign_email(ana_attempt, 'email_one_click');
  perform public.landing_unsubscribe_campaign_email(ana_attempt, 'email_link');
  assert public.landing_campaign_email_block('ana@example.invalid', ana, '2026-01-01Z') = 'not_subscribed';
  assert exists (select from public.landing_campaign_email_deliveries
    where attempt_id = ana_attempt and unsubscribed_at is not null);

  insert into public.landing_campaign_email_deliveries
    (campaign_id, customer_id, email, attempt_id, status, email_consent_at)
  values ('00000000-0000-4000-a000-000000000099', eva, 'eva@example.invalid',
    '00000000-0000-4000-a000-000000000100', 'uncertain', '2026-01-01Z');
  perform public.landing_record_resend_event('msg_tag_mismatch', 'resend-wrong', 'email.delivered',
    '2026-01-02 04:00Z', false, '00000000-0000-4000-a000-000000000100', 'other@example.invalid');
  assert not exists (select from public.landing_campaign_email_deliveries where resend_id = 'resend-wrong');
  perform public.landing_record_resend_event('msg_tag', 'resend-tagged', 'email.delivered',
    '2026-01-02 04:00Z', false, '00000000-0000-4000-a000-000000000100', 'eva@example.invalid');
  result := public.landing_finish_campaign_email('00000000-0000-4000-a000-000000000100',
    'uncertain', 'resend_unconfirmed', null);
  assert result ->> 'status' = 'accepted' and result ->> 'provider_event' = 'email.delivered';
end;
$$;

reset role;
do $$
begin
  assert (select count(*) from landing_private.resend_events) = 9;
  assert (select count(*) from landing_private.customer_consent_events
    where customer_id = '00000000-0000-4000-a000-000000000094' and channel = 'email'
      and action = 'withdrawn') = 1;
  assert exists (select from landing_private.customer_consent_events
    where email_attempt_id = '00000000-0000-4000-a000-000000000097'
      and source = 'email_one_click' and occurred_at is not null and version = 'email-unsubscribe-v1'
      and contact = 'ana@example.invalid' and admin_id is null);
  assert exists (select from public.landing_customers
    where email = 'ana@example.invalid' and not subscribed and consent_at = '2026-01-01Z'
      and whatsapp_subscribed and whatsapp_consent_at = '2026-01-01Z'
      and whatsapp_consent_source = 'landing' and whatsapp_consent_version = 'prueba-v1');
  assert exists (select from public.landing_customers where email = 'eva@example.invalid' and subscribed);
end;
$$;

set local role anon;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'SELECT');
  assert not has_function_privilege(current_user, 'public.landing_unsubscribe_campaign_email(uuid,text)', 'EXECUTE');
end;
$$;

set local role authenticated;
do $$
declare
  ana public.landing_customers;
begin
  assert not has_function_privilege(current_user,
    'public.landing_record_resend_event(text,text,text,timestamptz,boolean,uuid,text)', 'EXECUTE');
  assert not has_function_privilege(current_user, 'public.landing_unsubscribe_campaign_email(uuid,text)', 'EXECUTE');
  assert not has_function_privilege(current_user, 'public.landing_campaign_email_block(text,uuid,timestamptz)', 'EXECUTE');

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000092', true);
  assert not exists (select from public.landing_campaign_email_deliveries);
  assert public.landing_email_contact_status(null::public.landing_customers) is null;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000093', true);
  assert not exists (select from public.landing_campaign_email_deliveries);

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000091', true);
  assert exists (select from public.landing_campaign_email_deliveries where provider_event = 'email.delivered');
  select * into strict ana from public.landing_customers where email = 'ana@example.invalid';
  assert public.landing_email_contact_status(ana) = 'unsubscribed';
  assert (select public.landing_email_contact_status(customer)
    from public.landing_customers customer where email = 'eva@example.invalid') = 'suppressed';
  begin
    perform public.landing_save_customer(ana.id, ana.updated_at, ana.first_name, ana.last_name,
      ana.email, ana.phone, true, true, false);
    raise exception 'Se reactivó el permiso sin autorización expresa.';
  exception when check_violation then null;
  end;
  assert public.landing_save_customer(ana.id, ana.updated_at, ana.first_name, ana.last_name,
    ana.email, ana.phone, true, true, true) = ana.id;
end;
$$;

set local role service_role;
select public.landing_unsubscribe_campaign_email('00000000-0000-4000-a000-000000000097', 'email_link');
reset role;
do $$
begin
  assert exists (select from public.landing_customers where email = 'ana@example.invalid'
    and subscribed and consent_source = 'admin' and whatsapp_subscribed);
end;
$$;
rollback;
