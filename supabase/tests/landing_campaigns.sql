-- Ejecutar en una base descartable después de aplicar las migraciones.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000051', 'campanas-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000052', 'campanas-usuaria@example.invalid'),
  ('00000000-0000-4000-a000-000000000053', 'campanas-inactiva@example.invalid');

insert into public.landing_admin_users (user_id, is_active) values
  ('00000000-0000-4000-a000-000000000051', true),
  ('00000000-0000-4000-a000-000000000053', false);

set local role anon;
do $$
begin
  assert not has_table_privilege(current_user, 'public.landing_campaigns', 'SELECT');
  assert not has_table_privilege(current_user, 'public.landing_campaigns', 'INSERT');
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000051', true);

insert into public.landing_promotions (id, title, description, image_path)
values ('00000000-0000-4000-a000-000000000054', 'Promoción', 'Original',
  'promotions/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.jpg');

insert into public.landing_campaigns (id, title, description, source_promotion_id, image_path, whatsapp_enabled)
values ('00000000-0000-4000-a000-000000000055', 'Campaña', 'Descripción original',
  '00000000-0000-4000-a000-000000000054', 'promotions/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.jpg', true);

do $$
begin
  assert (select status = 'draft' and email_enabled and whatsapp_enabled and campaign_type is null
    from public.landing_campaigns where id = '00000000-0000-4000-a000-000000000055');

  insert into public.landing_campaigns (title, campaign_type) values ('Sin imagen', 'first_purchase');
  begin
    insert into public.landing_campaigns (title, image_alt) values ('Sin imagen', 'Texto sin imagen');
    raise exception 'Se aceptó texto alternativo sin imagen';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_campaigns (title, campaign_type) values ('Tipo inválido', 'otro');
    raise exception 'Se aceptó un tipo de campaña inválido';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_campaigns (title, email_enabled) values ('Sin canales', false);
    raise exception 'Se aceptó una campaña sin canales';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_campaigns (title, image_path) values ('Imagen', 'campaigns/../img.jpg');
    raise exception 'Se aceptó una imagen fuera de la carpeta de campañas';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_campaigns (title, cta_label, cta_url) values ('CTA', 'Abrir', 'javascript:alert(1)');
    raise exception 'Se aceptó un CTA inseguro';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_campaigns (title, cta_label) values ('CTA', 'Abrir');
    raise exception 'Se aceptó un CTA sin URL';
  exception when check_violation then null;
  end;
end;
$$;

update public.landing_campaigns
  set status = 'archived', campaign_type = 'loyalty',
    image_path = 'campaigns/0e9b0c93-73e3-4f24-9341-aa4b2aec01da.webp'
  where id = '00000000-0000-4000-a000-000000000055';

delete from public.landing_promotions where id = '00000000-0000-4000-a000-000000000054';

do $$
declare
  member_id uuid;
begin
  assert (select status = 'archived' and source_promotion_id is null and description = 'Descripción original'
    and image_path like 'campaigns/%' and updated_at >= created_at and campaign_type = 'loyalty'
    from public.landing_campaigns where id = '00000000-0000-4000-a000-000000000055');

  foreach member_id in array array['00000000-0000-4000-a000-000000000052',
    '00000000-0000-4000-a000-000000000053']::uuid[] loop
    perform set_config('request.jwt.claim.sub', member_id::text, true);
    assert not exists (select id from public.landing_campaigns);
    update public.landing_campaigns set title = 'Sin acceso';
    assert not found;
    delete from public.landing_campaigns;
    assert not found;
    begin
      insert into public.landing_campaigns (title) values ('Sin acceso');
      raise exception 'Una cuenta sin membresía activa pudo crear una campaña';
    exception when insufficient_privilege then null;
    end;
  end loop;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000051', true);
  delete from public.landing_campaigns where id = '00000000-0000-4000-a000-000000000055';
  assert found;
end;
$$;

rollback;
