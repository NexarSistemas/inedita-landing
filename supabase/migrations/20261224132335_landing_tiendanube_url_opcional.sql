-- El CHECK existente sigue validando las URLs informadas y admite NULL.
alter table public.landing_featured_products
  alter column tiendanube_url drop not null;
