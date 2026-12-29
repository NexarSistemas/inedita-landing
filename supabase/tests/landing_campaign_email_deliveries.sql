-- Ejecutar en una base descartable después de aplicar las migraciones.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000081', 'envios-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000082', 'envios-usuaria@example.invalid'),
  ('00000000-0000-4000-a000-000000000083', 'envios-inactiva@example.invalid');

insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000081', true),
  ('00000000-0000-4000-a000-000000000083', false);

set local role service_role;
insert into public.landing_campaign_email_deliveries
  (campaign_id, customer_id, email, attempt_id, status) values
  ('00000000-0000-4000-a000-000000000084', '00000000-0000-4000-a000-000000000085',
   'destinataria@example.invalid', '00000000-0000-4000-a000-000000000086', 'pending');

do $$
declare
  delivery public.landing_campaign_email_deliveries;
begin
  update public.landing_campaign_email_deliveries
    set status = 'accepted', resend_id = 'resend-ficticio'
    where status = 'pending' returning * into strict delivery;
  assert delivery.updated_at >= delivery.created_at;

  begin
    insert into public.landing_campaign_email_deliveries (campaign_id, customer_id, email, attempt_id, status)
    values (delivery.campaign_id, gen_random_uuid(), delivery.email, gen_random_uuid(), 'pending');
    raise exception 'Se reservó dos veces la misma dirección';
  exception when unique_violation then null;
  end;
  begin
    insert into public.landing_campaign_email_deliveries (campaign_id, customer_id, email, attempt_id, status)
    values (delivery.campaign_id, delivery.customer_id, 'nueva@example.invalid', gen_random_uuid(), 'pending');
    raise exception 'Se reservó dos veces la misma ficha';
  exception when unique_violation then null;
  end;
end;
$$;

set local role anon;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'SELECT');
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'INSERT');
end;
$$;

set local role authenticated;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'INSERT');
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'UPDATE');
  assert not has_table_privilege(current_user, 'public.landing_campaign_email_deliveries', 'DELETE');

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000082', true);
  assert not exists (select from public.landing_campaign_email_deliveries);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000083', true);
  assert not exists (select from public.landing_campaign_email_deliveries);
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000081', true);
  assert exists (select from public.landing_campaign_email_deliveries where resend_id = 'resend-ficticio');
end;
$$;

rollback;
