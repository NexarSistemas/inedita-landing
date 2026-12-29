begin;

-- Conserva el resultado si se elimina una campaña o ficha. La dirección
-- confirmada y el ID de la ficha impiden reenviar al editar o recrear una ficha.
create table public.landing_campaign_email_deliveries (
  campaign_id uuid not null,
  customer_id uuid not null,
  email text not null,
  attempt_id uuid not null,
  status text not null check (status in ('pending', 'accepted', 'retryable', 'rejected', 'uncertain')),
  reason text,
  resend_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (campaign_id, customer_id),
  unique (campaign_id, email),
  check ((status = 'accepted') = (resend_id is not null))
);

alter table public.landing_campaign_email_deliveries enable row level security;
revoke all on table public.landing_campaign_email_deliveries from public, anon, authenticated, service_role;
grant select on table public.landing_campaign_email_deliveries to authenticated;
grant select, insert, update on table public.landing_campaign_email_deliveries to service_role;

create policy landing_campaign_email_deliveries_admin_read
  on public.landing_campaign_email_deliveries for select to authenticated
  using ((select landing_private.is_active_admin()));

create trigger landing_campaign_email_deliveries_timestamps before update
  on public.landing_campaign_email_deliveries
  for each row execute function landing_private.set_timestamps();

commit;
