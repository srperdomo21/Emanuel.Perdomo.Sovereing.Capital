create or replace function public.psc_resolver_cliente_auth_por_cedula(p_cedula text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cedula text;
  v_auth uuid;
  v_count integer;
begin
  v_cedula := regexp_replace(coalesce(p_cedula, ''), '[^0-9]', '', 'g');
  if length(v_cedula) < 9 or length(v_cedula) > 11 then return null; end if;
  select count(*), min(a.auth_user_id::text)::uuid into v_count, v_auth
  from public.clientes c
  join public.cliente_portal_cuentas a on a.cliente_id=c.id and a.empresa_id=c.empresa_id
  where a.activo is true
    and regexp_replace(coalesce(c.cedula, ''), '[^0-9]', '', 'g')=v_cedula;
  if v_count <> 1 then return null; end if;
  return v_auth;
end;
$$;
revoke all on function public.psc_resolver_cliente_auth_por_cedula(text) from public, anon, authenticated;
grant execute on function public.psc_resolver_cliente_auth_por_cedula(text) to service_role;
