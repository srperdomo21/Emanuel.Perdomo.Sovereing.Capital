-- Restringir los datos de empresa a campos comerciales y evitar listados globales.
begin;

create or replace function public.psc_es_superadmin_empresa(p_empresa_id bigint)
returns boolean language sql stable security definer
set search_path=public,auth
as $$
  select exists (
    select 1 from public.psc_personal_auth s
     where s.auth_user_id=(select auth.uid())
       and s.empresa_id=p_empresa_id
       and s.activo=true and s.rol='SuperAdmin'
  );
$$;
revoke all on function public.psc_es_superadmin_empresa(bigint) from public,anon;
grant execute on function public.psc_es_superadmin_empresa(bigint) to authenticated;

create or replace function public.psc_empresa_activa(p_empresa_id bigint)
returns boolean language sql stable security definer
set search_path=public
as $$
  select exists(select 1 from public.empresas e where e.id=p_empresa_id and e.activa=true);
$$;
revoke all on function public.psc_empresa_activa(bigint) from public;
grant execute on function public.psc_empresa_activa(bigint) to anon,authenticated;

drop policy if exists psc_solicitud_publica_insert on public.solicitudes_prestamos;
create policy psc_solicitud_publica_insert on public.solicitudes_prestamos
  for insert to anon,authenticated
  with check (empresa_id is not null and public.psc_empresa_activa(empresa_id));

drop policy if exists psc_empresa_miembro_update on public.empresas;
create policy psc_empresa_miembro_update on public.empresas
  for update to authenticated
  using (public.psc_es_superadmin_empresa(id))
  with check (public.psc_es_superadmin_empresa(id));

-- Quitar acceso general a columnas sensibles heredadas de contraseñas.
revoke select,insert,update,delete on public.empresas from anon,authenticated;
grant select (id,nombre,rnc,cedula,"fechaPago",estado,"requierePago","colorPrimario",logo,
  plan,"limiteCobradores",telefono,color_primario,activa,sin_pago,direccion,email_contacto,moneda)
  on public.empresas to authenticated;
grant update (nombre,rnc,cedula,"colorPrimario",color_primario,logo,telefono,direccion,email_contacto,moneda)
  on public.empresas to authenticated;

notify pgrst,'reload schema';
commit;
