-- Reversión SQL de las tres migraciones de INÉDITA, en orden inverso.
-- Antes de ejecutarla, seguir el procedimiento de respaldo y verificación.
-- El bucket se elimina por la API o el Dashboard de Storage tras confirmar el SQL.
begin;

alter table public.landing_promotions
  drop constraint landing_promotions_image_alt_valid,
  drop constraint landing_promotions_image_path_unique,
  drop constraint landing_promotions_image_path_format,
  drop column image_alt,
  drop column image_path;

drop function public.landing_admin_authorized();

drop policy landing_images_delete_guard on storage.objects;
drop policy landing_images_update_guard on storage.objects;
drop policy landing_images_insert_guard on storage.objects;
drop policy landing_images_admin_manage on storage.objects;

drop table public.landing_site_content;
drop table public.landing_featured_products;
drop table public.landing_promotions;
drop table public.landing_admin_users;
drop function landing_private.set_timestamps();
drop function landing_private.is_active_admin();
drop schema landing_private;

commit;
