-- Revertir sólo la fase 6A.2. Respaldar primero ambas versiones de contenido
-- y detener los escritores. Ver docs/administrador-supabase.md.
begin;

drop function public.landing_write_site_content(text, text, text, timestamptz, timestamptz);
drop function landing_private.write_site_content(text, text, text, timestamptz, timestamptz);

-- El esquema anterior sólo almacena un texto por clave. Mantener la
-- publicación si coexiste con un borrador y rescatar los borradores sin ella.
insert into public.landing_site_content (content_key, value, status, is_active)
select content_key, value, 'draft', true from public.landing_site_content_drafts
on conflict (content_key) do update set value = excluded.value
where landing_site_content.status = 'draft';

drop table public.landing_site_content_drafts;
drop policy landing_site_content_admin_read on public.landing_site_content;
create policy landing_site_content_admin_manage on public.landing_site_content
  for all to authenticated
  using ((select landing_private.is_active_admin()))
  with check ((select landing_private.is_active_admin()));
grant insert, update, delete on table public.landing_site_content to authenticated;

drop function public.landing_public_promotions();
drop function landing_private.next_promotion_start();
drop function public.landing_server_time();
drop index public.landing_promotions_next_start_idx;

drop trigger landing_product_image_path on public.landing_featured_products;
drop function landing_private.check_product_image_path();
alter table public.landing_promotions
  drop constraint landing_promotions_image_path_format,
  add constraint landing_promotions_image_path_format check (
    image_path collate "C" ~ '^promotions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$'
  );
drop function public.landing_image_path_valid(text, text);

commit;
