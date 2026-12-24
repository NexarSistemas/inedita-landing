begin;

-- El cuerpo SQL estándar se vincula a la función privada al crear la RPC.
-- Los clientes no reciben USAGE sobre landing_private ni acceso a la tabla.
create function public.landing_admin_authorized()
returns boolean
language sql
stable
security invoker
set search_path = ''
return landing_private.is_active_admin();

revoke all on function public.landing_admin_authorized()
  from public, anon, authenticated, service_role;
grant execute on function public.landing_admin_authorized() to authenticated;

commit;
