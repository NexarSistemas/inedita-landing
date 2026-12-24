-- Ejecutar en una base descartable con las tres migraciones aplicadas.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-000000000031', 'promotions-admin@example.invalid'),
  ('00000000-0000-4000-a000-000000000032', 'promotions-user@example.invalid');
insert into public.landing_admin_users (user_id, is_active)
values ('00000000-0000-4000-a000-000000000031', true);

insert into public.landing_promotions (id, title, description)
values ('00000000-0000-4000-a000-000000000033', 'Promoción sin imagen', 'Preexistente');

set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000031"}';
do $$
declare
  promo_id uuid;
  initial_image constant text := 'promotions/00000000-0000-4000-a000-000000000034.jpg';
  next_image constant text := 'promotions/00000000-0000-4000-a000-000000000035.webp';
begin
  if not exists (
    select 1 from public.landing_promotions
    where id = '00000000-0000-4000-a000-000000000033' and image_path is null and image_alt is null
  ) then
    raise exception 'El administrador no encontró la promoción sin imagen';
  end if;

  insert into public.landing_promotions (title, description, image_path, image_alt)
  values ('Borrador', 'Descripción', initial_image, 'Imagen original')
  returning id into promo_id;

  begin
    update public.landing_promotions set image_path = 'other/imagen.png' where id = promo_id;
    raise exception 'Se admitió una ruta fuera de promotions/';
  exception when check_violation then null;
  end;
  begin
    update public.landing_promotions set image_alt = repeat('a', 251) where id = promo_id;
    raise exception 'Se admitió un texto alternativo demasiado largo';
  exception when check_violation then null;
  end;
  begin
    update public.landing_promotions set image_path = null where id = promo_id;
    raise exception 'Se admitió texto alternativo sin imagen';
  exception when check_violation then null;
  end;
  begin
    insert into public.landing_promotions (title, description, image_path)
    values ('Duplicada', 'Descripción', initial_image);
    raise exception 'Se admitió una ruta duplicada';
  exception when unique_violation then null;
  end;

  update public.landing_promotions
    set image_path = next_image, image_alt = null, status = 'published',
        starts_at = now() - interval '1 hour', ends_at = now() + interval '1 hour'
    where id = promo_id;
  if not found then raise exception 'No se pudo actualizar la promoción'; end if;

  insert into public.landing_promotions (title, description, image_path)
  values ('Borrador con imagen', 'Descripción', initial_image)
  returning id into promo_id;
  delete from public.landing_promotions where id = promo_id returning id into promo_id;
  if not found then raise exception 'No se pudo eliminar el borrador'; end if;
end;
$$;
reset role;

set role anon;
do $$ begin
  if not exists (
    select 1 from public.landing_promotions
    where title = 'Borrador' and image_path = 'promotions/00000000-0000-4000-a000-000000000035.webp'
  ) then
    raise exception 'La imagen publicada no es visible para anon';
  end if;
  if exists (
    select 1 from public.landing_promotions where id = '00000000-0000-4000-a000-000000000033'
  ) then
    raise exception 'Anon pudo ver el borrador';
  end if;
end $$;
reset role;

set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-a000-000000000032"}';
do $$ begin
  update public.landing_promotions set image_alt = 'Alterado' where title = 'Borrador';
  if found then raise exception 'El usuario común pudo cambiar la imagen'; end if;
  delete from public.landing_promotions where title = 'Borrador';
  if found then raise exception 'El usuario común pudo eliminar la promoción'; end if;
  begin
    insert into public.landing_promotions (title, description) values ('Indebida', 'Descripción');
    raise exception 'El usuario común pudo crear promociones';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

rollback;
