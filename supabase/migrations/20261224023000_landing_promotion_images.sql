begin;

alter table public.landing_promotions
  add column image_path text,
  add column image_alt text,
  add constraint landing_promotions_image_path_format check (
    image_path collate "C" ~ '^promotions/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.](jpg|png|webp)$'
  ),
  add constraint landing_promotions_image_path_unique unique (image_path),
  add constraint landing_promotions_image_alt_valid check (
    image_alt is null or (
      image_path is not null and char_length(image_alt) between 1 and 250
      and image_alt = btrim(image_alt)
    )
  );

commit;
