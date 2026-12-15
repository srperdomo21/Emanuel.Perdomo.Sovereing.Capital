-- Cerrar RPC SECURITY DEFINER que no deben poder invocarse desde clientes anónimos.
begin;

create or replace function public.psc_audit_log(
  p_empresa_id bigint,p_usuario text,p_rol text,p_accion text,p_detalle text default null
)
returns void language plpgsql security definer
set search_path=public,auth
as $$
declare v_nombre text; v_rol text;
begin
  select u.nombre,s.rol into v_nombre,v_rol
    from public.psc_personal_auth s
    join public.usuarios u on u.id=s.legacy_usuario_id and u.empresa_id=s.empresa_id
   where s.auth_user_id=(select auth.uid())
     and s.empresa_id=p_empresa_id and s.activo=true and u.activo=true;
  if v_nombre is null then
    raise exception 'No autorizado para registrar auditoría en esta empresa.';
  end if;
  insert into public.auditoria(empresa_id,usuario,rol,accion,detalle)
  values(p_empresa_id,v_nombre,v_rol,left(coalesce(p_accion,''),120),left(coalesce(p_detalle,''),4000));
end;
$$;
revoke all on function public.psc_audit_log(bigint,text,text,text,text) from public,anon;
grant execute on function public.psc_audit_log(bigint,text,text,text,text) to authenticated;

revoke all on function public.psc_check_login_allowed(text) from public,anon,authenticated;
revoke all on function public.psc_clear_login_attempts(text) from public,anon,authenticated;
revoke all on function public.psc_register_failed_login(text) from public,anon,authenticated;
grant execute on function public.psc_check_login_allowed(text) to service_role;
grant execute on function public.psc_clear_login_attempts(text) to service_role;
grant execute on function public.psc_register_failed_login(text) to service_role;

revoke all on function public.psc_validar_empresa_pago() from public,anon,authenticated;
revoke all on function public.psc_validar_empresa_prestamo() from public,anon,authenticated;

revoke all on function public.psc_es_personal_empresa(bigint) from public,anon;
revoke all on function public.psc_es_personal_oficina(bigint) from public,anon;
grant execute on function public.psc_es_personal_empresa(bigint) to authenticated;
grant execute on function public.psc_es_personal_oficina(bigint) to authenticated;

notify pgrst,'reload schema';
commit;
