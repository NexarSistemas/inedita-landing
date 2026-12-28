begin;

alter table public.landing_campaigns
  add column campaign_type text
    constraint landing_campaign_type_valid check (campaign_type in ('first_purchase', 'loyalty', 'special_promotion')),
  drop constraint landing_campaigns_check,
  add constraint landing_campaign_image_alt_valid
    check (image_alt is null or (image_path is not null and char_length(image_alt) <= 250));

commit;
