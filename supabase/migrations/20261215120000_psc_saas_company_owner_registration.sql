-- Sovereign Capital SaaS: registro de empresa/propietario y aislamiento por tenant.
-- Conserva la empresa histórica id=1 y asigna sus filas existentes a esa empresa.
-- El alta pública se realiza únicamente desde una sesión Supabase Auth verificada.
begin;

alter table public.empresas
  add column if not exists direccion text,
  add column if not exists email_contacto text,
  add column if not exists moneda text not null default 'RD$';

-- Estas tablas históricas no tenían empresa_id. Se agrega para impedir mezcla de tenants.
alter table public.app_clientes add column if not exists empresa_id bigint;
alter table public.app_prestamos add column if not exists empresa_id bigint;
alter table public.pagos_cobros add column if not exists empresa_id bigint;

-- La instalación existente contiene una única empresa histórica: Perdomo (id=1).
-- Se preservan sus registros asignándolos a ese tenant.
update public.app_clientes set empresa_id=1 where empresa_id is null;
update public.app_prestamos set empresa_id=1 where empresa_id is null;
update public.pagos_cobros pc
   set empresa_id=coalesce(p.empresa_id,1)
  from public.prestamos p
 where pc.prestamo_id=p.id and pc.empresa_id is null;
update public.pagos_cobros set empresa_id=1 where empresa_id is null;

-- Backfill de cualquier fila histórica sin tenant en tablas que ya tenían empresa_id.
do $$
declare r record;
begin
  for r in
    select table_name from information_schema.columns
     where table_schema='public' and column_name='empresa_id'
       and table_name <> 'empresas'
  loop
    execute format('update public.%I set empresa_id=1 where empresa_id is null', r.table_name);
  end loop;
end $$;

-- La pertenencia de la identidad se verifica exclusivamente contra auth.uid().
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
  if v_uid is null then raise exception 'Debes iniciar sesión para registrar la empresa.'; end if;
  if v_email = '' then raise exception 'La cuenta debe tener un correo verificado.'; end if;
  if length(v_nombre_empresa) < 2 or length(v_nombre_empresa) > 120 then
    raise exception 'El nombre de la empresa debe tener entre 2 y 120 caracteres.';
  end if;
  if length(v_nombre_propietario) < 2 or length(v_nombre_propietario) > 120 then
    raise exception 'El nombre del propietario debe tener entre 2 y 120 caracteres.';
  end if;
  if exists (select 1 from public.psc_personal_auth where auth_user_id=v_uid)
     or exists (select 1 from public.usuarios where lower(usuario)=v_email and activo=true) then
    raise exception 'Esta cuenta ya está vinculada a una empresa.';
  end if;

  insert into public.empresas
    (nombre,rnc,telefono,direccion,email_contacto,moneda,estado,requierePago,
     colorPrimario,plan,limiteCobradores,activa,sin_pago,usuarioSuperAdmin)
  values
    (v_nombre_empresa,nullif(trim(coalesce(p_rnc,'')), ''),
     nullif(trim(coalesce(p_telefono,'')), ''),
     nullif(trim(coalesce(p_direccion,'')), ''),
     v_email,coalesce(nullif(trim(p_moneda),''),'RD$'),
     'ACTIVA',false,'#1e3a8a','inicio',3,true,true,v_email)
  returning id into v_empresa_id;

  insert into public.usuarios(nombre,password_hash,rol,activo,empresa_id,usuario)
  values(v_nombre_propietario,'AUTH_ONLY:'||gen_random_uuid()::text,
         'SuperAdmin',true,v_empresa_id,v_email)
  returning id into v_usuario_id;

  insert into public.psc_personal_auth(auth_user_id,legacy_usuario_id,empresa_id,rol,activo)
  values(v_uid,v_usuario_id,v_empresa_id,'SuperAdmin',true);

  insert into public.usuarios_empresas(usuario_id,empresa_id,rol)
  values(v_usuario_id,v_empresa_id,'SuperAdmin');

  return jsonb_build_object('ok',true,'empresa_id',v_empresa_id,
    'empresa_nombre',v_nombre_empresa,'rol','SuperAdmin');
end;
$function$;

revoke all on function public.psc_registrar_empresa_propietario(text,text,text,text,text,text) from public, anon;
grant execute on function public.psc_registrar_empresa_propietario(text,text,text,text,text,text) to authenticated;

-- Elimina las políticas abiertas que permitían leer/escribir registros sin pertenecer a empresa.
drop policy if exists "Permitir todo a anon" on public.cuadres;
drop policy if exists "Acceso total anon pagos_cobros" on public.pagos_cobros;
drop policy if exists "Permitir todo en solicitudes" on public.solicitudes_prestamos;
drop policy if exists "Lectura publica para login" on public.usuarios;
drop policy if exists usuarios_all on public.usuarios;
drop policy if exists "Permitir lectura publica para login" on public.usuarios_empresas;
drop policy if exists "Oficina lee codigos" on public.codigos_jornada;
drop policy if exists "Sistema actualiza" on public.codigos_jornada;
drop policy if exists "Sistema inserta" on public.codigos_jornada;

-- Ningún cliente anónimo consulta empresas ni los datos internos de personal.
alter table public.empresas enable row level security;
drop policy if exists psc_empresa_miembro_select on public.empresas;
create policy psc_empresa_miembro_select on public.empresas
  for select to authenticated using (public.psc_es_personal_empresa(id));

-- Todas las tablas operativas con empresa_id quedan protegidas por RLS.
-- Los usuarios Auth de una empresa solo ven/modifican filas de su propio tenant.
do $$
declare r record;
begin
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema=c.table_schema and t.table_name=c.table_name
     where c.table_schema='public' and c.column_name='empresa_id'
       and t.table_type='BASE TABLE'
       and c.table_name not in ('empresas','login_rate_limit')
  loop
    execute format('alter table public.%I enable row level security',r.table_name);
    execute format('drop policy if exists psc_tenant_isolation on public.%I',r.table_name);
    execute format(
      'create policy psc_tenant_isolation on public.%I for all to authenticated using (public.psc_es_personal_empresa(empresa_id)) with check (public.psc_es_personal_empresa(empresa_id))',
      r.table_name
    );
  end loop;
end $$;

-- El rate-limit solo se consulta desde Edge Functions con service_role.
alter table public.login_rate_limit enable row level security;

-- Los clientes pueden enviar una solicitud a una empresa activa, pero nunca leer
-- solicitudes ajenas ni modificar una solicitud existente.
drop policy if exists psc_solicitud_publica_insert on public.solicitudes_prestamos;
create policy psc_solicitud_publica_insert on public.solicitudes_prestamos
  for insert to anon, authenticated
  with check (
    empresa_id is not null and exists (
      select 1 from public.empresas e
       where e.id=solicitudes_prestamos.empresa_id and e.activa=true
    )
  );

-- Asegura que los pagos rápidos pertenezcan al mismo tenant que el préstamo.
create or replace function public.psc_validar_empresa_pago()
returns trigger language plpgsql security definer
set search_path=public
as $$
declare v_empresa bigint;
begin
  select empresa_id into v_empresa from public.prestamos where id=new.prestamo_id;
  if v_empresa is null or new.empresa_id is distinct from v_empresa then
    raise exception 'El pago y el préstamo deben pertenecer a la misma empresa.';
  end if;
  return new;
end $$;
drop trigger if exists psc_validar_empresa_pago_trg on public.pagos_cobros;
create trigger psc_validar_empresa_pago_trg
before insert or update of prestamo_id,empresa_id on public.pagos_cobros
for each row execute function public.psc_validar_empresa_pago();

-- Evita enlazar un préstamo de una empresa con el cliente de otra.
create or replace function public.psc_validar_empresa_prestamo()
returns trigger language plpgsql security definer
set search_path=public
as $$
declare v_empresa bigint;
begin
  select empresa_id into v_empresa from public.clientes where id=new."clienteId";
  if v_empresa is null or new.empresa_id is distinct from v_empresa then
    raise exception 'El cliente y el préstamo deben pertenecer a la misma empresa.';
  end if;
  return new;
end $$;
drop trigger if exists psc_validar_empresa_prestamo_trg on public.prestamos;
create trigger psc_validar_empresa_prestamo_trg
before insert or update of "clienteId",empresa_id on public.prestamos
for each row execute function public.psc_validar_empresa_prestamo();

-- Las tablas auxiliares quedan accesibles solo al personal autenticado de su empresa.
notify pgrst, 'reload schema';
commit;
