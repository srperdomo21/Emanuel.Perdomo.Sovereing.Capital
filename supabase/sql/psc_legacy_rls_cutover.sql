-- PSC LEGACY RLS CUTOVER — ejecutar SOLO después de vincular al menos un usuario de oficina
-- a public.psc_personal_auth y probar su acceso Auth.
-- Esta migración retira acceso anon a tablas privadas; el login legacy basado en anon dejará
-- de poder consultar cartera. No ejecutar antes de completar la migración de personal a Auth.
do $$
begin
  if not exists(select 1 from public.psc_personal_auth where activo=true) then
    raise exception 'Corte RLS detenido: primero vincula una cuenta de oficina en psc_personal_auth';
  end if;
end $$;

-- Retirar las políticas permisivas heredadas antes de habilitar RLS.
drop policy if exists "Permitir todo a anon" on public.cuadres;
drop policy if exists "Acceso total anon pagos_cobros" on public.pagos_cobros;
drop policy if exists "Oficina lee codigos" on public.codigos_jornada;
drop policy if exists "Sistema actualiza" on public.codigos_jornada;
drop policy if exists "Sistema inserta" on public.codigos_jornada;
drop policy if exists "Lectura publica para login" on public.usuarios;
drop policy if exists usuarios_all on public.usuarios;
drop policy if exists "Permitir lectura publica para login" on public.usuarios_empresas;
drop policy if exists "Permitir todo en solicitudes" on public.solicitudes_prestamos;

-- Tablas de cartera: se protege el acceso público y se conserva el acceso autorizado por empresa.
revoke all on public.clientes, public.prestamos, public.cobros, public.pagos_cobros,
  public.usuarios, public.usuarios_empresas, public.empresas, public.cobradores,
  public.empleados, public.zonas, public.rutas, public.notas, public.notificaciones,
  public.inversionistas, public.control_dia, public.config_2fa_empresa,
  public.seguimiento_gps, public.ubicaciones_cobradores, public.recorridos_guardados,
  public.cuadres, public.gastos, public.auditoria, public.auditoria_logs,
  public.codigos_jornada, public.sesiones_app, public.solicitudes_prestamos,
  public.app_clientes, public.app_prestamos, public.login_rate_limit
from anon, public;

-- RLS para todas las tablas antiguas con empresa_id: el predicado valida empresa y usuario Auth.
do $$
declare t text;
begin
  foreach t in array array[
    'clientes','prestamos','cobros','usuarios','empresas','cobradores','empleados',
    'zonas','rutas','notas','notificaciones','inversionistas','control_dia',
    'config_2fa_empresa','seguimiento_gps','ubicaciones_cobradores','recorridos_guardados',
    'cuadres','gastos','auditoria','auditoria_logs','codigos_jornada','sesiones_app'
  ] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('drop policy if exists psc_staff_empresa_all on public.%I',t);
    execute format('create policy psc_staff_empresa_all on public.%I for all to authenticated using (public.psc_es_personal_empresa(empresa_id)) with check (public.psc_es_personal_empresa(empresa_id))',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
  end loop;
end $$;

-- Clientes: personal autorizado ve su empresa; cliente portal solo su ficha.
drop policy if exists psc_staff_empresa_all on public.clientes;
create policy psc_staff_empresa_all on public.clientes for all to authenticated
using(public.psc_es_personal_empresa(empresa_id)) with check(public.psc_es_personal_empresa(empresa_id));
drop policy if exists psc_cliente_ve_su_ficha on public.clientes;
create policy psc_cliente_ve_su_ficha on public.clientes for select to authenticated
using(exists(select 1 from public.cliente_portal_cuentas cpc where cpc.auth_user_id=(select auth.uid()) and cpc.cliente_id=clientes.id and cpc.empresa_id=clientes.empresa_id and cpc.activo=true));

-- Préstamos: el portal solo ve préstamos cuyo clienteId y empresa coinciden con su vínculo.
drop policy if exists psc_staff_empresa_all on public.prestamos;
create policy psc_staff_empresa_all on public.prestamos for all to authenticated
using(public.psc_es_personal_empresa(empresa_id)) with check(public.psc_es_personal_empresa(empresa_id));
drop policy if exists psc_cliente_ve_sus_prestamos on public.prestamos;
create policy psc_cliente_ve_sus_prestamos on public.prestamos for select to authenticated
using(exists(select 1 from public.cliente_portal_cuentas cpc where cpc.auth_user_id=(select auth.uid()) and cpc.cliente_id=prestamos."clienteId" and cpc.empresa_id=prestamos.empresa_id and cpc.activo=true));

-- Cobros y pagos: autorización heredada del préstamo, no del nombre escrito en el movimiento.
alter table public.cobros enable row level security;
drop policy if exists psc_staff_cobros_empresa on public.cobros;
create policy psc_staff_cobros_empresa on public.cobros for all to authenticated
using(public.psc_es_personal_empresa(empresa_id)) with check(public.psc_es_personal_empresa(empresa_id));
drop policy if exists psc_cliente_ve_sus_cobros on public.cobros;
create policy psc_cliente_ve_sus_cobros on public.cobros for select to authenticated
using(exists(select 1 from public.cliente_portal_cuentas cpc join public.prestamos p on p."clienteId"=cpc.cliente_id and p.empresa_id=cpc.empresa_id where cpc.auth_user_id=(select auth.uid()) and cpc.activo=true and p.id=cobros.prestamoId and p.empresa_id=cobros.empresa_id));

alter table public.pagos_cobros enable row level security;
drop policy if exists "Acceso total anon pagos_cobros" on public.pagos_cobros;
drop policy if exists psc_staff_ve_pagos_empresa on public.pagos_cobros;
create policy psc_staff_ve_pagos_empresa on public.pagos_cobros for all to authenticated
using(exists(select 1 from public.prestamos p where p.id=pagos_cobros.prestamo_id and public.psc_es_personal_empresa(p.empresa_id)))
with check(exists(select 1 from public.prestamos p where p.id=pagos_cobros.prestamo_id and public.psc_es_personal_empresa(p.empresa_id)));
drop policy if exists psc_cliente_ve_sus_pagos on public.pagos_cobros;
create policy psc_cliente_ve_sus_pagos on public.pagos_cobros for select to authenticated
using(exists(select 1 from public.cliente_portal_cuentas cpc join public.prestamos p on p."clienteId"=cpc.cliente_id and p.empresa_id=cpc.empresa_id where cpc.auth_user_id=(select auth.uid()) and cpc.activo=true and p.id=pagos_cobros.prestamo_id));

-- Solicitudes de crédito: cualquiera puede enviar una solicitud, nadie anónimo puede leerlas.
alter table public.solicitudes_prestamos enable row level security;
drop policy if exists "Permitir todo en solicitudes" on public.solicitudes_prestamos;
grant insert on public.solicitudes_prestamos to anon;
create policy psc_publica_crea_solicitud on public.solicitudes_prestamos for insert to anon,authenticated
with check(estado is null or estado='pendiente');
create policy psc_superadmin_revisa_solicitudes on public.solicitudes_prestamos for select to authenticated
using(exists(select 1 from public.psc_personal_auth s where s.auth_user_id=(select auth.uid()) and s.activo=true and s.rol='SuperAdmin'));

-- Tablas técnicas sin empresa_id: cerradas al cliente; no exponer credenciales ni límites de login.
alter table public.usuarios_empresas enable row level security;
drop policy if exists "Permitir lectura publica para login" on public.usuarios_empresas;
create policy psc_personal_ve_sus_empresas on public.usuarios_empresas for select to authenticated
using(exists(select 1 from public.psc_personal_auth s where s.auth_user_id=(select auth.uid()) and s.legacy_usuario_id=usuarios_empresas.usuario_id and s.empresa_id=usuarios_empresas.empresa_id and s.activo=true));
alter table public.app_clientes enable row level security;
alter table public.app_prestamos enable row level security;
alter table public.login_rate_limit enable row level security;
-- No se concede acceso a anon ni a authenticated para app_* o login_rate_limit.
revoke all on public.app_clientes,public.app_prestamos,public.login_rate_limit from anon,authenticated;
