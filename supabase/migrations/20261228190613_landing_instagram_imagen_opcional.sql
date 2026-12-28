begin;

alter table public.landing_instagram_posts alter column image_path drop not null;

commit;
