-- Registro inicial de empresas SaaS y propietario autenticado.
-- Esta migración es aditiva: no modifica ni reasigna los registros existentes de Perdomo.
begin;

alter table public.empresas
  add column if not exists direccion text,
  add column if not exists email_contacto text,
  add column if not exists moneda text not null default 'RD$';

-- La tabla ya dispone de una secuencia histórica, pero su columna id no tenía DEFAULT.
alter table public.empresas
  alter column id set default nextval('public.empresas_id_seq'::regclass);

create or replace function public.psc_registrar_empresa_propietario(
  p_nombre_empresa text,
  p_nombre_propietario text,
  p_telefono text default null,
  p_direccion text default null,
  p_rnc text default null,
  p_moneda text default 'RD$'
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $function$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_empresa_id bigint;
  v_usuario_id uuid;
  v_nombre_empresa text := trim(coalesce(p_nombre_empresa, ''));
  v_nombre_propietario text := trim(coalesce(p_nombre_propietario, ''));
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión para registrar la empresa.';
  end if;
  if v_email = '' then
    raise exception 'La cuenta debe tener un correo verificado.';
  end if;
  if length(v_nombre_empresa) < 2 or length(v_nombre_empresa) > 120 then
    raise exception 'El nombre de la empresa debe tener entre 2 y 120 caracteres.';
  end if;
  if length(v_nombre_propietario) < 2 or length(v_nombre_propietario) > 120 then
    raise exception 'El nombre del propietario debe tener entre 2 y 120 caracteres.';
  end if;
  if exists (select 1 from public.psc_personal_auth where auth_user_id = v_uid) then
    raise exception 'Esta cuenta ya está vinculada a una empresa.';
  end if;
  if exists (select 1 from public.usuarios where lower(usuario) = v_email) then
    raise exception 'Este correo ya está asociado a un usuario del sistema.';
  end if;

  insert into public.empresas
    (nombre, rnc, telefono, direccion, email_contacto, moneda, estado,
     requierePago, colorPrimario, plan, limiteCobradores, activa, sin_pago,
     usuarioSuperAdmin)
  values
    (v_nombre_empresa, nullif(trim(coalesce(p_rnc,'')), ''),
     nullif(trim(coalesce(p_telefono,'')), ''),
     nullif(trim(coalesce(p_direccion,'')), ''),
     v_email, coalesce(nullif(trim(p_moneda), ''), 'RD$'),
     'ACTIVA', false, '#1e3a8a', 'inicio', 3, true, true, v_email)
  returning id into v_empresa_id;

  -- La contraseña real vive exclusivamente en Supabase Auth. Este hash aleatorio
  -- no permite autenticarse por el mecanismo heredado de contraseña local.
  insert into public.usuarios
    (nombre, password_hash, rol, activo, empresa_id, usuario)
  values
    (v_nombre_propietario, 'AUTH_ONLY:' || gen_random_uuid()::text,
     'SuperAdmin', true, v_empresa_id, v_email)
  returning id into v_usuario_id;

  insert into public.psc_personal_auth
    (auth_user_id, legacy_usuario_id, empresa_id, rol, activo)
  values (v_uid, v_usuario_id, v_empresa_id, 'SuperAdmin', true);

  insert into public.usuarios_empresas (usuario_id, empresa_id, rol)
  values (v_usuario_id, v_empresa_id, 'SuperAdmin');

  return jsonb_build_object(
    'ok', true,
    'empresa_id', v_empresa_id,
    'empresa_nombre', v_nombre_empresa,
    'rol', 'SuperAdmin'
  );
end;
$function$;

revoke all on function public.psc_registrar_empresa_propietario(text,text,text,text,text,text) from public;
revoke all on function public.psc_registrar_empresa_propietario(text,text,text,text,text,text) from anon;
grant execute on function public.psc_registrar_empresa_propietario(text,text,text,text,text,text) to authenticated;

commit;
